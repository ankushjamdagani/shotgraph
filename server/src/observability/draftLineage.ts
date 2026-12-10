import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { z } from 'zod';
import { appendJsonLine, readContainedFile } from '../services/fileSafety.js';
import type { GenerationCache } from '../services/generationCache.js';
import type { FilmProject } from '../services/projectService.js';
import { captureLineageSafely, lineageRefSchema, type LineageRef } from './lineageSnapshot.js';
import { log } from './logger.js';
import { ATTR, currentTraceId, setAttrs } from './trace.js';

/**
 * Durable map from a draft (the trace id a generation route returned as `draftId`) to the lineage ref captured
 * when it ran: `<project>/.studio/runs/draft-lineage.jsonl`, append-only, last entry per trace wins. Saves read it
 * instead of the trace file, which the local sink flushes in batches. Every function here warns instead of throwing.
 */

const DRAFT_TRACE_ID = /^[0-9a-f]{32}$/;
const DRAFT_LINEAGE_REL = path.join('.studio', 'runs', 'draft-lineage.jsonl');
/** Lines are ~150 bytes, so this holds hundreds of thousands of drafts. */
export const MAX_DRAFT_LINEAGE_BYTES = 64 * 1024 * 1024;

const draftLineageEntrySchema = z.object({ traceId: z.string().regex(DRAFT_TRACE_ID), lineage: lineageRefSchema }).strict();

export function draftLineageFile(projectRoot: string): string {
  return path.join(projectRoot, DRAFT_LINEAGE_REL);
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
  const wanted = new Set(traceIds.filter(id => typeof id === 'string' && DRAFT_TRACE_ID.test(id)));
  if (!wanted.size) return found;
  const file = draftLineageFile(projectRoot);
  try {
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
 * The ref for the current trace after a cached generation: when another trace produced the value (disk hit or
 * shared in-flight job), copy the producer's ref under the current trace; if the producer has none, record nothing.
 */
export async function adoptDraftLineage(projectRoot: string, producerTraceId: string | undefined): Promise<LineageRef | undefined> {
  const current = currentTraceId();
  if (!current) return undefined;
  if (!producerTraceId || producerTraceId === current) return draftLineageFor(projectRoot, current);
  const ref = await draftLineageFor(projectRoot, producerTraceId);
  if (!ref) return undefined;
  await recordDraftLineage(projectRoot, current, ref);
  setAttrs({ [ATTR.lineageSnapshot]: ref.snapshot });
  return ref;
}

/**
 * Run a draft generation through the generation cache and record the graph context it ran against. The producer
 * captures from `project` and `nodeId` inside its `generate()` callback and maps it to its trace before the value
 * is returned or written to the cache, so a waiter or disk reader always finds the mapping. Then the current trace
 * gets its ref (own, or copied from the producer).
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
  const result = await cache.run(options.scope, options.task, options.inputs, async () => {
    const value = await options.generate();
    const traceId = currentTraceId();
    if (nodeId && traceId) {
      const ref = await captureLineageSafely(projectRoot, project, nodeId);
      if (ref) await recordDraftLineage(projectRoot, traceId, ref);
    }
    return value;
  });
  const lineage = await adoptDraftLineage(projectRoot, result.producerTraceId);
  return { value: result.value, cached: result.cached, shared: result.shared, ...(lineage ? { lineage } : {}) };
}
