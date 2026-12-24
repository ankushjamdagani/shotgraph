import { z } from 'zod';

export const PLACE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const placeIdSchema = z.string().regex(PLACE_ID_RE, 'Id must match ^[A-Za-z0-9_-]{1,64}$');

export const PLACE_BUDGET = {
  draws: 1500,
  triangles: 2_500_000,
  bytes: 40_000_000,
  lights: 32,
} as const;

export const builtPlaceCostSchema = z
  .object({
    draws: z.number().int().nonnegative(),
    triangles: z.number().int().nonnegative(),
    bytes: z.number().int().nonnegative(),
    lights: z.number().int().nonnegative(),
  })
  .strict();
export type BuiltPlaceCost = z.infer<typeof builtPlaceCostSchema>;

export const builtPlaceVersionSchema = z
  .object({
    id: placeIdSchema,
    createdAt: z.string().min(1),
    note: z.string().max(500).optional(),
    cost: builtPlaceCostSchema,
  })
  .strict();
export type BuiltPlaceVersion = z.infer<typeof builtPlaceVersionSchema>;

export const builtPlaceSchema = z
  .object({
    id: placeIdSchema,
    name: z.string().trim().min(1).max(120),
    versionId: placeIdSchema,
    versions: z.array(builtPlaceVersionSchema).min(1),
    createdAt: z.string().min(1),
    updatedAt: z.string().min(1),
  })
  .strict()
  .refine((place) => place.versions.some((v) => v.id === place.versionId), {
    message: 'versionId must be one of versions',
    path: ['versionId'],
  });
export type BuiltPlace = z.infer<typeof builtPlaceSchema>;

export function assertValidPlaceId(id: string, label = 'id'): string {
  if (typeof id !== 'string' || !PLACE_ID_RE.test(id)) {
    throw new Error(`Invalid ${label} "${String(id)}": must match ^[A-Za-z0-9_-]{1,64}$`);
  }
  return id;
}

export function placeFiles(placeId: string, versionId: string): {
  manifest: string;
  source: string;
  still: string;
} {
  assertValidPlaceId(placeId, 'placeId');
  assertValidPlaceId(versionId, 'versionId');
  const base = `assets/places/${placeId}/versions/${versionId}`;
  return {
    manifest: `${base}/manifest.json`,
    source: `${base}/source.json.gz`,
    still: `${base}/still.jpg`,
  };
}

export function zoneFile(placeId: string, sha256: string): string {
  assertValidPlaceId(placeId, 'placeId');
  assertValidPlaceId(sha256, 'sha256');
  return `assets/places/${placeId}/zones/${sha256}.glb.gz`;
}
