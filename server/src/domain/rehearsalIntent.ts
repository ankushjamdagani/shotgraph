import { computeStyleHash } from './styleTreatment.js';
import { canonicalAspectRatio, storyboardAspectRatio } from './aspectRatio.js';
import { isStoryboardFrameStale, storyboardPanelSignature, type StoryboardPanel } from './storyboard.js';

export const REHEARSAL_MOVES = [
  'static', 'push_in', 'pull_out', 'pan', 'tilt', 'tracking', 'crane', 'handheld', 'orbit', 'dolly_zoom',
  'whip_pan', 'crash_zoom', 'drone_dive', 'chase',
] as const;
export type RehearsalMove = typeof REHEARSAL_MOVES[number];

// Storyboard and LLM movement labels are free text. Map the common action-film names onto the moves the
// previs camera can perform instead of silently falling back to a static camera.
const moveSynonyms: [RegExp, RehearsalMove][] = [
  [/\bwhip\b|\bswish\b/, 'whip_pan'],
  [/\b(crash|snap|smash)[ _-]?zoom\b|\bzoom[ _-]?in\b/, 'crash_zoom'],
  [/\b(drone|fpv)\b|\bdive\b/, 'drone_dive'],
  [/\b(chase|car[ _-]?(mount|rig)|bumper|hood|follow[ _-]?car|russian[ _-]?arm|pursuit)\b/, 'chase'],
  [/\bdolly[ _-]?zoom\b|\bvertigo\b/, 'dolly_zoom'],
  [/\b(dolly|truck)[ _-]?(in|forward)\b|\bpush\b/, 'push_in'],
  [/\b(dolly|truck)[ _-]?(out|back)\b|\bpull\b/, 'pull_out'],
  [/\b(track|tracking|dolly|truck|steadicam)\b/, 'tracking'],
  [/\b(crane|jib|boom|pedestal)\b/, 'crane'],
  [/\b(handheld|shaky|hand[ _-]?held)\b/, 'handheld'],
  [/\b(orbit|arc|circle)\b/, 'orbit'],
  [/\bpan\b/, 'pan'],
  [/\btilt\b/, 'tilt'],
];

export function parseRehearsalMove(movement: string | undefined): RehearsalMove {
  const key = movement?.trim().toLowerCase().replace(/[\s-]+/g, '_') ?? '';
  const exact = REHEARSAL_MOVES.find(item => item === key);
  if (exact) return exact;
  const words = key.replace(/_/g, ' ');
  return moveSynonyms.find(([pattern]) => pattern.test(words))?.[1] ?? 'static';
}

const shotTypes: Record<string, string> = {
  EWS: 'extreme_wide', WS: 'wide_establishing', MS: 'medium_shot', MCU: 'medium_close_up',
  CU: 'close_up', ECU: 'extreme_close_up', INSERT: 'macro_detail',
};

export function storyboardRehearsalCamera(panel: StoryboardPanel) {
  return {
    shotType: shotTypes[panel.shotSize?.toUpperCase() ?? ''] ?? 'medium_shot',
    cameraMovement: parseRehearsalMove(panel.movement),
    ...(panel.lens ? { lensFocalLength: panel.lens } : {}),
  };
}

export function rehearsalPanelAspectRatio(panel: StoryboardPanel | undefined, boardRatio: unknown, projectRatio: unknown) {
  return canonicalAspectRatio(panel?.aspectRatio) ?? canonicalAspectRatio(boardRatio) ??
    canonicalAspectRatio(projectRatio) ?? '16:9';
}

export function rehearsalPanelIntent(
  panel: StoryboardPanel,
  aspectRatio: string,
  frameContext?: { boardRatio?: unknown; projectRatio?: unknown; styleTokens?: Record<string, unknown> },
) {
  // A keyframe is drawn FROM the approved rehearsal (panel -> previs -> keyframe). It must never feed back into the
  // rehearsal's own intent, or generating or regenerating it would un-approve the rehearsal it came from.
  const feedsPrevis = panel.frame?.kind !== 'keyframe';
  const staleFrame = feedsPrevis && isStoryboardFrameStale(panel, {
    aspectRatio: panel.aspectRatio ?? storyboardAspectRatio(frameContext?.boardRatio, frameContext?.projectRatio),
    styleHash: computeStyleHash(frameContext?.styleTokens),
  });
  return {
    id: panel.id,
    durationSec: panel.duration,
    signature: JSON.stringify([storyboardPanelSignature(panel, { aspectRatio }), panel.duration, panel.transition]),
    viewpoint: panel.viewpoint, viewpointSubject: panel.viewpointSubject,
    beat: panel.beat,
    composition: panel.notes,
    dialogueCue: panel.dialogueCue,
    look: panel.look,
    lookTarget: panel.lookTarget,
    travel: panel.travel,
    movement: panel.movement,
    transition: panel.transition,
    referenceUrl: (feedsPrevis && !staleFrame && panel.frame?.mediaUrl) || panel.reference || undefined,
    staleFrame,
  };
}
