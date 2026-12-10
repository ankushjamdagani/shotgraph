import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { z } from 'zod';
import { appendJsonLine, atomicWrite, forEachOwnFileLine, readContainedFile, serialized } from '../services/fileSafety.js';
import { TRACE_ID_PATTERN } from '../domain/traceId.js';
import type { GenerationCache } from '../services/generationCache.js';
import type { FilmProject } from '../services/projectService.js';
import { captureLineageSafely, lineageRefSchema, readLineageSnapshot, type LineageRef } from './lineageSnapshot.js';
import { log } from './logger.js';
import { traceRetentionDays } from './retention.js';
import { ATTR, currentTraceId, setAttrs } from './trace.js';

/**
 * Durable map from a draft (the trace id a generation route returned as `draftId`) to the lineage ref captured
 * when it ran: `<project>/.studio/runs/draft-lineage.jsonl`, append-only, last entry per trace wins. Saves read it
 * instead of the trace file, which the local sink flushes in batches. Every function here warns instead of throwing,
 * except `compactDraftLineage`, which keeps the map bounded: latest entry per trace, none older than the trace
 * retention.
 */

const DRAFT_LINEAGE_REL = path.join('.studio', 'runs', 'draft-lineage.jsonl');
/** Lines are ~150 bytes, so this holds hundreds of thousands of drafts. */
export const MAX_DRAFT_LINEAGE_BYTES = 64 * 1024 * 1024;

const draftLineageEntrySchema = z.object({ traceId: z.string().regex(TRACE_ID_PATTERN), lineage: lineageRefSchema }).strict();

export function draftLineageFile(projectRoot: string): string {
  // Resolved so appends and compaction share one lock key however the root is spelled.
  return path.join(path.resolve(projectRoot), DRAFT_LINEAGE_REL);
}

/**
 * Rewrite the map with only the latest valid entry per trace, dropping entries captured before the trace retention
 * (their traces, and so their drafts, are gone). Atomic, under the append lock; the file is streamed, so a map past
 * the read cap is compacted too. Leaves the file untouched when nothing would change. Throws on I/O failure.
 */
export async function compactDraftLineage(
  projectRoot: string,
  options: { now?: number; retentionDays?: number } = {},
): Promise<{ kept: number; dropped: number }> {
  const file = draftLineageFile(projectRoot);
  const cutoff = (options.now ?? Date.now()) - (options.retentionDays ?? traceRetentionDays()) * 86_400_000;
  return serialized(file, async () => {
    const latest = new Map<string, z.infer<typeof draftLineageEntrySchema>>();
    let lines = 0;
    await forEachOwnFileLine(file, (line) => {
      lines += 1;
      let value: unknown;
      try { value = JSON.parse(line); } catch { return; }
      const entry = draftLineageEntrySchema.safeParse(value);
      if (!entry.success) return;
      latest.delete(entry.data.traceId); // re-insert so the map keeps append order of the latest entries
      latest.set(entry.data.traceId, entry.data);
    });
    const kept = [...latest.values()].filter(entry => Date.parse(entry.lineage.capturedAt) >= cutoff);
    const dropped = lines - kept.length;
    if (!dropped) return { kept: kept.length, dropped };
    await atomicWrite(file, kept.map(entry => JSON.stringify(entry)).join('\n') + (kept.length ? '\n' : ''));
    log.info({ file, kept: kept.length, dropped }, 'draft lineage: map compacted');
    return { kept: kept.length, dropped };
  });
}

/** Snapshot digests the draft map points to (every valid entry). Undefined when the map cannot be read. */
export async function draftLineageSnapshots(projectRoot: string): Promise<Set<string> | undefined> {
  const out = new Set<string>();
  try {
    await forEachOwnFileLine(draftLineageFile(projectRoot), (line) => {
      let value: unknown;
      try { value = JSON.parse(line); } catch { return; }
      const entry = draftLineageEntrySchema.safeParse(value);
      if (entry.success) out.add(entry.data.lineage.snapshot);
    });
    return out;
  } catch (error) {
    log.warn({ err: error, file: draftLineageFile(projectRoot) }, 'draft lineage: map not readable');
    return undefined;
  }
}

export async function recordDraftLineage(projectRoot: string, traceId: string, ref: LineageRef): Promise<void> {
  const parsed = draftLineageEntrySchema.safeParse({ traceId, lineage: ref });
  if (!parsed.success) {
    log.warn({ traceId: String(traceId).slice(0, 80), issues: parsed.error.issues }, 'draft lineage: refused an invalid entry');
    return;
  }
  const file = draftLineageFile(projectRoot);
  try {
    await appendJsonLine(file, parsed.data);
  } catch (error) {
    log.warn({ err: error, file }, 'draft lineage: append failed');
  }
}

