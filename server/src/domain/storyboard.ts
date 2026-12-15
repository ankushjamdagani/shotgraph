import { z } from 'zod';
import { lineageRefSchema } from './lineageRef.js';

export const SHOT_SIZES = ['EWS', 'WS', 'MS', 'MCU', 'CU', 'ECU', 'OTS', 'POV', 'Insert'] as const;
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
    /** 'keyframe' when drawn over an approved rehearsal's previs frame; absent for plain storyboard frames. */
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

export type StoryboardFrame = z.infer<typeof storyboardFrameSchema>;

export const storyboardPanelSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().trim().max(160).optional(),
    aspectRatio: z.string().trim().min(1).max(40).optional(),
    beat: z.string().max(2000).default(''),
    shotSize: z.string().trim().max(40).optional(),
    lens: z.string().trim().max(60).optional(),
    movement: z.string().trim().max(80).optional(),
    dialogueCue: z.string().max(1000).optional(),
    transition: z.string().trim().max(40).optional(),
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
    frame: storyboardFrameSchema.optional(),
    /** Optional end keyframe (from the previs end pose), for reveals and pose arcs. `frame` is the start. */
    endFrame: storyboardFrameSchema.optional(),
    /** Every output kept for this panel, newest last (start and end keyframes both). */
    frameTakes: z.array(storyboardFrameSchema).optional(),
    /** The approved keyframe(s): the gate before any video spend. Ids point into `frameTakes`. */
    keyframeApproval: z
      .object({
        startFrameId: z.string().min(1),
        endFrameId: z.string().min(1).optional(),
        approvedAt: z.string().min(1),
        /** Fingerprint of the style conflicts the user approved past, when there were any. */
        styleConflictFingerprint: z.string().min(1).optional(),
      })
      .strict()
      .optional(),
    frameError: z.string().max(2000).optional(),
    linkedPrevisId: z.string().trim().min(1).optional(),
    linkedShotId: z.string().trim().min(1).optional(),
  })
  .strict();

export type StoryboardPanel = z.infer<typeof storyboardPanelSchema>;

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
    | 'beat'
    | 'shotSize'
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
    beat: panel.beat ?? '',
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
  panel: Pick<StoryboardPanel, 'frame' | 'beat' | 'shotSize' | 'lens' | 'movement' | 'look' | 'lookTarget' | 'travel' | 'notes' | 'dialogueCue' | 'reference' | 'referenceAssetId' | 'referenceVariantId' | 'subjectAssetIds'>,
  options: StoryboardPanelSignatureOptions = {},
): boolean {
  const frame = panel.frame;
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

export function formatStoryboardCamera(panel: Pick<StoryboardPanel, 'shotSize' | 'lens' | 'movement'>): string {
  const parts = [panel.shotSize, panel.lens, panel.movement]
    .map((part) => part?.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : 'WS · 24mm · Static';
}

/** Apply panel edits while keeping the saved frames and production links authoritative. */
export function mergeStoryboardPanels(
  existingPanels: StoryboardPanel[],
  incomingPanels: StoryboardPanel[],
  frameSelections?: Record<string, string>,
): StoryboardPanel[] {
  const savedPanels = new Map(existingPanels.map(panel => [panel.id, panel]));
  const retained = new Set(incomingPanels.map(panel => panel.id));
  if (existingPanels.some(panel => panel.linkedPrevisId && !retained.has(panel.id))) {
    throw Object.assign(new Error('Remove the linked Previs before deleting its panel.'), { statusCode: 409 });
  }
  return incomingPanels.map(panel => {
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
      endFrame: saved?.endFrame,
      keyframeApproval: saved?.keyframeApproval,
      frameError: saved?.frameError,
      linkedPrevisId: saved?.linkedPrevisId,
      linkedShotId: saved?.linkedShotId,
    };
  });
}
