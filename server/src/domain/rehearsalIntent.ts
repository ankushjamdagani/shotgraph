import { canonicalAspectRatio } from './aspectRatio.js';
import { isStoryboardFrameStale, storyboardPanelSignature, type StoryboardPanel } from './storyboard.js';

export const REHEARSAL_MOVES = ['static', 'push_in', 'pull_out', 'pan', 'tilt', 'tracking', 'crane', 'handheld', 'orbit', 'dolly_zoom'] as const;
export type RehearsalMove = typeof REHEARSAL_MOVES[number];

const shotTypes: Record<string, string> = {
  EWS: 'extreme_wide', WS: 'wide_establishing', MS: 'medium_shot', MCU: 'medium_close_up',
  CU: 'close_up', ECU: 'extreme_close_up', OTS: 'over_the_shoulder', POV: 'pov', INSERT: 'macro_detail',
};

export function storyboardRehearsalCamera(panel: StoryboardPanel) {
  const requestedMove = panel.movement?.trim().toLowerCase().replace(/[\s-]+/g, '_');
  const move = requestedMove === 'dolly' ? 'tracking' : requestedMove;
  return {
    shotType: shotTypes[panel.shotSize?.toUpperCase() ?? ''] ?? 'medium_shot',
    cameraMovement: REHEARSAL_MOVES.find(item => item === move) ?? 'static',
    ...(panel.lens ? { lensFocalLength: panel.lens } : {}),
    ...(panel.eyeline ? { continuityNotes: `Eyeline: ${panel.eyeline}` } : {}),
  };
}

export function rehearsalPanelAspectRatio(panel: StoryboardPanel | undefined, boardRatio: unknown, projectRatio: unknown) {
  return canonicalAspectRatio(panel?.aspectRatio) ?? canonicalAspectRatio(boardRatio) ??
    canonicalAspectRatio(projectRatio) ?? '16:9';
}

export function rehearsalPanelIntent(panel: StoryboardPanel, aspectRatio: string) {
  const staleFrame = isStoryboardFrameStale(panel, { aspectRatio: panel.frame?.aspectRatio ?? aspectRatio });
  return {
    id: panel.id,
    signature: JSON.stringify([storyboardPanelSignature(panel, { aspectRatio }), panel.duration, panel.transition]),
    beat: panel.beat,
    composition: panel.notes,
    dialogueCue: panel.dialogueCue,
    eyeline: panel.eyeline,
    movement: panel.movement,
    transition: panel.transition,
    referenceUrl: (!staleFrame && panel.frame?.mediaUrl) || panel.reference || undefined,
    staleFrame,
  };
}
