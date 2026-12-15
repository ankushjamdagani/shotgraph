import { z } from 'zod';
import type { SkillDefinition } from '../core/types.js';
import { runModelJson } from '../../runners/modelRunner.js';
import {
  sceneBlockingSchema,
  sceneContinuitySchema,
  sceneEnvironmentSchema,
  type LightRig,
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
  existingAssetNames: z.array(z.string().trim().max(120)).optional(),
  targetField: sceneStagingTargetFieldSchema.default('all'),
  instruction: z.string().trim().max(2000).optional(),
});

export const suggestedSceneAssetSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    category: z.enum(['character', 'prop', 'environment', 'product']),
    description: z.string().trim().max(1000).default(''),
    reason: z.string().trim().max(400).optional(),
  })
  .strict();

export const sceneStagingOutput = z
  .object({
    environment: sceneEnvironmentSchema.optional(),
    blocking: sceneBlockingSchema.optional(),
    continuity: sceneContinuitySchema.optional(),
    plannedDurationSec: z.number().positive().max(3600).optional(),
    suggestedAssets: z.array(suggestedSceneAssetSchema).optional(),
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

const clampNum = (val: number, min: number, max: number) => Math.min(max, Math.max(min, val));

/**
 * Normalizes and clamps model-generated `lightRig` output.
 * Returns `undefined` when the model provides nothing usable (e.g. missing key source).
 */
export function normalizeLightRig(raw: unknown): LightRig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const rawKey = obj.key;
  if (!rawKey || typeof rawKey !== 'object') return undefined;
  const keyObj = rawKey as Record<string, unknown>;

  const source = typeof keyObj.source === 'string' ? keyObj.source.trim().slice(0, 120) : '';
  if (!source) return undefined;

  const hardness: 'hard' | 'soft' = keyObj.hardness === 'hard' ? 'hard' : 'soft';
  const colorK =
    typeof keyObj.colorK === 'number' && Number.isFinite(keyObj.colorK)
      ? Math.round(clampNum(keyObj.colorK, 1500, 12000))
      : undefined;

  const keyToFill =
    typeof obj.keyToFill === 'number' && Number.isFinite(obj.keyToFill)
      ? Number(clampNum(obj.keyToFill, 1, 32).toFixed(2))
      : 4;

  let sun: LightRig['sun'];
  if (obj.sun && typeof obj.sun === 'object') {
    const sunObj = obj.sun as Record<string, unknown>;
    if (
      typeof sunObj.azimuthDeg === 'number' &&
      Number.isFinite(sunObj.azimuthDeg) &&
      typeof sunObj.elevationDeg === 'number' &&
      Number.isFinite(sunObj.elevationDeg)
    ) {
      sun = {
        azimuthDeg: Number(clampNum(sunObj.azimuthDeg, -180, 360).toFixed(1)),
        elevationDeg: Number(clampNum(sunObj.elevationDeg, -10, 90).toFixed(1)),
      };
    }
  }

  const practicals = Array.isArray(obj.practicals)
    ? obj.practicals
        .filter((p): p is string => typeof p === 'string')
        .map((p) => p.trim().slice(0, 120))
        .filter(Boolean)
        .slice(0, 20)
    : undefined;

  return {
    ...(sun ? { sun } : {}),
    key: {
      source,
      ...(colorK !== undefined ? { colorK } : {}),
      hardness,
    },
    keyToFill,
    ...(practicals && practicals.length > 0 ? { practicals } : {}),
  };
}

function normalizeEnvironment(raw: unknown): z.infer<typeof sceneEnvironmentSchema> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const locationLook = typeof obj.locationLook === 'string' ? obj.locationLook.trim().slice(0, 2000) : '';
  const timeAndWeather = typeof obj.timeAndWeather === 'string' ? obj.timeAndWeather.trim().slice(0, 500) : '';
  const lightingSetup = typeof obj.lightingSetup === 'string' ? obj.lightingSetup.trim().slice(0, 1500) : '';
  const lightRig = normalizeLightRig(obj.lightRig);
  return {
    locationLook,
    timeAndWeather,
    lightingSetup,
    ...(lightRig ? { lightRig } : {}),
  };
}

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
            ...(input.environment?.lightRig ? { lightRig: input.environment.lightRig } : {}),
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
      suggestedAssets?: Array<z.infer<typeof suggestedSceneAssetSchema>>;
    }>(
      `Develop or refine the directorial Scene Staging Breakdown from the linked Script scene and context.\n` +
        `Define the physical space, lighting, spatial blocking/180-degree axis, and entering/exiting continuity so downstream Storyboard and Shot nodes share one coherent stage.\n` +
        `Also suggest up to 5 concrete visual assets (characters, environments/locations, or key props) needed for this scene that are NOT already in existingAssetNames.\n` +
        `Do NOT write screenplay dialogue or per-shot camera/lens lists. If existing staging and an instruction are provided, apply the instruction cleanly while preserving untouched details.\n` +
        JSON.stringify(input) +
        `\nReturn ONLY valid JSON matching:\n` +
        `{\n` +
        `  "environment": {\n` +
        `    "locationLook": "physical set details, surfaces, key props",\n` +
        `    "timeAndWeather": "time of day and atmospheric/weather conditions",\n` +
        `    "lightingSetup": "motivated key/fill sources, practicals, contrast & color temp",\n` +
        `    "lightRig": {\n` +
        `      "sun": { "azimuthDeg": 45, "elevationDeg": 35 },\n` +
        `      "key": { "source": "window", "colorK": 4800, "hardness": "soft" },\n` +
        `      "keyToFill": 4,\n` +
        `      "practicals": ["desk lamp"]\n` +
        `    }\n` +
        `  },\n` +
        `  (Omit lightRig.sun for interiors without direct sun or night scenes; azimuthDeg -180..360 where 0=+Z and 90=+X, elevationDeg -10..90, colorK 1500..12000, hardness "hard"|"soft", keyToFill 1..32.)\n` +
        `  "blocking": {\n` +
        `    "spatialLayout": "character positions and movement paths in the space",\n` +
        `    "cameraAxisNote": "180-degree line and screen-direction rule"\n` +
        `  },\n` +
        `  "continuity": {\n` +
        `    "enteringState": "wardrobe, condition, and props entering the scene",\n` +
        `    "exitingState": "state changes by the end of the scene"\n` +
        `  },\n` +
        `  "plannedDurationSec": 15,\n` +
        `  "suggestedAssets": [\n` +
        `    {\n` +
        `      "name": "Asset Name",\n` +
        `      "category": "character | prop | environment | product",\n` +
        `      "description": "Concise visual description for asset generation",\n` +
        `      "reason": "Why this scene needs it"\n` +
        `    }\n` +
        `  ]\n` +
        `}`,
      context.modelEngine,
      { ...context, cwd: context.projectRoot, model: context.modelName },
    );

    const existingLower = new Set(
      (input.existingAssetNames ?? []).map((n) => n.trim().toLowerCase()),
    );
    const suggestedAssets = Array.isArray(raw.suggestedAssets)
      ? raw.suggestedAssets
          .filter(
            (item): item is z.infer<typeof suggestedSceneAssetSchema> =>
              Boolean(item && typeof item.name === 'string' && item.name.trim()),
          )
          .filter((item) => !existingLower.has(item.name.trim().toLowerCase()))
          .slice(0, 6)
          .map((item) => ({
            name: item.name.trim().slice(0, 120),
            category: (['character', 'prop', 'environment', 'product'].includes(item.category)
              ? item.category
              : 'prop') as 'character' | 'prop' | 'environment' | 'product',
            description: (item.description ?? '').trim().slice(0, 1000),
            ...(item.reason?.trim() ? { reason: item.reason.trim().slice(0, 400) } : {}),
          }))
      : undefined;

    const environment = normalizeEnvironment(raw.environment);

    return {
      ...(environment ? { environment } : {}),
      blocking: raw.blocking,
      continuity: raw.continuity,
      ...(typeof raw.plannedDurationSec === 'number' && raw.plannedDurationSec > 0
        ? { plannedDurationSec: raw.plannedDurationSec }
        : {}),
      ...(suggestedAssets && suggestedAssets.length > 0 ? { suggestedAssets } : {}),
    };
  },
};
