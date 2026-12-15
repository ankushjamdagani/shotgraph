import { lensProjection } from './cameraPackage.js';
import { z } from 'zod';
import { lineageRefSchema } from './lineageRef.js';

export const COVERAGE_ROLES = ['master', 'two_shot', 'single', 'ots', 'reaction', 'insert', 'pov'] as const;
export type CoverageRole = typeof COVERAGE_ROLES[number];
const coverageSizes: Record<CoverageRole, StoryboardShotSize> = {
  master: 'WS', two_shot: 'MS', single: 'MCU', ots: 'MS', reaction: 'CU', insert: 'Insert', pov: 'MS',
};

export const SHOT_SIZES = ['EWS', 'WS', 'MS', 'MCU', 'CU', 'ECU', 'Insert'] as const;
export type StoryboardShotSize = typeof SHOT_SIZES[number];

export const PANEL_TRANSITIONS = ['Cut', 'Match Cut', 'J-Cut', 'L-Cut', 'Dissolve', 'Whip Pan'] as const;
export type StoryboardTransition = typeof PANEL_TRANSITIONS[number];

export const STORYBOARD_FRAME_SOURCES = ['generated', 'imported'] as const;
export type StoryboardFrameSource = typeof STORYBOARD_FRAME_SOURCES[number];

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
    promptHash: z.string().max(128).optional(),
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
        previsNodeId: z.string().min(1),
        frameUrl: z.string().min(1),
        which: z.enum(KEYFRAME_ENDS),
      })
      .strict()
      .optional(),
  })
  .strict();

const sketchSchema = storyboardFrameSchema.omit({ which: true, compositionSource: true, kind: true });

const frameIds = z.object({
  startFrameId: z.string().min(1).optional(),
  endFrameId: z.string().min(1).optional(),
}).strict();

export const shotKeyframesSchema = z.object({
  takes: z.array(storyboardFrameSchema.extend({ kind: z.literal('keyframe'), which: z.enum(KEYFRAME_ENDS) })),
  selection: frameIds,
  approval: frameIds.extend({
    startFrameId: z.string().min(1), approvedAt: z.string().min(1), styleConflictFingerprint: z.string().optional(),
    planSignature: z.string().optional(), rehearsalId: z.string().optional(),
  }).optional(),
  errors: z.object({ start: z.string().optional(), end: z.string().optional() }).strict().optional(),
  endFrame: z.enum(['none', 'wanted']).optional(),
}).strict();

export type ShotKeyframes = Omit<z.infer<typeof shotKeyframesSchema>, 'takes'> & { takes: StoryboardFrame[] };

export type StoryboardFrame = z.infer<typeof storyboardFrameSchema>;

export const storyboardPanelSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().trim().max(160).optional(),
    aspectRatio: z.string().trim().min(1).max(40).optional(),
    beat: z.string().max(2000).default(''),
    viewpoint: z.enum(['standard', 'pov', 'ots']).optional(),
    viewpointSubject: z.string().trim().max(160).optional(),
    shotSize: z.string().trim().max(40).optional(),
    lens: z.string().trim().max(60).optional(),
    movement: z.string().trim().max(80).optional(),
    dialogueCue: z.string().max(1000).optional(),
    transition: z.string().trim().max(40).optional(),
    coverageGroupId: z.string().trim().min(1).optional(),
    coverage: z.enum(COVERAGE_ROLES).optional(),
    coverageDefault: z.literal(true).optional(),
    beatIds: z.array(z.string().trim().min(1)).optional(),
    continuityBreaks: z.array(z.object({
      kind: z.enum(['look', 'travel', 'axis']),
      fromPanelId: z.string().min(1),
      factsFingerprint: z.string().min(1),
      note: z.string().trim().min(1),
      approvedAt: z.string().datetime(),
    }).strict()).optional(),
    lookTarget: z.string().trim().max(160).optional(),
    travel: z.string().trim().max(80).optional(),
    look: z.string().trim().max(80).optional(),
    notes: z.string().max(2000).default(''),
    duration: z.number().positive().max(300).optional(),
    /** Input image used to condition generation (asset frame, sketch, URL). Never the output. */
    reference: z.string().max(2000).optional(),
    referenceAssetId: z.string().trim().max(120).optional(),
    referenceVariantId: z.string().trim().max(120).optional(),
    /** Optional per-panel narrowing of the inherited asset pool. Empty = whole pool. */
    subjectAssetIds: z.array(z.string().min(1)).max(50).optional(),
    /** Current output frame. */
    frame: sketchSchema.optional(),
    frameTakes: z.array(sketchSchema).optional(),
    frameError: z.string().max(2000).optional(),
    linkedPrevisId: z.string().trim().min(1).optional(),
    linkedShotId: z.string().trim().min(1).optional(),
  })
  .strict();

