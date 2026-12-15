import { computeStyleHash } from '../domain/styleTreatment.js';
import { keyframeStyleGate } from '../services/styleConflictInputs.js';
import type { FastifyInstance } from 'fastify';
import { ATTR, currentTraceId, recordEvent, recordInput, recordPrompt, setAttrs, withSpan } from '../observability/trace.js';
import { captureLineageSafely } from '../observability/lineageSnapshot.js';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import {
  inCut,
  KEYFRAME_ENDS,
  STORYBOARD_FRAME_STYLES,
  isStoryboardFrameStale,
  type StoryboardFrame,
  type StoryboardFrameStyle,
  type StoryboardPanel,
} from '../domain/storyboard.js';
import { ImagePipelineError } from '../services/imageMediaPipeline.js';
import { recordFailedAttemptSafely } from '../services/generationLedger.js';
import { emitJobChange } from '../services/jobEvents.js';
import {
  resolveModelForProvider,
  type ImageProvider,
  type ImageProviderRegistry,
} from '../services/imageProviders.js';
import type { FilmProject, VersionNode } from '../services/projectService.js';
import {
  resolveStoryboardContext,
  resolveStoryboardSubjectAssets,
} from '../services/storyboardContext.js';
import { renderSchematicSvg, shotSpecFromPanel } from '../domain/shotSpec.js';
import { ProjectService } from '../services/projectService.js';
import {
  buildStoryboardFramePrompt,
  capReferenceImages,
  resolveKeyframeComposition,
} from '../services/storyboardFramePrompt.js';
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

const frameOptionsSchema = z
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
    /** Which keyframe to draw from the approved rehearsal's frames. Defaults to the start. */
    which: z.enum(KEYFRAME_ENDS).optional(),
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

