import type { FastifyInstance, FastifyRequest } from 'fastify';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import {
  describeTreatment,
  MAX_APPROVED_STYLE_FRAMES,
  MAX_MOODBOARD_IMAGES,
  MAX_STYLE_FRAMES,
  treatmentFieldsSchema,
  type MoodboardImage,
  type StyleFrame,
} from '../domain/treatment.js';
import { currentTraceId, recordEvent, withSpan, ATTR } from '../observability/trace.js';
import { captureShotTreatment, markTreatmentChanges } from '../services/directorSequence.js';
import { resolveProvider } from '../services/frameGeneration.js';
import { getDefaultPortsForType } from '../services/graphEngine.js';
import { ImagePipelineError, deleteTreatmentImageIfUnreferenced, persistTreatmentImage } from '../services/imageMediaPipeline.js';
import { resolveModelForProvider, type ImageProviderRegistry } from '../services/imageProviders.js';
import { emitJobChange } from '../services/jobEvents.js';
import { ProjectService, type FilmProject, type VersionNode } from '../services/projectService.js';
import { capReferenceImages } from '../services/storyboardFramePrompt.js';
import { findStoryboardJob, registerKeyframeJob, type StyleFramesJob } from './storyboardRoutes.js';

export interface TreatmentRouteDeps {
  resolveProjectRoot: (id: string) => Promise<{ projectRoot: string; project?: FilmProject }>;
  imageRegistry?: ImageProviderRegistry;
}

const MAX_MOODBOARD_BYTES = 12 * 1024 * 1024;

const STYLE_FRAME_MOMENTS = [
  'Moment 1: establishing wide environment frame showing atmosphere, architecture, and key light',
  'Moment 2: intimate character portrait close-up showing skin tone, lens texture, and practical light',
  'Moment 3: interior medium shot with deep shadow falloff, practical sources, and production design',
  'Moment 4: dynamic wide-medium action frame with foreground depth and atmospheric motion',
  'Moment 5: tactile prop and surface detail study highlighting colour palette, grain, and contrast',
  'Moment 6: low-angle silhouette against haze and directional backlight',
];

function fail(message: string, statusCode: number): never {
  throw Object.assign(new Error(message), { statusCode });
}

function readRequiredRevision(req: FastifyRequest): number {
  const raw = (req.body as { revision?: unknown } | undefined)?.revision ?? (req.query as { revision?: unknown } | undefined)?.revision;
  if (raw === undefined || raw === null || raw === '') {
    fail('Project revision is required.', 400);
  }
  const parsed = z.coerce.number().int().nonnegative().safeParse(raw);
  if (!parsed.success) fail('Invalid project revision.', 400);
  return parsed.data;
}

function linkedStoryForTreatment(project: FilmProject, nodeId: string) {
  const treatmentEdge = Object.values(project.edges ?? {}).find(
    (edge) => edge.type === 'treatment' && edge.sourceNodeId === nodeId,
  );
  const storyNode = treatmentEdge ? project.nodes[treatmentEdge.targetNodeId] : undefined;
  const storySummary = (
    storyNode?.artifacts?.synopsis ||
    storyNode?.artifacts?.logLine ||
    storyNode?.artifacts?.textContent ||
    storyNode?.prompt ||
    ''
  ).trim().slice(0, 600);
  return { storyId: storyNode?.id ?? '', storySummary };
}

function styleFrameInputSignature(
  project: FilmProject,
  node: VersionNode,
  moodboardIds: string[],
): string {
  const { storyId, storySummary } = linkedStoryForTreatment(project, node.id);
  const currentMoodboardIds = (node.moodboard ?? []).map((img) => img.id);
  return JSON.stringify({
    treatment: node.treatment ?? {},
    storyId,
    storySummary,
    moodboardIds: moodboardIds.filter((id) => currentMoodboardIds.includes(id)),
    missingMoodboard: moodboardIds.some((id) => !currentMoodboardIds.includes(id)),
  });
}

