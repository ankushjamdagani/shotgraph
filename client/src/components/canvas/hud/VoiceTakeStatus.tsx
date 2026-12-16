import { CheckCircle2, CircleDashed, Clock, Layers } from 'lucide-react';
import {
  preferredDialogueTake,
  type DialogueBeatLike,
  type VoiceTakeRecord,
} from '../../../../../server/src/domain/voiceContracts';

export type DialogueVoiceRowState = 'ready' | 'missing' | 'stale' | 'choose';

const states: Record<
  DialogueVoiceRowState,
  { Icon: typeof CheckCircle2; label: string; color: string }
> = {
  ready: {
    Icon: CheckCircle2,
    label: 'Take ready',
    color: 'text-emerald-700 dark:text-emerald-300',
  },
  missing: {
    Icon: CircleDashed,
    label: 'Missing take',
    color: 'text-text-muted',
  },
  stale: {
    Icon: Clock,
    label: 'Stale',
    color: 'text-amber-700 dark:text-amber-300',
  },
  choose: {
    Icon: Layers,
    label: 'Choose a current take',
    color: 'text-sky-700 dark:text-sky-300',
  },
};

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

export function VoiceTakeStatus({ state }: { state: DialogueVoiceRowState }) {
  const { Icon, label, color } = states[state];
  return (
    <span className={color} title={label} role="img" aria-label={label}>
      <Icon className="size-3.5" aria-hidden="true" />
    </span>
  );
}
