import {
  preferredDialogueTake, resolveDialogueLineVoiceSettings,
  type DialogueBeatLike, type VoiceTakeRecord,
} from '../../../server/src/domain/voiceContracts';

export type DialogueVoiceRowState = 'ready' | 'missing' | 'stale' | 'choose';

export function isDialogueTakeStaleClient(
  beat: Pick<DialogueBeatLike, 'line' | 'speakerId' | 'delivery' | 'voice'>,
  take: VoiceTakeRecord | undefined,
  effectiveSettings?: { providerId: string; modelId: string; voiceId: string; language: string; deliveryPreset: string; directionText: string },
): boolean {
  if (!take) return true;
  if (take.transcriptSnapshot.trim() !== beat.line.trim()) return true;
  if (take.characterAssetIdSnapshot && take.characterAssetIdSnapshot !== beat.speakerId) {
    return true;
  }
  const currentNote =
    beat.voice?.deliveryNote !== undefined
      ? beat.voice.deliveryNote.trim()
      : beat.delivery?.trim() ?? '';
  if ((take.deliveryNoteSnapshot ?? '').trim() !== currentNote) return true;
  if (effectiveSettings) {
    const s = take.settingsSnapshot;
    if (
      s.providerId !== effectiveSettings.providerId ||
      s.modelId !== effectiveSettings.modelId ||
      s.voiceId !== effectiveSettings.voiceId ||
      s.language !== effectiveSettings.language ||
      s.deliveryPreset !== effectiveSettings.deliveryPreset ||
      s.directionText !== effectiveSettings.directionText
    ) {
      return true;
    }
  }
  return false;
}

export function dialogueVoiceRowState(
  beat: Pick<DialogueBeatLike, 'line' | 'speakerId' | 'delivery' | 'voice'>,
  effectiveSettings?: { providerId: string; modelId: string; voiceId: string; language: string; deliveryPreset: string; directionText: string },
): DialogueVoiceRowState {
  const takes = beat.voice?.takes ?? [];
  if (takes.length === 0) return 'missing';
  const preferred = preferredDialogueTake(beat);
  if (preferred && !isDialogueTakeStaleClient(beat, preferred, effectiveSettings)) {
    return 'ready';
  }
  if (takes.some((take) => !isDialogueTakeStaleClient(beat, take, effectiveSettings))) {
    return 'choose';
  }
  return 'stale';
}

type VoicedLine = Pick<DialogueBeatLike, 'line' | 'speakerId' | 'delivery' | 'voice'>;
export type VoiceCast = NonNullable<Parameters<typeof resolveDialogueLineVoiceSettings>[2]>;

/** What a line's voice should be now, when its character has a voice. Without one only the server knows the default. */
function castSettings(beat: VoicedLine, assets?: VoiceCast) {
  const asset = assets?.[beat.speakerId];
  const own = asset?.voiceVariants?.[0]?.settings ?? asset?.voiceProfile?.settings;
  return own && resolveDialogueLineVoiceSettings(own, beat, assets);
}

/** `old`: what changed since the take was made. `fits`: another take that says the line as it is now. */
export type LineVoice =
  | { kind: 'make' }
  | { kind: 'play'; take: VoiceTakeRecord; old?: 'words' | 'voice'; fits?: string };

export function lineVoice(beat: VoicedLine, assets?: VoiceCast): LineVoice {
  const takes = beat.voice?.takes ?? [];
  const take = preferredDialogueTake(beat) ?? takes.at(-1);
  if (!take) return { kind: 'make' };
  const settings = castSettings(beat, assets);
  if (!isDialogueTakeStaleClient(beat, take, settings)) return { kind: 'play', take };
  return {
    kind: 'play',
    take,
    old: take.transcriptSnapshot.trim() === beat.line.trim() ? 'voice' : 'words',
    fits: takes.find((other) => !isDialogueTakeStaleClient(beat, other, settings))?.id,
  };
}
