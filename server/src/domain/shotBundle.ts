// ShotBundle: the provider-neutral, versioned, hashed description of one video generation.
// Pure (the client imports this file for types, the schema and the diff). Built by services/shotBundleBuilder.ts,
// rendered into provider requests by services/videoAdapters/*.
import { z } from 'zod';
import { generatedActionMarkSchema, projectHandlesSchema } from './generationTiming.js';
import { SPEC_MOVES } from './shotSpec.js';

export const SHOT_BUNDLE_VERSION = 1 as const;

export const BUNDLE_REFERENCE_ROLES = ['character', 'object', 'environment', 'style'] as const;
export type BundleReferenceRole = (typeof BUNDLE_REFERENCE_ROLES)[number];

export const BUNDLE_CAMERA_DIRECTIONS = ['left', 'right', 'up', 'down', 'in', 'out', 'clockwise', 'counterclockwise'] as const;
export type BundleCameraDirection = (typeof BUNDLE_CAMERA_DIRECTIONS)[number];

export const BUNDLE_INTENSITIES = ['subtle', 'moderate', 'strong'] as const;
export type BundleIntensity = (typeof BUNDLE_INTENSITIES)[number];

/** Where a field came from: the node that owns the value and the path inside it. */
export const bundleSourceSchema = z.object({
  nodeId: z.string().optional(),
  stage: z.string().optional(),
  path: z.string(),
  note: z.string().optional(),
}).strict();
export type BundleSource = z.infer<typeof bundleSourceSchema>;

const frameImageSchema = z.object({
  /** Project-relative media path. */
  url: z.string().min(1),
  frameId: z.string().optional(),
  planId: z.string().optional(),
  nodeId: z.string().optional(),
}).strict();

export const bundleReferenceSchema = z.discriminatedUnion('source', [
  z.object({
    source: z.literal('asset'),
    assetId: z.string().min(1),
    variantId: z.string().min(1),
    name: z.string(),
    url: z.string().min(1),
    role: z.enum(BUNDLE_REFERENCE_ROLES),
  }).strict(),
  z.object({
    source: z.literal('treatmentImage'),
    treatmentNodeId: z.string().min(1),
    imageId: z.string().min(1),
    name: z.string(),
    url: z.string().min(1),
    role: z.literal('style'),
  }).strict(),
]);
export type BundleReference = z.infer<typeof bundleReferenceSchema>;

export const shotBundleSchema = z.object({
  version: z.literal(SHOT_BUNDLE_VERSION),
  shotId: z.string().min(1),
  sceneId: z.string().optional(),
  /** Stable content hash of everything below except `hash` itself. */
  hash: z.string().min(1),
  images: z.object({
    /** The approved keyframe. Required: no video is generated without one. */
    startFrame: frameImageSchema,
    endFrame: frameImageSchema.optional(),
    references: z.array(bundleReferenceSchema),
  }).strict(),
  motion: z.object({
    /** One main action, then any follow-on beats in order. Words only. */
    action: z.object({ main: z.string(), then: z.array(z.string()) }).strict(),
    camera: z.object({
      move: z.enum([...SPEC_MOVES, 'path']),
      direction: z.enum(BUNDLE_CAMERA_DIRECTIONS).optional(),
      intensity: z.enum(BUNDLE_INTENSITIES).optional(),
      locked: z.boolean(),
    }).strict(),
    /** Length of the cut the edit wants. */
    cutDurationSec: z.number().positive(),
    /** Length to ask the model for (models have a minimum, about 3 to 5 s); adapters refine it to what they allow. */
    generateDurationSec: z.number().positive(),
    /** The window of the generated clip that is kept. */
    trim: z.object({ inSec: z.number().min(0), outSec: z.number().positive() }).strict(),
    handles: z.object({
      requested: projectHandlesSchema,
      effective: projectHandlesSchema,
    }).strict(),
    actionMarks: z.array(generatedActionMarkSchema).optional(),
    /** Read-time camera report (body, lens, stop, height, distance to lead) for the crew; never sent in prompts. */
    cameraReport: z.string().optional(),
    reference: z.object({
      standInsUrl: z.string().min(1),
      cleanUrl: z.string().min(1),
      rehearsalId: z.string().min(1),
      durationSec: z.number().positive(),
      fps: z.number().positive(),
    }).strict().optional(),
    fps: z.number().positive(),
    aspectRatio: z.string().min(1),
  }).strict(),
  text: z.object({
    sections: z.object({
      subject: z.string(),
      action: z.string(),
      camera: z.string(),
      environment: z.string(),
      style: z.string(),
    }).strict(),
    negative: z.string(),
  }).strict(),
  controls: z.object({
    seed: z.number().int().optional(),
    motionStrength: z.number().min(0).max(1).optional(),
    variations: z.number().int().min(1).max(8),
  }).strict(),
  audio: z.object({
    dialogue: z.string(),
    speaker: z.string().optional(),
    voiceRef: z.object({ assetId: z.string().optional(), sampleAudioUrl: z.string().optional() }).strict().optional(),
  }).strict().optional(),
  /** Field path (e.g. "motion.camera", "images.references[0]") to its source node and path. */
  provenance: z.record(bundleSourceSchema),
}).strict();
export type ShotBundle = z.infer<typeof shotBundleSchema>;

// ---- Stable serialisation and diff ----------------------------------------------------------------------------

/** JSON with sorted object keys, so equal bundles serialise identically. */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(item => stableStringify(item)).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export interface BundleDifference {
  path: string;
  before: unknown;
  after: unknown;
}

function flatten(value: unknown, prefix: string, into: Map<string, unknown>) {
  if (Array.isArray(value)) {
    if (!value.length) into.set(prefix, []);
    value.forEach((item, index) => flatten(item, `${prefix}[${index}]`, into));
  } else if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, item]) => item !== undefined);
    if (!entries.length) into.set(prefix, {});
    for (const [key, item] of entries) flatten(item, prefix ? `${prefix}.${key}` : key, into);
  } else into.set(prefix, value);
}

/** Field-level diff between two bundles (for the "what changed since the previous Take" view). `hash` is ignored. */
export function diffShotBundles(before: ShotBundle | undefined, after: ShotBundle): BundleDifference[] {
  const left = new Map<string, unknown>();
  const right = new Map<string, unknown>();
  if (before) flatten({ ...before, hash: undefined }, '', left);
  flatten({ ...after, hash: undefined }, '', right);
  const paths = [...new Set([...left.keys(), ...right.keys()])].sort();
  return paths.flatMap(path => (stableStringify(left.get(path)) === stableStringify(right.get(path))
    ? []
    : [{ path, before: left.get(path), after: right.get(path) }]));
}

/** What a video prompt must never contain: coordinates and metres. */
export function stripCoordinates(text: string): string {
  return text
    .replace(/\(\s*-?\d+(?:\.\d+)?(?:\s*,\s*-?\d+(?:\.\d+)?){1,2}\s*\)/g, '')
    .replace(/\b-?\d+(?:\.\d+)?\s*(?:m|metres?|meters?)\b(?!\w)/gi, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([,.;:])/g, '$1')
    .trim();
}
