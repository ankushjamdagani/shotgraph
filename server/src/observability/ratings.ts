import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { z } from 'zod';
import { runsRoot } from './localSink.js';
import { reconcileEvalItem, type EvalSyncOutcome } from './evalDataset.js';
import { langfuseTarget } from './otel.js';
import { sanitizeOutbound } from './redact.js';
import { ATTR, recordEvent, setAttrs } from './trace.js';
import { findTraceFile } from './traceStore.js';
import type { LineageRef } from '../domain/lineageRef.js';
import { readOwnFile } from '../services/fileSafety.js';
import type { FilmProject } from '../services/projectService.js';

/**
 * Output-scoped quality ratings (`<project>/.studio/runs/ratings.jsonl`) with queued Langfuse score mirroring.
 * Ratings are keyed by `(kind, id)` so the latest vote per output replaces earlier ones even across trace retries.
 */

export const RATING_OUTPUT_KINDS = ['node', 'frame', 'take', 'voiceTake', 'soundTake'] as const;
export type RatingOutputKind = typeof RATING_OUTPUT_KINDS[number];

export const ratedOutputSchema = z
  .object({
    kind: z.enum(RATING_OUTPUT_KINDS),
    id: z.string().trim().min(1).max(200),
    traceId: z.string().regex(/^[0-9a-f]{32}$/),
  })
  .strict();
export type RatedOutput = z.infer<typeof ratedOutputSchema>;

export const ratingValueSchema = z.enum(['up', 'down']);
export type RatingValue = z.infer<typeof ratingValueSchema>;

export const ratingInputSchema = z
  .object({
    output: ratedOutputSchema,
    value: ratingValueSchema,
    note: z.string().trim().max(1000).optional(),
  })
  .strict();
export type RatingInput = z.infer<typeof ratingInputSchema>;

export const ratingRecordSchema = z
  .object({
    output: ratedOutputSchema,
    value: ratingValueSchema,
    note: z.string().trim().max(1000).optional(),
    at: z.string().min(1),
  })
  .strict();
export type RatingRecord = z.infer<typeof ratingRecordSchema>;

export function outputRatingKey(output: Pick<RatedOutput, 'kind' | 'id'>): string {
  return `${output.kind}:${output.id}`;
}

export function ratingsFile(projectRoot: string): string {
  return path.join(runsRoot(projectRoot), 'ratings.jsonl');
}

/** About 200k votes. A larger log fails reads (and new votes) with `EFBIG` instead of being read whole. */
export const MAX_RATINGS_BYTES = 64 * 1024 * 1024;
const readRatingsRaw = async (file: string) => (await readOwnFile(file, MAX_RATINGS_BYTES)) ?? '';

function notFoundError(message: string) {
  return Object.assign(new Error(message), { statusCode: 404 });
}

function mismatchError(message: string) {
  return Object.assign(new Error(message), { statusCode: 422 });
}

export interface ResolvedProjectOutput {
  nodeId: string;
  panelId?: string;
  traceId?: string;
  /**
   * Graph context the selected generation ran against, when one was recorded. Set only for `node` (the selected
   * `generated` history entry) and `frame` outputs; other kinds do not capture lineage yet.
   */
  lineage?: LineageRef;
  validTraceIds: string[];
  hasTrace: (traceId: string) => boolean;
}

/** Parse a `<kind>:<id>` output selector (debug bundle and lineage queries). Throws a 400 error on bad input. */
export function parseOutputSelector(rawOutput: string): { kind: RatingOutputKind; id: string } {
  const sep = rawOutput.indexOf(':');
  if (sep <= 0) {
    throw Object.assign(new Error('Expected output in <kind:id> format.'), { statusCode: 400 });
  }
  const kindRaw = rawOutput.slice(0, sep);
  const id = rawOutput.slice(sep + 1).trim();
  const parsedKind = z.enum(RATING_OUTPUT_KINDS).safeParse(kindRaw);
  if (!parsedKind.success || !id) {
    throw Object.assign(new Error('Invalid output identifier.'), { statusCode: 400 });
  }
  return { kind: parsedKind.data, id };
}

type HistoryEntry = { traceId: string; lineage?: LineageRef };

/** `generated` history entries of a node, newest first. */
function generatedEntries(node: FilmProject['nodes'][string]): HistoryEntry[] {
  const history: any[] = Array.isArray(node.artifacts?.metadata?.traceHistory) ? node.artifacts.metadata.traceHistory : [];
  return history.filter((entry) => entry?.kind === 'generated' && typeof entry.traceId === 'string');
}

