import { storyText } from '../domain/story.js';
import { describeTreatment } from '../domain/treatmentPrompt.js';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import {
  MAX_GUIDE_IMAGES,
  MAX_TREATMENT_IMAGES,
  treatmentFieldsSchema,
  type TreatmentImage,
} from '../domain/treatment.js';
import { currentTraceId, recordEvent, withSpan, ATTR } from '../observability/trace.js';
import { captureShotTreatment, markTreatmentChanges } from '../services/directorSequence.js';
import { resolveProvider } from '../services/frameGeneration.js';
import { getDefaultPortsForType } from '../services/graphEngine.js';
import { ImagePipelineError, deleteTreatmentImageIfUnreferenced, persistTreatmentImage } from '../services/imageMediaPipeline.js';
import { resolveModelForProvider, type ImageProviderRegistry } from '../services/imageProviders.js';
import { emitJobChange } from '../services/jobEvents.js';
import { fetchRemoteImage } from '../services/remoteImage.js';
import { ProjectService, type FilmProject, type VersionNode } from '../services/projectService.js';
import { capReferenceImages } from '../services/storyboardFramePrompt.js';
import { findStoryboardJob, registerKeyframeJob, type StyleFramesJob } from './storyboardRoutes.js';

export interface TreatmentRouteDeps {
  resolveProjectRoot: (id: string) => Promise<{ projectRoot: string; project?: FilmProject }>;
  imageRegistry?: ImageProviderRegistry;
  fetchImage?: typeof fetchRemoteImage;
}

const MAX_TREATMENT_IMAGE_BYTES = 12 * 1024 * 1024;

const STYLE_FRAME_MOMENTS = [
  'Moment 1: establishing wide environment frame showing architecture and scale',
  'Moment 2: intimate character portrait close-up showing expression and fine detail',
  'Moment 3: interior medium shot showing staging and production design',
  'Moment 4: dynamic wide-medium action frame with foreground depth and atmospheric motion',
  'Moment 5: tactile prop and surface detail study highlighting material and texture',
  'Moment 6: low-angle view of the subject against the skyline',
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
    storyText(storyNode?.artifacts) ||
    storyNode?.artifacts?.logLine ||
    storyNode?.prompt ||
    ''
  ).trim().slice(0, 600);
  const feel = storyNode?.artifacts?.feel?.trim() || undefined;
  return { storyId: storyNode?.id ?? '', storySummary, feel };
}

function imageInputSignature(
  project: FilmProject,
  node: VersionNode,
  referenceIds: string[],
): string {
  const { storyId, storySummary, feel } = linkedStoryForTreatment(project, node.id);
  const currentImageIds = (node.images ?? []).map((img) => img.id);
  return JSON.stringify({
    treatment: node.treatment ?? {},
    feel: feel ?? '',
    storyId,
    storySummary,
    guides: node.images?.filter((image) => image.guideAt).map(({ id, guideAt }) => [id, guideAt]) ?? [],
    referenceIds: referenceIds.filter((id) => currentImageIds.includes(id)),
    missingReference: referenceIds.some((id) => !currentImageIds.includes(id)),
  });
}

