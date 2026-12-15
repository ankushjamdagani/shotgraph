import { frameFreshness } from '../services/frameFreshness.js';
import type { FastifyInstance } from 'fastify';
import { currentTraceId } from '../observability/trace.js';
import { generateFrameWithFallback, resolveProvider } from '../services/frameGeneration.js';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import {
  inCut,
  STORYBOARD_FRAME_STYLES,
  type StoryboardPanel,
} from '../domain/storyboard.js';
import { recordFailedAttemptSafely } from '../services/generationLedger.js';
import { emitJobChange } from '../services/jobEvents.js';
import {
  resolveModelForProvider,
  type ImageProviderRegistry,
} from '../services/imageProviders.js';
import type { FilmProject, VersionNode } from '../services/projectService.js';
import {
  resolveStoryboardContext,
  resolveStoryboardSubjectAssets,
} from '../services/storyboardContext.js';
import { renderSchematicSvg, shotSpecFromPanel } from '../domain/shotSpec.js';
import {
  persistStoryboardFrame,
  updateStoryboardPanelFrame,
} from '../services/storyboardFrames.js';

export interface StoryboardRouteDeps {
  imageRegistry: ImageProviderRegistry;
  resolveProjectRoot: (projectId?: string) => Promise<{ projectRoot: string; project?: FilmProject }>;
}

const panelSnapshotSchema = z
  .object({
    label: z.string().trim().max(160).nullish(),
    beat: z.string().max(2000).optional(),
    viewpoint: z.enum(['standard', 'pov', 'ots']).nullish(),
    viewpointSubject: z.string().trim().max(160).nullish(),
    shotSize: z.string().trim().max(40).nullish(),
    lens: z.string().trim().max(60).nullish(),
    movement: z.string().trim().max(80).nullish(),
    dialogueCue: z.string().max(1000).nullish(),
    lookTarget: z.string().trim().max(160).nullish(),
    travel: z.string().trim().max(80).nullish(),
    look: z.string().trim().max(80).nullish(),
    notes: z.string().max(2000).optional(),
    duration: z.number().positive().max(300).optional(),
    reference: z.string().max(2000).nullish(),
    referenceAssetId: z.string().trim().max(120).nullish(),
    referenceVariantId: z.string().trim().max(120).nullish(),
    subjectAssetIds: z.array(z.string().min(1)).max(50).nullish(),
  })
  .strict();

export const frameOptionsSchema = z
  .object({
    providerId: z.string().trim().min(1).default('antigravity-cli'),
    modelId: z.string().trim().min(1).max(200).optional(),
    workflowId: z.string().trim().min(1).max(200).optional(),
    style: z.enum(STORYBOARD_FRAME_STYLES).default('storyboard_sketch'),
    aspectRatio: z.string().trim().min(1).max(40).optional(),
  })
  .strict();

