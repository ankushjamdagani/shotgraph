import { z } from 'zod';

export const sceneEnvironmentSchema = z
  .object({
    locationLook: z.string().trim().max(2000).default(''),
    timeAndWeather: z.string().trim().max(500).default(''),
    lightingSetup: z.string().trim().max(1500).default(''),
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
