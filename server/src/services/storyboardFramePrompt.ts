import { cameraViewpointSubject, effectivePlan } from '../domain/reframe.js';
import { madeWithCamera } from '../domain/shotBundleReadiness.js';
import { isBlackAndWhite, treatmentPhrases } from '../domain/treatmentPrompt.js';
import { computeStyleHash } from '../domain/styleTreatment.js';
import { describeLightRig } from '../domain/lightingRig.js';
import { rehearsalCameraYawDeg } from './rehearsalContext.js';
import { activeScenes, activePrevis, activeShot, withPrevis } from '../domain/activeChoices.js';
import { createHash } from 'node:crypto';
import { FIRST_LOOK, orderedCast, planCast, sceneLocationId, shotPlaceId, type ResolvedAssetEntry } from '../domain/assets.js';
import { framePictures, pictureLines, type FramePicture, type FramePictureInput, type FramePictureRole, type FramePictures } from '../domain/framePictures.js';
import { canSkipPrevis, shotSpecFromPanel } from '../domain/shotSpec.js';
import { MAX_REFERENCE_IMAGES, type FrameRefinement, type SeenFrom } from '../domain/storyboard.js';
import type { StoryboardFrameStyle, ShotPlan } from '../domain/storyboard.js';
import {
  inCut,
  formatStoryboardCamera,
  shotPlanSignature,
} from '../domain/storyboard.js';
import {
  resolveStoryboardContext,
  type StoryboardSceneContext,
} from './storyboardContext.js';
import type { FilmProject, VersionNode } from './projectService.js';
import { treatmentReferences, effectiveTreatmentTrace, type TreatmentFieldSource } from '../domain/treatment.js';
import { recordEvent } from '../observability/trace.js';
import { nonEmptySections, placeSections, type PromptSection, type PromptSource, type ReferenceImageTrace } from '../domain/promptProvenance.js';
import { approvedKeyframes } from '../domain/shotBundleReadiness.js';
import type { KeyframeEnd } from '../domain/storyboard.js';

export interface StoryboardFramePromptInput {
  project: FilmProject;
  node: VersionNode;
  panel: ShotPlan;
  style: StoryboardFrameStyle;
  supportedAspectRatios: string[];
  /** Override from the request (unsaved HUD state); defaults to the node/project ratio. */
  aspectRatio?: string;
  /** Previs render the image must be drawn over: makes this a keyframe prompt. See `resolveShotComposition`. */
  keyframe?: boolean;
  which?: KeyframeEnd;
  shot?: VersionNode;
  before?: string;
  frameDirection?: string;
  refinement?: FrameRefinement;
  composition?: KeyframeComposition;
  /** How many pictures the model takes (`referenceLimit`). Without it, as many as any model does. */
  referenceLimit?: number;
}

export interface KeyframeComposition {
  /** Project-relative path of the previs frame. */
  path: string;
  rehearsalId: string;
  cameraId?: string;
  cameraNumber?: number;
  previsNodeId: string;
  which: KeyframeEnd;
  /** The frame shows a finished 3D set, whose buildings and signs are the design and not stand-in shapes. */
  detailedPlace?: boolean;
}

/** Words that tell the image model to treat reference image 1 as the composition and the rest as identity. */
export const COMPOSITION_INSTRUCTION =
  'Reference image 1 is the composition guide, a rough previs render of this exact shot: match this composition, camera position and subject placement exactly; render in the project style. Do not copy its grey proxy shapes, flat shading or placeholder faces; replace them with the real subjects, materials and light.';

/** For a frame staged inside a finished 3D set: only the performers are placeholders there. */
export const DETAILED_PLACE_INSTRUCTION =
  'Reference image 1 is the composition guide, a 3D previs render of this exact shot inside the finished set: match this composition, camera position and subject placement exactly; render in the project style. Keep the set as designed: the same buildings, doors, windows, signs and their lettering, street furniture and props, in the same places and shapes. Do not add, remove or redesign any of them; only give them real materials and light. The people, animals and vehicles are plain stand-ins: replace them with the real subjects in the same position, size and pose.';

