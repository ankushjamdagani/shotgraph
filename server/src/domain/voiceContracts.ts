import { z } from 'zod';
import { compileScriptNarration, type ScreenplayScene } from './screenplay.js';

export const VOICE_CONTROLLER_NODE_TYPE = 'gen.voice' as const;
export const VOICE_TAKE_NODE_TYPE = 'source.voice' as const;
export const AUDIO_SOURCE_NODE_TYPE = 'source.audio' as const;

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

export const voiceSourceSchema = z.discriminatedUnion('mode', [
  z
    .object({
      mode: z.literal('linked-script'),
      scriptNodeId: z.string().trim().min(1),
    })
    .strict(),
  z
    .object({
      mode: z.literal('linked-scene'),
      sceneNodeId: z.string().trim().min(1),
      scriptNodeId: z.string().trim().min(1).optional(),
      scriptSceneId: z.string().trim().min(1).optional(),
    })
    .strict(),
  z
    .object({
      mode: z.literal('manual'),
      text: z.string().max(12000),
    })
    .strict(),
]);
export type VoiceSource = z.infer<typeof voiceSourceSchema>;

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
    traceId: z.string().max(64).optional(),
    createdAt: z.string().trim().min(1),
  })
  .strict();
export type VoiceTakeRecord = z.infer<typeof voiceTakeRecordSchema>;

export const voiceLineCueSchema = z
  .object({
    id: z.string().trim().min(1),
    elementId: z.string().trim().min(1),
    order: z.number().int().nonnegative(),
    kind: z.enum(['dialogue', 'silence']),
    characterName: z.string().max(160).optional(),
    characterAssetId: z.string().min(1).optional(),
    scriptSpeakerId: z.string().min(1).optional(),
    castOverride: z.boolean().optional(),
    scratchVoiceId: z.string().min(1).optional(),
    text: z.string().max(4000).optional(),
    parenthetical: z.string().max(400).optional(),
    pauseSec: z.number().finite().min(0).max(60).optional(),
    settingsOverride: voiceSettingsSchema.partial().optional(),
    takes: z.array(voiceTakeRecordSchema).default([]),
    selectedTakeId: z.string().trim().min(1).optional(),
    latestJobId: z.string().trim().min(1).optional(),
  })
  .strict();
export type VoiceLineCue = z.infer<typeof voiceLineCueSchema>;

export const voiceControllerSchema = z
  .object({
    schemaVersion: z.union([z.literal(1), z.literal(2)]).default(1),
    source: voiceSourceSchema,
    settings: voiceSettingsSchema,
    lines: z.array(voiceLineCueSchema).optional(),
    takes: z.array(voiceTakeRecordSchema).optional(),
    selectedTakeId: z.string().trim().min(1).optional(),
    latestJobId: z.string().trim().min(1).optional(),
  })
  .strict();
export type VoiceController = z.infer<typeof voiceControllerSchema>;

export const voiceTakeSchema = z
  .object({
    controllerId: z.string().trim().min(1),
    requestId: z.string().trim().min(1),
    providerId: z.string().trim().min(1),
    modelId: z.string().trim().min(1),
    voiceId: z.string().trim().min(1),
    effectiveSettings: voiceSettingsSchema,
    scratch: z.boolean().optional(),
    transcriptSnapshot: z.string(),
    inputFingerprint: z.string().trim().min(1),
    adapterVersion: z.string().trim().min(1),
    durationSec: z.number().finite().positive(),
    sampleRate: z.number().int().positive(),
    channels: z.number().int().positive(),
    contentHash: z.string().trim().min(1),
    traceId: z.string().max(64).optional(),
    createdAt: z.string().trim().min(1),
  })
  .strict();
export type VoiceTake = z.infer<typeof voiceTakeSchema>;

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
export type VoiceProviderAvailability = z.infer<
  typeof voiceProviderAvailabilityStatusSchema
> extends never
  ? never
  : z.infer<typeof voiceProviderAvailabilitySchema>;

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
export type VoiceProviderCapabilities = z.infer<
  typeof voiceProviderCapabilitiesSchema
>;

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
export type VoiceProviderDescriptor = z.infer<
  typeof voiceProviderDescriptorSchema
>;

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
]);
export type VoiceJobStatus = z.infer<typeof voiceJobStatusSchema>;

export const voiceJobSchema = z
  .object({
    id: z.string().min(1),
    projectId: z.string().min(1),
    voiceNodeId: z.string().min(1),
    requestId: z.string().min(1),
    mode: voiceJobModeSchema,
    fresh: z.boolean(),
    status: voiceJobStatusSchema,
    inputFingerprint: z.string().min(1),
    transcriptExcerpt: z.string(),
    providerId: z.string().min(1),
    modelId: z.string().min(1),
    voiceId: z.string().min(1),
    createdAt: z.string().min(1),
    updatedAt: z.string().min(1),
    elapsedMs: z.number().nonnegative().optional(),
    cached: z.boolean().optional(),
    takeNodeId: z.string().min(1).optional(),
    previewUrl: z.string().min(1).optional(),
    durationSec: z.number().positive().optional(),
    error: voiceErrorSchema.optional(),
  })
  .strict();