/**
 * Look up an output strictly within `project` so callers (ratings, debug bundle, lineage) share ownership
 * validation. `traceId` selects one generation: it must be a trace stamped on the output (else a 422 error); for
 * `node` and `take` it picks that entry of the generated history instead of the newest one.
 */
export function resolveProjectOutput(
  project: FilmProject,
  kind: RatingOutputKind,
  id: string,
  traceId?: string,
): ResolvedProjectOutput {
  const resolved = resolveOutputRecord(project, kind, id, traceId);
  if (traceId !== undefined && !resolved.hasTrace(traceId)) {
    throw mismatchError(`Trace ${traceId} is not a generation of ${kind} "${id}".`);
  }
  return resolved;
}

function fromHistory(nodeId: string, entries: HistoryEntry[], traceId: string | undefined, withLineage: boolean): ResolvedProjectOutput {
  const ids = entries.map((entry) => entry.traceId);
  const selected = traceId === undefined ? entries[0] : entries.find((entry) => entry.traceId === traceId);
  return {
    nodeId,
    traceId: selected?.traceId,
    ...(withLineage && selected?.lineage ? { lineage: selected.lineage } : {}),
    validTraceIds: ids,
    hasTrace: (candidate) => ids.includes(candidate),
  };
}

function resolveOutputRecord(
  project: FilmProject,
  kind: RatingOutputKind,
  id: string,
  traceId: string | undefined,
): ResolvedProjectOutput {
  const nodes = Object.values(project.nodes);
  if (kind === 'node') {
    const node = project.nodes[id];
    if (!node) throw notFoundError(`Output node "${id}" was not found in this project.`);
    return fromHistory(node.id, generatedEntries(node), traceId, true);
  }
  if (kind === 'take') {
    const take = project.nodes[id];
    if (!take || take.stage !== 'footage') {
      throw notFoundError(`Shot take "${id}" was not found in this project.`);
    }
    return fromHistory(take.id, generatedEntries(take), traceId, false);
  }
  if (kind === 'frame') {
    for (const node of nodes) {
      if (node.stage !== 'storyboard') continue;
      for (const panel of node.storyboardPanels ?? []) {
        const frames = [panel.frame, ...(panel.frameTakes ?? [])].filter(Boolean);
        const match = frames.find((frame) => frame!.id === id);
        if (!match) continue;
        return {
          nodeId: node.id,
          panelId: panel.id,
          traceId: match.traceId,
          ...(match.lineage ? { lineage: match.lineage } : {}),
          validTraceIds: match.traceId ? [match.traceId] : [],
          hasTrace: (candidate) => match.traceId === candidate,
        };
      }
    }
    throw notFoundError(`Storyboard frame "${id}" was not found in this project.`);
  }
  if (kind === 'voiceTake') {
    for (const node of nodes) {
      const records = node.voiceController?.lines?.flatMap((line) => line.takes) ?? [];
      const match = records.find((take) => take.id === id);
      if (!match) continue;
      return {
        nodeId: node.id,
        traceId: match.traceId,
        validTraceIds: match.traceId ? [match.traceId] : [],
        hasTrace: (candidate) => match.traceId === candidate,
      };
    }
    throw notFoundError(`Voice take "${id}" was not found in this project.`);
  }
  for (const node of nodes) {
    const records = [
      ...(node.audioSpec?.takes ?? []),
      ...(node.soundItems?.flatMap((item) => item.spec.takes) ?? []),
    ];
    const match = records.find((take) => take.id === id);
    if (!match) continue;
    return {
      nodeId: node.id,
      traceId: match.traceId,
      validTraceIds: match.traceId ? [match.traceId] : [],
      hasTrace: (candidate) => match.traceId === candidate,
    };
  }
  throw notFoundError(`Sound take "${id}" was not found in this project.`);
}

/** Validate that `output` belongs to `project` and its stamped producer trace matches `output.traceId`. */
export function validateOutputInProject(project: FilmProject, output: RatedOutput): void {
  const resolved = resolveProjectOutput(project, output.kind, output.id);
  if (!resolved.hasTrace(output.traceId)) {
    const kindLabel = output.kind === 'take' ? 'take' : output.kind === 'voiceTake' ? 'voice take' : output.kind === 'soundTake' ? 'sound take' : output.kind === 'frame' ? 'frame' : 'node';
    throw mismatchError(`Trace ${output.traceId} is not stamped on ${kindLabel} "${output.id}".`);
  }
}