const generateFrameBodySchema = frameOptionsSchema
  .extend({
    panelSnapshot: panelSnapshotSchema.optional(),
    requestId: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

const batchBodySchema = frameOptionsSchema
  .extend({
    panelIds: z.array(z.string().trim().min(1)).max(64).optional(),
    onlyMissing: z.boolean().default(true),
    requestId: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

const importFrameBodySchema = z
  .object({
    /** Data URL or raw base64. Capped to avoid unbounded request bodies. */
    base64: z.string().min(1).max(20_000_000),
  })
  .strict();

interface StoryboardFrameOptions extends z.infer<typeof frameOptionsSchema> {
  panelSnapshot?: z.infer<typeof panelSnapshotSchema>;
}

interface StoryboardJobBase {
  id: string;
  projectId: string;
  nodeId: string;
  requestId?: string;
  traceId?: string;
  status: 'queued' | 'running' | 'complete' | 'failed' | 'cancelled';
  createdAt: string;
  updatedAt: string;
  error?: string;
  options: StoryboardFrameOptions;
}

interface StoryboardPanelJob extends StoryboardJobBase {
  kind: 'panel';
  panelId: string;
  frameId?: string;
}

interface StoryboardBatchJob extends StoryboardJobBase {
  kind: 'batch';
  panelIds: string[];
  completedPanelIds: string[];
  failed: Array<{ panelId: string; error: string }>;
}

export interface KeyframeJob extends StoryboardJobBase {
  kind: 'keyframe' | 'keyframe-batch';
  counts: { completed: number; failed: number; skipped: number; stale: number };
  frameId?: string;
  stale?: boolean;
  which?: 'start' | 'end' | 'both';
}
type StoryboardJob = StoryboardPanelJob | StoryboardBatchJob | KeyframeJob;

export function registerKeyframeJob(job: KeyframeJob, key: string, run: (signal: AbortSignal) => Promise<void>) {
  const controller = new AbortController();
  activeStoryboardJobs.set(job.id, job);
  jobControllers.set(job.id, controller);
  requestIdToJobId.set(key, job.id);
  job.status = 'running';
  emitJobChange(job.projectId);
  void run(controller.signal).then(() => {
    if (!controller.signal.aborted) job.status = job.counts.failed && !job.counts.completed && !job.counts.stale ? 'failed' : 'complete';
  }).catch(error => {
    if (!controller.signal.aborted) { job.status = 'failed'; job.error = error.message; }
  }).finally(() => {
    job.updatedAt = nowIso();
    jobControllers.delete(job.id);
    if (!job.requestId) requestIdToJobId.delete(key);
    emitJobChange(job.projectId);
  });
}


const activeStoryboardJobs = new Map<string, StoryboardJob>();
const requestIdToJobId = new Map<string, string>();
const jobControllers = new Map<string, AbortController>();

export function listStoryboardJobs(projectId: string): StoryboardJob[] {
  const result: StoryboardJob[] = [];
  for (const job of activeStoryboardJobs.values()) {
    if (job.projectId === projectId) result.push(job);
  }
  return result;
}

export function cancelStoryboardJob(projectId: string, jobId: string): StoryboardJob | undefined {
  const job = activeStoryboardJobs.get(jobId);
  if (!job || job.projectId !== projectId) return undefined;
  if (job.status !== 'queued' && job.status !== 'running') return job;
  jobControllers.get(jobId)?.abort();
  job.status = 'cancelled';
  job.updatedAt = nowIso();
  emitJobChange(projectId);
  return job;
}

function nowIso(): string {
  return new Date().toISOString();
}

function jobKey(projectId: string, nodeId: string, scope: string, requestId?: string): string {
  return `${projectId}:${nodeId}:${scope}:${requestId ?? ''}`;
}

export function findStoryboardJob(key: string): StoryboardJob | undefined {
  const jobId = requestIdToJobId.get(key);
  return jobId ? activeStoryboardJobs.get(jobId) : undefined;
}

function requireNode(project: FilmProject, nodeId: string): VersionNode {
  const node = project.nodes[nodeId];
  if (!node) {
    throw Object.assign(new Error('Storyboard node not found'), { statusCode: 404 });
  }
  if (node.stage !== 'storyboard') {
    throw Object.assign(new Error('Node is not a Storyboard node'), { statusCode: 400 });
  }
  return node;
}

function requirePanel(node: VersionNode, panelId: string): StoryboardPanel {
  const panel = (node.storyboardPanels ?? []).find((candidate) => candidate.id === panelId);
  if (!panel) {
    throw Object.assign(new Error('Storyboard panel not found'), { statusCode: 404 });
  }
  return panel;
}

function effectivePanel(panel: StoryboardPanel, snapshot?: StoryboardFrameOptions['panelSnapshot']): StoryboardPanel {
  if (!snapshot) return panel;
  const merged: StoryboardPanel = { ...panel };
  for (const [key, value] of Object.entries(snapshot)) {
    if (value !== undefined) {
      (merged as unknown as Record<string, unknown>)[key] = value ?? undefined;
    }
  }
  return merged;
}

async function runPanelJob(
  job: StoryboardPanelJob,
  deps: StoryboardRouteDeps,
): Promise<void> {
  const signal = jobControllers.get(job.id)?.signal;
  if (signal?.aborted) {
    job.status = 'cancelled';
    job.updatedAt = nowIso();
    emitJobChange(job.projectId);
    jobControllers.delete(job.id);
    return;
  }
  job.status = 'running';
  job.updatedAt = nowIso();
  emitJobChange(job.projectId);
  try {
    const provider = await resolveProvider(deps, job.options.providerId);
    const { project, projectRoot } = await deps.resolveProjectRoot(job.projectId);
    if (!project) throw new Error('Project not found');
    const node = requireNode(project, job.nodeId);
    const savedPanel = requirePanel(node, job.panelId);
    const panel = effectivePanel(savedPanel, job.options.panelSnapshot);

    const frame = await generateFrameWithFallback(deps, {
      projectRoot,
      project,
      node,
      panel,
      frameOptions: job.options,
      provider,
    });
    if (signal?.aborted) {
      job.status = 'cancelled';
      return;
    }
    await updateStoryboardPanelFrame(projectRoot, node.id, panel.id, { frame });
    job.frameId = frame.id;
    job.status = 'complete';
  } catch (error) {
    if (signal?.aborted) {
      job.status = 'cancelled';
      return;
    }
    job.status = 'failed';
    job.error = (error as Error).message || 'Frame generation failed.';
    try {
      const { projectRoot } = await deps.resolveProjectRoot(job.projectId);
      await updateStoryboardPanelFrame(projectRoot, job.nodeId, job.panelId, {
        error: job.error,
      });
      await recordFailedAttemptSafely(projectRoot, {
        attemptId: job.id,
        kind: 'frame',
        nodeId: job.nodeId,
        ref: { panelId: job.panelId },
        traceId: job.traceId,
        provider: job.options.providerId,
        error: job.error,
        target: job.panelId,
      });
    } catch {
      // The job error is already reported; a failed error annotation must not mask it.
    }
  } finally {
    job.updatedAt = nowIso();
    jobControllers.delete(job.id);
    emitJobChange(job.projectId);
  }
}

async function runBatchJob(
  job: StoryboardBatchJob,
  deps: StoryboardRouteDeps,
): Promise<void> {
  const signal = jobControllers.get(job.id)?.signal;
  if (signal?.aborted) {
    job.status = 'cancelled';
    job.updatedAt = nowIso();
    emitJobChange(job.projectId);
    jobControllers.delete(job.id);
    return;
  }
  job.status = 'running';
  job.updatedAt = nowIso();
  emitJobChange(job.projectId);
  try {
    const provider = await resolveProvider(deps, job.options.providerId);
    const queue = [...job.panelIds];

    const worker = async () => {
      for (;;) {
        if (signal?.aborted) return;
        const panelId = queue.shift();
        if (!panelId) return;
        try {
          const { project, projectRoot } = await deps.resolveProjectRoot(job.projectId);
          if (!project) throw new Error('Project not found');
          const node = requireNode(project, job.nodeId);
          const panel = requirePanel(node, panelId);
          const frame = await generateFrameWithFallback(deps, {
            projectRoot,
            project,
            node,
            panel,
            frameOptions: job.options,
            provider,
          });
          if (signal?.aborted) return;
          await updateStoryboardPanelFrame(projectRoot, node.id, panel.id, { frame });
          job.completedPanelIds.push(panelId);
        } catch (error) {
          if (signal?.aborted) return;
          const message = (error as Error).message || 'Frame generation failed.';
          job.failed.push({
            panelId,
            error: message,
          });
          void deps.resolveProjectRoot(job.projectId).then(({ projectRoot }) =>
            recordFailedAttemptSafely(projectRoot, {
              attemptId: `${job.id}:${panelId}`,
              kind: 'frame',
              nodeId: job.nodeId,
              ref: { panelId },
              traceId: job.traceId,
              provider: job.options.providerId,
              error: message,
              target: panelId,
            }),
          ).catch(() => {});
        } finally {
          job.updatedAt = nowIso();
        }
      }
    };

    // In panel order, one at a time: each frame uses the previous one as a continuity reference.
    await worker();
    if (signal?.aborted) {
      job.status = 'cancelled';
    } else {
      job.status = job.completedPanelIds.length === 0 && job.failed.length > 0 ? 'failed' : 'complete';
      if (job.status === 'failed') {
        job.error = job.failed[0]?.error ?? 'Frame generation failed.';
      }
    }
  } catch (error) {
    if (signal?.aborted) {
      job.status = 'cancelled';
    } else {
      job.status = 'failed';
      job.error = (error as Error).message || 'Frame generation failed.';
    }
  } finally {
    job.updatedAt = nowIso();
    jobControllers.delete(job.id);
    emitJobChange(job.projectId);
  }
}

export function registerStoryboardRoutes(server: FastifyInstance, deps: StoryboardRouteDeps): void {
  server.post(
    '/api/projects/:id/nodes/:nodeId/storyboard-panels/:panelId/frames',
    async (req, reply) => {
      const { id, nodeId, panelId } = req.params as {
        id: string;
        nodeId: string;
        panelId: string;
      };
      const body = generateFrameBodySchema.parse(req.body ?? {});
      if (body.providerId === 'comfyui' && !body.workflowId) {
        return reply.code(400).send({ success: false, error: 'Select a ComfyUI image workflow.' });
      }

      const { project } = await deps.resolveProjectRoot(id);
      if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
      const node = requireNode(project, nodeId);
      requirePanel(node, panelId);

      const dedupKey = jobKey(id, nodeId, `panel:${panelId}`, body.requestId);
      const existingJob = findStoryboardJob(dedupKey);
      if (existingJob) return { success: true, job: existingJob };

      resolveModelForProvider(deps.imageRegistry.get(body.providerId), body.modelId, 'explicit');
      await resolveProvider(deps, body.providerId);
      const concurrentJob = findStoryboardJob(dedupKey);
      if (concurrentJob) return { success: true, job: concurrentJob };

      const job: StoryboardPanelJob = {
        id: `sbj_${nanoid(8)}`,
        kind: 'panel',
        projectId: id,
        nodeId,
        panelId,
        ...(body.requestId ? { requestId: body.requestId } : {}),
        traceId: currentTraceId(),
        status: 'queued',
        createdAt: nowIso(),
        updatedAt: nowIso(),
        options: {
          providerId: body.providerId,
          style: body.style,
          ...(body.modelId ? { modelId: body.modelId } : {}),
          ...(body.workflowId ? { workflowId: body.workflowId } : {}),
          ...(body.aspectRatio ? { aspectRatio: body.aspectRatio } : {}),
          ...(body.panelSnapshot ? { panelSnapshot: body.panelSnapshot } : {}),
        },
      };
      activeStoryboardJobs.set(job.id, job);
      jobControllers.set(job.id, new AbortController());
      if (body.requestId) requestIdToJobId.set(dedupKey, job.id);
      emitJobChange(id);

      void runPanelJob(job, deps);
      return reply.code(202).send({ success: true, job });
    },
  );

  server.post(
    '/api/projects/:id/nodes/:nodeId/storyboard-frames/batch',
    async (req, reply) => {
      const { id, nodeId } = req.params as { id: string; nodeId: string };
      const body = batchBodySchema.parse(req.body ?? {});
      if (body.providerId === 'comfyui' && !body.workflowId) {
        return reply.code(400).send({ success: false, error: 'Select a ComfyUI image workflow.' });
      }

      const { project } = await deps.resolveProjectRoot(id);
      if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
      const node = requireNode(project, nodeId);
      const dedupKey = jobKey(id, nodeId, 'batch', body.requestId);
      const existingJob = findStoryboardJob(dedupKey);
      if (existingJob) return { success: true, job: existingJob };

      const requested = (body.panelIds?.length
        ? (node.storyboardPanels ?? []).filter((panel) => body.panelIds!.includes(panel.id))
        : (node.storyboardPanels ?? [])).filter(inCut);
      const panels = body.onlyMissing
        ? requested.filter((panel) => {
          const state = frameFreshness(project, node, panel, panel.frame, 'start', body);
          return state !== 'fresh' && state !== 'imported';
        })
        : requested;

      if (panels.length === 0) {
        return reply.code(400).send({
          success: false,
          error: body.onlyMissing
            ? 'Every panel already has a current frame.'
            : 'No storyboard panels to generate.',
        });
      }

      resolveModelForProvider(deps.imageRegistry.get(body.providerId), body.modelId, 'explicit');
      await resolveProvider(deps, body.providerId);
      const concurrentJob = findStoryboardJob(dedupKey);
      if (concurrentJob) return { success: true, job: concurrentJob };

      const job: StoryboardBatchJob = {
        id: `sbj_${nanoid(8)}`,
        kind: 'batch',
        projectId: id,
        nodeId,
        ...(body.requestId ? { requestId: body.requestId } : {}),
        traceId: currentTraceId(),
        status: 'queued',
        createdAt: nowIso(),
        updatedAt: nowIso(),
        panelIds: panels.map((panel) => panel.id),
        completedPanelIds: [],
        failed: [],
        options: {
          providerId: body.providerId,
          style: body.style,
          ...(body.modelId ? { modelId: body.modelId } : {}),
          ...(body.workflowId ? { workflowId: body.workflowId } : {}),
          ...(body.aspectRatio ? { aspectRatio: body.aspectRatio } : {}),
        },
      };
      activeStoryboardJobs.set(job.id, job);
      jobControllers.set(job.id, new AbortController());
      if (body.requestId) requestIdToJobId.set(dedupKey, job.id);
      emitJobChange(id);

      void runBatchJob(job, deps);
      return reply.code(202).send({ success: true, job });
    },
  );

  server.get('/api/projects/:id/nodes/:nodeId/storyboard-frame-status', async (req, reply) => {
    const { id, nodeId } = req.params as { id: string; nodeId: string };
    const options = frameOptionsSchema.extend({ style: z.enum(STORYBOARD_FRAME_STYLES).optional() }).parse(req.query);
    const { project } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
    const node = requireNode(project, nodeId);
    return {
      staleFrames: Object.fromEntries(
        (node.storyboardPanels ?? []).flatMap((panel) =>
          panel.frame && frameFreshness(project, node, panel, panel.frame, 'start', options) === 'stale'
            ? [[panel.id, panel.frame.id]]
            : [],
        ),
      ),
    };
  });

  server.get(
    '/api/projects/:id/nodes/:nodeId/storyboard-jobs/:jobId',
    async (req, reply) => {
      const { id, nodeId, jobId } = req.params as {
        id: string;
        nodeId: string;
        jobId: string;
      };
      const job = activeStoryboardJobs.get(jobId);
      if (!job || job.projectId !== id || job.nodeId !== nodeId) {
        return reply.code(404).send({ success: false, error: 'Storyboard job not found' });
      }
      if (job.status === 'complete') {
        const { project } = await deps.resolveProjectRoot(id);
        return { success: true, job, ...(job.kind === 'keyframe' ? { stale: job.stale } : {}), ...(project ? { project } : {}) };
      }
      return { success: true, job };
    },
  );

  server.post(
    '/api/projects/:id/nodes/:nodeId/storyboard-panels/:panelId/import',
    { bodyLimit: 17 * 1024 * 1024 },
    async (req, reply) => {
      const { id, nodeId, panelId } = req.params as {
        id: string;
        nodeId: string;
        panelId: string;
      };
      const body = importFrameBodySchema.parse(req.body ?? {});
      const { project, projectRoot } = await deps.resolveProjectRoot(id);
      if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
      const node = requireNode(project, nodeId);
      const panel = requirePanel(node, panelId);

      const bytes = Buffer.from(
        body.base64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, ''),
        'base64',
      );
      if (bytes.length > 12 * 1024 * 1024) {
        return reply.code(413).send({ success: false, error: 'Frame image exceeds 12 MB.' });
      }
      const context = resolveStoryboardContext(project, node);
      const frame = await persistStoryboardFrame({
        projectRoot,
        nodeId: node.id,
        panelId: panel.id,
        bytes,
        source: 'imported',
        aspectRatio: panel.aspectRatio ?? context.aspectRatio,
        existingFrames: panel.frameTakes,
      });
      const updated = await updateStoryboardPanelFrame(projectRoot, node.id, panel.id, { frame });
      return { success: true, frame, mediaUrl: frame.mediaUrl, project: updated };
    },
  );
  // The schematic drawn by code from the panel spec: no AI, same spec and ratio give the same SVG.
  server.get(
    '/api/projects/:id/nodes/:nodeId/storyboard-panels/:panelId/schematic.svg',
    async (req, reply) => {
      const { id, nodeId, panelId } = req.params as { id: string; nodeId: string; panelId: string };
      const query = z.object({ aspectRatio: z.string().trim().min(1).max(40).optional() }).parse(req.query ?? {});
      const { project } = await deps.resolveProjectRoot(id);
      if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
      const node = requireNode(project, nodeId);
      const panel = requirePanel(node, panelId);
      const context = resolveStoryboardContext(project, node);
      const subjects = resolveStoryboardSubjectAssets(context.assets, panel.subjectAssetIds)
        .slice(0, 4)
        .map(entry => ({ name: entry.asset.name, kind: entry.asset.category === 'character' ? 'actor' : 'prop' }));
      const svg = renderSchematicSvg(shotSpecFromPanel(panel), panel.aspectRatio ?? query.aspectRatio ?? context.aspectRatio, subjects);
      return reply.type('image/svg+xml; charset=utf-8').header('cache-control', 'no-cache').send(svg);
    },
  );

}
