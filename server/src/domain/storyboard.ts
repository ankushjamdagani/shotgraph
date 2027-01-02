import { madeFromSchema } from './framePictures.js';
import { lensProjection } from './cameraPackage.js';
import { z } from 'zod';
import { lineageRefSchema } from './lineageRef.js';

export const COVERAGE_ROLES = ['master', 'two_shot', 'single', 'ots', 'reaction', 'insert', 'pov'] as const;
export type CoverageRole = typeof COVERAGE_ROLES[number];

export const SHOT_TYPES = ['EWS', 'WS', 'MS', 'MCU', 'CU', 'ECU', 'Insert'] as const;
export type ShotType = typeof SHOT_TYPES[number];
export const SHOT_SIZES = SHOT_TYPES;
export type StoryboardShotSize = ShotType;

export const SEEN_FROM = ['shoulder', 'eyes'] as const;
export type SeenFrom = typeof SEEN_FROM[number];
export type ShotViewpoint = 'standard' | 'pov' | 'ots';

/** The camera size and viewpoint a plan implies (seenFrom without a size frames at medium). */
export function shotFraming(
  shotType: ShotType | undefined,
  seenFrom?: 'straight' | SeenFrom,
): { shotSize?: StoryboardShotSize; viewpoint: ShotViewpoint } {
  const viewpoint: ShotViewpoint = seenFrom === 'shoulder' ? 'ots' : seenFrom === 'eyes' ? 'pov' : 'standard';
  const shotSize = shotType ?? (viewpoint !== 'standard' ? 'MS' : undefined);
  return { shotSize, viewpoint };
}