const writeChains = new Map<string, Promise<void>>();
const mirrorChains = new Map<string, Promise<unknown>>();
const versionByFile = new Map<string, number>();

function enqueueWrite<T>(file: string, fn: () => Promise<T>): Promise<T> {
  const prev = writeChains.get(file) ?? Promise.resolve();
  const next = prev.then(fn);
  // Keep queue tail always fulfilled so failed writes never create unhandled rejections.
  const tail = next.then(
    () => undefined,
    () => undefined,
  ).finally(() => {
    if (writeChains.get(file) === tail) writeChains.delete(file);
  });
  writeChains.set(file, tail);
  return next;
}

function parseRatingLines(raw: string): {
  latest: Record<string, RatingRecord>;
  firstTimestampByKey: Record<string, string>;
  count: number;
} {
  const latest: Record<string, RatingRecord> = {};
  const firstTimestampByKey: Record<string, string> = {};
  let count = 0;
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      const parsed = ratingRecordSchema.safeParse(JSON.parse(line));
      if (!parsed.success) continue;
      const key = outputRatingKey(parsed.data.output);
      if (!firstTimestampByKey[key]) firstTimestampByKey[key] = parsed.data.at;
      latest[key] = parsed.data;
      count += 1;
    } catch {
      // Ignore partial/malformed trailing lines.
    }
  }
  return { latest, firstTimestampByKey, count };
}

/** Read current deduplicated ratings (latest vote per `kind:id`) and current monotonic version. */
export async function readRatingsSnapshot(projectRoot: string): Promise<{
  ratings: Record<string, RatingRecord>;
  version: number;
}> {
  const file = ratingsFile(projectRoot);
  const raw = await readRatingsRaw(file);
  const parsed = parseRatingLines(raw);
  const trackedVersion = versionByFile.get(file) ?? parsed.count;
  versionByFile.set(file, Math.max(trackedVersion, parsed.count));
  return { ratings: parsed.latest, version: versionByFile.get(file)! };
}

/** Read current deduplicated ratings (latest vote per `kind:id`) from `<project>/.studio/runs/ratings.jsonl`. */
export async function readRatings(projectRoot: string): Promise<Record<string, RatingRecord>> {
  return (await readRatingsSnapshot(projectRoot)).ratings;
}

/**
 * The latest `value` rating of one output on one generation (`traceId`), from the full rating history rather than
 * the latest vote per output. Used to rebuild an eval item from the rating that produced it.
 */
export async function latestRatingForTrace(
  projectRoot: string,
  output: Pick<RatedOutput, 'kind' | 'id'>,
  traceId: string,
  value: RatingValue,
): Promise<RatingRecord | undefined> {
  const raw = await readRatingsRaw(ratingsFile(projectRoot));
  const key = outputRatingKey(output);
  let found: RatingRecord | undefined;
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    let json: unknown;
    try { json = JSON.parse(line); } catch { continue; }
    const parsed = ratingRecordSchema.safeParse(json);
    if (!parsed.success) continue;
    const record = parsed.data;
    if (outputRatingKey(record.output) === key && record.output.traceId === traceId && record.value === value) found = record;
  }
  return found;
}

export interface MirrorRatingOptions {
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
  retryDelaysMs?: number[];
  scoreTimestamp?: string;
}

export function langfuseScoreId(projectId: string, output: Pick<RatedOutput, 'kind' | 'id'>): string {
  return createHash('sha256').update(`${projectId}\0${output.kind}\0${output.id}`).digest('hex');
}

export type MirrorOutcome = 'sent' | 'skipped' | 'failed';

/** Bounded retry delays for Langfuse writes (score mirror and eval dataset sync). */
export const LANGFUSE_RETRY_DELAYS_MS: readonly number[] = [50, 150];

/**
 * Mirror a rating to Langfuse `/api/public/scores` using stable `{ id, name, timestamp }` replacement
 * semantics and explicit `comment: ''` when clearing a prior note. Never throws.
 */
