import * as path from 'node:path';
import { z } from 'zod';
import { TRACE_ID_PATTERN } from '../domain/traceId.js';
import { readOwnFile } from '../services/fileSafety.js';
import { runsRoot } from './localSink.js';

/**
 * The rating log itself: `<project>/.studio/runs/ratings.jsonl`, its record schemas, and its readers. Writing a vote
 * (and mirroring it) lives in `ratings.ts`; consumers that only read ratings, such as the eval dataset sync and the
 * trace store, import from here so they do not depend on the writer.
 */

export const RATING_OUTPUT_KINDS = ['node', 'frame', 'take', 'voiceTake', 'soundTake'] as const;
export type RatingOutputKind = typeof RATING_OUTPUT_KINDS[number];

export const ratedOutputSchema = z
  .object({
    kind: z.enum(RATING_OUTPUT_KINDS),
    id: z.string().trim().min(1).max(200),
    traceId: z.string().regex(TRACE_ID_PATTERN),
    scriptId: z.string().trim().min(1).optional(),
    elementId: z.string().trim().min(1).optional(),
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

export function outputRatingKey(
  output: Pick<RatedOutput, 'kind' | 'id' | 'scriptId' | 'elementId'>,
): string {
  if (output.kind === 'voiceTake' && output.scriptId && output.elementId) {
    return `${output.kind}:${output.scriptId}:${output.elementId}:${output.id}`;
  }
  return `${output.kind}:${output.id}`;
}

export function ratingsFile(projectRoot: string): string {
  return path.join(runsRoot(projectRoot), 'ratings.jsonl');
}

/** About 200k votes. A larger log fails reads (and new votes) with `EFBIG` instead of being read whole. */
export const MAX_RATINGS_BYTES = 64 * 1024 * 1024;
export const readRatingsRaw = async (file: string) => (await readOwnFile(file, MAX_RATINGS_BYTES)) ?? '';

const versionByFile = new Map<string, number>();

/** Monotonic version of a ratings file: never below the records on disk; `bump` after appending one. */
export function ratingsVersion(file: string, onDisk: number, options: { bump?: boolean } = {}): number {
  const next = Math.max(versionByFile.get(file) ?? 0, onDisk) + (options.bump ? 1 : 0);
  versionByFile.set(file, next);
  return next;
}

export function parseRatingLines(raw: string): {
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
  return { ratings: parsed.latest, version: ratingsVersion(file, parsed.count) };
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
