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
    'Black-and-white cinematic storyboard drawing: expressive graphite pencil linework and grey ink wash on off-white paper, greyscale only, crisp staging and readable silhouettes, no text or captions.',
  cinematic_frame:
    'Cinematic film still frame, photorealistic composition, natural optical depth of field, no text overlays.',
};

// The scene look, lighting and assets name colours in detail (sodium orange, teal, neon green) and outweigh a one-line
// style lead, so sketch frames came back as full-colour paintings. This closing rule says how to read those colours.
const STYLE_CLOSERS: Partial<Record<StoryboardFrameStyle, string>> = {
  storyboard_sketch:
    ' Rendering rule: draw this as a black-and-white pencil storyboard, not a painting or a photo. The colours named above describe light, mood and props: show them as greyscale values (bright against dark) and hatching. At most one accent colour, the subject\'s signature colour, may appear as a small glow or highlight; everything else stays grey.',
};

const STYLE_NEGATIVES: Partial<Record<StoryboardFrameStyle, string>> = {
  storyboard_sketch: 'full-colour painting, saturated colour, photorealistic render, digital painting, colour grading',
};

// A POV panel is drawn from inside the character's eyes. Without saying so, image models draw the character in
// frame, often copying the previous panel's composition from the continuity references.
const POV_RULE =
  'Point-of-view shot: draw exactly what the character sees through its own eyes, from its eye height. The character itself is not in frame (at most a beak, hand or wingtip at the frame edge), and only what lies in its line of sight appears; places from the scene geography behind it stay out of frame.';

function isPointOfViewPanel(panel: { shotSize?: string | null; movement?: string | null; label?: string | null }): boolean {
  return [panel.shotSize, panel.movement, panel.label].some((value) => /\bPOV\b|point[- ]of[- ]view/i.test(value ?? ''));
}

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

/**
 * Frames already drawn for this film that the new frame should stay consistent with: the nearest earlier panel (the
 * previous scene's last frame for a scene's first panel) and the film's first frame, as a style and cast anchor.
 * Only earlier frames in the same style count. The film's first frame has none: it sets the look.
 */
