import { z } from 'zod';

export const AUDIO_SOURCE_NODE_TYPE = 'source.audio' as const;
export const MAX_DIALOGUE_VOICE_TAKES = 12 as const;

export const VOICE_CANONICAL_AUDIO_FORMAT = {
  container: 'wav',
  codec: 'pcm_s16le',
  channels: 1,
  defaultSampleRate: 24000,
  supportedSampleRates: [16000, 22050, 24000, 44100, 48000] as readonly number[],
  normalizationVersion: 'wav-pcm16-mono-v1',
} as const;

export const deliveryPresetSchema = z.enum([
  'neutral',
  'warm',
  'serious',
  'energetic',
  'calm',
  'dramatic',
]);
export type VoiceDeliveryPreset = z.infer<typeof deliveryPresetSchema>;

export const DELIVERY_PRESET_DETAILS: Record<
  VoiceDeliveryPreset,
  { label: string; cue: string }
> = {
  neutral: {
    label: 'Neutral',
    cue: 'Speak clearly at a steady, natural narrative pace.',
  },
  warm: {
    label: 'Warm',
    cue: 'Speak in a warm, welcoming, human conversational tone.',
  },
  serious: {
    label: 'Serious',
    cue: 'Speak with grounded, measured authority and calm restraint.',
  },
  energetic: {
    label: 'Energetic',
    cue: 'Speak with crisp, upbeat momentum and bright engagement.',
  },
  calm: {
    label: 'Calm',
    cue: 'Speak softly and unhurriedly with gentle pauses.',
  },
  dramatic: {
    label: 'Dramatic',
    cue: 'Speak with cinematic tension, deliberate pacing, and emotional weight.',
  },
};

export const voiceSettingsSchema = z
  .object({
    providerId: z.string().trim().min(1).max(64),
    modelId: z.string().trim().min(1).max(128),
    voiceId: z.string().trim().min(1).max(128),
    language: z.string().trim().min(2).max(32).default('en-US'),
    deliveryPreset: deliveryPresetSchema.default('neutral'),
    directionText: z.string().max(1000).default(''),
  })
  .strict();
export type VoiceSettings = z.infer<typeof voiceSettingsSchema>;

export const voiceTakeRecordSchema = z
  .object({
    id: z.string().trim().min(1),
    label: z.string().trim().min(1).max(160),
    audioUrl: z.string().trim().min(1),
    durationSec: z.number().finite().positive(),
    sampleRate: z.number().int().positive(),
    channels: z.number().int().positive(),
    waveform: z.array(z.number().min(0).max(1)).default([]),
    contentHash: z.string().trim().min(1),
    scratch: z.boolean().optional(),
    transcriptSnapshot: z.string(),
    inputFingerprint: z.string().trim().min(1),
    settingsSnapshot: voiceSettingsSchema,
    speakerSnapshot: z.string().optional(),
    characterAssetIdSnapshot: z.string().optional(),
    deliveryNoteSnapshot: z.string().optional(),
    traceId: z.string().max(64).optional(),
    createdAt: z.string().trim().min(1),
  })
  .strict();
export type VoiceTakeRecord = z.infer<typeof voiceTakeRecordSchema>;

export const dialogueVoiceSchema = z
  .object({
    takes: z.array(voiceTakeRecordSchema).default([]),
    preferredTakeId: z.string().trim().min(1).optional(),
    deliveryNote: z.string().max(1000).optional(),
    settingsOverride: voiceSettingsSchema.partial().optional(),
    latestJobId: z.string().trim().min(1).optional(),
  })
  .strict();
export type DialogueVoice = z.infer<typeof dialogueVoiceSchema>;

export const voiceProviderAvailabilityStatusSchema = z.enum([
  'ready',
  'missing_credentials',
  'unsupported_platform',
  'unavailable',
]);
export type VoiceProviderAvailabilityStatus = z.infer<
  typeof voiceProviderAvailabilityStatusSchema
>;