export async function mirrorRatingToLangfuse(
  projectRoot: string,
  projectId: string,
  record: RatingRecord,
  options: MirrorRatingOptions = {},
): Promise<MirrorOutcome> {
  const env = options.env ?? process.env;
  const target = langfuseTarget(env);
  if (!target) return 'skipped';
  const fetchFn = options.fetchFn ?? fetch;
  const delays = options.retryDelaysMs ?? LANGFUSE_RETRY_DELAYS_MS;
  // Same gate and mode as the eval dataset note: redact, scrub local paths, hash in hashes mode.
  const comment = record.note ? sanitizeOutbound(record.note, projectRoot, { env }) : '';
  const payload = {
    id: langfuseScoreId(projectId, record.output),
    traceId: record.output.traceId,
    name: 'user-rating',
    timestamp: options.scoreTimestamp ?? record.at,
    value: record.value === 'up' ? 1 : 0,
    dataType: 'NUMERIC',
    comment,
    metadata: {
      outputKind: record.output.kind,
      outputId: record.output.id,
      rating: record.value,
    },
  };

  for (let attempt = 0; attempt <= delays.length; attempt += 1) {
    try {
      const response = await fetchFn(`${target.host}/api/public/scores`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: target.authorization,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(4000),
      });
      if (response.ok) return 'sent';
      if (response.status < 500 && response.status !== 429) return 'failed';
    } catch {
      // Bounded retry below.
    }
    if (attempt < delays.length) {
      await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
    }
  }
  return 'failed';
}

function enqueueMirror(
  projectRoot: string,
  projectId: string,
  record: RatingRecord,
  scoreTimestamp: string,
  options: MirrorRatingOptions,
): Promise<MirrorOutcome> {
  const key = `${projectId}\0${outputRatingKey(record.output)}`;
  const prev = mirrorChains.get(key) ?? Promise.resolve();
  const next = prev
    .catch(() => undefined)
    .then(async (): Promise<MirrorOutcome> => {
      // Project-scoped check only: never pull from shared draft store or mirror unverified traces.
      const verified = await findTraceFile(projectRoot, record.output.traceId, { includeShared: false }).catch(
        () => undefined,
      );
      if (!verified) {
        recordEvent('rating.mirror_skipped', {
          reason: 'unverified_trace',
          outputKind: record.output.kind,
          outputId: record.output.id,
          traceId: record.output.traceId,
        });
        return 'skipped';
      }
      return mirrorRatingToLangfuse(projectRoot, projectId, record, { ...options, scoreTimestamp });
    })
    .catch((): MirrorOutcome => 'failed');
  const tail = next.finally(() => {
    if (mirrorChains.get(key) === tail) mirrorChains.delete(key);
  });
  mirrorChains.set(key, tail);
  return tail;
}

/** Wait for pending background Langfuse score mirrors to settle (useful in tests). */
export async function flushRatingMirrors(): Promise<void> {
  while (mirrorChains.size > 0) {
    await Promise.allSettled([...mirrorChains.values()]);
  }
}

export interface RecordRatingOptions extends MirrorRatingOptions {
  at?: string;
}

export async function recordRating(
  project: FilmProject,
  input: RatingInput,
  options: RecordRatingOptions = {},
): Promise<{ rating: RatingRecord; version: number; mirrorPromise: Promise<MirrorOutcome>; datasetSyncPromise: Promise<EvalSyncOutcome> }> {
  const parsed = ratingInputSchema.parse(input);
  validateOutputInProject(project, parsed.output);
  const note = parsed.note?.trim() || undefined;
  const record: RatingRecord = {
    output: parsed.output,
    value: parsed.value,
    ...(note ? { note } : {}),
    at: options.at ?? new Date().toISOString(),
  };
  setAttrs({
    'studio.rating.value': record.value,
    'studio.rating.output_kind': record.output.kind,
    'studio.rating.output_id': record.output.id,
    'studio.rating.trace_id': record.output.traceId,
    ...(note ? { [ATTR.ratingNote]: note } : {}),
  });
  const file = ratingsFile(project.projectRoot);
  const key = outputRatingKey(record.output);
  const { scoreTimestamp, version } = await enqueueWrite(file, async () => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const existingRaw = await readRatingsRaw(file);
    const parsedExisting = parseRatingLines(existingRaw);
    const stableTimestamp = parsedExisting.firstTimestampByKey[key] ?? record.at;
    await fs.appendFile(file, JSON.stringify(record) + '\n', 'utf8');
    const nextVersion = Math.max(versionByFile.get(file) ?? 0, parsedExisting.count) + 1;
    versionByFile.set(file, nextVersion);
    return { scoreTimestamp: stableTimestamp, version: nextVersion };
  });
  const mirrorPromise = enqueueMirror(project.projectRoot, project.id, record, scoreTimestamp, options);
  // Own per-output chain: the dataset item follows the latest persisted rating whatever the score mirror does.
  const datasetSyncPromise = reconcileEvalItem(project.projectRoot, project.id, record.output);
  return { rating: record, version, mirrorPromise, datasetSyncPromise };
}