interface StoryboardFrameOptions {
  providerId: string;
  modelId?: string;
  workflowId?: string;
  style: StoryboardFrameStyle;
  aspectRatio?: string;
  which?: z.infer<typeof generateFrameBodySchema>['which'];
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

type StoryboardJob = StoryboardPanelJob | StoryboardBatchJob;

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

function findStoryboardJob(key: string): StoryboardJob | undefined {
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

async function resolveProvider(
  deps: StoryboardRouteDeps,
  providerId: string,
): Promise<ImageProvider> {
  const provider = deps.imageRegistry.get(providerId);
  const availability = await provider.availability();
  if (availability.status !== 'ready') {
    throw Object.assign(
      new Error(availability.reason || 'Image provider unavailable.'),
      { statusCode: 503 },
    );
  }
  return provider;
}

async function generateFrameForPanel(options: {
  projectRoot: string;
  project: FilmProject;
  node: VersionNode;
  panel: StoryboardPanel;
  frameOptions: StoryboardFrameOptions;
  provider: ImageProvider;
}): Promise<StoryboardFrame> {
  const { projectRoot, project, node, panel, frameOptions, provider } = options;
  return withSpan('storyboard.frame', 'stage', { [ATTR.nodeId]: node.id, [ATTR.panelId]: panel.id, [ATTR.provider]: provider.id, 'studio.frame.style': frameOptions.style }, () =>
    generateFrameForPanelTraced(projectRoot, project, node, panel, frameOptions, provider));
}

// The prompt uses opening/closing state and earlier frames across boards. For a
// single alternate render, substitute it at its beat without adding another cut.
function framePromptCut(project: FilmProject, node: VersionNode, panel: StoryboardPanel) {
  const nodes = { ...project.nodes };
  for (const board of Object.values(nodes)) {
    if (board.stage !== 'storyboard' || !board.storyboardPanels?.some(entry => entry.coverageGroupId)) continue;
    const storyboardPanels = board.storyboardPanels.filter(inCut).map(entry =>
      board.id === node.id && panel.coverageGroupId && entry.coverageGroupId === panel.coverageGroupId ? panel : entry);
    nodes[board.id] = { ...board, storyboardPanels };
  }
  return { project: { ...project, nodes }, node: nodes[node.id] };
}

async function generateFrameForPanelTraced(projectRoot: string, project: FilmProject, node: VersionNode, panel: StoryboardPanel, frameOptions: StoryboardFrameOptions, provider: ImageProvider): Promise<StoryboardFrame> {
  // With an approved rehearsal that has frames, this is keyframe generation: the previs frame is the composition.
  const which = frameOptions.which ?? 'start';
  const composition = resolveKeyframeComposition(project, node, panel, which);
  if (which === 'end' && !composition) {
    throw Object.assign(new Error('The end keyframe is drawn from the approved rehearsal\'s end frame. Approve the rehearsal and capture its frames first.'), { statusCode: 422 });
  }
  if (composition && !provider.capabilities.imageToImage) {
    throw Object.assign(new Error(`${provider.label} cannot take a composition image. Choose an image provider that accepts a reference image (Gemini, ChatGPT or a ComfyUI workflow with depth control).`), { statusCode: 422 });
  }
  const prompt = await withSpan('prompt.assemble storyboard-frame', 'prompt', {}, async span => {
    const built = buildStoryboardFramePrompt({
      ...framePromptCut(project, node, panel),
      panel,
      style: frameOptions.style,
      supportedAspectRatios: provider.capabilities.aspectRatios,
      aspectRatio: panel.aspectRatio ?? frameOptions.aspectRatio,
      ...(composition ? { composition } : {}),
    });
    recordInput({ panel, frameOptions, composition }, span);
    recordPrompt({ prompt: built.prompt, negative: built.negativePrompt, sections: built.sections, references: built.referenceTrace }, span);
    setAttrs({ 'studio.prompt.hash': built.promptHash, 'studio.panel.signature': built.panelSignature, 'studio.image.aspect_ratio': built.renderAspectRatio }, span);
    return built;
  });

  const referenceImagePaths = capReferenceImages(
    prompt.referenceImagePaths,
    provider.capabilities,
  );
  if (referenceImagePaths.length < prompt.referenceImagePaths.length) {
    recordEvent('references.capped', { kept: referenceImagePaths, dropped: prompt.referenceImagePaths.filter(path => !referenceImagePaths.includes(path)), reason: `${provider.id} accepts ${referenceImagePaths.length}` });
  }

  const modelId = resolveModelForProvider(provider, frameOptions.modelId, 'explicit');

  const result = await provider.generate(
    {
      projectRoot,
      assetId: `storyboard_${node.id}`,
      prompt: prompt.prompt,
      negativePrompt: prompt.negativePrompt,
      modelId,
      workflowId: frameOptions.workflowId,
      aspectRatio: prompt.renderAspectRatio,
      count: 1,
      referenceImagePaths,
    },
    new AbortController().signal,
  );

  const image = result.images[0];
  if (!image) {
    throw new ImagePipelineError('EMPTY_OUTPUT', 'Provider returned no image.', 502);
  }

  // Graph context from the project object this render used, with the panel as rendered (request snapshot applied).
  const lineage = await captureLineageSafely(projectRoot, withRenderedPanel(project, node, panel), node.id, panel.id);

  return withSpan('persist storyboard-frame', 'persist', {}, () => persistStoryboardFrame({
    projectRoot,
    nodeId: node.id,
    panelId: panel.id,
    bytes: image.bytes,
    source: 'generated',
    providerId: provider.id,
    modelId,
    workflowId: frameOptions.workflowId,
    style: frameOptions.style,
    aspectRatio: prompt.aspectRatio,
    renderAspectRatio: prompt.renderAspectRatio,
    prompt: prompt.prompt,
    promptHash: prompt.promptHash,
    panelSignature: prompt.panelSignature,
    styleHash: prompt.styleHash,
    ...(typeof image.seed === 'number' ? { seed: image.seed } : {}),
    existingFrames: panel.frameTakes,
    traceId: currentTraceId(),
    ...(lineage ? { lineage } : {}),
    ...(composition ? {
      kind: 'keyframe' as const,
      which,
      compositionSource: { kind: 'previs' as const, rehearsalId: composition.rehearsalId, previsNodeId: composition.previsNodeId, frameUrl: composition.path, which },
    } : {}),
  }));
}

function withRenderedPanel(project: FilmProject, node: VersionNode, panel: StoryboardPanel): FilmProject {
  const panels = (node.storyboardPanels ?? []).map(item => (item.id === panel.id ? panel : item));
  return { ...project, nodes: { ...project.nodes, [node.id]: { ...node, storyboardPanels: panels } } };
}

// Order to fall back through when an image provider is out of quota. ChatGPT (via Codex) first: it has its own
// account quota separate from Google's.
const QUOTA_FALLBACK_ORDER = ['chatgpt', 'gemini', 'antigravity-cli'];

export function isQuotaError(error: unknown) {
  if (error instanceof ImagePipelineError && error.code === 'QUOTA_EXHAUSTED') return true;
  const message = error instanceof Error ? error.message : '';
  return /quota|RESOURCE_EXHAUSTED|exhausted your capacity|\(429\)/i.test(message);
}

// Providers that reported an exhausted quota, until when. Skipping them saves a failed round trip per frame.
const quotaCooldown = new Map<string, number>();

/** Parses "resets in 4h19m5s" style hints; defaults to 15 minutes. */
export function quotaCooldownMs(error: unknown) {
  if (error instanceof ImagePipelineError && error.details?.retryDelaySec !== undefined) {
    return error.details.retryDelaySec * 1000;
  }
  const message = error instanceof Error ? error.message : '';
  const reset = /reset(?:s)?\s+(?:in|after)\s+((?:\d+h)?(?:\d+m)?(?:\d+s)?)/i.exec(message)?.[1];
  if (!reset) return 15 * 60_000;
  const part = (unit: string) => Number(new RegExp(`(\\d+)${unit}`).exec(reset)?.[1] ?? 0);
  return Math.max(60_000, ((part('h') * 60 + part('m')) * 60 + part('s')) * 1000);
}

async function nextReadyProvider(deps: StoryboardRouteDeps, tried: Set<string>) {
  for (const id of QUOTA_FALLBACK_ORDER.filter(id => !tried.has(id))) {
    tried.add(id);
    if ((quotaCooldown.get(id) ?? 0) > Date.now()) continue;
    try {
      return await resolveProvider(deps, id);
    } catch {
      // Not installed or not ready; try the next one.
    }
  }
  return undefined;
}

// Renders each provider runs at once across all requests (several storyboards or users at the same time). The
// antigravity CLI returns capacity errors above two.
const PROVIDER_SLOTS: Record<string, number> = { 'antigravity-cli': 2, gemini: 3, chatgpt: 4 };
const providerSlots = new Map<string, { active: number; waiting: (() => void)[] }>();

export async function withProviderSlot<T>(providerId: string, run: () => Promise<T>): Promise<T> {
  const limit = PROVIDER_SLOTS[providerId] ?? 3;
  const slot = providerSlots.get(providerId) ?? { active: 0, waiting: [] };
  providerSlots.set(providerId, slot);
  if (slot.active >= limit) await new Promise<void>(resolve => slot.waiting.push(resolve));
  else slot.active++;
  try {
    return await run();
  } finally {
    // Hand the slot straight to the next waiter, or free it.
    const next = slot.waiting.shift();
    if (next) next();
    else slot.active--;
  }
}

/** Generates with the chosen provider, switching to the next ready provider when one is out of quota. */
async function generateFrameWithFallback(
  deps: StoryboardRouteDeps,
  options: Omit<Parameters<typeof generateFrameForPanel>[0], 'provider'> & { provider: ImageProvider },
) {
  return withSpan('storyboard.job', 'job', { [ATTR.nodeId]: options.node.id, [ATTR.panelId]: options.panel.id }, async () => {
    const tried = new Set([options.provider.id]);
    let lastError: unknown;
    let first: ImageProvider | undefined = options.provider;
    if ((quotaCooldown.get(first.id) ?? 0) > Date.now()) first = await nextReadyProvider(deps, tried) ?? options.provider;
    for (let provider: ImageProvider | undefined = first; provider;) {
      try {
        const frameOptions = provider === options.provider
          ? options.frameOptions
          : { ...options.frameOptions, providerId: provider.id, modelId: undefined, workflowId: undefined };
        const current = provider;
        return await withProviderSlot(current.id, () => generateFrameForPanel({ ...options, frameOptions, provider: current }));
      } catch (error) {
        if (!isQuotaError(error)) throw error;
        lastError = error;
        quotaCooldown.set(provider.id, Date.now() + quotaCooldownMs(error));
        const from = provider.id;
        provider = await nextReadyProvider(deps, tried);
        recordEvent('image.fallback', { from, to: provider?.id ?? 'none', [ATTR.reason]: error instanceof Error ? error.message.slice(0, 300) : 'quota' });
      }
    }
    throw lastError;
  });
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
    await updateStoryboardPanelFrame(projectRoot, node.id, panel.id, { frame, which: frame.which });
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

function frameNeedsGeneration(
  project: FilmProject,
  node: VersionNode,
  panel: StoryboardPanel,
  options: Partial<Pick<StoryboardFrameOptions, 'style' | 'aspectRatio'>>,
): boolean {
  const frame = panel.frame;
  if (!frame) return true;
  if (frame.source === 'imported') return false;
  const aspectRatio = panel.aspectRatio || options.aspectRatio || resolveStoryboardContext(project, node).aspectRatio;
  const style = options.style ?? frame.style ?? 'storyboard_sketch';
  if (isStoryboardFrameStale(panel, { aspectRatio, style, styleHash: computeStyleHash(project.styleTokens) })) return true;
  if (!frame.promptHash) return true;
  const current = buildStoryboardFramePrompt({
    ...framePromptCut(project, node, panel),
    panel,
    style,
    aspectRatio,
    supportedAspectRatios: frame.renderAspectRatio ? [frame.renderAspectRatio] : [],
    composition: resolveKeyframeComposition(project, node, panel, 'start'),
  });
  return current.promptHash !== frame.promptHash;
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
          ...(body.which ? { which: body.which } : {}),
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
        ? requested.filter((panel) => frameNeedsGeneration(project, node, panel, body))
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
          panel.frame && frameNeedsGeneration(project, node, panel, options)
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
        return { success: true, job, ...(project ? { project } : {}) };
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

  // Approving the keyframe is the gate before any video spend. `approved: false` withdraws it.
  server.post(
    '/api/projects/:id/nodes/:nodeId/storyboard-panels/:panelId/keyframe-approval',
    async (req, reply) => {
      const { id, nodeId, panelId } = req.params as { id: string; nodeId: string; panelId: string };
      const body = z.object({
        approved: z.boolean().default(true),
        /** Defaults to the panel's current frame. */
        startFrameId: z.string().min(1).optional(),
        /** Omit or null for a single-keyframe shot. */
        endFrameId: z.string().min(1).nullable().optional(),
        /** Fingerprint of the style conflicts the user has seen and approves past (from the 409). */
        acknowledgedConflicts: z.string().min(1).optional(),
      }).strict().parse(req.body ?? {});
      const { project, projectRoot } = await deps.resolveProjectRoot(id);
      if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
      const node = requireNode(project, nodeId);
      const panel = requirePanel(node, panelId);
      const known = (frameId: string) => [panel.frame, panel.endFrame, ...(panel.frameTakes ?? [])].some(frame => frame?.id === frameId);
      const startFrameId = body.startFrameId ?? panel.frame?.id;
      if (body.approved) {
        if (!startFrameId || !known(startFrameId)) {
          return reply.code(422).send({ success: false, error: 'Choose a generated or imported frame to approve as the keyframe.' });
        }
        if (body.endFrameId && !known(body.endFrameId)) {
          return reply.code(422).send({ success: false, error: 'The end keyframe is no longer available.' });
        }
      }
      // The style gate runs on the fresh project, so a conflict introduced since the 409 is not approved unseen.
      let styleConflict: ReturnType<typeof keyframeStyleGate> | undefined;
      const updated = await ProjectService.mutateProject(projectRoot, fresh => {
        const target = fresh.nodes[nodeId]?.storyboardPanels?.find(item => item.id === panelId);
        if (!target) return false;
        if (!body.approved) {
          delete target.keyframeApproval;
          return;
        }
        const gate = keyframeStyleGate(fresh, nodeId, panelId);
        if (gate.conflicts.length && body.acknowledgedConflicts !== gate.fingerprint) {
          styleConflict = gate;
          return false;
        }
        target.keyframeApproval = {
          startFrameId: startFrameId!,
          ...(body.endFrameId ? { endFrameId: body.endFrameId } : {}),
          approvedAt: new Date().toISOString(),
          ...(gate.conflicts.length ? { styleConflictFingerprint: gate.fingerprint } : {}),
        };
      }, { historyLabel: body.approved ? 'Approved keyframe' : 'Withdrew keyframe approval' });
      if (styleConflict) {
        return reply.code(409).send({
          success: false, code: 'style_conflict', error: 'The project style contradicts itself.',
          conflicts: styleConflict.conflicts, fingerprint: styleConflict.fingerprint, source: styleConflict.source,
        });
      }
      return { success: true, project: updated, keyframeApproval: updated.nodes[nodeId]?.storyboardPanels?.find(item => item.id === panelId)?.keyframeApproval ?? null };
    },
  );

}