/** Whose shoulder or eyes a shot uses: whose shoulder the plan names, else the first shot subject, by its Asset name. */
export function shotViewpointSubject(
  assets: Record<string, { name: string }> | undefined,
  panel: Pick<ShotPlan, 'seenFrom' | 'subjectAssetIds'> & Partial<Pick<ShotPlan, 'action' | 'notes'>>,
): string | undefined {
  if (panel.seenFrom !== 'shoulder' && panel.seenFrom !== 'eyes') return undefined;
  if (panel.seenFrom === 'shoulder') {
    const said = `${panel.action ?? ''}. ${panel.notes ?? ''}`.match(/\bover ([^.,;:]{1,60}?)(?:[’']s?)? shoulder\b/i)?.[1].toLowerCase();
    const named = said && panel.subjectAssetIds?.map((id) => assets?.[id]?.name).find((name) => name && ` ${said} `.includes(` ${name.toLowerCase()} `));
    if (named) return named;
  }
  const first = panel.subjectAssetIds?.[0];
  return first ? assets?.[first]?.name : undefined;
}

export const coverageFramingForRole: Record<CoverageRole, { shotType: ShotType; seenFrom?: SeenFrom }> = {
  master: { shotType: 'WS' },
  two_shot: { shotType: 'MS' },
  single: { shotType: 'MCU' },
  ots: { shotType: 'MS', seenFrom: 'shoulder' },
  reaction: { shotType: 'CU' },
  insert: { shotType: 'Insert' },
  pov: { shotType: 'MS', seenFrom: 'eyes' },
};

export const STORYBOARD_FRAME_SOURCES = ['generated', 'imported'] as const;
export const FRAME_KINDS = ['storyboard', 'keyframe'] as const;
export const KEYFRAME_ENDS = ['start', 'end'] as const;
export type KeyframeEnd = typeof KEYFRAME_ENDS[number];

export const STORYBOARD_FRAME_STYLES = ['storyboard_sketch', 'cinematic_frame'] as const;
export type StoryboardFrameStyle = typeof STORYBOARD_FRAME_STYLES[number];

/**
 * A rendered or imported picture for a panel. `reference` on the panel stays an
 * *input* image; this record is the *output* and carries its own provenance so a
 * frame can be reproduced, versioned, or flagged stale.
 */
export const frameRefinementSchema = z.object({
  shotBefore: z.boolean().optional(),
  direction: z.string().trim().max(1000).optional(),
  negative: z.string().trim().max(500).optional(),
  references: z.array(z.object({assetId:z.string().min(1),variantId:z.string().min(1)}).strict()).max(2).optional(),
}).strict();
export type FrameRefinement = z.infer<typeof frameRefinementSchema>;

export const frameChangeSchema = z.object({
  frameId: z.string().min(1),
  direction: z.string().trim().max(1000).optional(),
  notes: z.array(z.object({
    x: z.number().min(0).max(1), y: z.number().min(0).max(1), text: z.string().trim().min(1).max(300),
  }).strict()).max(8),
}).strict();
export type FrameChange = z.infer<typeof frameChangeSchema>;

export const storyboardFrameSchema = z
  .object({
    id: z.string().min(1),
    mediaUrl: z.string().min(1).max(2000),
    source: z.enum(STORYBOARD_FRAME_SOURCES),
    providerId: z.string().trim().max(80).optional(),
    modelId: z.string().trim().max(200).optional(),
    workflowId: z.string().trim().max(200).optional(),
    style: z.enum(STORYBOARD_FRAME_STYLES).optional(),
    /** Requested panel ratio, e.g. "2.39:1". */
    aspectRatio: z.string().trim().max(40).optional(),
    /** Ratio actually requested from the provider, e.g. "16:9" when 2.39:1 is unsupported. */
    renderAspectRatio: z.string().trim().max(40).optional(),
    prompt: z.string().max(12000).optional(),
    /** Everything it was told to leave out: the app's own list, the film's and the user's. */
    negativePrompt: z.string().max(12000).optional(),
    promptHash: z.string().max(128).optional(),
    refinement: frameRefinementSchema.optional(),
    /** The pictures it was made from. Its files stay deletable: `mediaReferences` skips them. */
    madeFrom: madeFromSchema.optional(),
    changedFrom: frameChangeSchema.optional(),
    madeInSec: z.number().nonnegative().optional(),
    /** Signature of the panel inputs used for this frame; drives the stale badge. */
    panelSignature: z.string().max(160).optional(),
    styleHash: z.string().min(1).optional(),
    seed: z.number().int().optional(),
    /** Trace that generated this frame: `<project>/.studio/runs/<date>/<traceId>.jsonl` (or Langfuse). */
    traceId: z.string().max(64).optional(),
    contentHash: z.string().max(128).optional(),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    createdAt: z.string().min(1),
    /** Graph context this frame was generated from: `<project>/.studio/lineage/<snapshot>.json`. */
    lineage: lineageRefSchema.optional(),
    /** Shot takes are keyframes, with or without a composition. */
    kind: z.enum(FRAME_KINDS).optional(),
    /** Which end of the shot a keyframe pictures. */
    which: z.enum(KEYFRAME_ENDS).optional(),
    /** What fixed the composition of a keyframe. */
    compositionSource: z
      .object({
        kind: z.literal('previs'),
        rehearsalId: z.string().min(1),
        cameraId: z.string().optional(),
        cameraNumber: z.number().int().optional(),
        previsNodeId: z.string().min(1),
        frameUrl: z.string().min(1),
        which: z.enum(KEYFRAME_ENDS),
      })
      .strict()
      .optional(),
  })
  .strict();

const sketchSchema = storyboardFrameSchema.omit({ which: true, compositionSource: true, kind: true, madeFrom: true });

const frameIds = z.object({
  startFrameId: z.string().min(1).optional(),
  endFrameId: z.string().min(1).optional(),
}).strict();

export const shotKeyframesSchema = z.object({
  takes: z.array(storyboardFrameSchema.extend({ kind: z.literal('keyframe'), which: z.enum(KEYFRAME_ENDS) })),
  selection: frameIds,
  approval: frameIds.extend({
    startFrameId: z.string().min(1), approvedAt: z.string().min(1), styleConflictFingerprint: z.string().optional(),
    planSignature: z.string().optional(), rehearsalId: z.string().optional(), cameraId: z.string().optional(), cameraNumber: z.number().int().optional(), keptFor: z.string().optional(),
    /** `castSignature` of the shot when it was approved or kept. */
    castSignature: z.string().optional(),
  }).optional(),
  errors: z.object({ start: z.string().optional(), end: z.string().optional() }).strict().optional(),
  endFrame: z.enum(['none', 'wanted']).optional(),
}).strict();

export type ShotKeyframes = Omit<z.infer<typeof shotKeyframesSchema>, 'takes'> & { takes: StoryboardFrame[] };

export type StoryboardFrame = z.infer<typeof storyboardFrameSchema>;

// Changes inherit the original's signature. Imports have none, even after successive changes.
export const basedOnImport = (frame: StoryboardFrame) =>
  frame.source === 'imported' || Boolean(frame.changedFrom && !frame.panelSignature);

export const shotPlanSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().trim().max(160).optional(),
    aspectRatio: z.string().trim().min(1).max(40).optional(),
    action: z.string().max(2000).default(''),
    shotType: z.enum(SHOT_TYPES).optional(),
    seenFrom: z.enum(SEEN_FROM).optional(),
    lens: z.string().trim().max(60).optional(),
    movement: z.string().trim().max(80).optional(),
    transition: z.string().trim().max(40).optional(),
    coverageGroupId: z.string().trim().min(1).optional(),
    coverage: z.enum(COVERAGE_ROLES).optional(),
    coverageDefault: z.literal(true).optional(),
    beatIds: z.array(z.string().trim().min(1)).optional(),
    continuityBreaks: z.array(z.object({
      kind: z.enum(['look', 'travel', 'axis']),
      fromPlanId: z.string().min(1),
      factsFingerprint: z.string().min(1),
      note: z.string().trim().min(1),
      approvedAt: z.string().datetime(),
    }).strict()).optional(),
    lookTarget: z.string().trim().max(160).optional(),
    travel: z.string().trim().max(80).optional(),
    look: z.string().trim().max(80).optional(),
    notes: z.string().max(3100).default(''),
    duration: z.number().positive().max(300).optional(),
    /** Input image used to condition generation (asset frame, sketch, URL). Never the output. */
    reference: z.string().max(2000).optional(),
    referenceAssetId: z.string().trim().max(120).optional(),
    referenceVariantId: z.string().trim().max(120).optional(),
    /** Optional per-panel narrowing of the inherited asset pool. Empty = whole pool. */
    subjectAssetIds: z.array(z.string().min(1)).max(500).optional(),
    /** Where the shot happens: an environment Asset. Unset means the scene's own place. */
    locationId: z.string().trim().min(1).max(120).optional(),
    /** Current output frame. */
    frame: sketchSchema.optional(),
    frameTakes: z.array(sketchSchema).optional(),
    frameError: z.string().max(2000).optional(),
    endFrame: z.enum(['none', 'wanted']).optional(),
    /** True shoots straight from the plan, false requests a camera. Omit to follow the shot spec. */
    noCamera: z.boolean().optional(),
  })
  .strict();

export type ShotPlan = z.infer<typeof shotPlanSchema>;

export function inCut(panel: ShotPlan) {
  return !panel.coverageGroupId || !!panel.coverageDefault;
}

export function angleOptions(panels: readonly ShotPlan[], id: string) {
  const group = panels.find(panel => panel.id === id)?.coverageGroupId;
  return group ? panels.filter(panel => panel.coverageGroupId === group) : [];
}

export function addAngle(panels: ShotPlan[], source: ShotPlan, coverage: CoverageRole, id: string) {
  const coverageGroupId = source.coverageGroupId ?? source.id;
  const alternate: ShotPlan = {
    id, coverageGroupId, coverage, action: source.action, beatIds: source.beatIds,
    duration: source.duration, aspectRatio: source.aspectRatio, locationId: source.locationId,
    ...coverageFramingForRole[coverage], notes: '', label: coverage.replace('_', ' '),
  };
  return panels.flatMap(panel => panel.id !== source.id ? [panel] : [
    panel.coverageGroupId ? panel : { ...panel, coverageGroupId, coverageDefault: true as const }, alternate,
  ]);
}

// Keep a beat in its cut position when promoting an angle or moving its stack.
export function coverageStacks(panels: ShotPlan[]) {
  return panels.filter(inCut).map(lead => [
    lead, ...angleOptions(panels, lead.id).filter(panel => !inCut(panel)),
  ]);
}

export function makeDefault(panels: ShotPlan[], id: string) {
  return coverageStacks(panels).flatMap(stack => {
    const next = stack.find(panel => panel.id === id);
    if (!next || inCut(next)) return stack;
    return [{ ...next, coverageDefault: true as const },
      ...stack.filter(panel => panel !== next).map(panel => ({ ...panel, coverageDefault: undefined }))];
  });
}

export function validateCoverage(panels: ShotPlan[], previous: ShotPlan[] = []) {
  const fail = (message: string): never => { throw Object.assign(new Error(message), { statusCode: 400 }); };
  const ids = new Set(panels.map(panel => panel.id));
  if (ids.size !== panels.length) fail('Shot plan IDs must be unique.');
  const savedGroups = new Map(previous.map(panel => [panel.id, panel.coverageGroupId]));
  const groups = new Map<string, ShotPlan[]>();
  for (const panel of panels) {
    const group = panel.coverageGroupId;
    if (savedGroups.get(panel.id) && savedGroups.get(panel.id) !== group) fail('A coverage group ID cannot change.');
    if (!group) {
      if (panel.coverageDefault) fail('A default angle needs a coverage group.');
      continue;
    }
    const members = groups.get(group) ?? [];
    members.push(panel);
    groups.set(group, members);
  }
  const promote = new Set<string>();
  for (const [group, members] of groups) {
    if (panels.some(panel => panel.id === group && !panel.coverageGroupId)) fail('Coverage group conflicts with a standalone panel.');
    const defaults = members.filter(inCut);
    if (!defaults.length && previous.some(panel => panel.coverageGroupId === group && panel.coverageDefault && !ids.has(panel.id))) {
      promote.add(members[0].id);
    } else if (defaults.length !== 1) fail('Each coverage group needs exactly one default angle.');
  }
  // A group left with one angle is no longer coverage: the panel stands alone again.
  const single = new Set([...groups].filter(([, members]) => members.length === 1).map(([group]) => group));
  return panels.map(panel => {
    if (panel.coverageGroupId && single.has(panel.coverageGroupId)) {
      const { coverageGroupId: _group, coverageDefault: _default, ...rest } = panel;
      return rest;
    }
    return promote.has(panel.id) ? { ...panel, coverageDefault: true as const } : panel;
  });
}

export interface ShotPlanSignatureOptions {
  aspectRatio?: string;
  style?: string;
  styleHash?: string;
}

function fnv1a(input: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * Stable, dependency-free signature of the inputs that materially change a frame.
 * Deliberately ignores timing/transition/label, which do not affect the picture.
 * Kept in the shared domain file so client and server compute the same value.
 */
export function shotPlanSignature(
  panel: Pick<
    ShotPlan,
    | 'coverage'
    | 'action'
    | 'shotType'
    | 'seenFrom'
    | 'lens'
    | 'movement'
    | 'look' | 'lookTarget' | 'travel'
    | 'notes'
    | 'reference'
    | 'referenceAssetId'
    | 'referenceVariantId'
    | 'subjectAssetIds'
    | 'locationId'
  >,
  options: ShotPlanSignatureOptions = {},
): string {
  const payload = JSON.stringify({
    coverage: panel.coverage,
    action: panel.action ?? '',
    shotType: panel.shotType ?? '',
    seenFrom: panel.seenFrom ?? '',
    lens: panel.lens ?? '',
    movement: panel.movement ?? '',
    look: panel.look ?? '',
    lookTarget: panel.lookTarget ?? '',
    travel: panel.travel ?? '',
    notes: panel.notes ?? '',
    reference: panel.reference ?? '',
    referenceAssetId: panel.referenceAssetId ?? '',
    referenceVariantId: panel.referenceVariantId ?? '',
    // In order: the first is whose shoulder or eyes the camera uses. None at all (everyone) differs from an empty list.
    subjectAssetIds: panel.subjectAssetIds ?? null,
    locationId: panel.locationId,
    aspectRatio: options.aspectRatio?.trim() ?? '',
    style: options.style ?? '',
    styleHash: options.styleHash ?? '',
  });
  return `sbf_${fnv1a(payload)}`;
}

/**
 * True when a generated frame no longer matches the panel inputs. Imported frames
 * are user assets and are never considered stale.
 */
export function isStoryboardFrameStale(
  panel: Pick<ShotPlan, 'frame' | 'coverage' | 'action' | 'shotType' | 'seenFrom' | 'lens' | 'movement' | 'look' | 'lookTarget' | 'travel' | 'notes' | 'reference' | 'referenceAssetId' | 'referenceVariantId' | 'subjectAssetIds' | 'locationId'>,
  options: ShotPlanSignatureOptions = {},
): boolean {
  return isFrameStale(panel, panel.frame, options);
}

export function isFrameStale(
  panel: Parameters<typeof shotPlanSignature>[0],
  frame: StoryboardFrame | undefined,
  options: ShotPlanSignatureOptions = {},
): boolean {
  if (!frame || basedOnImport(frame) || frame.source !== 'generated') return false;
  if (!frame.panelSignature) return true;
  return (
    frame.panelSignature !==
    shotPlanSignature(panel, {
      aspectRatio: options.aspectRatio,
      style: options.style ?? frame.style,
      styleHash: options.styleHash,
    })
  );
}

/** Prompt words for a shot's viewpoint; `subject` names whose shoulder or eyes (the first shot subject). */
export function viewpointWords(panel: Pick<ShotPlan, 'seenFrom'>, subject?: string) {
  if (panel.seenFrom === 'eyes') return subject ? `point of view of ${subject}` : 'point-of-view shot';
  if (panel.seenFrom === 'shoulder') return subject ? `over ${subject}’s shoulder` : 'over-the-shoulder shot';
  return undefined;
}

export function formatStoryboardCamera(panel: Pick<ShotPlan, 'coverage' | 'shotType' | 'seenFrom' | 'lens' | 'movement'>, subject?: string): string {
  const coverage = panel.coverage === 'ots' || panel.coverage === 'pov' ? undefined : panel.coverage?.replace('_', ' ');
  const parts = [coverage, viewpointWords(panel, subject), shotFraming(panel.shotType, panel.seenFrom).shotSize, panel.lens, lensProjection(panel.lens) === 'fisheye' ? 'fisheye lens, strong barrel distortion' : '', panel.movement]
    .map((part) => part?.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : 'WS · 24mm · Static';
}

/** Apply panel edits while keeping the saved frames authoritative. `withShots` are the plans that have a Shot and must stay. */
export function mergeAndNormalizePlans(
  existingPanels: ShotPlan[],
  incomingPanels: ShotPlan[],
  { frameSelections, branch, withShots }: { frameSelections?: Record<string, string>; branch?: boolean; withShots?: ReadonlySet<string> } = {},
): ShotPlan[] {
  if (branch) {
    return validateCoverage(structuredClone(incomingPanels));
  }
  const savedPanels = new Map(existingPanels.map(panel => [panel.id, panel]));
  const retained = new Set(incomingPanels.map(panel => panel.id));
  if (Object.keys(frameSelections ?? {}).some(id => !retained.has(id))) {
    throw Object.assign(new Error('Choose a sketch for a saved plan.'), { statusCode: 409 });
  }
  if (existingPanels.some(panel => withShots?.has(panel.id) && !retained.has(panel.id))) {
    throw Object.assign(new Error('Remove the linked Shot before deleting its shot plan.'), { statusCode: 409 });
  }
  return validateCoverage(incomingPanels, existingPanels).map(panel => {
    const saved = savedPanels.get(panel.id);
    const selectedId = frameSelections?.[panel.id];
    const selected = saved?.frameTakes?.find(take => take.id === selectedId);
    if (selectedId && !selected && saved?.frame?.id !== selectedId) {
      throw Object.assign(new Error('The selected sketch take is no longer available.'), { statusCode: 409 });
    }
    return {
      ...panel,
      frame: selected ?? saved?.frame,
      frameTakes: saved?.frameTakes,
      frameError: saved?.frameError,
    };
  });
}

/** Pictures that can guide one drawn frame. */
export const MAX_REFERENCE_IMAGES = 4;