export type StoryboardPanel = z.infer<typeof storyboardPanelSchema>;

export function inCut(panel: StoryboardPanel) {
  return !panel.coverageGroupId || !!panel.coverageDefault;
}

export function angleOptions(panels: readonly StoryboardPanel[], id: string) {
  const group = panels.find(panel => panel.id === id)?.coverageGroupId;
  return group ? panels.filter(panel => panel.coverageGroupId === group) : [];
}

export function addAngle(panels: StoryboardPanel[], source: StoryboardPanel, coverage: CoverageRole, id: string) {
  const coverageGroupId = source.coverageGroupId ?? source.id;
  const alternate: StoryboardPanel = {
    id, coverageGroupId, coverage, beat: source.beat, beatIds: source.beatIds,
    duration: source.duration, aspectRatio: source.aspectRatio, dialogueCue: source.dialogueCue,
    ...(coverage === 'pov' || coverage === 'ots' ? { viewpoint: coverage } : {}),
    shotSize: coverage === 'pov' ? undefined : coverageSizes[coverage], notes: '', label: coverage.replace('_', ' '),
  };
  return panels.flatMap(panel => panel.id !== source.id ? [panel] : [
    panel.coverageGroupId ? panel : { ...panel, coverageGroupId, coverageDefault: true as const }, alternate,
  ]);
}

// Keep a beat in its cut position when promoting an angle or moving its stack.
export function coverageStacks(panels: StoryboardPanel[]) {
  return panels.filter(inCut).map(lead => [
    lead, ...angleOptions(panels, lead.id).filter(panel => !inCut(panel)),
  ]);
}

export function makeDefault(panels: StoryboardPanel[], id: string) {
  return coverageStacks(panels).flatMap(stack => {
    const next = stack.find(panel => panel.id === id);
    if (!next || inCut(next)) return stack;
    return [{ ...next, coverageDefault: true as const },
      ...stack.filter(panel => panel !== next).map(panel => ({ ...panel, coverageDefault: undefined }))];
  });
}

