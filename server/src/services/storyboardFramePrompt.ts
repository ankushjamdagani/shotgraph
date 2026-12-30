import { effectivePlan } from '../domain/reframe.js';
import { madeWithCamera } from '../domain/shotBundleReadiness.js';
import { isBlackAndWhite, treatmentPhrases } from '../domain/treatmentPrompt.js';
import { computeStyleHash } from '../domain/styleTreatment.js';
import { describeLightRig } from '../domain/lightingRig.js';
import { rehearsalCameraYawDeg } from './rehearsalContext.js';
import { activePrevis, activeShot, withPrevis } from '../domain/activeChoices.js';
import { createHash } from 'node:crypto';
import { orderedCast, planCast, sceneLocationId, type ResolvedAssetEntry } from '../domain/assets.js';
import { MAX_FINAL_CAST_IMAGES, MAX_REFERENCE_IMAGES } from '../domain/storyboard.js';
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
  frameDirection?: string;
  refinement?: import('../domain/storyboard.js').FrameRefinement;
  composition?: KeyframeComposition;
  /** Provider reference capabilities; when supplied, prompt sections and trace reflect post-cap references. */
  referenceCapabilities?: { imageToImage: boolean; multiReference: boolean };
}

export interface KeyframeComposition {
  /** Project-relative path of the previs frame. */
  path: string;
  rehearsalId: string;
  cameraId?: string;
  cameraNumber?: number;
  previsNodeId: string;
  which: KeyframeEnd;
  /** The frame shows a finished 3D place, whose buildings and signs are the design and not stand-in shapes. */
  detailedPlace?: boolean;
}

/** Words that tell the image model to treat reference image 1 as the composition and the rest as identity. */
export const COMPOSITION_INSTRUCTION =
  'Reference image 1 is the composition guide, a rough previs render of this exact shot: match this composition, camera position and subject placement exactly; render in the project style. Do not copy its grey proxy shapes, flat shading or placeholder faces; replace them with the real subjects, materials and light.';

/** For a frame staged inside a finished 3D place: only the performers are placeholders there. */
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
  /** Set for keyframes: the previs frame that fixes the composition (always `referenceImagePaths[0]`). */
  composition?: KeyframeComposition;
  /** Set when Treatment references were skipped (e.g. because of a scene visual look shift). */
  styleFramesSkippedReason?: 'scene-look-shift';
}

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

