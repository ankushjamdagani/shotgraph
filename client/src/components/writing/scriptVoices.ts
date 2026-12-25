import type { ScreenplayScene } from '../../../../server/src/domain/screenplay';
import type { DialogueVoice } from '../../../../server/src/domain/voiceContracts';

/** The script as written. Voices are made beside it, so they are no change to it. */
export const withoutVoices = (scenes: readonly ScreenplayScene[]): ScreenplayScene[] =>
  scenes.map((scene) => ({
    ...scene,
    elements: scene.elements.map((beat) => {
      if (beat.kind !== 'dialogue') return beat;
      const { voice: _voice, ...words } = beat;
      return words;
    }),
  }));

export const voicesByLine = (scenes: readonly ScreenplayScene[]) =>
  new Map<string, DialogueVoice>(scenes.flatMap((scene) => scene.elements.flatMap((beat) =>
    beat.kind === 'dialogue' && beat.voice ? [[beat.id, beat.voice] as const] : [])));
