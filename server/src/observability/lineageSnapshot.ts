import { resolvePlan } from '../domain/shotPlan.js';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { z } from 'zod';
import type { effectiveTreatmentTrace } from '../domain/treatment.js';
import { LINEAGE_DIGEST, lineageRefSchema, type LineageRef } from '../domain/lineageRef.js';
import { shotPlanSchema } from '../domain/storyboard.js';
import { atomicWrite, isInside, readContainedFile, serialized } from '../services/fileSafety.js';
import type { FilmProject, VersionNode } from '../services/projectService.js';
import { log } from './logger.js';
import { ATTR, setAttrs } from './trace.js';
import { lineageChain } from './traceStore.js';

export { LINEAGE_DIGEST, lineageRefSchema, type LineageRef };

/**
 * The graph context a generation ran against: upstream chain node inputs, the effective direction, and for frames
 * the panel's authoring fields, as they were in the project object at generation time. Stored content-addressed
 * under `<project>/.studio/lineage/<sha256>.json`; the capture time lives on the `LineageRef`, not in the file,
 * so identical context at the same revision always maps to one file.
 */

export const MAX_SNAPSHOT_BYTES = 1024 * 1024;
export const LINEAGE_DIR = path.join('.studio', 'lineage');

/**
 * Serializes snapshot saves with snapshot garbage collection (`pruneLineageSnapshots`), so a save that reuses an
 * existing file (and refreshes its mtime) can never interleave with the decision to delete it.
 */
export function withLineageStoreLock<T>(projectRoot: string, action: () => Promise<T>): Promise<T> {
  return serialized(`lineage-store:${path.resolve(projectRoot)}`, action);
}

/** Panel inputs: the panel minus its identity, outputs (frame, takes, last error) and links to other nodes. */
export const panelInputsSchema = shotPlanSchema.omit({
  id: true, frame: true, frameTakes: true, frameError: true, linkedPrevisId: true, linkedShotId: true,
});
export type PanelInputs = z.infer<typeof panelInputsSchema>;

export const snapshotNodeSchema = z.object({
  nodeId: z.string(),
  stage: z.string(),
  title: z.string().optional(),
  lastTraceId: z.string().optional(),
  inputs: z.object({
    prompt: z.string().optional(),
    textContent: z.string().optional(),
    direction: z.unknown().optional(),
    treatment: z.unknown().optional(),
    lookShift: z.unknown().optional(),
  }).strict(),
}).strict();
export type SnapshotNode = z.infer<typeof snapshotNodeSchema>;

/** `effectiveTreatmentTrace` output: the effective treatment and which layer supplied each field. */
const directionLayerSchema = { via: z.string(), nodeId: z.string().optional() };
const directionTraceSchema = z.object({
  treatment: z.record(z.unknown()),
  fields: z.array(z.object({
    ...directionLayerSchema,
    field: z.string(),
    value: z.unknown(),
    forNodeId: z.string().optional(),
    overridden: z.array(z.object({ ...directionLayerSchema, value: z.unknown() }).strict()),
  }).strict()),
  chain: z.array(z.string()),
}).strict();

// Compile-time tie: `directionTraceSchema` is strict, so a field added to `effectiveTreatmentTrace`'s output
// (at any level) must be added here too, or every capture would fail to parse. `npm run check` fails until it is.
type AssertTrue<T extends true> = T;
type SameKeys<A, B> = [Exclude<keyof A, keyof B>, Exclude<keyof B, keyof A>] extends [never, never] ? true : false;
type SourceTrace = ReturnType<typeof effectiveTreatmentTrace>;
type SchemaTrace = z.infer<typeof directionTraceSchema>;
export type DirectionTraceSchemaInSync = [
  AssertTrue<SourceTrace extends SchemaTrace ? true : false>,
  AssertTrue<SameKeys<SourceTrace, SchemaTrace>>,
  AssertTrue<SameKeys<SourceTrace['fields'][number], SchemaTrace['fields'][number]>>,
  AssertTrue<SameKeys<SourceTrace['fields'][number]['overridden'][number], SchemaTrace['fields'][number]['overridden'][number]>>,
];

export const lineageSnapshotSchema = z.object({
  version: z.literal(1),
  projectRevision: z.number().nullable(),
  targetNodeId: z.string(),
  planId: z.string().optional(),
  panel: panelInputsSchema.optional(),
  chain: z.array(snapshotNodeSchema),
  direction: directionTraceSchema,
  directionNodes: z.array(snapshotNodeSchema),
}).strict();
export type LineageSnapshot = z.infer<typeof lineageSnapshotSchema>;


function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(item => (item === undefined ? null : canonicalize(item)));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const item = (value as Record<string, unknown>)[key];
      if (item !== undefined) out[key] = canonicalize(item);
    }
    return out;
  }
  return value;
}

/** JSON with object keys sorted recursively, `undefined` keys dropped, array order kept, no whitespace. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

const digestOf = (text: string) => createHash('sha256').update(text).digest('hex');

function snapshotNode(node: VersionNode): SnapshotNode {
  const lastTraceId = node.artifacts?.metadata?.lastTraceId;
  const textContent = node.artifacts?.textContent;
  return {
    nodeId: node.id,
    stage: node.stage,
    ...(node.title ? { title: node.title } : {}),
    ...(typeof lastTraceId === 'string' ? { lastTraceId } : {}),
    inputs: {
      ...(typeof node.prompt === 'string' ? { prompt: node.prompt } : {}),
      ...(typeof textContent === 'string' ? { textContent } : {}),
      ...(node.treatment !== undefined ? { treatment: node.treatment } : {}),
      ...(node.lookShift !== undefined ? { lookShift: node.lookShift } : {}),
    },
  };
}

/**
 * Snapshot of the graph context for `nodeId` (and one shot plan when given). Undefined when the node or
 * the panel is not in the project, or the panel does not parse as panel inputs.
 */
