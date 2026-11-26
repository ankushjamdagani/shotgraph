import { z } from 'zod';
import type { SkillDefinition } from '../core/types.js';
import { runModelJson } from '../../runners/modelRunner.js';
import {
  sceneBlockingSchema,
  sceneContinuitySchema,
  sceneEnvironmentSchema,
} from '../../domain/scene.js';

export const sceneStagingTargetFieldSchema = z.enum([
  'all',
  'locationLook',
  'timeAndWeather',
  'lightingSetup',
  'spatialLayout',
  'cameraAxisNote',
  'enteringState',
  'exitingState',
]);
export type SceneStagingTargetField = z.infer<typeof sceneStagingTargetFieldSchema>;

export const sceneStagingInput = z.object({
  scriptScene: z
    .object({
      id: z.string().optional(),
      slugline: z.string().max(240).default(''),
      objective: z.string().max(1000).default(''),
      elements: z.array(z.any()).default([]),
    })
    .optional(),
  environment: sceneEnvironmentSchema.optional(),
  blocking: sceneBlockingSchema.optional(),
  continuity: sceneContinuitySchema.optional(),
  plannedDurationSec: z.number().positive().max(3600).optional(),
  direction: z.string().trim().max(2000).optional(),
  targetField: sceneStagingTargetFieldSchema.default('all'),
  instruction: z.string().trim().max(2000).optional(),
});

export const sceneStagingOutput = z
  .object({
    environment: sceneEnvironmentSchema.optional(),
    blocking: sceneBlockingSchema.optional(),
    continuity: sceneContinuitySchema.optional(),
    plannedDurationSec: z.number().positive().max(3600).optional(),
    locationLook: z.string().trim().max(2000).optional(),
    timeAndWeather: z.string().trim().max(500).optional(),
    lightingSetup: z.string().trim().max(1500).optional(),
    spatialLayout: z.string().trim().max(2000).optional(),
    cameraAxisNote: z.string().trim().max(1000).optional(),
    enteringState: z.string().trim().max(1500).optional(),
    exitingState: z.string().trim().max(1500).optional(),
  })
  .strict();

const FIELD_GUIDANCE: Record<
  Exclude<SceneStagingTargetField, 'all'>,
  { group: 'environment' | 'blocking' | 'continuity'; desc: string }
> = {
  locationLook: {
    group: 'environment',
    desc: 'architectural and set-dressing details of the physical space (textures, props, depth)',
  },
  timeAndWeather: {
    group: 'environment',
    desc: 'time of day, sky/ambient state, and weather conditions',
  },
  lightingSetup: {
    group: 'environment',
    desc: 'key/fill light motivation, practical sources, contrast ratio, and color temperature',
  },
  spatialLayout: {
    group: 'blocking',
    desc: 'where characters and key props are positioned and how they move through the space',
  },
  cameraAxisNote: {
    group: 'blocking',
    desc: '180-degree line / screen-direction convention so cuts stay spatially coherent',
  },
  enteringState: {
    group: 'continuity',
    desc: 'wardrobe, physical condition, and props carried at the start of the scene',
  },
  exitingState: {
    group: 'continuity',
    desc: 'physical, wardrobe, or prop state changes by the end of the scene',
  },
};

export const skillSceneStaging: SkillDefinition<
  z.infer<typeof sceneStagingInput>,
  z.infer<typeof sceneStagingOutput>
> = {
  id: 'skill-scene-staging',
  name: 'Scene staging breakdown',
  version: '1.0.0',
  description:
    'Generates or refines physical world, lighting, blocking, and continuity staging for a Scene node.',
  inputSchema: sceneStagingInput,
  outputSchema: sceneStagingOutput,
  async execute(input, context) {
    const target = input.targetField ?? 'all';

    if (target !== 'all') {
      const spec = FIELD_GUIDANCE[target];
      const raw = await runModelJson<Record<string, string>>(
        `Refine ONLY the "${target}" field (${spec.desc}) for this Scene staging breakdown.\n` +
          `Respect the linked Script scene, surrounding environment/blocking/continuity, and user instruction.\n` +
          JSON.stringify(input) +
          `\nReturn ONLY valid JSON: {"${target}":"..."}`,
        context.modelEngine,
        { ...context, cwd: context.projectRoot, model: context.modelName },
      );

      const value = typeof raw?.[target] === 'string' ? raw[target].trim() : '';
      if (spec.group === 'environment') {
        return {
          environment: {
            locationLook: input.environment?.locationLook ?? '',
            timeAndWeather: input.environment?.timeAndWeather ?? '',
            lightingSetup: input.environment?.lightingSetup ?? '',
            [target]: value,
          },
        };
      }
      if (spec.group === 'blocking') {
        return {
          blocking: {
            spatialLayout: input.blocking?.spatialLayout ?? '',
            cameraAxisNote: input.blocking?.cameraAxisNote ?? '',
            [target]: value,
          },
        };
      }
      return {
        continuity: {
          enteringState: input.continuity?.enteringState ?? '',
          exitingState: input.continuity?.exitingState ?? '',
          [target]: value,
        },
      };
    }

    const raw = await runModelJson<{
      environment?: z.infer<typeof sceneEnvironmentSchema>;
      blocking?: z.infer<typeof sceneBlockingSchema>;
      continuity?: z.infer<typeof sceneContinuitySchema>;
      plannedDurationSec?: number;
    }>(
      `Develop or refine the directorial Scene Staging Breakdown from the linked Script scene and context.\n` +
        `Define the physical space, lighting, spatial blocking/180-degree axis, and entering/exiting continuity so downstream Storyboard and Shot nodes share one coherent stage.\n` +
        `Do NOT write screenplay dialogue or per-shot camera/lens lists. If existing staging and an instruction are provided, apply the instruction cleanly while preserving untouched details.\n` +
        JSON.stringify(input) +
        `\nReturn ONLY valid JSON matching:\n` +
        `{\n` +
        `  "environment": {\n` +
        `    "locationLook": "physical set details, surfaces, key props",\n` +
        `    "timeAndWeather": "time of day and atmospheric/weather conditions",\n` +
        `    "lightingSetup": "motivated key/fill sources, practicals, contrast & color temp"\n` +
        `  },\n` +
        `  "blocking": {\n` +
        `    "spatialLayout": "character positions and movement paths in the space",\n` +
        `    "cameraAxisNote": "180-degree line and screen-direction rule"\n` +
        `  },\n` +
        `  "continuity": {\n` +
        `    "enteringState": "wardrobe, condition, and props entering the scene",\n` +
        `    "exitingState": "state changes by the end of the scene"\n` +
        `  },\n` +
        `  "plannedDurationSec": 15\n` +
        `}`,
      context.modelEngine,
      { ...context, cwd: context.projectRoot, model: context.modelName },
    );

    return {
      environment: raw.environment,
      blocking: raw.blocking,
      continuity: raw.continuity,
      ...(typeof raw.plannedDurationSec === 'number' && raw.plannedDurationSec > 0
        ? { plannedDurationSec: raw.plannedDurationSec }
        : {}),
    };
  },
};
