import { createHash } from 'node:crypto';
import {
  VOICE_CANONICAL_AUDIO_FORMAT,
  compileVoiceDirection,
  type DialogueBeatLike,
  type VoiceJobMode,
  type VoiceSettings,
  type VoiceTakeRecord,
} from './voiceContracts.js';

export * from './voiceContracts.js';

/**
 * Deterministic generation fingerprint.
 * Preserves punctuation and internal whitespace relevant to speech pacing; excludes credentials.
 */
export function computeVoiceInputFingerprint(input: {
  transcript: string;
  providerId: string;
  modelId: string;
  voiceId: string;
  language: string;
  compiledDirection: string;
  adapterVersion: string;
  normalizationVersion?: string;
  mode?: VoiceJobMode;
  speakerId?: string;
  deliveryNote?: string;
}): string {
  const payload = {
    transcript: input.transcript.trim(),
    providerId: input.providerId,
    modelId: input.modelId,
    voiceId: input.voiceId,
    language: input.language,
    compiledDirection: input.compiledDirection.trim(),
    adapterVersion: input.adapterVersion,
    normalizationVersion:
      input.normalizationVersion ?? VOICE_CANONICAL_AUDIO_FORMAT.normalizationVersion,
    mode: input.mode ?? 'full',
    ...(input.speakerId !== undefined ? { speakerId: input.speakerId } : {}),
    ...(input.deliveryNote !== undefined ? { deliveryNote: input.deliveryNote.trim() } : {}),
  };
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export function computeDialogueLineFingerprint(input: {
  beat: Pick<DialogueBeatLike, 'line' | 'speakerId' | 'delivery' | 'voice'>;
  settings: VoiceSettings;
  supportsDirection: boolean;
  adapterVersion: string;
}): string {
  const deliveryNote =
    input.beat.voice?.deliveryNote !== undefined
      ? input.beat.voice.deliveryNote.trim()
      : input.beat.delivery?.trim() ?? '';
  return computeVoiceInputFingerprint({
    transcript: input.beat.line,
    providerId: input.settings.providerId,
    modelId: input.settings.modelId,
    voiceId: input.settings.voiceId,
    language: input.settings.language,
    compiledDirection: compileVoiceDirection(input.settings, input.supportsDirection),
    adapterVersion: input.adapterVersion,
    mode: 'full',
    speakerId: input.beat.speakerId,
    deliveryNote,
  });
}

export function isVoiceTakeStale(
  take: Pick<VoiceTakeRecord, 'inputFingerprint'> | undefined,
  currentFingerprint: string | undefined,
): boolean {
  if (!take || !currentFingerprint) return true;
  return take.inputFingerprint !== currentFingerprint;
}