export const voiceProviderAvailabilitySchema = z
  .object({
    status: voiceProviderAvailabilityStatusSchema,
    reason: z.string().optional(),
  })
  .strict();
export type VoiceProviderAvailability = z.infer<typeof voiceProviderAvailabilitySchema>;

export const voiceProviderCapabilitiesSchema = z
  .object({
    direction: z.boolean(),
    preview: z.boolean(),
    cloning: z.literal(false),
    streaming: z.literal(false),
    multiSpeaker: z.literal(false),
    supportedLanguages: z.array(z.string().min(2)).min(1),
    maxInputChars: z.number().int().positive(),
    previewMaxChars: z.number().int().positive(),
  })
  .strict();
export type VoiceProviderCapabilities = z.infer<typeof voiceProviderCapabilitiesSchema>;

export const voiceCatalogEntrySchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    description: z.string().optional(),
    genderHint: z.string().optional(),
    languages: z.array(z.string()).optional(),
  })
  .strict();
export type VoiceCatalogEntry = z.infer<typeof voiceCatalogEntrySchema>;

export const voiceProviderDescriptorSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1),
    defaultModelId: z.string().min(1),
    models: z
      .array(
        z
          .object({
            id: z.string().min(1),
            label: z.string().min(1),
            freeTierEligible: z.boolean().optional(),
            note: z.string().optional(),
          })
          .strict(),
      )
      .min(1),
    capabilities: voiceProviderCapabilitiesSchema,
    availability: voiceProviderAvailabilitySchema,
    setupNote: z.string().optional(),
  })
  .strict();
export type VoiceProviderDescriptor = z.infer<typeof voiceProviderDescriptorSchema>;

export const voiceErrorCodeSchema = z.enum([
  'MISSING_CREDENTIALS',
  'UNSUPPORTED_PROVIDER',
  'UNSUPPORTED_MODEL',
  'UNSUPPORTED_CONTROL',
  'INVALID_INPUT',
  'EMPTY_TRANSCRIPT',
  'QUOTA_EXCEEDED',
  'TIMEOUT',
  'SAFETY_REJECTED',
  'INVALID_AUDIO',
  'ATTACHMENT_CONFLICT',
  'INTERRUPTED',
  'PROVIDER_FAILURE',
]);
export type VoiceErrorCode = z.infer<typeof voiceErrorCodeSchema>;

export const voiceErrorSchema = z
  .object({
    code: voiceErrorCodeSchema,
    message: z.string().min(1),
    providerId: z.string().optional(),
    retryable: z.boolean().optional(),
  })
  .strict();
export type VoiceError = z.infer<typeof voiceErrorSchema>;

export const voiceJobModeSchema = z.enum(['preview', 'full']);
export type VoiceJobMode = z.infer<typeof voiceJobModeSchema>;

export const voiceJobStatusSchema = z.enum([
  'queued',
  'running',
  'complete',
  'failed',
  'conflict',
  'interrupted',
  'cancelled',
]);
export type VoiceJobStatus = z.infer<typeof voiceJobStatusSchema>;

export const voiceJobSchema = z
  .object({
    id: z.string().min(1),
    projectId: z.string().min(1),
    scriptId: z.string().min(1),
    elementId: z.string().min(1).optional(),
    sceneId: z.string().min(1).optional(),
    kind: z.enum(['line', 'read']).default('line'),
    requestId: z.string().min(1),
    mode: voiceJobModeSchema,
    fresh: z.boolean(),
    status: voiceJobStatusSchema,
    inputFingerprint: z.string().min(1).optional(),
    transcriptExcerpt: z.string(),
    providerId: z.string().min(1),
    modelId: z.string().min(1),
    voiceId: z.string().min(1),
    createdAt: z.string().min(1),
    updatedAt: z.string().min(1),
    elapsedMs: z.number().nonnegative().optional(),
    cached: z.boolean().optional(),
    takeId: z.string().min(1).optional(),
    previewUrl: z.string().min(1).optional(),
    durationSec: z.number().positive().optional(),
    error: voiceErrorSchema.optional(),
  })
  .strict();