export function buildTreatmentImagePrompt(project: FilmProject, node: VersionNode, momentIndex: number): string {
  const { storySummary, feel } = linkedStoryForTreatment(project, node.id);
  const treatmentText = describeTreatment({ ...(feel ? { feel } : {}), ...node.treatment });
  const moment = STYLE_FRAME_MOMENTS[momentIndex % STYLE_FRAME_MOMENTS.length];
  return [
    'Lookdev still for this film.',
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

  // ---- Images ----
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

    scoped.post('/api/projects/:id/treatment/:nodeId/images', { bodyLimit: 17 * 1024 * 1024 }, async (req, reply) => {
      const { id, nodeId } = req.params as { id: string; nodeId: string };
      const body = z
        .object({
          base64: z.string().min(1).optional(),
          url: z.string().trim().min(1).max(4000).optional(),
          name: z.string().max(200).optional(),
          revision: z.number().int().nonnegative(),
        })
        .strict()
        .refine((value) => Boolean(value.base64) !== Boolean(value.url), 'Send an image or a link to one.')
        .parse(req.body);

      const { project, projectRoot } = await deps.resolveProjectRoot(id);
      if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
      const node = project.nodes[nodeId];
      if (!node) return reply.code(404).send({ success: false, error: 'Treatment node not found.' });
      if (node.stage !== 'treatment') return reply.code(400).send({ success: false, error: 'Image belongs to a Treatment node.' });
      if (body.revision !== (project.revision ?? 0)) {
        return reply.code(409).send({ success: false, error: 'Project revision conflict.' });
      }
      if ((node.images?.length ?? 0) >= MAX_TREATMENT_IMAGES) {
        return reply.code(400).send({ success: false, error: `At most ${MAX_TREATMENT_IMAGES} treatment images are allowed.` });
      }

      const remote = body.url
        ? await (deps.fetchImage ?? fetchRemoteImage)(body.url, MAX_TREATMENT_IMAGE_BYTES)
        : undefined;
      const bytes = remote?.bytes
        ?? Buffer.from(body.base64!.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, ''), 'base64');
      const name = body.name ?? remote?.name;
      if (bytes.length > MAX_TREATMENT_IMAGE_BYTES) {
        return reply.code(413).send({ success: false, error: 'Treatment image exceeds 12 MB.' });
      }

      let persisted: Awaited<ReturnType<typeof persistTreatmentImage>>;
      try {
        persisted = await persistTreatmentImage({
          projectRoot,
          nodeId,
          kind: 'treatment-image',
          bytes,
          source: 'imported',
        });
      } catch (err) {
        if (err instanceof ImagePipelineError) {
          return reply.code(err.statusCode).send({ success: false, error: err.message });
        }
        throw err;
      }

      const image: TreatmentImage = {
        id: 'img_' + nanoid(8),
        path: persisted.relPath,
        ...(name ? { name } : {}),
        source: 'uploaded',
        createdAt: persisted.createdAt,
      };

      let updated: FilmProject;
      try {
        updated = await ProjectService.mutateProject(projectRoot, (fresh) => {
          if (body.revision !== (fresh.revision ?? 0)) {
            fail('Project revision conflict.', 409);
          }
          const target = fresh.nodes[nodeId];
          if (!target) fail('Treatment node not found.', 404);
          if (target.stage !== 'treatment') fail('Image belongs to a Treatment node.', 400);
          target.images ??= [];
          if (target.images.length >= MAX_TREATMENT_IMAGES) {
            fail(`At most ${MAX_TREATMENT_IMAGES} treatment images are allowed.`, 400);
          }
          target.images.push(image);
        }, { historyLabel: 'Added treatment image' });
      } catch (err) {
        await deleteTreatmentImageIfUnreferenced(projectRoot, project, persisted.relPath);
        throw err;
      }

      return { success: true, image, project: updated };
    });
  });

  server.post('/api/projects/:id/treatment/:nodeId/images/generate', async (req, reply) => {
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

    const key = JSON.stringify(['treatment-images', id, nodeId, input.requestId ?? input]);
    const existing = findStoryboardJob(key);
    if (existing) return { success: true, job: existing, reused: true };

    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
    const node = project.nodes[nodeId];
    if (!node) return reply.code(404).send({ success: false, error: 'Treatment node not found.' });
    if (node.stage !== 'treatment') return reply.code(400).send({ success: false, error: 'Images belong to a Treatment node.' });
    if (input.revision !== (project.revision ?? 0)) {
      return reply.code(409).send({ success: false, error: 'Project revision conflict.' });
    }
    const limitError = `At most ${MAX_TREATMENT_IMAGES} treatment images are allowed.`;
    if ((node.images?.length ?? 0) + input.count > MAX_TREATMENT_IMAGES) {
      return reply.code(400).send({ success: false, error: limitError });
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
      kind: 'treatment-images',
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

    const images = node.images ?? [];
    const candidates = [
      ...images.filter((image) => image.guideAt).sort((a, b) => a.guideAt!.localeCompare(b.guideAt!)),
      ...images.filter((image) => !image.guideAt && image.source === 'uploaded').reverse(),
    ].slice(0, 3);
    const candidateRefs = candidates.map((img) => img.path);
    const referenceImagePaths = capReferenceImages(candidateRefs, provider.capabilities);
    const usedReferenceIds = candidates
      .filter((img) => referenceImagePaths.includes(img.path))
      .map((img) => img.id);
    const startSignature = imageInputSignature(project, node, usedReferenceIds);
    const aspectRatio = input.aspectRatio || project.aspectRatio || '16:9';

    registerKeyframeJob(job, key, async (signal) => {
      await withSpan('treatment.images', 'stage', { [ATTR.nodeId]: nodeId, [ATTR.provider]: provider.id }, async () => {
        if (referenceImagePaths.length < candidateRefs.length) {
          recordEvent('references.capped', {
            kept: referenceImagePaths,
            dropped: candidateRefs.filter((p) => !referenceImagePaths.includes(p)),
            reason: `${provider.id} accepts ${referenceImagePaths.length}`,
          });
        }

        for (let i = 0; i < input.count; i++) {
          if (signal.aborted) return;
          const prompt = buildTreatmentImagePrompt(project, node, i);
          let persistedPath: string | undefined;
          try {
            const result = await provider.generate(
              {
                projectRoot,
                assetId: `treatment_${nodeId}`,
                prompt,
                negativePrompt: ['text, watermark, subtitle, border, frame, split panel, collage', ...(node.treatment?.avoid ?? [])].join(', '),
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
              kind: 'treatment-image',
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

            const frame: TreatmentImage = {
              id: 'img_' + nanoid(8),
              path: persisted.relPath,
              prompt,
              ...(modelId ? { modelId } : {}),
              createdAt: persisted.createdAt,
              source: 'generated',
            };

            let stopError: string | undefined;
            const mutated = await ProjectService.mutateProject(projectRoot, (fresh) => {
              const target = fresh.nodes[nodeId];
              if (!target || target.stage !== 'treatment') {
                stopError = 'Treatment node was deleted during generation.';
                return false;
              }
              if (imageInputSignature(fresh, target, usedReferenceIds) !== startSignature) {
                stopError = 'Treatment changed during generation; generate again.';
                return false;
              }
              target.images ??= [];
              if (target.images.length >= MAX_TREATMENT_IMAGES) {
                stopError = limitError;
                return false;
              }
              target.images.push(frame);
            }, { historyLabel: 'Generated treatment image' });

            if (stopError) {
              await deleteTreatmentImageIfUnreferenced(projectRoot, mutated, persistedPath);
              persistedPath = undefined;
              throw new Error(stopError);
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
              job.error === limitError ||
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

  server.patch('/api/projects/:id/treatment/:nodeId/images/:imageId', async (req, reply) => {
    const { id, nodeId, imageId } = req.params as { id: string; nodeId: string; imageId: string };
    const body = z
      .object({
        guide: z.boolean(),
        replaceId: z.string().min(1).optional(),
        revision: z.number().int().nonnegative(),
      })
      .strict()
      .parse(req.body);

    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
    const node = project.nodes[nodeId];
    if (!node) return reply.code(404).send({ success: false, error: 'Treatment node not found.' });
    if (node.stage !== 'treatment') return reply.code(400).send({ success: false, error: 'Images belong to a Treatment node.' });
    if (body.revision !== (project.revision ?? 0)) {
      return reply.code(409).send({ success: false, error: 'Project revision conflict.' });
    }
    const existingImage = (node.images ?? []).find((f) => f.id === imageId);
    if (!existingImage) return reply.code(404).send({ success: false, error: 'Treatment image not found.' });

    try {
      const updated = await ProjectService.mutateProject(projectRoot, (fresh) => {
        if (body.revision !== (fresh.revision ?? 0)) fail('Project revision conflict.', 409);
        const target = fresh.nodes[nodeId];
        if (!target) fail('Treatment node not found.', 404);
        if (target.stage !== 'treatment') fail('Images belong to a Treatment node.', 400);
        const images = target.images ?? [];
        const image = images.find((item) => item.id === imageId);
        if (!image) fail('Treatment image not found.', 404);
        const before = captureShotTreatment(fresh);
        if (body.guide && !image.guideAt) {
          const replaced = images.find((item) => item.id === body.replaceId);
          if (replaced) delete replaced.guideAt;
          const guides = images.filter((item) => item.guideAt);
          if (guides.length >= MAX_GUIDE_IMAGES) {
            throw Object.assign(new Error('Two images already guide the shots. Choose one to replace.'),
              { statusCode: 409, code: 'GUIDE_LIMIT', guideIds: guides.map((item) => item.id) });
          }
          image.guideAt = new Date().toISOString();
        } else if (!body.guide) {
          delete image.guideAt;
        }
        markTreatmentChanges(fresh, before);
      }, { historyLabel: body.guide ? 'Set guide image' : 'Removed guide image' });
      return { success: true, project: updated };
    } catch (err) {
      if (err instanceof Error && 'code' in err && err.code === 'GUIDE_LIMIT' && 'guideIds' in err) {
        return reply.code(409).send({ success: false, error: err.message, code: err.code, guideIds: err.guideIds });
      }
      throw err;
    }
  });

  server.delete('/api/projects/:id/treatment/:nodeId/images/:imageId', async (req, reply) => {
    const { id, nodeId, imageId } = req.params as { id: string; nodeId: string; imageId: string };
    const revision = readRequiredRevision(req);
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
    const node = project.nodes[nodeId];
    if (!node) return reply.code(404).send({ success: false, error: 'Treatment node not found.' });
    if (node.stage !== 'treatment') return reply.code(400).send({ success: false, error: 'Images belong to a Treatment node.' });
    if (revision !== (project.revision ?? 0)) {
      return reply.code(409).send({ success: false, error: 'Project revision conflict.' });
    }
    if (!(node.images ?? []).some((f) => f.id === imageId)) {
      return reply.code(404).send({ success: false, error: 'Treatment image not found.' });
    }

    let removedPath: string | undefined;
    const updated = await ProjectService.mutateProject(projectRoot, (fresh) => {
      if (revision !== (fresh.revision ?? 0)) fail('Project revision conflict.', 409);
      const target = fresh.nodes[nodeId];
      if (!target) fail('Treatment node not found.', 404);
      if (target.stage !== 'treatment') fail('Images belong to a Treatment node.', 400);
      const list = target.images ?? [];
      const existingImage = list.find((f) => f.id === imageId);
      if (!existingImage) fail('Treatment image not found.', 404);
      removedPath = existingImage.path;
      const before = captureShotTreatment(fresh);
      target.images = list.filter((f) => f.id !== imageId);
      markTreatmentChanges(fresh, before);
    }, { historyLabel: 'Deleted treatment image' });

    if (removedPath) {
      await deleteTreatmentImageIfUnreferenced(projectRoot, updated, removedPath);
    }

    return { success: true, project: updated };
  });
}

export { treatmentFieldsSchema };
