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
    practicals: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  })
  .strict();
export type LightRig = z.infer<typeof lightRigSchema>;

export const sceneEnvironmentSchema = z
  .object({
    locationLook: z.string().trim().max(2000).default(''),
    timeAndWeather: z.string().trim().max(500).default(''),
    lightingSetup: z.string().trim().max(1500).default(''),
    lightRig: lightRigSchema.optional(),
  })
  .strict();
export type SceneEnvironment = z.infer<typeof sceneEnvironmentSchema>;

export const sceneBlockingSchema = z
  .object({
    spatialLayout: z.string().trim().max(2000).default(''),
    cameraAxisNote: z.string().trim().max(1000).default(''),
  })
  .strict();
export type SceneBlocking = z.infer<typeof sceneBlockingSchema>;

export const sceneContinuitySchema = z
  .object({
    enteringState: z.string().trim().max(1500).default(''),
    exitingState: z.string().trim().max(1500).default(''),
  })
  .strict();
export type SceneContinuity = z.infer<typeof sceneContinuitySchema>;

export const sceneStagingSchema = z
  .object({
    scriptSceneId: z.string().trim().min(1).optional(),
    environment: sceneEnvironmentSchema.optional(),
    blocking: sceneBlockingSchema.optional(),
    continuity: sceneContinuitySchema.optional(),
    plannedDurationSec: z.number().positive().max(3600).optional(),
  })
  .strict();
export type SceneStaging = z.infer<typeof sceneStagingSchema>;

export function boundSceneTitle(title: string | undefined, slugline?: string, titleSource?: 'user' | 'script') {
  if (titleSource === 'user' && title?.trim()) return { title, titleSource };
  return { title: slugline || title || 'New Scene', titleSource: slugline ? 'script' as const : titleSource };
}

export function newSceneTitle(title: string | undefined, slugline?: string) {
  const explicit = typeof title === 'string' && title.trim() && title.trim() !== 'New Scene';
  return boundSceneTitle(title, slugline, explicit ? 'user' : undefined);
}
