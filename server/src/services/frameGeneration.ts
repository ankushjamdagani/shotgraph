import { changePrompt, withMarkedCopy, type PreparedChange } from './frameChange.js';
import { ATTR, currentTraceId, recordInput, recordPrompt, setAttrs, withSpan } from '../observability/trace.js';
import { captureLineageSafely } from '../observability/lineageSnapshot.js';
import type { StoryboardFrame, StoryboardFrameStyle, ShotPlan } from '../domain/storyboard.js';
import { ImagePipelineError } from './imageMediaPipeline.js';
import { resolveModelForProvider, type ImageProvider, type ImageProviderRegistry } from './imageProviders.js';
import type { FilmProject, VersionNode } from './projectService.js';
import { buildStoryboardFramePrompt, framePromptCut, referenceLimit, resolveShotComposition } from './storyboardFramePrompt.js';
import { persistStoryboardFrame } from './storyboardFrames.js';

interface ProviderDeps { imageRegistry: ImageProviderRegistry }

export const END_ERROR = "The end keyframe is drawn from the adopted rehearsal's end frame. Adopt an approved rehearsal first.";

export interface FrameGenerationOptions {
  providerId: string;
  modelId?: string;
  workflowId?: string;
  style: StoryboardFrameStyle;
  aspectRatio?: string;
  keyframe?: { shot: VersionNode; which: 'start' | 'end'; refinement?:StoryboardFrame['refinement'] };
  change?: PreparedChange;
  signal?: AbortSignal;
}

export async function resolveProvider(
  deps: ProviderDeps,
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
  panel: ShotPlan;
  frameOptions: FrameGenerationOptions;
  provider: ImageProvider;
}): Promise<StoryboardFrame> {
  const { projectRoot, project, node, panel, frameOptions, provider } = options;
  return withSpan('storyboard.frame', 'stage', { [ATTR.nodeId]: frameOptions.keyframe?.shot.id ?? node.id, [ATTR.planId]: panel.id, [ATTR.provider]: provider.id, 'studio.frame.style': frameOptions.style }, () =>
    generateFrameForPanelTraced(projectRoot, project, node, panel, frameOptions, provider));
}