export function resolveShotComposition(project: FilmProject, shot: VersionNode, which: KeyframeEnd): KeyframeComposition | undefined {
  const previs = project.nodes[shot.parentId ?? ''];
  if (previs?.stage !== 'previs') return;
  const rehearsal = shot.sourceRehearsal;
  const url = which === 'end' ? rehearsal?.frames?.endUrl : rehearsal?.frames?.startUrl;
  if (!rehearsal || !url || !isLocalProjectPath(url)) return undefined;
  const staged = rehearsal.context?.builtPlace;
  const detailedPlace = staged && project.builtPlaces?.[staged.placeId]?.versions.find(version => version.id === staged.versionId)?.kind === 'detail';
  return { path: url.replace(/^\.\//, '').replace(/^\/+/, ''), rehearsalId: rehearsal.id, ...madeWithCamera(rehearsal), previsNodeId: previs.id, which, ...(detailedPlace ? { detailedPlace } : {}) };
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
  styleHash: string;
  promptHash: string;
  /** Which node/field produced each piece of `prompt`, in order, with offsets into the final prompt. */
  sections: PromptSection[];
  /** Every reference image considered, whether it was used, and why not. */
  referenceTrace: ReferenceImageTrace[];
  /** Set for frames of a shot, never for sketches: what they are made from. */
  pictures?: FramePictures;
  /** Set for keyframes: the previs frame that fixes the composition (always `referenceImagePaths[0]`). */
  composition?: KeyframeComposition;
  /** Set when Treatment references were skipped (e.g. because of a scene visual look shift). */
  styleFramesSkippedReason?: 'scene-look-shift';
}

const SKETCH_REFERENCE_NOTE = `Use the supplied reference images to keep subjects, wardrobe, and environment consistent.`;
const DEFAULT_RATIO = '16:9';
/** Worded for any number of images, so how many had room does not change the prompt or its hash. */
export const STYLE_REFERENCE_NOTE =
  'Style reference images set the look (colour, contrast, grain, light). Match their rendering, not their content or composition.';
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

/** The shot's viewpoint decides: a title or move that mentions POV does not make a panel a point-of-view shot. */
function isPointOfViewPanel(panel: { seenFrom?: SeenFrom | 'straight' }): boolean {
  return panel.seenFrom === 'eyes';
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
 * shot's cast in its given order (`orderedCast`).
 */
export function orderReferenceImages(
  explicitReference: string | undefined,
  subjectAssets: ResolvedAssetEntry[],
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
  panel: ShotPlan,
  style: StoryboardFrameStyle,
  keyframe = false,
): string[] {
  const scene = project.scenes.find((candidate) => candidate.id === node.sceneId);
  const order = (board: VersionNode) => project.scenes.find((candidate) => candidate.id === board.sceneId)?.order ?? Infinity;
  const boards = Object.values(project.nodes)
    .filter((board) => board.stage === 'scene' && board.id !== node.id && board.sceneId &&
      (!scene || project.scenes.find((candidate) => candidate.id === board.sceneId)?.scriptId === scene.scriptId))
    .concat(node)
    .sort((left, right) => order(left) - order(right));
  const place = (board: VersionNode, entry: ShotPlan) => entry.locationId ?? sceneLocationId(project, board);
  // Panel ids are only unique within a storyboard (every board has a pnl-1), so match on board and panel.
  const film = boards.flatMap(board => (board.shotList ?? []).map(entry => {
    const approved = approvedKeyframes(activeShot(project, board.id, entry.id))?.start;
    const sketch = (entry.frame?.style ?? style) === style ? entry.frame : undefined;
    return { board: board.id, id: entry.id, place: place(board, entry), frame: approved ?? (keyframe ? undefined : sketch) };
  }));
  const here = film.findIndex(entry => entry.board === node.id && entry.id === panel.id);
  const usable = (entry: (typeof film)[number]) => isLocalProjectPath(entry.frame?.mediaUrl);
  // Only earlier frames: the film is drawn in order, and a later frame changing must not affect this one.
  const before = here < 0 ? [] : film.slice(0, here);
  // A frame at the same place shows the right background; the nearest one elsewhere is the fallback.
  const at = place(node, panel);
  const recent = [...before].reverse().filter(usable);
  const nearest = recent.find(entry => (entry.board === node.id || panel.locationId) && entry.place === at) ?? recent[0];
  const anchor = before.find(usable);
  return [...new Set([nearest?.frame?.mediaUrl, anchor?.frame?.mediaUrl].filter((url): url is string => Boolean(url)))];
}

/** How many pictures a model takes at most. */
export function referenceLimit(capabilities: { imageToImage: boolean; multiReference: boolean }): number {
  return !capabilities.imageToImage ? 0 : capabilities.multiReference ? MAX_REFERENCE_IMAGES : 1;
}

/** Everything a shot's frame could be made from. `framePictures` decides what is. */
function keyframePictures({ project, scene, panel, filmed, subjectAssets, composition, refinement, earlierFrame, stylePath, limit }: {
  project: FilmProject; scene: VersionNode; panel: ShotPlan; /** As its camera films it. */ filmed: ShotPlan; subjectAssets: ResolvedAssetEntry[];
  composition?: KeyframeComposition; refinement?: FrameRefinement; earlierFrame?: string; stylePath?: string; limit: number;
}): FramePictureInput {
  const picture = (role: FramePictureRole, entry: ResolvedAssetEntry): FramePicture[] => {
    const url = entry.variant?.media?.mediaUrl;
    return isLocalProjectPath(url) ? [{
      role, path: normalizeReferencePath(url), name: entry.asset.name, ...(entry.variant.label && entry.variant.label !== FIRST_LOOK ? { detail: entry.variant.label } : {}),
      assetId: entry.asset.id, variantId: entry.variant.id,
    }] : [];
  };
  const placeId = shotPlaceId(project, scene, panel);
  const place = subjectAssets.find(({ asset }) => asset.id === placeId) ?? subjectAssets.find(({ asset }) => asset.category === 'environment');
  const spec = shotSpecFromPanel(filmed);
  return {
    ...(composition ? { camera: { role: 'camera' as const, path: composition.path, name: composition.cameraNumber ? `Camera ${composition.cameraNumber}` : 'Camera' } } : {}),
    ...(earlierFrame ? { earlierFrame: { role: 'earlier_frame' as const, path: earlierFrame, name: 'Earlier frame' } } : {}),
    location: place && picture('location', place)[0],
    picked: (refinement?.references ?? []).flatMap(({ assetId, variantId }) => {
      const asset = project.assets?.[assetId];
      const variant = asset?.variants.find(({ id }) => id === variantId);
      return asset && variant ? picture('picked', { asset, variant } as ResolvedAssetEntry) : [];
    }),
    people: subjectAssets.filter(({ asset }) => asset.category === 'character').flatMap((entry) => picture('person', entry)),
    things: subjectAssets.filter((entry) => entry !== place && entry.asset.category !== 'character').flatMap((entry) => picture('thing', entry)),
    ...(stylePath ? { style: { role: 'style' as const, path: normalizeReferencePath(stylePath), name: 'Film look' } } : {}),
    skipsLocation: spec.shotSize === 'ECU' || canSkipPrevis(spec),
    limit,
  };
}

const TRACE_KINDS = {
  other_end: 'continuity', shot_before: 'continuity', camera: 'composition', earlier_frame: 'continuity', location: 'cast', person: 'cast', thing: 'cast', picked: 'explicit', style: 'style',
} as const satisfies Record<FramePictureRole, ReferenceImageTrace['kind']>;

function tracePictures({ sent, noRoom, limit }: FramePictures): ReferenceImageTrace[] {
  const trace = ({ role, path, assetId }: FramePicture) => ({ path, kind: TRACE_KINDS[role], ...(assetId ? { assetId } : {}) });
  return [
    ...sent.map((picture) => ({ ...trace(picture), used: true })),
    ...noRoom.map((picture) => ({ ...trace(picture), used: false, reason: limitReason(limit) })),
  ];
}

const limitReason = (limit: number) => limit === 0 ? 'provider does not accept reference images'
  : limit === 1 ? 'provider accepts at most 1 reference image' : `over the ${limit}-image budget`;

/**
 * A sketch's pictures: the cast in its order, then earlier drawings of the film. Without drawings to look at, each panel
 * invents its own faces and cars, so one slot is kept for the nearest: cast sheets cannot show who holds what.
 */
function sketchReferences(panel: ShotPlan, subjectAssets: ResolvedAssetEntry[], candidateFrames: string[], limit: number) {
  const cast = orderReferenceImages(panel.reference, subjectAssets);
  const assets = cast.slice(0, MAX_REFERENCE_IMAGES - Number(candidateFrames.length > 0));
  const frames = candidateFrames.filter((url) => !assets.includes(url)).slice(0, MAX_REFERENCE_IMAGES - assets.length);
  const paths = [...assets, ...frames].slice(0, limit);
  const trace = traceReferences(panel.reference, subjectAssets, cast, assets, candidateFrames, frames)
    .map((entry) => entry.used && !paths.includes(entry.path) ? { ...entry, used: false, reason: limitReason(limit) } : entry);
  return { cast, paths, trace, assetCount: assets.length, frameCount: frames.length };
}

export function buildStoryboardFramePrompt(input: StoryboardFramePromptInput): StoryboardFramePrompt {
  const { project, node, panel, style } = input;
  const context = resolveStoryboardContext(project, node, panel.locationId);
  const requestedRatio = input.aspectRatio?.trim() || context.aspectRatio || DEFAULT_RATIO;
  const { renderAspectRatio, letterboxed } = pickProviderAspectRatio(
    requestedRatio,
    input.supportedAspectRatios,
  );

  const subjectAssets = orderedCast(planCast(project, node, panel));
  const composition = input.composition;
  const keyframe = input.keyframe || !!composition;
  const directionNode = keyframe ? input.shot ?? activeShot(project, node.id, panel.id) ?? node : node;
  const rehearsal = composition ? directionNode.sourceRehearsal : undefined;
  const filmed = effectivePlan(panel, rehearsal?.camera);
  const viewpointSubject = cameraViewpointSubject(project.assets, filmed, rehearsal?.blocking);
  const referenceLimit = input.referenceLimit ?? MAX_REFERENCE_IMAGES;
  const styleResult = keyframe ? treatmentReferences(project, directionNode) : { images: [] };
  if (keyframe && styleResult.skippedReason) {
    recordEvent('style_frames.skipped', {
      reason: styleResult.skippedReason,
      ...(styleResult.treatmentNodeId ? { treatmentNodeId: styleResult.treatmentNodeId } : {}),
    });
  }
  const frameDirection = input.refinement?.direction ?? input.frameDirection;
  const candidateFrames = continuityReferenceFrames(project, node, panel, style, keyframe).map(normalizeReferencePath);

  const pictureInput = keyframe ? keyframePictures({
    project, scene: node, panel, filmed, subjectAssets, composition, refinement: input.refinement,
    earlierFrame: candidateFrames[0], stylePath: styleResult.images.map((image) => image.path).find(isLocalProjectPath), limit: referenceLimit,
  }) : undefined;
  if (pictureInput) {
    const start = input.which === 'end' && workingPicture(input.shot, 'start');
    if (start && isLocalProjectPath(start)) pictureInput.otherEnd = { role: 'other_end', name: 'How it starts', path: start };
    if (input.refinement?.shotBefore && input.before && isLocalProjectPath(input.before)) {
      pictureInput.shotBefore = { role: 'shot_before', name: 'The shot before', path: input.before };
      if (pictureInput.earlierFrame?.path === input.before) delete pictureInput.earlierFrame;
    }
  }
  const pictures = pictureInput && framePictures(pictureInput);
  const sketch = pictures ? undefined : sketchReferences(panel, subjectAssets, candidateFrames, referenceLimit);
  const referenceImagePaths = pictures ? pictures.sent.map(({ path }) => path) : sketch!.paths;
  const referenceTrace = pictures ? tracePictures(pictures) : sketch!.trace;

  // Drawn over an approved camera's picture, a frame has that camera's light, whatever the scene's light is by now.
  const adopted = composition && directionNode.sourceRehearsal;
  const environment = adopted?.context && context.environment
    ? { ...context.environment, lightRig: adopted.context.scene.environment?.lightRig } : context.environment;
  const continuity = context.continuity;
  const directionTrace = effectiveTreatmentTrace(project, directionNode);
  const direction = directionTrace.treatment;
  context.direction = direction;

  // Scene blocking and continuity describe the whole scene. Panels drawn with all of it pull later events (a rescue,
  // an extraction) into earlier frames, so the start state goes only to the opening panel, the end state only to the
  // closing one, and the layout is framed as orientation rather than content.
  const scenePanels = node.shotList ?? [];
  const panelIndex = scenePanels.findIndex((entry) => entry.id === panel.id);
  const opensScene = panelIndex <= 0;
  const closesScene = panelIndex < 0 || panelIndex === scenePanels.length - 1;

  const subjectDescriptions = subjectAssets
    .slice(0, 8)
    .map(describeSubject)
    .filter(Boolean);

  // Each section names its owner so a trace can show which stage put which words into the prompt.
  const sceneId = context.sceneNode?.id;
  const panelPath = (field: string) => `shotList[${panel.id}].${field}`;
  const fromPanel = (field: string): PromptSource => ({ stage: 'scene', nodeId: node.id, path: panelPath(field) });
  const fromScene = (field: string): PromptSource => ({ stage: 'scene', nodeId: sceneId, path: `artifacts.${field}` });
  const directionSources = new Map(directionTrace.fields.map((field) => [field.field, field]));
  const fromDirection = (...fields: TreatmentFieldSource['field'][]): PromptSource => {
    const found = fields.map((field) => directionSources.get(field)).filter((entry): entry is TreatmentFieldSource => Boolean(entry));
    return {
      stage: 'treatment',
      path: fields.map((field) => `treatment.${field}`).join(','),
      ...(found[0]?.nodeId ? { nodeId: found[0].nodeId } : {}),
      ...(found.length ? { via: found.map((entry) => `${entry.field}:${entry.via}${entry.nodeId ? `@${entry.nodeId}` : ''}`).join(' ') } : {}),
    };
  };
  const ratioSource: PromptSource = input.aspectRatio?.trim()
    ? { stage: 'request', path: 'aspectRatio' }
    : node.artifacts?.metadata?.aspectRatio
      ? { stage: 'scene', nodeId: node.id, path: 'artifacts.metadata.aspectRatio' }
      : { stage: 'project', path: project.aspectRatio ? 'aspectRatio' : 'default' };

  // A keyframe is the video's first frame, so it is drawn in the film's own look, never as a board sketch.
  const treatment = project.styleTokens?.imageTreatment as { renderStyle?: string } | undefined;
  const keyframeLead = keyframe
    ? [
      `Final-look keyframe, the ${composition?.which === 'end' ? 'last' : 'first'} frame of the shot's video`,
      treatment?.renderStyle ? `, ${treatment.renderStyle.replace(/_/g, ' ')} rendering` : '',
      isBlackAndWhite(direction) ? ', black-and-white' : '',
      ', finished materials and lighting, no text or captions.',
    ].join('')
    : '';
  const specSections = nonEmptySections([
    keyframe
      ? { key: 'style_lead', text: keyframeLead, source: { stage: 'treatment', path: 'treatment.lookWords + treatment.palette' } }
      : { key: 'style_lead', text: STYLE_LEADS[style], source: { stage: 'system', path: `STYLE_LEADS.${style}` } },
    {
      key: 'composition_reference',
      text: composition ? (composition.detailedPlace ? DETAILED_PLACE_INSTRUCTION : COMPOSITION_INSTRUCTION) : '',
      source: { stage: 'shot', nodeId: directionNode.id, path: `sourceRehearsal.frames.${composition?.which ?? 'start'}Url`, note: `rehearsal ${composition?.rehearsalId ?? ''}` },
    },
    { key: 'aspect_ratio', text: `Frame aspect ratio: ${requestedRatio}.`, source: ratioSource },
    { key: 'framing', text: `Framing: ${formatStoryboardCamera(filmed, viewpointSubject)}${panel.travel ? ` (Travel ${panel.travel})` : ''}${panel.lookTarget ? ` (Look target ${panel.lookTarget})` : ''}${panel.look ? ` (Look ${panel.look})` : ''}.`, source: fromPanel('shotSize,seenFrom,lens,movement,look,lookTarget,travel') },
    { key: 'label', text: !keyframe && panel.label ? `Panel: ${panel.label}.` : '', source: fromPanel('label') },
    { key: 'pov_rule', text: isPointOfViewPanel(filmed) ? POV_RULE : '', source: { stage: 'system', path: 'POV_RULE', nodeId: node.id, note: 'POV viewpoint' } },
    { key: 'frame_direction', text: keyframe && frameDirection?.trim() ? `Frame direction: ${frameDirection.trim()}` : '', source:{stage:'request',path:'direction'} },
    { key: 'action', text: panel.action ? `Action beat: ${panel.action}.` : '', source: fromPanel('action') },
    { key: 'notes', text: panel.notes ? `Composition notes: ${panel.notes}.` : '', source: fromPanel('notes') },
    { key: 'location', text: environment?.location ? `Location: ${environment.location}.` : '', source: { ...fromScene('artifacts.scriptSceneId'), note: 'Script scene location Asset' } },
    { key: 'time_weather', text: environment?.timeAndWeather ? `Time & weather: ${environment.timeAndWeather}.` : '', source: { ...fromScene('environment.weather'), note: 'Script time of day + Scene weather' } },
    { key: 'practicals', text: environment?.practicals ? `Practical lights in the set: ${environment.practicals}.` : '', source: fromScene('environment.practicals') },
    {
      key: 'light_rig',
      text: environment?.lightRig ? `Light rig: ${describeLightRig(environment.lightRig, composition ? rehearsalCameraYawDeg(adopted) : undefined)}.` : '',
      // Light comes from the Previs rig and the Treatment only.
      source: adopted ? { stage: 'shot', nodeId: directionNode.id, path: 'sourceRehearsal.context.scene.environment.lightRig', note: 'camera-relative to the approved rehearsal camera' } : { stage: 'previs', nodeId: sceneId ? activePrevis(project, sceneId)?.id : undefined, path: panel.locationId ? `places.${panel.locationId}.lightRig` : 'lightRig', note: 'scene-relative' },
    },
    { key: 'entering_state', text: opensScene && continuity?.enteringState ? `Continuity entering state: ${continuity.enteringState}.` : '', source: { ...fromScene('continuity.enteringState'), note: 'opening panel only' } },
    { key: 'exiting_state', text: closesScene && continuity?.exitingState ? `Continuity exiting state: ${continuity.exitingState}.` : '', source: { ...fromScene('continuity.exitingState'), note: 'closing panel only' } },
    ...treatmentPhrases(direction)
      .filter(({ field }) => field !== 'pace' && field !== 'avoid')
      .filter(({ field }) => keyframe || ['feel', 'lookPresetId', 'lookWords'].includes(field))
      .map(({ field, text }) => ({ key: `treatment_${field}`, text: `${text}.`, source: fromDirection(field) })),
    {
      key: 'subjects',
      text: subjectDescriptions.length > 0 ? `Subjects/Assets in frame: ${subjectDescriptions.join(' | ')}.` : '',
      source: { stage: 'asset', path: 'assets[].coreDescription + variant.promptDelta', assetIds: subjectAssets.slice(0, 8).map((entry) => entry.asset.id), note: panel.subjectAssetIds?.length ? 'panel cast (subjectAssetIds)' : 'inherited asset pool' },
    },
    {
      key: 'reference_note',
      text: sketch?.assetCount ? SKETCH_REFERENCE_NOTE : '',
      source: { stage: 'system', path: 'reference_note', note: `${sketch?.assetCount} asset reference(s)` },
    },
  ]);
  const assembledPrompt = specSections.map((section) => section.text).join(' ');
  const continuityNote = sketch?.frameCount
    ? ' Earlier storyboard frames from this film are attached as continuity references: match their drawing style and colour treatment, the characters\' faces, hair and wardrobe, and the vehicle designs and colours. Take the composition, camera angle and action only from this prompt, not from those frames.'
    : '';
  const pictureNote = pictures?.sent.length ? ` ${pictureLines(pictures.sent)}`.trimEnd() : '';
  const closer = keyframe ? '' : STYLE_CLOSERS[style] ?? '';
  const limit = MAX_PROMPT_LENGTH - continuityNote.length - pictureNote.length - closer.length;
  const truncated = assembledPrompt.length > limit;
  const specPrompt = truncated ? `${assembledPrompt.slice(0, limit - 1)}…` : assembledPrompt;
  const prompt = specPrompt + closer + pictureNote + continuityNote;
  const sections = placeSections(specSections, ' ', truncated ? limit - 1 : assembledPrompt.length, [
    { key: 'style_closer', text: closer, source: { stage: 'system', path: `STYLE_CLOSERS.${style}` } },
    { key: 'picture_note', text: pictureNote, source: { stage: 'system', path: 'picture_note', note: `${pictures?.sent.length ?? 0} picture(s) sent` } },
    { key: 'continuity_note', text: continuityNote, source: { stage: 'system', path: 'continuity_note', note: `${sketch?.frameCount ?? 0} earlier frame(s) attached` } },
  ], specPrompt.length);

  const negativePrompt = [
    'text, watermark, subtitle, speech bubble, split panel, comic grid, collage',
    keyframe ? input.refinement?.negative : STYLE_NEGATIVES[style],
    ...(direction.avoid ?? []),
  ]
    .filter(Boolean)
    .join(', ');

  const styleHash = computeStyleHash(project.styleTokens);
  const panelSignature = shotPlanSignature(panel, {
    aspectRatio: requestedRatio,
    style,
    styleHash,
  });
  const promptHash = createHash('sha256')
    .update(
      JSON.stringify({
        prompt: specPrompt + closer,
        negativePrompt,
        // Earlier frames are context, not this panel's spec: redrawing a neighbour must not mark this frame stale. So the
        // list is worked out as if there were none, also where one takes a slot.
        referenceImagePaths: pictureInput
          ? framePictures({ ...pictureInput, earlierFrame: undefined, otherEnd: undefined, shotBefore: undefined }).sent.map(({ path }) => path)
          : sketch!.cast.slice(0, MAX_REFERENCE_IMAGES),
        ...(keyframe ? { treatmentNodeId: styleResult.treatmentNodeId ?? null } : {}),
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
    styleHash,
    promptHash,
    sections,
    referenceTrace,
    ...(pictures ? { pictures } : {}),
    ...(composition ? { composition } : {}),
    ...(styleResult.skippedReason ? { styleFramesSkippedReason: styleResult.skippedReason } : {}),
  };
}

function normalizeReferencePath(path: string) {
  return path.replace(/^\.\//, '').replace(/^\/+/, '');
}

/** Explain the reference image choice: every candidate, its origin, and whether the 4-slot budget kept it. */
function traceReferences(
  explicitReference: string | undefined,
  subjectAssets: ResolvedAssetEntry[],
  castReferences: string[],
  assetReferences: string[],
  candidateFrames: string[],
  continuityFrames: string[],
): ReferenceImageTrace[] {
  const origin = new Map<string, Pick<ReferenceImageTrace, 'kind' | 'assetId'>>();
  if (isLocalProjectPath(explicitReference)) origin.set(normalizeReferencePath(explicitReference), { kind: 'explicit' });
  for (const entry of subjectAssets) {
    const url = entry.variant?.media?.mediaUrl;
    if (isLocalProjectPath(url) && !origin.has(normalizeReferencePath(url))) origin.set(normalizeReferencePath(url), { kind: 'cast', assetId: entry.asset.id });
  }
  const traces: ReferenceImageTrace[] = castReferences.map((path) => ({
    path,
    ...(origin.get(path) ?? { kind: 'pool' as const }),
    used: assetReferences.includes(path),
    ...(assetReferences.includes(path)
      ? {}
      : {
          reason: `over the ${MAX_REFERENCE_IMAGES}-image budget (one slot kept for continuity)`,
        }),
  }));
  for (const path of candidateFrames) {
    if (traces.some((trace) => trace.path === path)) continue;
    traces.push({ path, kind: 'continuity', used: continuityFrames.includes(path), ...(continuityFrames.includes(path) ? {} : { reason: 'no slot left after cast references' }) });
  }
  return traces;
}

function workingPicture(shot: VersionNode | undefined, which: KeyframeEnd) {
  const keys = shot?.keyframes;
  const list = keys?.takes.filter(frame => frame.which === which) ?? [];
  return (list.find(frame => frame.id === keys?.selection[`${which}FrameId`]) ?? list.at(-1))?.mediaUrl;
}

function previousPicture(project: FilmProject, node: VersionNode, panel: ShotPlan) {
  const order = (board: VersionNode) => project.scenes.find(scene => scene.id === board.sceneId)?.order ?? Infinity;
  const boards = activeScenes(project, node.parentId ?? '').filter(board => board.sceneId !== node.sceneId);
  const film = [...boards, node].sort((a, b) => order(a) - order(b))
    .flatMap(board => (board.shotList ?? []).filter(inCut).map(plan => ({ board, plan })));
  const index = film.findIndex(row => row.board.id === node.id && (row.plan.id === panel.id ||
    (panel.coverageGroupId && panel.coverageGroupId === row.plan.coverageGroupId)));
  if (index <= 0) return;
  const previous = film[index - 1];
  const shot = activeShot(project, previous.board.id, previous.plan.id);
  const approved = approvedKeyframes(shot);
  return approved?.end?.mediaUrl ?? approved?.start?.mediaUrl ??
    (shot?.keyframes?.endFrame === 'wanted' ? workingPicture(shot, 'end') : undefined) ?? workingPicture(shot, 'start');
}

// The prompt uses opening/closing state and earlier frames across boards. For a
// single alternate render, substitute it at its beat without adding another cut.
// A Shot's own frame uses the light, cast and cameras of the Shot's Previs, whichever Previs is chosen now.
export function framePromptCut(source: FilmProject, node: VersionNode, panel: ShotPlan, shot?: VersionNode) {
  const project = withPrevis(source, source.nodes[shot?.parentId ?? '']);
  const nodes = { ...project.nodes };
  for (const board of Object.values(nodes)) {
    if (board.stage !== 'scene' || !board.shotList?.some(entry => entry.coverageGroupId)) continue;
    const shotList = board.shotList.filter(inCut).map(entry =>
      board.id === node.id && panel.coverageGroupId && entry.coverageGroupId === panel.coverageGroupId ? panel : entry);
    nodes[board.id] = { ...board, shotList };
  }
  return { project: { ...project, nodes }, node: nodes[node.id], shot, before: shot && previousPicture(project, node, panel) };
}
