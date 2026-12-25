import { resolveActiveSoundTake, type AudioSpec, type SoundItem, type SoundTakeRecord } from '../../../../server/src/domain/audio';
import { lineLengthSec, SILENCE_DEFAULT_SEC } from '../../../../server/src/domain/beatTiming';
import type { ScriptBeat, ScriptDialogueBeat } from '../../../../server/src/domain/screenplay';
import { LINE_GAP_SEC, type ReadStep, type SoundMix } from '../../services/readAloud';
import type { LineVoice } from '../../services/voiceTakes';
import type { VersionNode } from '../../types';

/** The sound a Scene keeps for a cue, matched as the server does. */
export const cueSoundItem = (sceneNode: VersionNode | undefined, scriptId: string | undefined, scriptSceneId: string, elementId: string) =>
  sceneNode?.soundItems?.find(({ cue }): boolean =>
    cue?.scriptNodeId === scriptId && cue?.scriptSceneId === scriptSceneId && cue?.elementId === elementId);

/** Once through, with the item's own levels. `maxSec` keeps ambience from holding up a reading. */
export function soundMix(spec: AudioSpec, take: SoundTakeRecord, maxSec = Infinity): SoundMix {
  const start = spec.trimStartSec ?? 0;
  return {
    trimStartSec: start,
    trimEndSec: Math.min(spec.trimEndSec ?? take.durationSec, start + maxSec),
    fadeInSec: spec.fadeInSec, fadeOutSec: spec.fadeOutSec, gainDb: spec.gainDb, loop: false,
  };
}

/** A rough sound follows its cue's words. A library track or a file was chosen by ear and stays right. */
export const saysOldCue = (take: SoundTakeRecord, item: SoundItem, words: string) =>
  item.spec.role === 'sfx' && take.origin === 'foley' && (take.prompt ?? '').trim() !== words.trim().slice(0, 1000);

const ACTION_PAUSE_SEC = 0.6;
const LONGEST_CUE_SEC = 8;

/** What Play goes through. It uses only what is there: a line without a voice is held as long as it takes to read. */
export const sceneReadSteps = (
  beats: readonly ScriptBeat[],
  voiceOf: (beat: ScriptDialogueBeat) => LineVoice,
  itemOf: (beat: ScriptBeat) => SoundItem | undefined,
): ReadStep[] => beats.flatMap((beat): ReadStep[] => {
  if (beat.kind === 'action') return [{ kind: 'pause', elementId: beat.id, pauseSec: ACTION_PAUSE_SEC }];
  if (beat.kind === 'silence') return [{ kind: 'pause', elementId: beat.id, pauseSec: SILENCE_DEFAULT_SEC }];
  if (beat.kind === 'dialogue') {
    const voice = voiceOf(beat);
    return voice.kind === 'play'
      ? [{ kind: 'dialogue', elementId: beat.id, audioUrl: voice.take.audioUrl, gapAfterSec: LINE_GAP_SEC }]
      : [{ kind: 'pause', elementId: beat.id, pauseSec: lineLengthSec(beat) + LINE_GAP_SEC }];
  }
  const item = itemOf(beat);
  const take = resolveActiveSoundTake(item?.spec);
  return item && take ? [{ kind: 'sound', elementId: beat.id, audioUrl: take.audioUrl, mix: soundMix(item.spec, take, LONGEST_CUE_SEC) }] : [];
});