export type VoiceJob = z.infer<typeof voiceJobSchema>;

export interface VoiceDialogueResolution {
  transcript: string;
  brokenSource: boolean;
  reason?: string;
  scriptNodeId?: string;
  scriptTitle?: string;
  suggestedDirection?: string;
}

/**
 * Canonical spoken-dialogue resolver.
 * Script stores spoken dialogue exclusively in `prompt`; `artifacts.textContent`
 * and `direction.look` are visual descriptions and are never read as speech.
 */
export function resolveScriptSpokenDialogue(
  scriptNode:
    | {
        id: string;
        stage: string;
        title?: string;
        prompt?: string;
        artifacts?: { scenes?: ScreenplayScene[] };
        direction?: { mood?: string; look?: string; notes?: string };
      }
    | undefined,
): VoiceDialogueResolution {
  if (!scriptNode || scriptNode.stage !== 'script') {
    return {
      transcript: '',
      brokenSource: true,
      reason: 'Linked Script node is missing or invalid.',
    };
  }
  const compiled = compileScriptNarration(scriptNode.artifacts?.scenes);
  const transcript = compiled || (typeof scriptNode.prompt === 'string' ? scriptNode.prompt.trim() : '');
  const suggestedParts = [
    scriptNode.direction?.mood?.trim(),
    scriptNode.direction?.notes?.trim(),
  ].filter(Boolean);
  return {
    transcript,
    brokenSource: false,
    scriptNodeId: scriptNode.id,
    scriptTitle: scriptNode.title,
    suggestedDirection: suggestedParts.length ? suggestedParts.join('. ') : undefined,
  };
}

/**
 * Resolves the effective spoken transcript for a Voice controller without falling back
 * to manual mode when a linked script is deleted.
 */
export function resolveVoiceControllerTranscript(
  controller: VoiceController,
  nodes: Record<
    string,
    {
      id: string;
      stage: string;
      title?: string;
      prompt?: string;
      artifacts?: { scenes?: ScreenplayScene[] };
      direction?: { mood?: string; look?: string; notes?: string };
    }
  >,
): VoiceDialogueResolution {
  if (controller.source.mode === 'manual') {
    return {
      transcript: controller.source.text.trim(),
      brokenSource: false,
    };
  }
  if (controller.source.mode === 'linked-scene') {
    const lineTexts = (controller.lines ?? [])
      .filter((l) => l.kind === 'dialogue' && l.text?.trim())
      .map((l) => (l.characterName ? `${l.characterName}: ${l.text?.trim()}` : l.text!.trim()));
    return {
      transcript: lineTexts.join('\n'),
      brokenSource: !nodes[controller.source.sceneNodeId],
      scriptNodeId: controller.source.scriptNodeId,
    };
  }
  const scriptNode = nodes[controller.source.scriptNodeId];
  const resolved = resolveScriptSpokenDialogue(scriptNode);
  if (resolved.brokenSource) {
    return {
      ...resolved,
      scriptNodeId: controller.source.scriptNodeId,
      reason: 'The linked Script node was deleted. Relink a Script or switch explicitly to manual text.',
    };
  }
  return resolved;
}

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
  voiceController?: VoiceController;
  voiceTake?: VoiceTake;
  artifacts?: {
    audioUrl?: string;
    mediaUrl?: string;
    metadata?: Record<string, any>;
  };
}

/**
 * Checks strict canonical ownership of a `source.voice` take by a `gen.voice` controller:
 * requires take type/stage, matching `controllerId` AND `parentId`, and non-empty `artifacts.audioUrl`.
 */
export function isVoiceTakeOwnedByController<T extends NodeLikeForVoice>(
  take: T | undefined,
  controllerId: string,
): take is T {
  if (!take) return false;
  if (take.type !== VOICE_TAKE_NODE_TYPE || take.stage !== 'voice_take') return false;
  if (take.parentId !== controllerId || take.voiceTake?.controllerId !== controllerId) return false;
  return Boolean(take.artifacts?.audioUrl?.trim());
}

/**
 * Checks whether a node is a valid root `gen.voice` controller.
 */
export function isVoiceControllerNode<T extends NodeLikeForVoice>(node: T | undefined): node is T {
  return Boolean(
    node &&
      node.type === VOICE_CONTROLLER_NODE_TYPE &&
      node.stage === 'voice' &&
      (node.parentId ?? null) === null,
  );
}