export function validateCoverage(panels: StoryboardPanel[], previous: StoryboardPanel[] = []) {
  const fail = (message: string): never => { throw Object.assign(new Error(message), { statusCode: 400 }); };
  const ids = new Set(panels.map(panel => panel.id));
  if (ids.size !== panels.length) fail('Storyboard panel IDs must be unique.');
  const savedGroups = new Map(previous.map(panel => [panel.id, panel.coverageGroupId]));
  const groups = new Map<string, StoryboardPanel[]>();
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

export interface StoryboardPanelSignatureOptions {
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
export function storyboardPanelSignature(
  panel: Pick<
    StoryboardPanel,
    | 'coverage'
    | 'beat'
    | 'viewpoint' | 'viewpointSubject' | 'shotSize'
    | 'lens'
    | 'movement'
    | 'look' | 'lookTarget' | 'travel'
    | 'notes'
    | 'dialogueCue'
    | 'reference'
    | 'referenceAssetId'
    | 'referenceVariantId'
    | 'subjectAssetIds'
  >,
  options: StoryboardPanelSignatureOptions = {},
): string {
  const payload = JSON.stringify({
    coverage: panel.coverage,
    beat: panel.beat ?? '',
    viewpoint: panel.viewpoint, viewpointSubject: panel.viewpointSubject,
    shotSize: panel.shotSize ?? '',
    lens: panel.lens ?? '',
    movement: panel.movement ?? '',
    look: panel.look ?? '',
    lookTarget: panel.lookTarget ?? '',
    travel: panel.travel ?? '',
    notes: panel.notes ?? '',
    dialogueCue: panel.dialogueCue ?? '',
    reference: panel.reference ?? '',
    referenceAssetId: panel.referenceAssetId ?? '',
    referenceVariantId: panel.referenceVariantId ?? '',
    subjectAssetIds: [...(panel.subjectAssetIds ?? [])].sort(),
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
  panel: Pick<StoryboardPanel, 'frame' | 'coverage' | 'beat' | 'viewpoint' | 'viewpointSubject' | 'shotSize' | 'lens' | 'movement' | 'look' | 'lookTarget' | 'travel' | 'notes' | 'dialogueCue' | 'reference' | 'referenceAssetId' | 'referenceVariantId' | 'subjectAssetIds'>,
  options: StoryboardPanelSignatureOptions = {},
): boolean {
  return isFrameStale(panel, panel.frame, options);
}

export function isFrameStale(
  panel: Parameters<typeof storyboardPanelSignature>[0],
  frame: StoryboardFrame | undefined,
  options: StoryboardPanelSignatureOptions = {},
): boolean {
  if (!frame || frame.source !== 'generated') return false;
  if (!frame.panelSignature) return true;
  return (
    frame.panelSignature !==
    storyboardPanelSignature(panel, {
      aspectRatio: options.aspectRatio,
      style: options.style ?? frame.style,
      styleHash: options.styleHash,
    })
  );
}

export function parseViewpoint(text?: string | null) {
  if (/\b(ots|over[ _-]?the[ _-]?shoulder)\b/i.test(text ?? '')) return 'ots';
  if (/\b(pov|point[ _-]?of[ _-]?view)\b/i.test(text ?? '')) return 'pov';
}

export function viewpointWords(panel: Pick<StoryboardPanel, 'viewpoint' | 'viewpointSubject' | 'shotSize'>) {
  const view = panel.viewpoint ?? parseViewpoint(panel.shotSize);
  if (view === 'pov') return panel.viewpointSubject ? `point of view of ${panel.viewpointSubject}` : 'point-of-view shot';
  if (view === 'ots') return panel.viewpointSubject ? `over ${panel.viewpointSubject}’s shoulder` : 'over-the-shoulder shot';
}

export function formatStoryboardCamera(panel: Pick<StoryboardPanel, 'coverage' | 'viewpoint' | 'viewpointSubject' | 'shotSize' | 'lens' | 'movement'>): string {
  const parts = [panel.coverage?.replace('_', ' '), viewpointWords(panel), panel.shotSize, panel.lens, lensProjection(panel.lens) === 'fisheye' ? 'fisheye lens, strong barrel distortion' : '', panel.movement]
    .map((part) => part?.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : 'WS · 24mm · Static';
}

/** Apply panel edits while keeping the saved frames and production links authoritative. */
export function mergeAndNormalizePlans(
  existingPanels: StoryboardPanel[],
  incomingPanels: StoryboardPanel[],
  { frameSelections, branch }: { frameSelections?: Record<string, string>; branch?: boolean } = {},
): StoryboardPanel[] {
  if (branch) {
    return validateCoverage(structuredClone(incomingPanels)).map(panel => ({
      ...panel, linkedPrevisId: undefined, linkedShotId: undefined,
    }));
  }
  const savedPanels = new Map(existingPanels.map(panel => [panel.id, panel]));
  const retained = new Set(incomingPanels.map(panel => panel.id));
  if (existingPanels.some(panel => panel.linkedShotId && !retained.has(panel.id))) {
    throw Object.assign(new Error('Remove the linked Shot before deleting its panel.'), { statusCode: 409 });
  }
  if (existingPanels.some(panel => panel.linkedPrevisId && !retained.has(panel.id))) {
    throw Object.assign(new Error('Remove the linked Previs before deleting its panel.'), { statusCode: 409 });
  }
  return validateCoverage(incomingPanels, existingPanels).map(panel => {
    const saved = savedPanels.get(panel.id);
    const selectedId = frameSelections?.[panel.id];
    const selected = saved?.frameTakes?.find(take => take.id === selectedId);
    if (selectedId && !selected && saved?.frame?.id !== selectedId) {
      throw Object.assign(new Error('The selected storyboard take is no longer available.'), { statusCode: 409 });
    }
    return {
      ...panel,
      frame: selected ?? saved?.frame,
      frameTakes: saved?.frameTakes,
      frameError: saved?.frameError,
      linkedPrevisId: saved?.linkedPrevisId,
      linkedShotId: saved?.linkedShotId,
    };
  });
}
