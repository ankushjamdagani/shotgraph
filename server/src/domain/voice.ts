import { createHash } from 'node:crypto';
import {
  VOICE_CANONICAL_AUDIO_FORMAT,
  type VoiceJobMode,
  type VoiceTake,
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
  };
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export function isVoiceTakeStale(
  take: VoiceTake,
  currentFingerprint: string | undefined,
): boolean {
  if (!currentFingerprint) return true;
  return take.inputFingerprint !== currentFingerprint;
}
