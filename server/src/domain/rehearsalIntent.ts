import { planFactsSignature } from './planFacts.js';
import { computeStyleHash } from './styleTreatment.js';
import { canonicalAspectRatio, storyboardAspectRatio } from './aspectRatio.js';
import { isStoryboardFrameStale, shotFraming, type ShotPlan, type ShotType } from './storyboard.js';

export const REHEARSAL_MOVES = [
  'static', 'push_in', 'pull_out', 'pan_left', 'pan_right', 'tilt_up', 'tilt_down', 'tracking',
  'crane_up', 'crane_down', 'orbit', 'dolly_zoom',
  'whip_pan', 'crash_zoom', 'drone_dive', 'chase',
] as const;
export type RehearsalMove = typeof REHEARSAL_MOVES[number];

export function moveDirection(move: RehearsalMove | 'handheld') {
  switch (move) {
    case 'pan_left': return 'left';
    case 'pan_right': return 'right';
    case 'tilt_up': case 'crane_up': return 'up';
    case 'tilt_down': case 'crane_down': return 'down';
    default: return undefined;
  }
}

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
  [/\b(crane|jib|boom|pedestal)\b.*\b(down|lower|descend\w*)\b|\bdescend\w*\b.*\b(crane|jib|boom|pedestal)\b|\bsink\b/, 'crane_down'],
  [/\b(crane|jib|boom|pedestal|rise)\b/, 'crane_up'],
  [/\b(orbit|arc|circle|go around)\b/, 'orbit'],
  [/\bpan\b.*\bleft\b|\bleft\b.*\bpan\b|\bturn left\b/, 'pan_left'],
  [/\bpan\b|\bturn right\b/, 'pan_right'],
  [/\btilt\b.*\bdown\b|\bdown\b.*\btilt\b|\blook down\b/, 'tilt_down'],
  [/\btilt\b|\blook up\b/, 'tilt_up'],
  // Last: "pan left to follow the car" is a pan.
  [/\bfollow\b/, 'tracking'],
];

export function parseRehearsalMove(movement: string | undefined): RehearsalMove {
  const key = movement?.trim().toLowerCase().replace(/[\s-]+/g, '_') ?? '';
  const exact = REHEARSAL_MOVES.find(item => item === key);
  if (exact) return exact;
  const words = key.replace(/_/g, ' ');
  return moveSynonyms.find(([pattern]) => pattern.test(words))?.[1] ?? 'static';
}

const HANDHELD_WORDS = /\b(handheld|shaky|hand[ _-]?held)\b/i;
export const isHandheldMovement = (movement: string | undefined): boolean => HANDHELD_WORDS.test(movement ?? '');
export const movementShake = (movement: string | undefined): number | undefined => isHandheldMovement(movement) ? 0.3 : undefined;

const shotTypes: Record<string, string> = {
  EWS: 'extreme_wide', WS: 'wide_establishing', MS: 'medium_shot', MCU: 'medium_close_up',
  CU: 'close_up', ECU: 'extreme_close_up', INSERT: 'macro_detail',
};

const planShotTypes: Record<string, ShotType> = {
  extreme_wide: 'EWS', wide_establishing: 'WS', medium_shot: 'MS', medium_close_up: 'MCU',
  close_up: 'CU', extreme_close_up: 'ECU', macro_detail: 'Insert',
};

/**
 * The shot plan's type after its Previs camera is reframed to `cameraShotType`. A framing the plan already
 * implies leaves it as it is.
 */
export function planShotTypeForCamera(plan: ShotPlan, cameraShotType: string): ShotType | undefined {
  if (storyboardRehearsalCamera(plan).shotType === cameraShotType) return plan.shotType;
  return planShotTypes[cameraShotType] ?? plan.shotType;
}

export function storyboardRehearsalCamera(panel: ShotPlan) {
  return {
    shotType: shotTypes[shotFraming(panel.shotType, panel.seenFrom).shotSize?.toUpperCase() ?? ''] ?? 'medium_shot',
    cameraMovement: parseRehearsalMove(panel.movement),
    ...(panel.lens ? { lensFocalLength: panel.lens } : {}),
  };
}

export function rehearsalPanelAspectRatio(panel: ShotPlan | undefined, boardRatio: unknown, projectRatio: unknown) {
  return canonicalAspectRatio(panel?.aspectRatio) ?? canonicalAspectRatio(boardRatio) ??
    canonicalAspectRatio(projectRatio) ?? '16:9';
}

/** The camera and duration a shot starts with in its Scene's Previs, before anyone edits them. */
export function seedPrevisShot(panel: ShotPlan, boardRatio: unknown, projectRatio: unknown) {
  return {
    camera: { ...storyboardRehearsalCamera(panel), aspectRatio: rehearsalPanelAspectRatio(panel, boardRatio, projectRatio) },
    plannedDurationSec: panel.duration ?? 4,
  };
}

export function rehearsalPanelIntent(
  panel: ShotPlan,
  frameContext?: { boardRatio?: unknown; projectRatio?: unknown; styleTokens?: Record<string, unknown> },
) {
  const staleFrame = isStoryboardFrameStale(panel, {
    aspectRatio: panel.aspectRatio ?? storyboardAspectRatio(frameContext?.boardRatio, frameContext?.projectRatio),
    styleHash: computeStyleHash(frameContext?.styleTokens),
  });
  return {
    id: panel.id,
    durationSec: panel.duration,
    signature: planFactsSignature(panel),
    viewpoint: shotFraming(panel.shotType, panel.seenFrom).viewpoint,
    action: panel.action,
    composition: panel.notes,
    look: panel.look,
    lookTarget: panel.lookTarget,
    travel: panel.travel,
    movement: panel.movement,
    transition: panel.transition,
    referenceUrl: (!staleFrame && panel.frame?.mediaUrl) || panel.reference || undefined,
    staleFrame,
  };
}
