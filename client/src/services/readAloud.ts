import type { TableReadPlaylistItem } from '../../../server/src/services/voiceGenerationService';
import { playClip, playMixedClip, waitForPause } from './audioAudition';

export type SoundMix = Parameters<typeof playMixedClip>[2];
export type ReadStep =
  | { kind: 'dialogue'; elementId: string; audioUrl: string; gapAfterSec: number }
  | { kind: 'sound'; elementId: string; audioUrl: string; mix: SoundMix }
  | { kind: 'pause'; elementId: string; pauseSec: number };

export const LINE_GAP_SEC = 0.4;

export function buildTableReadSteps(playlist: readonly TableReadPlaylistItem[]): ReadStep[] {
  return playlist.flatMap((item): ReadStep[] => {
    if (item.kind === 'dialogue') {
      return item.audioUrl ? [{ kind: 'dialogue', elementId: item.elementId, audioUrl: item.audioUrl, gapAfterSec: LINE_GAP_SEC }] : [];
    }
    return [{ kind: 'pause', elementId: item.elementId, pauseSec: item.pauseSec }];
  });
}

/** Plays the steps one after another until they end or `signal` aborts. */
export async function playReadSteps(
  steps: readonly ReadStep[], urlOf: (file: string) => string, signal: AbortSignal, onStep: (step: ReadStep) => void,
) {
  for (const step of steps) {
    if (signal.aborted) return;
    onStep(step);
    if (signal.aborted) return;
    if (step.kind === 'pause') await waitForPause(step.pauseSec, signal);
    else if (step.kind === 'sound') await playMixedClip(urlOf(step.audioUrl), signal, step.mix);
    else {
      await playClip(urlOf(step.audioUrl), signal);
      await waitForPause(step.gapAfterSec, signal);
    }
  }
}
