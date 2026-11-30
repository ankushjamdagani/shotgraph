import { createHash } from 'node:crypto';
import type { ResolvedAssetEntry } from '../domain/assets.js';
import type { StoryboardFrameStyle, StoryboardPanel } from '../domain/storyboard.js';
import {
  formatStoryboardCamera,
  storyboardPanelSignature,
} from '../domain/storyboard.js';
import {
  resolveStoryboardContext,
  resolveStoryboardSubjectAssets,
  type StoryboardSceneContext,
} from './storyboardContext.js';
import type { FilmProject, VersionNode } from './projectService.js';

export interface StoryboardFramePromptInput {
  project: FilmProject;
  node: VersionNode;
  panel: StoryboardPanel;
  style: StoryboardFrameStyle;
  supportedAspectRatios: string[];
  /** Override from the request (unsaved HUD state); defaults to the node/project ratio. */
  aspectRatio?: string;
}

export interface StoryboardFramePrompt {
  prompt: string;
  negativePrompt: string;
  /** Project-relative paths, ordered explicit reference → panel subjects → other inherited assets. */
  referenceImagePaths: string[];
  subjectAssets: ResolvedAssetEntry[];
  context: StoryboardSceneContext;
  /** Ratio the panel wants, e.g. "2.39:1". */
  aspectRatio: string;
  /** Ratio actually requested from the provider, e.g. "16:9". */
  renderAspectRatio: string;
  letterboxed: boolean;
  panelSignature: string;
  promptHash: string;
}

const DEFAULT_RATIO = '16:9';
const MAX_REFERENCE_IMAGES = 4;
const MAX_PROMPT_LENGTH = 12000;

const STYLE_LEADS: Record<StoryboardFrameStyle, string> = {
  storyboard_sketch:
    'Cinematic storyboard frame illustration, expressive pencil and monochrome tonal wash with subtle accent lighting, crisp staging and readable silhouettes, no text or captions.',
  cinematic_frame:
    'Cinematic film still frame, photorealistic composition, natural optical depth of field, no text overlays.',
};

function ratioValue(ratio: string): number | undefined {
  const match = ratio.trim().match(/^(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)$/);
  if (!match) return undefined;
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (!width || !height) return undefined;
  return width / height;
}

/**
 * Choose the closest provider-supported ratio instead of silently falling back to
 * the provider's first ratio (which is often 1:1). 2.39:1 on a 16:9-only provider
 * becomes 16:9 and is flagged as letterboxed for the UI.
 */
export function pickProviderAspectRatio(
  requested: string,
  supported: string[],
): { renderAspectRatio: string; letterboxed: boolean } {
  if (supported.includes(requested)) {
    return { renderAspectRatio: requested, letterboxed: false };
  }
  const target = ratioValue(requested) ?? ratioValue(DEFAULT_RATIO)!;
  const candidates = supported
    .map((ratio) => ({ ratio, value: ratioValue(ratio) }))
    .filter((entry): entry is { ratio: string; value: number } => typeof entry.value === 'number');
  if (candidates.length === 0) {
    return { renderAspectRatio: DEFAULT_RATIO, letterboxed: requested !== DEFAULT_RATIO };
  }
  const closest = candidates.reduce((best, entry) =>
    Math.abs(Math.log(entry.value / target)) < Math.abs(Math.log(best.value / target))
      ? entry
      : best,
  );
  return {
    renderAspectRatio: closest.ratio,
    letterboxed: Math.abs(closest.value - target) > 0.01,
  };
}

function isLocalProjectPath(value: string | undefined): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/^(https?:|data:|blob:)/i.test(trimmed)) return false;
  if (trimmed.startsWith('/')) return false;
  return true;
}

function describeSubject(entry: ResolvedAssetEntry): string {
  const parts = [
    entry.asset.name,
    entry.asset.category ? `(${entry.asset.category})` : '',
    entry.asset.coreDescription,
    entry.variant?.promptDelta,
    entry.variant?.label ? `variant: ${entry.variant.label}` : '',
  ]
    .map((part) => part?.trim())
    .filter(Boolean);
  return parts.join(' — ');
}

/**
 * Order references intentionally: an explicit panel reference wins, then the
 * panel's cast in the order the director listed it, then the rest of the pool.
 */
