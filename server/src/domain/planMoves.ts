import { parseRehearsalMove, type RehearsalMove } from './rehearsalIntent.js';

export type PlanMoveId = RehearsalMove | 'handheld';

export const MOVES: ReadonlyArray<readonly [PlanMoveId, string]> = [
  ['static', 'Still'], ['push_in', 'Push in'], ['pull_out', 'Pull back'], ['pan_left', 'Turn left'], ['pan_right', 'Turn right'],
  ['tilt_up', 'Look up'], ['tilt_down', 'Look down'], ['crane_up', 'Rise'], ['crane_down', 'Sink'], ['orbit', 'Go around'],
  ['tracking', 'Follow'], ['handheld', 'Handheld'],
];

export interface PlanMoveChoice {
  id: PlanMoveId;
  label: string;
  description: string;
}

const MOVE_DESC: Partial<Record<PlanMoveId, string>> = {
  static: 'Does not move',
  push_in: 'Comes slowly closer',
  pull_out: 'Goes slowly back',
  pan_left: 'Turns on the spot',
  pan_right: 'Turns on the spot',
  tilt_up: 'Tilts up on the spot',
  tilt_down: 'Tilts down on the spot',
  crane_up: 'Goes up',
  crane_down: 'Goes down',
  orbit: 'Circles them',
  tracking: 'Moves with them',
  handheld: 'Carried, a little unsteady',
};

export const PLAN_MOVES: readonly PlanMoveChoice[] = MOVES.map(([id, label]) => ({
  id,
  label,
  description: MOVE_DESC[id] ?? '',
}));

const MOVE_BY_ID = new Map(PLAN_MOVES.map((m) => [m.id, m]));

const EXACT_ALIASES = new Set([
  'none', 'dolly_in', 'dolly in', 'push', 'dolly_out', 'dolly out', 'pull out', 'pull',
  'pan left', 'pan right', 'tilt up', 'tilt down', 'crane up', 'crane down', 'track', 'hand held',
]);

/**
 * Resolves a planned movement string against the named moves.
 * Only exact canonical IDs, labels, or established aliases (ignoring case and outer spaces)
 * map to a preset; anything else stays verbatim (`custom: true`).
 */
export function resolvePlanMove(movement: string | undefined): {
  choice?: PlanMoveChoice;
  label: string;
  custom: boolean;
} {
  const trimmed = movement?.trim() ?? '';
  if (!trimmed) {
    const still = MOVE_BY_ID.get('static')!;
    return { choice: still, label: still.label, custom: false };
  }
  const key = trimmed.toLowerCase();
  const choice = PLAN_MOVES.find(move => move.id === key || move.label.toLowerCase() === key)
    ?? (key === 'hand held' ? MOVE_BY_ID.get('handheld') : EXACT_ALIASES.has(key) ? MOVE_BY_ID.get(parseRehearsalMove(key)) : undefined);
  if (choice) return { choice, label: choice.label, custom: false };
  return { label: trimmed, custom: true };
}
