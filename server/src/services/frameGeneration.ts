import { ATTR, currentTraceId, recordEvent, recordInput, recordPrompt, setAttrs, withSpan } from '../observability/trace.js';
import { captureLineageSafely } from '../observability/lineageSnapshot.js';
import type { StoryboardFrame, StoryboardFrameStyle, StoryboardPanel } from '../domain/storyboard.js';
import { ImagePipelineError } from './imageMediaPipeline.js';
import { resolveModelForProvider, type ImageProvider, type ImageProviderRegistry } from './imageProviders.js';
import type { FilmProject, VersionNode } from './projectService.js';
import { buildStoryboardFramePrompt, framePromptCut, capReferenceImages, resolveShotComposition } from './storyboardFramePrompt.js';
import { persistStoryboardFrame } from './storyboardFrames.js';

interface ProviderDeps { imageRegistry: ImageProviderRegistry }

export const END_ERROR = "The end keyframe is drawn from the adopted rehearsal's end frame. Adopt an approved rehearsal first.";

export interface FrameGenerationOptions {
  providerId: string;
  modelId?: string;
  workflowId?: string;
  style: StoryboardFrameStyle;
  aspectRatio?: string;
  keyframe?: { shot: VersionNode; which: 'start' | 'end' };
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
  panel: StoryboardPanel;
  frameOptions: FrameGenerationOptions;
  provider: ImageProvider;
}): Promise<StoryboardFrame> {
  const { projectRoot, project, node, panel, frameOptions, provider } = options;
  return withSpan('storyboard.frame', 'stage', { [ATTR.nodeId]: frameOptions.keyframe?.shot.id ?? node.id, [ATTR.panelId]: panel.id, [ATTR.provider]: provider.id, 'studio.frame.style': frameOptions.style }, () =>
    generateFrameForPanelTraced(projectRoot, project, node, panel, frameOptions, provider));
}

async function generateFrameForPanelTraced(projectRoot: string, project: FilmProject, node: VersionNode, panel: StoryboardPanel, frameOptions: FrameGenerationOptions, provider: ImageProvider): Promise<StoryboardFrame> {
  frameOptions.signal?.throwIfAborted();
  const { shot, which } = frameOptions.keyframe ?? {};
  const composition = shot && which ? resolveShotComposition(project, shot, which) : undefined;
  const owner = shot ?? node;
  if (which === 'end' && !composition) {
    throw Object.assign(new Error(END_ERROR), { statusCode: 422 });
  }
  if (composition && !provider.capabilities.imageToImage) {
    throw Object.assign(new Error(`${provider.label} cannot take a composition image. Choose an image provider that accepts a reference image (Gemini, ChatGPT or a ComfyUI workflow with depth control).`), { statusCode: 422 });
  }
  const prompt = await withSpan('prompt.assemble storyboard-frame', 'prompt', {}, async span => {
    const built = buildStoryboardFramePrompt({
      ...framePromptCut(project, node, panel),
      panel, keyframe: !!shot,
      style: frameOptions.style,
      supportedAspectRatios: provider.capabilities.aspectRatios,
      aspectRatio: panel.aspectRatio ?? frameOptions.aspectRatio,
      ...(composition ? { composition } : {}),
    });
    recordInput({ panel, frameOptions: { ...frameOptions, signal: undefined, keyframe: shot?.id }, composition }, span);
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
      assetId: `storyboard_${owner.id}`,
      prompt: prompt.prompt,
      negativePrompt: prompt.negativePrompt,
      modelId,
      workflowId: frameOptions.workflowId,
      aspectRatio: prompt.renderAspectRatio,
      count: 1,
      referenceImagePaths,
    },
    frameOptions.signal ?? new AbortController().signal,
  );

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
    existingFrames: shot ? shot.keyframes?.takes : panel.frameTakes,
    traceId: currentTraceId(),
    ...(lineage ? { lineage } : {}),
    ...(shot ? { kind: 'keyframe' as const, which } : {}),
    ...(composition && which ? {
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

async function nextReadyProvider(deps: ProviderDeps, tried: Set<string>) {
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
export async function generateFrameWithFallback(
  deps: ProviderDeps,
  options: Omit<Parameters<typeof generateFrameForPanel>[0], 'provider'> & { provider: ImageProvider },
) {
  return withSpan('storyboard.job', 'job', { [ATTR.nodeId]: options.frameOptions.keyframe?.shot.id ?? options.node.id, [ATTR.panelId]: options.panel.id }, async () => {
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