export function orderReferenceImages(
  explicitReference: string | undefined,
  subjectAssets: ResolvedAssetEntry[],
  pool: ResolvedAssetEntry[],
): string[] {
  const ordered: string[] = [];
  const seen = new Set<string>();
  const push = (path: string | undefined) => {
    if (!isLocalProjectPath(path)) return;
    const normalized = path.replace(/^\.\//, '').replace(/^\/+/, '');
    if (seen.has(normalized)) return;
    seen.add(normalized);
    ordered.push(normalized);
  };

  push(explicitReference);
  for (const entry of subjectAssets) push(entry.variant?.media?.mediaUrl);
  for (const entry of pool) push(entry.variant?.media?.mediaUrl);
  return ordered;
}

export function capReferenceImages(
  paths: string[],
  capabilities: { imageToImage: boolean; multiReference: boolean },
): string[] {
  if (!capabilities.imageToImage) return [];
  const limit = capabilities.multiReference ? MAX_REFERENCE_IMAGES : 1;
  return paths.slice(0, limit);
}

export function buildStoryboardFramePrompt(input: StoryboardFramePromptInput): StoryboardFramePrompt {
  const { project, node, panel, style } = input;
  const context = resolveStoryboardContext(project, node);
  const requestedRatio = input.aspectRatio?.trim() || context.aspectRatio || DEFAULT_RATIO;
  const { renderAspectRatio, letterboxed } = pickProviderAspectRatio(
    requestedRatio,
    input.supportedAspectRatios,
  );

  const subjectAssets = resolveStoryboardSubjectAssets(context.assets, panel.subjectAssetIds);
  // Explicit casting narrows the conditioner set: do not fall back to the whole pool.
  const referencePool = panel.subjectAssetIds?.length ? subjectAssets : context.assets;
  const referenceImagePaths = orderReferenceImages(
    panel.reference,
    subjectAssets,
    referencePool,
  );

  const environment = context.environment;
  const blocking = context.blocking;
  const continuity = context.continuity;
  const direction = context.direction;

  const subjectDescriptions = subjectAssets
    .slice(0, 8)
    .map(describeSubject)
    .filter(Boolean);

  const assembledPrompt = [
    STYLE_LEADS[style],
    `Frame aspect ratio: ${requestedRatio}.`,
    `Framing: ${formatStoryboardCamera(panel)}${panel.eyeline ? ` (Eyeline ${panel.eyeline})` : ''}.`,
    panel.label ? `Panel: ${panel.label}.` : '',
    panel.beat ? `Action beat: ${panel.beat}.` : '',
    panel.dialogueCue ? `Dialogue/audio cue: ${panel.dialogueCue}.` : '',
    panel.notes ? `Composition & lighting notes: ${panel.notes}.` : '',
    environment?.locationLook ? `Location: ${environment.locationLook}.` : '',
    environment?.timeAndWeather ? `Time & weather: ${environment.timeAndWeather}.` : '',
    environment?.lightingSetup ? `Lighting: ${environment.lightingSetup}.` : '',
    blocking?.spatialLayout ? `Spatial layout: ${blocking.spatialLayout}.` : '',
    blocking?.cameraAxisNote ? `Camera axis / 180-degree line: ${blocking.cameraAxisNote}.` : '',
    continuity?.enteringState ? `Continuity entering state: ${continuity.enteringState}.` : '',
    continuity?.exitingState ? `Continuity exiting state: ${continuity.exitingState}.` : '',
    direction.look ? `Visual look: ${direction.look}.` : '',
    direction.mood || direction.tone
      ? `Mood/Tone: ${[direction.mood, direction.tone].filter(Boolean).join(', ')}.`
      : '',
    direction.notes ? `Director notes: ${direction.notes}.` : '',
    subjectDescriptions.length > 0
      ? `Subjects/Assets in frame: ${subjectDescriptions.join(' | ')}.`
      : '',
    referenceImagePaths.length > 0
      ? `Use the supplied reference images to keep subjects, wardrobe, and environment consistent.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');
  const prompt =
    assembledPrompt.length > MAX_PROMPT_LENGTH
      ? `${assembledPrompt.slice(0, MAX_PROMPT_LENGTH - 1)}…`
      : assembledPrompt;

  const negativePrompt = [
    'text, watermark, subtitle, speech bubble, split panel, comic grid, collage',
    ...(direction.negativeGuards ?? []),
  ]
    .filter(Boolean)
    .join(', ');

  const panelSignature = storyboardPanelSignature(panel, {
    aspectRatio: requestedRatio,
    style,
  });
  const promptHash = createHash('sha256')
    .update(
      JSON.stringify({
        prompt,
        negativePrompt,
        referenceImagePaths,
        aspectRatio: requestedRatio,
        renderAspectRatio,
        style,
      }),
    )
    .digest('hex');

  return {
    prompt,
    negativePrompt,
    referenceImagePaths,
    subjectAssets,
    context,
    aspectRatio: requestedRatio,
    renderAspectRatio,
    letterboxed,
    panelSignature,
    promptHash,
  };
}