/**
 * Resolves the selected immutable `source.voice` take node for a `gen.voice` controller.
 */
export function resolveSelectedVoiceTake<T extends NodeLikeForVoice>(
  nodes: Record<string, T>,
  controllerId: string,
): T | undefined {
  const controller = nodes[controllerId];
  if (!isVoiceControllerNode(controller)) return undefined;
  const selectedId = controller.voiceController?.selectedTakeId;
  if (!selectedId) return undefined;
  const take = nodes[selectedId];
  return isVoiceTakeOwnedByController(take, controllerId) ? take : undefined;
}

/**
 * Resolves any timeline-placeable audio source node.
 * If passed a `gen.voice` controller, resolves to its selected `source.voice` take.
 */
export function resolvePlaceableAudioNode<T extends NodeLikeForVoice>(
  nodes: Record<string, T>,
  nodeId: string,
): T | undefined {
  const node = nodes[nodeId];
  if (!node) return undefined;
  if (node.type === VOICE_CONTROLLER_NODE_TYPE) {
    return resolveSelectedVoiceTake(nodes, node.id);
  }
  if (node.type === VOICE_TAKE_NODE_TYPE) {
    const controllerId = node.voiceTake?.controllerId;
    if (!controllerId || !isVoiceControllerNode(nodes[controllerId])) return undefined;
    return isVoiceTakeOwnedByController(node, controllerId) ? node : undefined;
  }
  if (node.artifacts?.audioUrl?.trim()) return node;
  return undefined;
}

export function listControllerTakes<T extends NodeLikeForVoice>(
  nodes: Record<string, T>,
  controllerId: string,
): T[] {
  const controller = nodes[controllerId];
  if (!isVoiceControllerNode(controller)) return [];
  return Object.values(nodes)
    .filter((node) => isVoiceTakeOwnedByController(node, controllerId))
    .sort((a, b) => {
      const timeA = a.voiceTake?.createdAt ?? '';
      const timeB = b.voiceTake?.createdAt ?? '';
      return timeB.localeCompare(timeA);
    });
}

export function isTakeMatchingCurrentInputs(
  take: VoiceTake,
  current: { transcript: string; settings: VoiceSettings; supportsDirection: boolean; brokenSource?: boolean },
): boolean {
  if (current.brokenSource || !current.transcript.trim()) return false;
  if (take.transcriptSnapshot.trim() !== current.transcript.trim()) return false;
  if (take.providerId !== current.settings.providerId) return false;
  if (take.modelId !== current.settings.modelId) return false;
  if (take.voiceId !== current.settings.voiceId) return false;
  if (take.effectiveSettings.language !== current.settings.language) return false;
  const takeDir = compileVoiceDirection(take.effectiveSettings, current.supportsDirection);
  const currDir = compileVoiceDirection(current.settings, current.supportsDirection);
  return takeDir === currDir;
}


export function resolveLineVoiceSettings(
  fallback: VoiceSettings,
  line: VoiceLineCue,
  assets?: Record<string, {
    voiceProfile?: { settings: VoiceSettings };
    defaultVoiceVariantId?: string;
    voiceVariants?: Array<{ id: string; settings: VoiceSettings }>;
  }>,
): VoiceSettings {
  const asset = line.characterAssetId ? assets?.[line.characterAssetId] : undefined;
  const cast = asset?.voiceVariants?.find((variant) => variant.id === asset.defaultVoiceVariantId)
    ?? asset?.voiceVariants?.[0];
  const settings = { ...fallback, ...(cast?.settings ?? asset?.voiceProfile?.settings), ...line.settingsOverride };
  if (settings.providerId === 'system') {
    settings.voiceId = line.settingsOverride?.voiceId ?? line.scratchVoiceId ?? settings.voiceId;
    settings.directionText = '';
    settings.deliveryPreset = 'neutral';
    return settings;
  }
  if (line.settingsOverride?.directionText === undefined && line.parenthetical?.trim()) {
    settings.directionText = [settings.directionText, line.parenthetical].filter(Boolean).join(' ').slice(0, 1000);
  }
  return settings;
}

export function selectedLineTake(line: VoiceLineCue) {
  return line.takes.find((take) => take.id === line.selectedTakeId);
}

export function isCurrentLineTake(line: VoiceLineCue, settings: VoiceSettings, take = selectedLineTake(line)) {
  if (!take || take.transcriptSnapshot.trim() !== line.text?.trim()) return false;
  const speakerMatches =
    take.characterAssetIdSnapshot && line.characterAssetId
      ? take.characterAssetIdSnapshot === line.characterAssetId
      : take.speakerSnapshot === line.characterName;
  return speakerMatches &&
    (Object.keys(settings) as Array<keyof VoiceSettings>).every((key) => settings[key] === take.settingsSnapshot[key]);
}
