import { z } from 'zod';

export const PLACE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const placeIdSchema = z.string().regex(PLACE_ID_RE, 'Id must match ^[A-Za-z0-9_-]{1,64}$');

export const PLACE_NOTE_MAX = 2000;
export const PLACE_BOOKMARK_MAX = 40;

const coordSchema = z.number().finite().min(-600).max(600);
const vec3Schema = z.tuple([coordSchema, coordSchema, coordSchema]);

export const placeBookmarkSchema = z
  .object({
    id: placeIdSchema,
    name: z.string().trim().min(1).max(80),
    position: vec3Schema,
    target: vec3Schema,
    mm: z.number().finite().min(8).max(300),
  })
  .strict();
export type PlaceBookmark = z.infer<typeof placeBookmarkSchema>;

export const placeBookmarksSchema = z
  .array(placeBookmarkSchema)
  .max(PLACE_BOOKMARK_MAX)
  .refine((items) => new Set(items.map((item) => item.id)).size === items.length, {
    message: 'Bookmark ids must be unique',
  });

export const PLACE_BUDGET = {
  draws: 1500,
  triangles: 2_500_000,
  bytes: 40_000_000,
  lights: 32,
} as const;

/** What a phone still draws smoothly while a camera is moved. */
export const PHONE_BUDGET = { draws: 400, triangles: 600_000, bytes: 12_000_000, lights: 12 } as const;

export const builtPlaceCostSchema = z
  .object({
    draws: z.number().int().nonnegative(),
    triangles: z.number().int().nonnegative(),
    bytes: z.number().int().nonnegative(),
    lights: z.number().int().nonnegative(),
  })
  .strict();
export type BuiltPlaceCost = z.infer<typeof builtPlaceCostSchema>;

export const builtPlaceVersionKindSchema = z.enum(['plan', 'detail']);
export type BuiltPlaceVersionKind = z.infer<typeof builtPlaceVersionKindSchema>;

export const builtPlaceVersionSchema = z
  .object({
    id: placeIdSchema,
    kind: builtPlaceVersionKindSchema,
    createdAt: z.string().min(1),
    note: z.string().max(PLACE_NOTE_MAX).optional(),
    cost: builtPlaceCostSchema,
    /** It was made from a plan of the place, so cameras can be placed in it. */
    planned: z.literal(true).optional(),
  })
  .strict();
export type BuiltPlaceVersion = z.infer<typeof builtPlaceVersionSchema>;

export const builtPlaceSchema = z
  .object({
    id: placeIdSchema,
    name: z.string().trim().min(1).max(120),
    versionId: placeIdSchema,
    versions: z.array(builtPlaceVersionSchema).min(1),
    locked: z.array(z.string().min(1)).optional(),
    bookmarks: placeBookmarksSchema.optional(),
    createdAt: z.string().min(1),
    updatedAt: z.string().min(1),
  })
  .strict()
  .refine((place) => place.versions.some((v) => v.id === place.versionId), {
    message: 'versionId must be one of versions',
    path: ['versionId'],
  });
export type BuiltPlace = z.infer<typeof builtPlaceSchema>;

/** Whether cameras can be placed in the version of a set that is in use. A set brought in as a model has no plan. */
export function setHasPlan(place: { versionId: string; versions: Pick<BuiltPlaceVersion, 'id' | 'kind' | 'planned'>[] } | undefined): boolean {
  const version = place?.versions.find(({ id }) => id === place.versionId);
  return Boolean(version && (version.kind === 'plan' || version.planned));
}

/** The rough version a phone shows instead of a detailed one that is too heavy for it, if there is one. */
export function roughForPhone(place: { versions: Pick<BuiltPlaceVersion, 'id' | 'kind' | 'cost'>[] } | undefined, versionId: string): string | undefined {
  const at = place?.versions.findIndex(({ id }) => id === versionId) ?? -1;
  const version = place?.versions[at];
  if (!version || version.kind === 'plan') return undefined;
  if ((Object.keys(PHONE_BUDGET) as (keyof typeof PHONE_BUDGET)[]).every((part) => version.cost[part] <= PHONE_BUDGET[part])) return undefined;
  return place!.versions.slice(0, at).reverse().find(({ kind }) => kind === 'plan')?.id;
}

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
  plan: string;
  cameras: string;
} {
  assertValidPlaceId(placeId, 'placeId');
  assertValidPlaceId(versionId, 'versionId');
  const base = `assets/places/${placeId}/versions/${versionId}`;
  return {
    manifest: `${base}/manifest.json`,
    source: `${base}/source.json.gz`,
    still: `${base}/still.jpg`,
    plan: `${base}/plan.json.gz`,
    cameras: `${base}/cameras.json`,
  };
}

export function zoneFile(placeId: string, sha256: string): string {
  assertValidPlaceId(placeId, 'placeId');
  assertValidPlaceId(sha256, 'sha256');
  return `assets/places/${placeId}/zones/${sha256}.glb.gz`;
}

export const PLACE_SENSOR_WIDTH_MM = 36;
const PLACE_BASE_ASPECT = 16 / 9;

/** Vertical field of view (degrees) for a 36 mm wide sensor at 16:9, keeping the full 16:9 frame visible. */
export function placeFov(mm: number, aspect: number): number {
  const safeMm = Number.isFinite(mm) && mm > 0 ? mm : 35;
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : PLACE_BASE_ASPECT;
  const halfHeight =
    safeAspect < PLACE_BASE_ASPECT
      ? PLACE_SENSOR_WIDTH_MM / 2 / safeAspect
      : PLACE_SENSOR_WIDTH_MM / PLACE_BASE_ASPECT / 2;
  return (2 * Math.atan(halfHeight / safeMm) * 180) / Math.PI;
}

/** Focal length (mm) on the 36 mm place sensor for a given vertical field of view and aspect. */
export function placeFovToMm(fovDeg: number, aspect: number): number {
  const safeFov = Number.isFinite(fovDeg) && fovDeg > 0 && fovDeg < 179 ? fovDeg : 45;
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : PLACE_BASE_ASPECT;
  const halfHeight =
    safeAspect < PLACE_BASE_ASPECT
      ? PLACE_SENSOR_WIDTH_MM / 2 / safeAspect
      : PLACE_SENSOR_WIDTH_MM / PLACE_BASE_ASPECT / 2;
  return Number((halfHeight / Math.tan((safeFov * Math.PI) / 180 / 2)).toFixed(2));
}
