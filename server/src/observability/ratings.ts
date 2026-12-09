import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { z } from 'zod';
import { runsRoot } from './localSink.js';
import { reconcileEvalItem, type EvalSyncOutcome } from './evalDataset.js';
import { langfuseTarget } from './otel.js';
import { redactText } from './redact.js';
import { ATTR, recordEvent, setAttrs } from './trace.js';
import { findTraceFile } from './traceStore.js';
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

function hashSha256(text: string): string {
  return 'sha256:' + createHash('sha256').update(text).digest('hex');
}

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
  validTraceIds: string[];
  hasTrace: (traceId: string) => boolean;
}

/** Look up an output strictly within `project` so callers (ratings & debug-bundle) share ownership validation. */
export function resolveProjectOutput(
  project: FilmProject,
  kind: RatingOutputKind,
  id: string,
): ResolvedProjectOutput {
  const nodes = Object.values(project.nodes);
  if (kind === 'node') {
    const node = project.nodes[id];
    if (!node) throw notFoundError(`Output node "${id}" was not found in this project.`);
    const history: any[] = Array.isArray(node.artifacts?.metadata?.traceHistory) ? node.artifacts.metadata.traceHistory : [];
    const generated = history.filter((entry) => entry?.kind === 'generated' && typeof entry.traceId === 'string').map((e) => e.traceId as string);
    return {
      nodeId: node.id,
      traceId: generated[0],
      validTraceIds: generated,
      hasTrace: (traceId) => generated.includes(traceId),
    };
  }
  if (kind === 'take') {
    const take = project.nodes[id];
    if (!take || take.stage !== 'footage') {
      throw notFoundError(`Shot take "${id}" was not found in this project.`);
    }
    const history: any[] = Array.isArray(take.artifacts?.metadata?.traceHistory) ? take.artifacts.metadata.traceHistory : [];
    const generated = history.filter((entry) => entry?.kind === 'generated' && typeof entry.traceId === 'string').map((e) => e.traceId as string);
    return {
      nodeId: take.id,
      traceId: generated[0],
      validTraceIds: generated,
      hasTrace: (traceId) => generated.includes(traceId),
    };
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
          validTraceIds: match.traceId ? [match.traceId] : [],
          hasTrace: (traceId) => match.traceId === traceId,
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
        hasTrace: (traceId) => match.traceId === traceId,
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
      hasTrace: (traceId) => match.traceId === traceId,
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
  const raw = await fs.readFile(file, 'utf8').catch((err: any) => {
    if (err?.code === 'ENOENT') return '';
    throw err;
  });
  const parsed = parseRatingLines(raw);
  const trackedVersion = versionByFile.get(file) ?? parsed.count;
  versionByFile.set(file, Math.max(trackedVersion, parsed.count));
  return { ratings: parsed.latest, version: versionByFile.get(file)! };
}

/** Read current deduplicated ratings (latest vote per `kind:id`) from `<project>/.studio/runs/ratings.jsonl`. */
export async function readRatings(projectRoot: string): Promise<Record<string, RatingRecord>> {
  return (await readRatingsSnapshot(projectRoot)).ratings;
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
  projectId: string,
  record: RatingRecord,
  options: MirrorRatingOptions = {},
): Promise<MirrorOutcome> {
  const env = options.env ?? process.env;
  const target = langfuseTarget(env);
  if (!target) return 'skipped';
  const fetchFn = options.fetchFn ?? fetch;
  const delays = options.retryDelaysMs ?? LANGFUSE_RETRY_DELAYS_MS;
  const hashesMode = env.STUDIO_TRACE_PAYLOADS === 'hashes';
  const redactedNote = record.note ? redactText(record.note) : undefined;
  const comment = redactedNote ? (hashesMode ? hashSha256(redactedNote) : redactedNote) : '';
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
      return mirrorRatingToLangfuse(projectId, record, { ...options, scoreTimestamp });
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
    const existingRaw = await fs.readFile(file, 'utf8').catch((err: any) => {
      if (err?.code === 'ENOENT') return '';
      throw err;
    });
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