/** The shot type decides: a title or move that mentions POV does not make a panel a point-of-view shot. */
function isPointOfViewPanel(panel: { shotType?: string }): boolean {
  return panel.shotType === 'POV';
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
  const context = resolveStoryboardContext(project, node, panel.locationId);
  const requestedRatio = input.aspectRatio?.trim() || context.aspectRatio || DEFAULT_RATIO;
  const { renderAspectRatio, letterboxed } = pickProviderAspectRatio(
    requestedRatio,
    input.supportedAspectRatios,
  );

  const subjectAssets = orderedCast(planCast(project, node, panel));
  // Without frames to look at, each panel invents its own faces, cars and rendering; earlier frames of this film
  // anchor them. Cast and explicit references come first, since they are what the director chose, but one slot is
  // kept for the nearest earlier frame: cast sheets cannot show the story's state (who holds the engine, what is
  // strapped to which hood), and a fully cast panel otherwise loses it.
  const composition = input.composition;
  const keyframe = input.keyframe || !!composition;
  const directionNode = keyframe ? activeShot(project, node.id, panel.id) ?? node : node;
  const styleResult = keyframe ? treatmentReferences(project, directionNode) : { images: [] };
  if (keyframe && styleResult.skippedReason) {
    recordEvent('style_frames.skipped', {
      reason: styleResult.skippedReason,
      ...(styleResult.treatmentNodeId ? { treatmentNodeId: styleResult.treatmentNodeId } : {}),
    });
  }
  const stylePaths = styleResult.images
    .filter((image) => isLocalProjectPath(image.path))
    .map((image) => normalizeReferencePath(image.path));

  const candidateFrames = continuityReferenceFrames(project, node, panel, style, keyframe)
    .map((url) => url.replace(/^\.\//, '').replace(/^\/+/, ''));
  const frameDirection=input.refinement?.direction ?? input.frameDirection;
  const chosen=(input.refinement?.references ?? []).flatMap(({assetId,variantId})=>{
    const path=project.assets?.[assetId]?.variants.find(v=>v.id===variantId)?.media?.mediaUrl;
    return path && isLocalProjectPath(path) ? [path] : [];
  });
  const castReferences = [...new Set([...chosen,...orderReferenceImages(panel.reference, subjectAssets)])]
    .filter((path) => path !== composition?.path);
  const assetReferences = keyframe
    ? castReferences.slice(0, MAX_FINAL_CAST_IMAGES)
    : castReferences.slice(
        0,
        composition ? MAX_REFERENCE_IMAGES - 1
          : candidateFrames.length > 0 ? MAX_REFERENCE_IMAGES - 1 : MAX_REFERENCE_IMAGES,
      );
  const styleCandidates = stylePaths.filter((path) => path !== composition?.path && !assetReferences.includes(path));
  const freeSlots = MAX_REFERENCE_IMAGES - Number(!!composition) - assetReferences.length;
  // Without a composition frame, the nearest earlier frame keeps one slot: style references cannot show the story's state.
  const keepsContinuity = !composition
    && candidateFrames.some((url) => !assetReferences.includes(url) && !styleCandidates.includes(url));
  const styleReferences = styleCandidates.slice(0, Math.max(0, freeSlots - Number(keepsContinuity)));
  const continuityFrames = keyframe && composition
    ? []
    : candidateFrames
        .filter((url) => !assetReferences.includes(url) && !styleCandidates.includes(url))
        .slice(0, Math.max(0, freeSlots - styleReferences.length));
  const candidatePaths = [
    ...(composition ? [composition.path] : []),
    ...assetReferences,
    ...styleReferences,
    ...continuityFrames,
  ];
  const referenceImagePaths = input.referenceCapabilities
    ? capReferenceImages(candidatePaths, input.referenceCapabilities)
    : candidatePaths;
  const styleSent = styleReferences.some((path) => referenceImagePaths.includes(path));
  const capReason = input.referenceCapabilities
    ? !input.referenceCapabilities.imageToImage
      ? 'provider does not accept reference images'
      : 'provider accepts at most 1 reference image'
    : undefined;
  const baseTraces = [
    ...(composition ? [{ path: composition.path, kind: 'composition' as const, used: true }] : []),
    ...traceReferences(panel.reference, subjectAssets, castReferences, assetReferences, candidateFrames, continuityFrames, keyframe ? 2 : undefined),
    ...styleCandidates.map((path) => ({
      path,
      kind: 'style' as const,
      used: styleReferences.includes(path),
      ...(styleReferences.includes(path) ? {} : { reason: `over the ${MAX_REFERENCE_IMAGES}-image budget` }),
    })),
  ];
  const referenceTrace = baseTraces.map((entry) =>
    entry.used && !referenceImagePaths.includes(entry.path)
      ? { ...entry, used: false, ...(capReason ? { reason: capReason } : {}) }
      : entry,
  );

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
    { key: 'framing', text: `Framing: ${formatStoryboardCamera(composition ? effectivePlan(panel, directionNode.sourceRehearsal?.camera) : panel)}${panel.travel ? ` (Travel ${panel.travel})` : ''}${panel.lookTarget ? ` (Look target ${panel.lookTarget})` : ''}${panel.look ? ` (Look ${panel.look})` : ''}.`, source: fromPanel('shotSize,lens,movement,look,lookTarget,travel') },
    { key: 'label', text: !keyframe && panel.label ? `Panel: ${panel.label}.` : '', source: fromPanel('label') },
    { key: 'pov_rule', text: isPointOfViewPanel(keyframe ? { ...panel, label: undefined } : panel) ? POV_RULE : '', source: { stage: 'system', path: 'POV_RULE', nodeId: node.id, note: 'POV viewpoint' } },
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
      text: assetReferences.length > 0 ? (composition ? `Reference images 2 to ${assetReferences.length + 1} show the real subjects, wardrobe and environment: keep them consistent.` : `Use the supplied reference images to keep subjects, wardrobe, and environment consistent.`) : '',
      source: { stage: 'system', path: 'reference_note', note: `${assetReferences.length} asset reference(s)` },
    },
    {
      key: 'style_reference',
      text: styleSent ? STYLE_REFERENCE_NOTE : '',
      source: { stage: 'treatment', nodeId: styleResult.treatmentNodeId, path: 'images' },
    },
  ]);
  const assembledPrompt = specSections.map((section) => section.text).join(' ');
  const continuityNote = continuityFrames.length > 0
    ? ' Earlier storyboard frames from this film are attached as continuity references: match their drawing style and colour treatment, the characters\' faces, hair and wardrobe, and the vehicle designs and colours. Take the composition, camera angle and action only from this prompt, not from those frames.'
    : '';
  const closer = keyframe ? '' : STYLE_CLOSERS[style] ?? '';
  const limit = MAX_PROMPT_LENGTH - continuityNote.length - closer.length;
  const truncated = assembledPrompt.length > limit;
  const specPrompt = truncated ? `${assembledPrompt.slice(0, limit - 1)}…` : assembledPrompt;
  const prompt = specPrompt + closer + continuityNote;
  const sections = placeSections(specSections, ' ', truncated ? limit - 1 : assembledPrompt.length, [
    { key: 'style_closer', text: closer, source: { stage: 'system', path: `STYLE_CLOSERS.${style}` } },
    { key: 'continuity_note', text: continuityNote, source: { stage: 'system', path: 'continuity_note', note: `${continuityFrames.length} earlier frame(s) attached` } },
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
        // Continuity frames are context, not this panel's spec: redrawing a neighbour must not mark this frame stale.
        // The uncapped cast and style lists, so whether earlier frames exist (and take a slot) does not change it either.
        referenceImagePaths: [...(composition ? [composition.path] : []), ...castReferences.slice(0, MAX_REFERENCE_IMAGES), ...(styleSent ? styleCandidates : [])],
        ...(keyframe ? {
          treatmentNodeId: styleResult.treatmentNodeId ?? null,
          referenceImageIds: styleResult.images.map((frame) => frame.id),
        } : {}),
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
  castCap?: number,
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
          reason: castCap !== undefined
            ? `over the ${castCap}-cast budget for keyframes`
            : `over the ${MAX_REFERENCE_IMAGES}-image budget (one slot kept for continuity)`,
        }),
  }));
  for (const path of candidateFrames) {
    if (traces.some((trace) => trace.path === path)) continue;
    traces.push({ path, kind: 'continuity', used: continuityFrames.includes(path), ...(continuityFrames.includes(path) ? {} : { reason: 'no slot left after cast references' }) });
  }
  return traces;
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
  return { project: { ...project, nodes }, node: nodes[node.id] };
}
