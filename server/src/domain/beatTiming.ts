import type { ScriptBeat } from './screenplay.js';
import type { StoryboardPanel } from './storyboard.js';

export const DIALOGUE_TRAILING_PAUSE_SEC = 0.35;
export const SILENCE_DEFAULT_SEC = 1.5;

export function beatsForPanel(panel: Pick<StoryboardPanel, 'beatIds'>, beats: readonly ScriptBeat[]) {
  const byId = new Map(beats.map(beat => [beat.id, beat]));
  return (panel.beatIds ?? []).flatMap(id => byId.get(id) ?? []);
}

export function panelForBeat(beat: Pick<ScriptBeat, 'id'>, panels: readonly StoryboardPanel[]) {
  return panels.find(panel => panel.beatIds?.includes(beat.id));
}

/** Spoken time only. The timeline owns placement of the trailing pause. */
export function lineLengthSec(beat: { line: string }, take?: { durationSec?: number }) {
  return take?.durationSec ?? Math.max(0.6, beat.line.trim().split(/\s+/).filter(Boolean).length / 2.5);
}
