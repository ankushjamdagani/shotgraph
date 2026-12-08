import { z } from 'zod';

export const soundRoleSchema = z.enum(['ambience', 'sfx', 'music']);
export type SoundRole = z.infer<typeof soundRoleSchema>;

export const soundTakeOriginSchema = z.enum(['imported', 'generated', 'foley']);
export type SoundTakeOrigin = z.infer<typeof soundTakeOriginSchema>;

export const musicCreditSchema = z.object({
  sourceUrl: z.string().url().max(2000).refine(url => /^https?:\/\//i.test(url)).optional(),
  license: z.string().trim().max(200).optional(),
  attribution: z.string().trim().max(3000).optional(),
}).strict();

export const soundTakeRecordSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().trim().min(1).max(160),
    origin: soundTakeOriginSchema,
    prompt: z.string().max(1000).optional(),
    providerId: z.string().min(1).optional(),
    modelId: z.string().min(1).optional(),
    audioUrl: z.string().min(1),
    musicCredit: musicCreditSchema.optional(),
    durationSec: z.number().finite().nonnegative(),
    sampleRate: z.number().int().positive().default(24000),
    channels: z.number().int().positive().default(1),
    waveform: z.array(z.number().min(0).max(1)).default([]),
    contentHash: z.string().min(1),
    traceId: z.string().max(64).optional(),
    createdAt: z.string().min(1),
  })
  .strict();
export type SoundTakeRecord = z.infer<typeof soundTakeRecordSchema>;

export const audioSpecSchema = z
  .object({
    role: soundRoleSchema.default('sfx'),
    prompt: z.string().max(1000).optional(),
    takes: z.array(soundTakeRecordSchema).default([]),
    selectedTakeId: z.string().min(1).optional(),
    loop: z.boolean().default(false),
    gainDb: z.number().finite().min(-60).max(12).default(0),
    fadeInSec: z.number().finite().min(0).max(30).default(0),
    fadeOutSec: z.number().finite().min(0).max(30).default(0),
    trimStartSec: z.number().finite().min(0).optional(),
    trimEndSec: z.number().finite().min(0).optional(),
    sceneNodeId: z.string().min(1).optional(),
  })
  .strict();
export type AudioSpec = z.infer<typeof audioSpecSchema>;

export const SOUND_ROLE_DEFAULTS: Record<
  SoundRole,
  { label: string; loop: boolean; gainDb: number }
> = {
  ambience: { label: 'Ambience', loop: true, gainDb: -14 },
  sfx: { label: 'SFX / Foley', loop: false, gainDb: 0 },
  music: { label: 'Music / Score', loop: false, gainDb: -10 },
};

export function getDefaultAudioSpec(
  role: SoundRole = 'sfx',
  overrides?: Partial<AudioSpec>,
): AudioSpec {
  const defaults = SOUND_ROLE_DEFAULTS[role];
  return {
    role,
    takes: [],
    loop: defaults.loop,
    gainDb: defaults.gainDb,
    fadeInSec: 0,
    fadeOutSec: 0,
    ...overrides,
  };
}

export function resolveActiveSoundTake(spec?: AudioSpec): SoundTakeRecord | undefined {
  return spec?.takes.find((take) => take.id === spec.selectedTakeId);
}

export const SOUND_IMPORT_MAX_BYTES = 32 * 1024 * 1024;

export const soundItemSchema = z.object({
  id: z.string().min(1),
  title: z.string().trim().min(1).max(200),
  cue: z.object({
    scriptNodeId: z.string().min(1),
    scriptSceneId: z.string().min(1),
    elementId: z.string().min(1),
    description: z.string(),
    type: z.enum(['sound', 'music']),
  }).optional(),
  spec: audioSpecSchema.omit({ sceneNodeId: true }),
}).strict();

export type SoundItem = z.infer<typeof soundItemSchema>;