function buildStyleFramePrompt(project: FilmProject, node: VersionNode, momentIndex: number): string {
  const treatmentText = describeTreatment(node.treatment ?? {});
  const { storySummary } = linkedStoryForTreatment(project, node.id);
  const moment = STYLE_FRAME_MOMENTS[momentIndex % STYLE_FRAME_MOMENTS.length];
  return [
    'Lookdev style frame for this film.',
    treatmentText ? `Treatment: ${treatmentText}.` : '',
    storySummary ? `Story: ${storySummary}.` : '',
    moment,
    'cinematic still, no text, no borders, no collage',
  ]
    .filter(Boolean)
    .join(' ');
}

const treatmentLinkBodySchema = z
  .object({
    revision: z.number().int().nonnegative(),
    treatmentId: z.string(),
    storyId: z.string(),
    remove: z.boolean().optional(),
  })
  .strict();

export function assertTreatmentPatchStage(
  existing: VersionNode | undefined,
  nodePatch: { treatment?: unknown; lookShift?: unknown },
): { statusCode: number; error: string } | undefined {
  if (nodePatch.treatment !== undefined && existing?.stage !== 'treatment') {
    return { statusCode: 422, error: 'Treatment fields belong to a Treatment node.' };
  }
  if (nodePatch.lookShift !== undefined && existing?.stage !== 'scene') {
    return { statusCode: 422, error: 'Look shift belongs to a Scene node.' };
  }
  return undefined;
}