export function buildLineageSnapshot(project: FilmProject, nodeId: string, planId?: string): LineageSnapshot | undefined {
  const resolved = lineageChain(project, nodeId);
  if (!resolved) return undefined;
  let panel: PanelInputs | undefined;
  if (planId) {
    const source = resolved.target.stage === 'shot' ? resolvePlan(project.nodes, nodeId)?.plan
      : resolved.target.shotList?.find(entry => entry.id === planId);
    if (!source || source.id !== planId) return;
    const fields = Object.fromEntries(panelInputsSchema.keyof().options.flatMap(key => (key in source ? [[key, source[key]]] : [])));
    const parsed = panelInputsSchema.safeParse(fields);
    if (!parsed.success) {
      log.warn({ nodeId, planId, issues: parsed.error.issues }, 'lineage snapshot: panel inputs did not parse');
      return undefined;
    }
    panel = parsed.data;
  }
  return {
    version: 1,
    projectRevision: typeof project.revision === 'number' ? project.revision : null,
    targetNodeId: nodeId,
    ...(planId ? { planId } : {}),
    ...(panel ? { panel } : {}),
    chain: resolved.chain.map(snapshotNode),
    direction: { ...resolved.direction, treatment: { ...resolved.direction.treatment } },
    directionNodes: resolved.directionNodes.map(snapshotNode),
  };
}

/**
 * Store a snapshot as canonical JSON named by its sha256, and return the digest. An existing file is kept (same
 * name means same content) and its mtime refreshed, so garbage collection's grace period covers the new reference;
 * otherwise (nothing there, or something that is not a regular file) the file is written atomically. Refuses a snapshot over `MAX_SNAPSHOT_BYTES` and a lineage dir that
 * resolves outside the project.
 */
export async function saveLineageSnapshot(projectRoot: string, snapshot: LineageSnapshot): Promise<string> {
  const content = canonicalJson(lineageSnapshotSchema.parse(snapshot));
  // The reader refuses anything larger, so such a file would only ever read back as unreadable.
  const bytes = Buffer.byteLength(content, 'utf8');
  if (bytes > MAX_SNAPSHOT_BYTES) throw new Error(`Lineage snapshot too large (${bytes} bytes, max ${MAX_SNAPSHOT_BYTES})`);
  const digest = digestOf(content);
  const dir = path.join(projectRoot, LINEAGE_DIR);
  await fs.mkdir(dir, { recursive: true });
  if (!isInside(await fs.realpath(projectRoot), await fs.realpath(dir))) {
    throw new Error('Lineage snapshot directory resolves outside the project');
  }
  const file = path.join(dir, `${digest}.json`);
  await withLineageStoreLock(projectRoot, async () => {
    const existing = await fs.lstat(file).catch(() => undefined);
    if (existing?.isFile()) {
      const now = new Date();
      await fs.utimes(file, now, now);
      return;
    }
    // Anything else at the path (a dangling or redirecting symlink) is not a saved snapshot: the reader would refuse
    // it. The atomic rename replaces the entry itself, never a symlink's target.
    await atomicWrite(file, content);
  });
  return digest;
}

/** Read a stored snapshot. Undefined (with a warning) for a bad digest, unsafe or missing file, bad content, or a digest mismatch. */
export async function readLineageSnapshot(projectRoot: string, sha: string): Promise<LineageSnapshot | undefined> {
  if (typeof sha !== 'string' || !LINEAGE_DIGEST.test(sha)) {
    log.warn({ sha: String(sha).slice(0, 80) }, 'lineage snapshot: invalid digest');
    return undefined;
  }
  try {
    const text = await readContainedFile(projectRoot, path.join(LINEAGE_DIR, `${sha}.json`), { maxBytes: MAX_SNAPSHOT_BYTES });
    if (text === undefined) {
      log.warn({ sha }, 'lineage snapshot: not readable');
      return undefined;
    }
    const parsed = lineageSnapshotSchema.safeParse(JSON.parse(text));
    if (!parsed.success) {
      log.warn({ sha, issues: parsed.error.issues }, 'lineage snapshot: content does not match the schema');
      return undefined;
    }
    if (text !== canonicalJson(parsed.data) || digestOf(text) !== sha) {
      log.warn({ sha }, 'lineage snapshot: content does not match its digest');
      return undefined;
    }
    return parsed.data;
  } catch (error) {
    log.warn({ err: error, sha }, 'lineage snapshot: could not be read');
    return undefined;
  }
}

/**
 * Build and store the snapshot for `nodeId` (and `planId`) from the project object the generation uses, and record
 * its digest on the active span. Never throws: any failure is a warning and undefined, so bookkeeping cannot fail
 * a generation.
 */
export async function captureLineageSafely(
  projectRoot: string,
  project: FilmProject,
  nodeId: string,
  planId?: string,
): Promise<LineageRef | undefined> {
  try {
    const snapshot = buildLineageSnapshot(project, nodeId, planId);
    if (!snapshot) {
      log.warn({ nodeId, planId }, 'lineage snapshot: target not found in the project; nothing captured');
      return undefined;
    }
    const sha = await saveLineageSnapshot(projectRoot, snapshot);
    setAttrs({ [ATTR.lineageSnapshot]: sha });
    return { snapshot: sha, capturedAt: new Date().toISOString() };
  } catch (error) {
    log.warn({ err: error, nodeId, planId }, 'lineage snapshot: capture failed');
    return undefined;
  }
}