export function continuityReferenceFrames(
  project: FilmProject,
  node: VersionNode,
  panel: StoryboardPanel,
  style: StoryboardFrameStyle,
): string[] {
  const scene = project.scenes.find((candidate) => candidate.id === node.sceneId);
  const order = (board: VersionNode) => project.scenes.find((candidate) => candidate.id === board.sceneId)?.order ?? Infinity;
  const boards = Object.values(project.nodes)
    .filter((board) => board.stage === 'storyboard' && board.id !== node.id && board.sceneId &&
      (!scene || project.scenes.find((candidate) => candidate.id === board.sceneId)?.scriptId === scene.scriptId))
    .concat(node)
    .sort((left, right) => order(left) - order(right));
  // Panel ids are only unique within a storyboard (every board has a pnl-1), so match on board and panel.
  const film = boards.flatMap((board) => (board.storyboardPanels ?? []).map((entry) => ({ board: board.id, entry })));
  const here = film.findIndex(({ board, entry }) => board === node.id && entry.id === panel.id);
  const usable = ({ board, entry }: (typeof film)[number]) => !(board === node.id && entry.id === panel.id) &&
    isLocalProjectPath(entry.frame?.mediaUrl) && (entry.frame?.style ?? style) === style;
  // Only earlier frames: the film is drawn in order, and a later frame changing must not affect this one.
  const before = here < 0 ? [] : film.slice(0, here);
  const nearest = [...before].reverse().find(usable);
  const anchor = before.find(usable);
  return [...new Set([nearest?.entry.frame?.mediaUrl, anchor?.entry.frame?.mediaUrl].filter((url): url is string => Boolean(url)))];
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
  // Without frames to look at, each panel invents its own faces, cars and rendering; earlier frames of this film
  // anchor them. Cast and explicit references come first, since they are what the director chose, but one slot is
  // kept for the nearest earlier frame: cast sheets cannot show the story's state (who holds the engine, what is
  // strapped to which hood), and a fully cast panel otherwise loses it.
  const candidateFrames = continuityReferenceFrames(project, node, panel, style)
    .map((url) => url.replace(/^\.\//, '').replace(/^\/+/, ''));
  const castReferences = orderReferenceImages(panel.reference, subjectAssets, referencePool);
  const assetReferences = castReferences.slice(
    0,
    candidateFrames.length > 0 ? MAX_REFERENCE_IMAGES - 1 : MAX_REFERENCE_IMAGES,
  );
  const continuityFrames = candidateFrames
    .filter((url) => !assetReferences.includes(url))
    .slice(0, Math.max(0, MAX_REFERENCE_IMAGES - assetReferences.length));
  const referenceImagePaths = [...assetReferences, ...continuityFrames];

  const environment = context.environment;
  const blocking = context.blocking;
  const continuity = context.continuity;
  const direction = context.direction;

  // Scene blocking and continuity describe the whole scene. Panels drawn with all of it pull later events (a rescue,
  // an extraction) into earlier frames, so the start state goes only to the opening panel, the end state only to the
  // closing one, and the layout is framed as orientation rather than content.
  const scenePanels = node.storyboardPanels ?? [];
  const panelIndex = scenePanels.findIndex((entry) => entry.id === panel.id);
  const opensScene = panelIndex <= 0;
  const closesScene = panelIndex < 0 || panelIndex === scenePanels.length - 1;

  const subjectDescriptions = subjectAssets
    .slice(0, 8)
    .map(describeSubject)
    .filter(Boolean);

  const assembledPrompt = [
    STYLE_LEADS[style],
    `Frame aspect ratio: ${requestedRatio}.`,
    `Framing: ${formatStoryboardCamera(panel)}${panel.eyeline ? ` (Eyeline ${panel.eyeline})` : ''}.`,
    panel.label ? `Panel: ${panel.label}.` : '',
    isPointOfViewPanel(panel) ? POV_RULE : '',
    panel.beat ? `Action beat: ${panel.beat}.` : '',
    panel.dialogueCue ? `Dialogue/audio cue: ${panel.dialogueCue}.` : '',
    panel.notes ? `Composition & lighting notes: ${panel.notes}.` : '',
    environment?.locationLook ? `Location: ${environment.locationLook}.` : '',
    environment?.timeAndWeather ? `Time & weather: ${environment.timeAndWeather}.` : '',
    environment?.lightingSetup ? `Lighting: ${environment.lightingSetup}.` : '',
    blocking?.spatialLayout
      ? `Scene geography (covers the whole scene, for orientation only; draw just this panel's action beat, not events from other moments of the scene): ${blocking.spatialLayout}.`
      : '',
    blocking?.cameraAxisNote ? `Camera axis / 180-degree line: ${blocking.cameraAxisNote}.` : '',
    opensScene && continuity?.enteringState ? `Continuity entering state: ${continuity.enteringState}.` : '',
    closesScene && continuity?.exitingState ? `Continuity exiting state: ${continuity.exitingState}.` : '',
    direction.look ? `Visual look: ${direction.look}.` : '',
    direction.mood || direction.tone
      ? `Mood/Tone: ${[direction.mood, direction.tone].filter(Boolean).join(', ')}.`
      : '',
    direction.notes ? `Director notes: ${direction.notes}.` : '',
    subjectDescriptions.length > 0
      ? `Subjects/Assets in frame: ${subjectDescriptions.join(' | ')}.`
      : '',
    assetReferences.length > 0
      ? `Use the supplied reference images to keep subjects, wardrobe, and environment consistent.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');
  const continuityNote = continuityFrames.length > 0
    ? ' Earlier storyboard frames from this film are attached as continuity references: match their drawing style and colour treatment, the characters\' faces, hair and wardrobe, and the vehicle designs and colours. Take the composition, camera angle and action only from this prompt, not from those frames.'
    : '';
  const closer = STYLE_CLOSERS[style] ?? '';
  const limit = MAX_PROMPT_LENGTH - continuityNote.length - closer.length;
  const specPrompt = assembledPrompt.length > limit ? `${assembledPrompt.slice(0, limit - 1)}…` : assembledPrompt;
  const prompt = specPrompt + closer + continuityNote;

  const negativePrompt = [
    'text, watermark, subtitle, speech bubble, split panel, comic grid, collage',
    STYLE_NEGATIVES[style],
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
        prompt: specPrompt + closer,
        negativePrompt,
        // Continuity frames are context, not this panel's spec: redrawing a neighbour must not mark this frame stale.
        // The uncapped cast, so whether earlier frames exist (and take a slot) does not change it either.
        referenceImagePaths: castReferences.slice(0, MAX_REFERENCE_IMAGES),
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
