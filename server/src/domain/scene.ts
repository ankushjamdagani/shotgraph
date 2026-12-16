import { z } from 'zod';

export const lightSunSchema = z
  .object({
    azimuthDeg: z.number().min(-180).max(360),
    elevationDeg: z.number().min(-10).max(90),
  })
  .strict();
export type LightSun = z.infer<typeof lightSunSchema>;

export const lightKeySchema = z
  .object({
    source: z.string().trim().min(1).max(120),
    colorK: z.number().min(1500).max(12000).optional(),
    hardness: z.enum(['hard', 'soft']),
  })
  .strict();
export type LightKey = z.infer<typeof lightKeySchema>;

export const lightRigSchema = z
  .object({
    sun: lightSunSchema.optional(),
    key: lightKeySchema,
    keyToFill: z.number().min(1).max(32),
  })
  .strict();
export type LightRig = z.infer<typeof lightRigSchema>;

/**
 * The Scene's Setting beyond what the Script names (location and time of day): weather and the practical lights
 * in the set. The light rig is edited in Previs; it is stored here because one rig lights the whole scene.
 */
export const sceneEnvironmentSchema = z
  .object({
    weather: z.string().trim().max(300).default(''),
    practicals: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
    lightRig: lightRigSchema.optional(),
  })
  .strict();
export type SceneEnvironment = z.infer<typeof sceneEnvironmentSchema>;

export const sceneContinuitySchema = z
  .object({
    enteringState: z.string().trim().max(1500).default(''),
    exitingState: z.string().trim().max(1500).default(''),
  })
  .strict();
export type SceneContinuity = z.infer<typeof sceneContinuitySchema>;

/** The Scene node's own artifacts. Checked on every node PATCH; the retired staging text is refused. */
export const sceneNodeArtifactsSchema = z
  .object({
    scriptSceneId: z.string().trim().min(1).optional(),
    environment: sceneEnvironmentSchema.optional(),
    continuity: sceneContinuitySchema.optional(),
    sceneNotes: z.string().trim().max(3000).optional(),
  })
  .strict();

export function boundSceneTitle(title: string | undefined, slugline?: string, titleSource?: 'user' | 'script') {
  if (titleSource === 'user' && title?.trim()) return { title, titleSource };
  return { title: slugline || title || 'New Scene', titleSource: slugline ? 'script' as const : titleSource };
}