export type VoiceJob = z.infer<typeof voiceJobSchema>;

/**
 * Compiles explicit delivery preset + user vocal direction into a clean instruction string.
 * Never includes visual look cues.
 */
export function compileVoiceDirection(
  settings: Pick<VoiceSettings, 'deliveryPreset' | 'directionText'>,
  supportsDirection: boolean,
): string {
  if (!supportsDirection) return '';
  const presetCue = DELIVERY_PRESET_DETAILS[settings.deliveryPreset]?.cue ?? '';
  const custom = settings.directionText.trim();
  if (settings.deliveryPreset === 'neutral' && !custom) return '';
  return [presetCue, custom].filter(Boolean).join(' ');
}

/**
 * Extracts a bounded preview excerpt (first complete sentence, capped at maxChars).
 */
export function extractPreviewExcerpt(text: string, maxChars = 280): string {
  const normalized = text.trim();
  if (!normalized) return '';
  const capped = normalized.slice(0, maxChars);
  const sentenceMatch = capped.match(/^[\s\S]*?[.!?](?=\s|$|["')\]]|$)/);
  if (sentenceMatch && sentenceMatch[0].trim().length >= 8) {
    return sentenceMatch[0].trim();
  }
  if (normalized.length <= maxChars) return normalized;
  const lastSpace = capped.lastIndexOf(' ');
  return (lastSpace > 40 ? capped.slice(0, lastSpace) : capped).trim();
}

export interface NodeLikeForVoice {
  id: string;
  type?: string;
  stage?: string;
  parentId?: string | null;
  title?: string;
  artifacts?: {
    audioUrl?: string;
    mediaUrl?: string;
    metadata?: Record<string, any>;
  };
}

/**
 * Resolves any timeline-placeable audio source node.
 */
export function resolvePlaceableAudioNode<T extends NodeLikeForVoice>(
  nodes: Record<string, T>,
  nodeId: string,
): T | undefined {
  const node = nodes[nodeId];
  if (!node) return undefined;
  if (node.artifacts?.audioUrl?.trim()) return node;
  return undefined;
}

export interface DialogueBeatLike {
  id: string;
  speakerId: string;
  speaker: string;
  line: string;
  delivery?: string;
  voice?: DialogueVoice;
}

export function resolveDialogueLineVoiceSettings(
  fallback: VoiceSettings,
  beat: Pick<DialogueBeatLike, 'speakerId' | 'delivery' | 'voice'>,
  assets?: Record<
    string,
    {
      voiceProfile?: { settings: VoiceSettings };
      defaultVoiceVariantId?: string;
      voiceVariants?: Array<{ id: string; settings: VoiceSettings }>;
    }
  >,
): VoiceSettings {
  const asset = beat.speakerId ? assets?.[beat.speakerId] : undefined;
  const cast =
    asset?.voiceVariants?.find((variant) => variant.id === asset.defaultVoiceVariantId) ??
    asset?.voiceVariants?.[0];
  const settings: VoiceSettings = {
    ...fallback,
    ...(cast?.settings ?? asset?.voiceProfile?.settings),
    ...beat.voice?.settingsOverride,
  };
  if (settings.providerId === 'system') {
    settings.voiceId = beat.voice?.settingsOverride?.voiceId ?? settings.voiceId;
    settings.directionText = '';
    settings.deliveryPreset = 'neutral';
    return settings;
  }
  const note =
    beat.voice?.deliveryNote !== undefined
      ? beat.voice.deliveryNote.trim()
      : beat.delivery?.trim() ?? '';
  if (note) {
    settings.directionText = [settings.directionText, note]
      .filter(Boolean)
      .join(' ')
      .slice(0, 1000);
  }
  return settings;
}

export function preferredDialogueTake(
  beat: Pick<DialogueBeatLike, 'voice'>,
): VoiceTakeRecord | undefined {
  const preferredId = beat.voice?.preferredTakeId;
  if (!preferredId) return undefined;
  return beat.voice?.takes.find((take) => take.id === preferredId);
}