export async function draftLineageFor(projectRoot: string, traceId: string): Promise<LineageRef | undefined> {
  return (await draftLineagesFor(projectRoot, [traceId])).get(traceId);
}

/** Refs for several drafts with one read of the map. Drafts without a valid entry are absent from the result. */
export async function draftLineagesFor(projectRoot: string, traceIds: string[]): Promise<Map<string, LineageRef>> {
  const found = new Map<string, LineageRef>();
  const wanted = new Set(traceIds.filter(id => typeof id === 'string' && TRACE_ID_PATTERN.test(id)));
  if (!wanted.size) return found;
  const file = draftLineageFile(projectRoot);
  try {
    // readContainedFile returns undefined both for a missing file and for a refused one (escaping, not a file, too
    // large). Check for absence first so only a refusal warns.
    const exists = await fs.lstat(file).then(() => true, (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return false;
      throw error;
    });
    if (!exists) return found;
    const raw = await readContainedFile(projectRoot, DRAFT_LINEAGE_REL, { maxBytes: MAX_DRAFT_LINEAGE_BYTES });
    if (raw === undefined) {
      log.warn({ file }, 'draft lineage: map is not readable (outside the project, not a file, or too large)');
      return found;
    }
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      let value: unknown;
      try { value = JSON.parse(line); } catch { continue; }
      const entry = draftLineageEntrySchema.safeParse(value);
      if (entry.success && wanted.has(entry.data.traceId)) found.set(entry.data.traceId, entry.data.lineage);
    }
    return found;
  } catch (error) {
    log.warn({ err: error, file }, 'draft lineage: read failed');
    return found;
  }
}

/**
 * The ref for the current trace when another trace produced the value (disk hit or shared in-flight job): copy the
 * producer's ref under the current trace, but only when the producer's snapshot is for the same target node. The
 * `skill-v1` cache key leaves out the target, so a result made for node A can be reused for node B; B then gets no
 * ref (A's context is not B's). An unreadable producer snapshot also records nothing: the target cannot be proven.
 */
export async function adoptDraftLineage(
  projectRoot: string,
  producerTraceId: string | undefined,
  nodeId: string | undefined,
): Promise<LineageRef | undefined> {
  const current = currentTraceId();
  if (!current || !producerTraceId || producerTraceId === current) return undefined;
  const ref = await draftLineageFor(projectRoot, producerTraceId);
  if (!ref) return undefined;
  const snapshot = await readLineageSnapshot(projectRoot, ref.snapshot);
  if (!snapshot) {
    log.info({ producerTraceId, snapshot: ref.snapshot }, 'draft lineage: producer snapshot unreadable; no lineage recorded for the reused result');
    return undefined;
  }
  if (snapshot.targetNodeId !== nodeId) {
    log.info({ producerTraceId, producerNodeId: snapshot.targetNodeId, nodeId }, 'draft lineage: cached result was produced for a different node; no lineage recorded');
    return undefined;
  }
  await recordDraftLineage(projectRoot, current, ref);
  setAttrs({ [ATTR.lineageSnapshot]: ref.snapshot });
  return ref;
}

/**
 * Run a draft generation through the generation cache and record the graph context it ran against. The producer
 * captures from `project` and `nodeId` inside its `generate()` callback and maps it to its trace before the value
 * is returned or written to the cache, so a waiter or disk reader always finds the mapping. A reused result (disk
 * hit or shared job) gets the producer's ref only when it was produced for the same node (`adoptDraftLineage`).
 */
export async function generateDraftWithLineage<T>(
  cache: GenerationCache,
  options: {
    scope: string | undefined;
    task: string;
    inputs: unknown;
    projectRoot: string;
    project: FilmProject;
    nodeId?: string;
    generate: () => Promise<T>;
  },
): Promise<{ value: T; cached: boolean; shared: boolean; lineage?: LineageRef }> {
  const { projectRoot, project, nodeId } = options;
  let own: LineageRef | undefined;
  let produced = false;
  const result = await cache.run(options.scope, options.task, options.inputs, async () => {
    const value = await options.generate();
    produced = true;
    const traceId = currentTraceId();
    if (nodeId && traceId) {
      const ref = await captureLineageSafely(projectRoot, project, nodeId);
      if (ref) {
        await recordDraftLineage(projectRoot, traceId, ref);
        own = ref;
      }
    }
    return value;
  });
  const lineage = produced ? own : await adoptDraftLineage(projectRoot, result.producerTraceId, nodeId);
  return { value: result.value, cached: result.cached, shared: result.shared, ...(lineage ? { lineage } : {}) };
}