export function registerTreatmentRoutes(server: FastifyInstance, deps: TreatmentRouteDeps) {
  server.post('/api/projects/:id/treatment-links', async (req, reply) => {
    const { id } = req.params as { id: string };
    const { revision, treatmentId, storyId, remove } = treatmentLinkBodySchema.parse(req.body);
    const { project } = await deps.resolveProjectRoot(id);
    if (!project) {
      return reply.code(404).send({ success: false, error: 'Project not found.' });
    }
    const source = project.nodes[treatmentId];
    const destination = project.nodes[storyId];
    if (!source || source.stage !== 'treatment' || !destination || destination.stage !== 'story') {
      return reply.code(400).send({ success: false, error: 'Connect a Treatment to a Story.' });
    }
    if (revision !== (project.revision ?? 0)) {
      return reply.code(409).send({ success: false, error: 'Project changed. Review the connection again.' });
    }
    const existing = Object.values(project.edges ?? {}).find(
      (edge) => edge.type === 'treatment' && edge.targetNodeId === storyId,
    );
    if (remove && existing?.sourceNodeId !== treatmentId) {
      return reply.code(409).send({ success: false, error: 'Treatment connection not found for this Story.' });
    }
    const before = captureShotTreatment(project);
    project.edges ??= {};
    if (existing) delete project.edges[existing.id];
    if (!remove) {
      const edgeId = 'edge_' + nanoid(12);
      destination.inputPorts = { ...getDefaultPortsForType('story').inputPorts, ...destination.inputPorts };
      source.outputPorts = { ...getDefaultPortsForType('treatment').outputPorts, ...source.outputPorts };
      project.edges[edgeId] = {
        id: edgeId,
        sourceNodeId: treatmentId,
        sourcePortId: 'out_treatment',
        targetNodeId: storyId,
        targetPortId: 'in_treatment',
        type: 'treatment',
      };
    }
    markTreatmentChanges(project, before);
    await ProjectService.saveProject(project);
    return { success: true, project };
  });

  // ---- Moodboard ----
  server.register(async (scoped) => {
    scoped.addContentTypeParser('multipart/form-data', { parseAs: 'buffer' }, async (req: FastifyRequest, bytes: Buffer) => {
      const form = await new Response(new Uint8Array(bytes), { headers: { 'content-type': req.headers['content-type']! } }).formData();
      const file = form.get('file') ?? form.get('image');
      if (!file || typeof file === 'string') fail('Choose an image.', 400);
      const rawRev = form.get('revision');
      const rawName = form.get('name');
      return {
        base64: Buffer.from(await file.arrayBuffer()).toString('base64'),
        name: typeof rawName === 'string' && rawName.trim() ? rawName.trim() : file.name || undefined,
        revision: typeof rawRev === 'string' && rawRev.trim() !== '' ? Number(rawRev) : undefined,
      };
    });

    scoped.post('/api/projects/:id/treatment/:nodeId/moodboard', { bodyLimit: 17 * 1024 * 1024 }, async (req, reply) => {
      const { id, nodeId } = req.params as { id: string; nodeId: string };
      const body = z
        .object({
          base64: z.string().min(1),
          name: z.string().max(200).optional(),
          revision: z.number().int().nonnegative(),
        })
        .strict()
        .parse(req.body);

      const { project, projectRoot } = await deps.resolveProjectRoot(id);
      if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
      const node = project.nodes[nodeId];
      if (!node) return reply.code(404).send({ success: false, error: 'Treatment node not found.' });
      if (node.stage !== 'treatment') return reply.code(400).send({ success: false, error: 'Moodboard belongs to a Treatment node.' });
      if (body.revision !== (project.revision ?? 0)) {
        return reply.code(409).send({ success: false, error: 'Project revision conflict.' });
      }
      if ((node.moodboard?.length ?? 0) >= MAX_MOODBOARD_IMAGES) {
        return reply.code(400).send({ success: false, error: `At most ${MAX_MOODBOARD_IMAGES} moodboard images are allowed.` });
      }

      const bytes = Buffer.from(body.base64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, ''), 'base64');
      if (bytes.length > MAX_MOODBOARD_BYTES) {
        return reply.code(413).send({ success: false, error: 'Moodboard image exceeds 12 MB.' });
      }

      let persisted: Awaited<ReturnType<typeof persistTreatmentImage>>;
      try {
        persisted = await persistTreatmentImage({
          projectRoot,
          nodeId,
          kind: 'moodboard',
          bytes,
          source: 'imported',
        });
      } catch (err) {
        if (err instanceof ImagePipelineError) {
          return reply.code(err.statusCode).send({ success: false, error: err.message });
        }
        throw err;
      }

      const image: MoodboardImage = {
        id: 'mb_' + nanoid(8),
        path: persisted.relPath,
        ...(body.name ? { name: body.name } : {}),
        addedAt: persisted.createdAt,
      };

      let updated: FilmProject;
      try {
        updated = await ProjectService.mutateProject(projectRoot, (fresh) => {
          if (body.revision !== (fresh.revision ?? 0)) {
            fail('Project revision conflict.', 409);
          }
          const target = fresh.nodes[nodeId];
          if (!target) fail('Treatment node not found.', 404);
          if (target.stage !== 'treatment') fail('Moodboard belongs to a Treatment node.', 400);
          target.moodboard ??= [];
          if (target.moodboard.length >= MAX_MOODBOARD_IMAGES) {
            fail(`At most ${MAX_MOODBOARD_IMAGES} moodboard images are allowed.`, 400);
          }
          target.moodboard.push(image);
        }, { historyLabel: 'Added moodboard image' });
      } catch (err) {
        await deleteTreatmentImageIfUnreferenced(projectRoot, project, persisted.relPath);
        throw err;
      }

      return { success: true, image, project: updated };
    });
  });

  server.delete('/api/projects/:id/treatment/:nodeId/moodboard/:imageId', async (req, reply) => {
    const { id, nodeId, imageId } = req.params as { id: string; nodeId: string; imageId: string };
    const revision = readRequiredRevision(req);
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
    const node = project.nodes[nodeId];
    if (!node) return reply.code(404).send({ success: false, error: 'Treatment node not found.' });
    if (node.stage !== 'treatment') return reply.code(400).send({ success: false, error: 'Moodboard belongs to a Treatment node.' });
    if (revision !== (project.revision ?? 0)) {
      return reply.code(409).send({ success: false, error: 'Project revision conflict.' });
    }
    if (!(node.moodboard ?? []).some((img) => img.id === imageId)) {
      return reply.code(404).send({ success: false, error: 'Moodboard image not found.' });
    }

    let removedPath: string | undefined;
    const updated = await ProjectService.mutateProject(projectRoot, (fresh) => {
      if (revision !== (fresh.revision ?? 0)) fail('Project revision conflict.', 409);
      const target = fresh.nodes[nodeId];
      if (!target) fail('Treatment node not found.', 404);
      if (target.stage !== 'treatment') fail('Moodboard belongs to a Treatment node.', 400);
      const existingImg = (target.moodboard ?? []).find((img) => img.id === imageId);
      if (!existingImg) fail('Moodboard image not found.', 404);
      removedPath = existingImg.path;
      target.moodboard = (target.moodboard ?? []).filter((img) => img.id !== imageId);
    }, { historyLabel: 'Removed moodboard image' });

    if (removedPath) {
      await deleteTreatmentImageIfUnreferenced(projectRoot, updated, removedPath);
    }

    return { success: true, project: updated };
  });

  // ---- Style frames ----
  server.post('/api/projects/:id/treatment/:nodeId/style-frames', async (req, reply) => {
    const { id, nodeId } = req.params as { id: string; nodeId: string };
    const input = z
      .object({
        count: z.number().int().min(1).max(6).default(4),
        providerId: z.string().trim().min(1).default('antigravity-cli'),
        modelId: z.string().trim().min(1).max(200).optional(),
        workflowId: z.string().trim().min(1).max(200).optional(),
        aspectRatio: z.string().trim().min(1).max(40).optional(),
        requestId: z.string().trim().min(1).max(120).optional(),
        revision: z.number().int().nonnegative(),
      })
      .strict()
      .parse(req.body ?? {});

    const key = JSON.stringify(['style-frames', id, nodeId, input.requestId ?? input]);
    const existing = findStoryboardJob(key);
    if (existing) return { success: true, job: existing, reused: true };

    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
    const node = project.nodes[nodeId];
    if (!node) return reply.code(404).send({ success: false, error: 'Treatment node not found.' });
    if (node.stage !== 'treatment') return reply.code(400).send({ success: false, error: 'Style frames belong to a Treatment node.' });
    if (input.revision !== (project.revision ?? 0)) {
      return reply.code(409).send({ success: false, error: 'Project revision conflict.' });
    }
    if (!deps.imageRegistry) {
      return reply.code(503).send({ success: false, error: 'Image providers are not configured.' });
    }
    if (input.providerId === 'comfyui' && !input.workflowId) {
      return reply.code(400).send({ success: false, error: 'Select a ComfyUI image workflow.' });
    }

    const provider = await resolveProvider({ imageRegistry: deps.imageRegistry }, input.providerId);
    const modelId = resolveModelForProvider(provider, input.modelId, 'explicit');

    const concurrent = findStoryboardJob(key);
    if (concurrent) return { success: true, job: concurrent, reused: true };

    const now = new Date().toISOString();
    const job: StyleFramesJob = {
      id: 'sbj_' + nanoid(8),
      projectId: id,
      nodeId,
      kind: 'style-frames',
      status: 'queued',
      createdAt: now,
      updatedAt: now,
      traceId: currentTraceId(),
      requestId: input.requestId,
      options: {
        providerId: input.providerId,
        modelId: input.modelId,
        workflowId: input.workflowId,
        style: 'cinematic_frame',
        aspectRatio: input.aspectRatio,
      },
      counts: { completed: 0, failed: 0, skipped: 0, stale: 0 },
    };

    const candidateMoodboard = [...(node.moodboard ?? [])].reverse().slice(0, 3);
    const candidateRefs = candidateMoodboard.map((img) => img.path);
    const referenceImagePaths = capReferenceImages(candidateRefs, provider.capabilities);
    const usedMoodboardIds = candidateMoodboard
      .filter((img) => referenceImagePaths.includes(img.path))
      .map((img) => img.id);
    const startSignature = styleFrameInputSignature(project, node, usedMoodboardIds);
    const aspectRatio = input.aspectRatio || project.aspectRatio || '16:9';

    registerKeyframeJob(job, key, async (signal) => {
      await withSpan('treatment.styleFrames', 'stage', { [ATTR.nodeId]: nodeId, [ATTR.provider]: provider.id }, async () => {
        if (referenceImagePaths.length < candidateRefs.length) {
          recordEvent('references.capped', {
            kept: referenceImagePaths,
            dropped: candidateRefs.filter((p) => !referenceImagePaths.includes(p)),
            reason: `${provider.id} accepts ${referenceImagePaths.length}`,
          });
        }

        for (let i = 0; i < input.count; i++) {
          if (signal.aborted) return;
          const prompt = buildStyleFramePrompt(project, node, i);
          let persistedPath: string | undefined;
          try {
            const result = await provider.generate(
              {
                projectRoot,
                assetId: `treatment_${nodeId}`,
                prompt,
                negativePrompt: 'text, watermark, subtitle, border, frame, split panel, collage',
                modelId,
                workflowId: input.workflowId,
                aspectRatio,
                count: 1,
                referenceImagePaths,
              },
              signal,
            );
            if (signal.aborted) return;
            const image = result.images[0];
            if (!image) throw new ImagePipelineError('EMPTY_OUTPUT', 'Provider returned no image.', 502);

            const persisted = await persistTreatmentImage({
              projectRoot,
              nodeId,
              kind: 'style-frame',
              bytes: image.bytes,
              source: 'generated',
              providerId: provider.id,
              modelId,
              jobId: job.id,
              seed: image.seed,
            });
            persistedPath = persisted.relPath;

            if (signal.aborted) {
              await deleteTreatmentImageIfUnreferenced(projectRoot, project, persistedPath);
              return;
            }

            const frame: StyleFrame = {
              id: 'sf_' + nanoid(8),
              path: persisted.relPath,
              prompt,
              ...(modelId ? { modelId } : {}),
              createdAt: persisted.createdAt,
              approved: false,
            };

            let stopError: string | undefined;
            const evictedPaths: string[] = [];
            const mutated = await ProjectService.mutateProject(projectRoot, (fresh) => {
              const target = fresh.nodes[nodeId];
              if (!target || target.stage !== 'treatment') {
                stopError = 'Treatment node was deleted during generation.';
                return false;
              }
              if (styleFrameInputSignature(fresh, target, usedMoodboardIds) !== startSignature) {
                stopError = 'Treatment changed during generation; generate again.';
                return false;
              }
              const list = [...(target.styleFrames ?? []), frame];
              while (list.length > MAX_STYLE_FRAMES) {
                const dropIndex = list.findIndex((item) => !item.approved);
                const [evicted] = list.splice(dropIndex >= 0 ? dropIndex : 0, 1);
                if (evicted) evictedPaths.push(evicted.path);
              }
              target.styleFrames = list;
            }, { historyLabel: 'Generated style frame' });

            if (stopError) {
              await deleteTreatmentImageIfUnreferenced(projectRoot, mutated, persistedPath);
              job.counts.failed += 1;
              job.error = stopError;
              job.updatedAt = new Date().toISOString();
              emitJobChange(id);
              throw new Error(stopError);
            }

            for (const evictedPath of evictedPaths) {
              await deleteTreatmentImageIfUnreferenced(projectRoot, mutated, evictedPath);
            }

            job.counts.completed += 1;
            job.updatedAt = new Date().toISOString();
            emitJobChange(id);
          } catch (err) {
            if (persistedPath) {
              await deleteTreatmentImageIfUnreferenced(projectRoot, project, persistedPath);
            }
            if (signal.aborted) return;
            job.counts.failed += 1;
            job.error = err instanceof Error ? err.message : String(err);
            job.updatedAt = new Date().toISOString();
            emitJobChange(id);
            if (
              job.error === 'Treatment node was deleted during generation.' ||
              job.error === 'Treatment changed during generation; generate again.'
            ) {
              throw err;
            }
          }
        }
      });
    });

    return { success: true, job, reused: false };
  });

  server.patch('/api/projects/:id/treatment/:nodeId/style-frames/:frameId', async (req, reply) => {
    const { id, nodeId, frameId } = req.params as { id: string; nodeId: string; frameId: string };
    const body = z
      .object({
        approved: z.boolean(),
        revision: z.number().int().nonnegative(),
      })
      .strict()
      .parse(req.body);

    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
    const node = project.nodes[nodeId];
    if (!node) return reply.code(404).send({ success: false, error: 'Treatment node not found.' });
    if (node.stage !== 'treatment') return reply.code(400).send({ success: false, error: 'Style frames belong to a Treatment node.' });
    if (body.revision !== (project.revision ?? 0)) {
      return reply.code(409).send({ success: false, error: 'Project revision conflict.' });
    }
    const existingFrame = (node.styleFrames ?? []).find((f) => f.id === frameId);
    if (!existingFrame) return reply.code(404).send({ success: false, error: 'Style frame not found.' });

    let updatedFrame: StyleFrame | undefined;
    const updated = await ProjectService.mutateProject(projectRoot, (fresh) => {
      if (body.revision !== (fresh.revision ?? 0)) fail('Project revision conflict.', 409);
      const target = fresh.nodes[nodeId];
      if (!target) fail('Treatment node not found.', 404);
      if (target.stage !== 'treatment') fail('Style frames belong to a Treatment node.', 400);
      const list = target.styleFrames ?? [];
      const frame = list.find((f) => f.id === frameId);
      if (!frame) fail('Style frame not found.', 404);
      if (body.approved && !frame.approved) {
        const approvedCount = list.filter((f) => f.approved).length;
        if (approvedCount >= MAX_APPROVED_STYLE_FRAMES) {
          fail(`At most ${MAX_APPROVED_STYLE_FRAMES} style frames can be approved at once. Unapprove one first.`, 400);
        }
      }
      const before = captureShotTreatment(fresh);
      frame.approved = body.approved;
      if (body.approved) {
        frame.approvedAt = new Date().toISOString();
      } else {
        delete frame.approvedAt;
      }
      updatedFrame = frame;
      markTreatmentChanges(fresh, before);
    }, { historyLabel: body.approved ? 'Approved style frame' : 'Unapproved style frame' });

    return { success: true, frame: updatedFrame, project: updated };
  });

  server.delete('/api/projects/:id/treatment/:nodeId/style-frames/:frameId', async (req, reply) => {
    const { id, nodeId, frameId } = req.params as { id: string; nodeId: string; frameId: string };
    const revision = readRequiredRevision(req);
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
    const node = project.nodes[nodeId];
    if (!node) return reply.code(404).send({ success: false, error: 'Treatment node not found.' });
    if (node.stage !== 'treatment') return reply.code(400).send({ success: false, error: 'Style frames belong to a Treatment node.' });
    if (revision !== (project.revision ?? 0)) {
      return reply.code(409).send({ success: false, error: 'Project revision conflict.' });
    }
    if (!(node.styleFrames ?? []).some((f) => f.id === frameId)) {
      return reply.code(404).send({ success: false, error: 'Style frame not found.' });
    }

    let removedPath: string | undefined;
    const updated = await ProjectService.mutateProject(projectRoot, (fresh) => {
      if (revision !== (fresh.revision ?? 0)) fail('Project revision conflict.', 409);
      const target = fresh.nodes[nodeId];
      if (!target) fail('Treatment node not found.', 404);
      if (target.stage !== 'treatment') fail('Style frames belong to a Treatment node.', 400);
      const list = target.styleFrames ?? [];
      const existingFrame = list.find((f) => f.id === frameId);
      if (!existingFrame) fail('Style frame not found.', 404);
      removedPath = existingFrame.path;
      const before = captureShotTreatment(fresh);
      target.styleFrames = list.filter((f) => f.id !== frameId);
      markTreatmentChanges(fresh, before);
    }, { historyLabel: 'Deleted style frame' });

    if (removedPath) {
      await deleteTreatmentImageIfUnreferenced(projectRoot, updated, removedPath);
    }

    return { success: true, project: updated };
  });
}

export { treatmentFieldsSchema };