async function generateFrameForPanelTraced(projectRoot: string, project: FilmProject, node: VersionNode, panel: ShotPlan, frameOptions: FrameGenerationOptions, provider: ImageProvider): Promise<StoryboardFrame> {
  frameOptions.signal?.throwIfAborted();
  const { shot, which } = frameOptions.keyframe ?? {};
  const { change } = frameOptions;
  const composition = !change && shot && which ? resolveShotComposition(project, shot, which) : undefined;
  const owner = shot ?? node;
  if (!change && which === 'end' && !composition) {
    throw Object.assign(new Error(END_ERROR), { statusCode: 422 });
  }
  if (composition && !provider.capabilities.imageToImage) {
    throw Object.assign(new Error(`${provider.label} cannot take a composition image. Choose an image provider that accepts a reference image (Gemini, ChatGPT or a ComfyUI workflow with depth control).`), { statusCode: 422 });
  }
  const prompt = await withSpan('prompt.assemble storyboard-frame', 'prompt', {}, async span => {
    const built = buildStoryboardFramePrompt({
      ...framePromptCut(project, node, panel, shot),
      panel, which, keyframe: !!shot, refinement: change?.frame.refinement ?? frameOptions.keyframe?.refinement,
      style: frameOptions.style,
      supportedAspectRatios: provider.capabilities.aspectRatios,
      aspectRatio: panel.aspectRatio ?? frameOptions.aspectRatio,
      referenceLimit: referenceLimit(provider.capabilities),
      ...(composition ? { composition } : {}),
    });
    if (change) {
      built.prompt = changePrompt(change.change, Boolean(change.copy));
      built.referenceImagePaths = change.paths;
      built.referenceTrace = change.paths.map(path => ({ path, used: true, kind: 'explicit' }));
      built.sections = [];
      built.renderAspectRatio = change.frame.renderAspectRatio ?? built.renderAspectRatio;
    }
    recordInput({ panel, frameOptions: { ...frameOptions, change: change?.change, signal: undefined, keyframe: shot?.id }, composition }, span);
    recordPrompt({ prompt: built.prompt, negative: built.negativePrompt, sections: built.sections, references: built.referenceTrace }, span);
    setAttrs({ 'studio.prompt.hash': built.promptHash, 'studio.panel.signature': built.panelSignature, 'studio.image.aspect_ratio': built.renderAspectRatio }, span);
    return built;
  });

  const modelId = resolveModelForProvider(provider, frameOptions.modelId, 'explicit');

  let madeInSec = 0;
  const result = await withMarkedCopy(change?.copy, async () => {
    frameOptions.signal?.throwIfAborted();
    const start = performance.now();
    const output = await provider.generate({
      projectRoot,
      assetId: `storyboard_${owner.id}`,
      prompt: prompt.prompt,
      negativePrompt: prompt.negativePrompt,
      modelId,
      workflowId: frameOptions.workflowId,
      aspectRatio: prompt.renderAspectRatio,
      count: 1,
      referenceImagePaths: prompt.referenceImagePaths,
    }, frameOptions.signal ?? new AbortController().signal);
    madeInSec = (performance.now() - start) / 1000;
    return output;
  });

  frameOptions.signal?.throwIfAborted();
  const image = result.images[0];
  if (!image) {
    throw new ImagePipelineError('EMPTY_OUTPUT', 'Provider returned no image.', 502);
  }

  // Graph context from the project object this render used, with the panel as rendered (request snapshot applied).
  const lineage = await captureLineageSafely(projectRoot, withRenderedPanel(project, node, panel), owner.id, panel.id);

  return withSpan('persist storyboard-frame', 'persist', {}, () => persistStoryboardFrame({
    projectRoot,
    nodeId: owner.id,
    planId: panel.id,
    bytes: image.bytes,
    source: 'generated',
    madeInSec,
    providerId: provider.id,
    modelId,
    workflowId: frameOptions.workflowId,
    style: frameOptions.style,
    aspectRatio: prompt.aspectRatio,
    renderAspectRatio: prompt.renderAspectRatio,
    prompt: prompt.prompt,
    negativePrompt: prompt.negativePrompt,
    promptHash: prompt.promptHash,
    refinement:frameOptions.keyframe?.refinement,
    panelSignature: prompt.panelSignature,
    ...(prompt.pictures ? { madeFrom: prompt.pictures } : {}),
    styleHash: prompt.styleHash,
    ...(typeof image.seed === 'number' ? { seed: image.seed } : {}),
    existingFrames: shot ? shot.keyframes?.takes : panel.frameTakes,
    traceId: currentTraceId(),
    ...(lineage ? { lineage } : {}),
    ...(shot ? { kind: 'keyframe' as const, which } : {}),
    ...(composition && which ? {
      compositionSource: { kind: 'previs' as const, rehearsalId: composition.rehearsalId, ...(composition.cameraId ? { cameraId: composition.cameraId, cameraNumber: composition.cameraNumber } : {}), previsNodeId: composition.previsNodeId, frameUrl: composition.path, which },
    } : {}),
    ...(change && {
      changedFrom: change.change, style: change.frame.style, refinement: change.frame.refinement,
      madeFrom: change.frame.madeFrom, compositionSource: change.frame.compositionSource,
      aspectRatio: change.frame.aspectRatio, renderAspectRatio: change.frame.renderAspectRatio,
      promptHash: change.frame.promptHash, panelSignature: change.frame.panelSignature, styleHash: change.frame.styleHash,
    }),
  }));
}

function withRenderedPanel(project: FilmProject, node: VersionNode, panel: ShotPlan): FilmProject {
  const panels = (node.shotList ?? []).map(item => (item.id === panel.id ? panel : item));
  return { ...project, nodes: { ...project.nodes, [node.id]: { ...node, shotList: panels } } };
}

export function isQuotaError(error: unknown) {
  if (error instanceof ImagePipelineError && error.code === 'QUOTA_EXHAUSTED') return true;
  const message = error instanceof Error ? error.message : '';
  return /quota|RESOURCE_EXHAUSTED|exhausted your capacity|\(429\)/i.test(message);
}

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

/** Generates with the chosen provider only — never falls back to another provider on quota or error. */
export async function generateFrame(
  options: Omit<Parameters<typeof generateFrameForPanel>[0], 'provider'> & { provider: ImageProvider },
) {
  return withSpan('storyboard.job', 'job', { [ATTR.nodeId]: options.frameOptions.keyframe?.shot.id ?? options.node.id, [ATTR.planId]: options.panel.id }, async () => {
    try {
      return await withProviderSlot(options.provider.id, () => generateFrameForPanel(options));
    } catch (error) {
      if (isQuotaError(error)) {
        const retrySec = Math.ceil(quotaCooldownMs(error) / 1000);
        if (error instanceof ImagePipelineError && error.details?.retryDelaySec !== undefined) {
          throw error;
        }
        const message = error instanceof Error ? error.message : 'Provider quota exhausted.';
        throw new ImagePipelineError(
          'QUOTA_EXHAUSTED',
          message,
          429,
          true,
          {
            ...(error instanceof ImagePipelineError ? error.details : undefined),
            status: error instanceof ImagePipelineError ? error.details?.status ?? 429 : 429,
            message,
            retryDelaySec: retrySec,
          },
        );
      }
      throw error;
    }
  });
}
