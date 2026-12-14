import * as path from 'node:path';
import { SpanStatusCode } from '@opentelemetry/api';
import { hrTimeToMilliseconds } from '@opentelemetry/core';
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import { appendJsonLine, atomicWrite, forEachOwnFileLine, readOwnFile, serialized } from '../services/fileSafety.js';
import { traceRetentionDays } from './retention.js';
import { log } from './logger.js';
import { priceFor } from './pricing.js';
import { ATTR } from './trace.js';

/**
 * Raw record of observed model invocations, one JSON line per `llm`/`image`/`voice` span, in
 * `<project>/.studio/usage.jsonl`. Best-effort: appends never throw. Reads throw on file-level failures other than a missing file;
 * malformed lines are skipped. Dedup happens on read.
 *
 * `compactUsage` keeps the file bounded: rows older than the trace retention are folded into `UsageRollup` lines,
 * one per (kind, provider, model, which token counts were reported). Prices are linear in tokens, so a rollup
 * summarizes (and reprices at read time) exactly like the rows it replaced.
 */
export interface UsageRow {
  traceId: string;
  spanId: string;
  kind: 'llm' | 'image' | 'voice';
  provider?: string;
  model?: string;
  /** Each token count is absent independently when the provider did not report it. */
  inputTokens?: number;
  outputTokens?: number;
  durationMs: number;
  status: 'unset' | 'ok' | 'error';
  nodeId?: string;
  at: string;
}

/** Rows folded by `compactUsage`. Token sums are present iff every folded call reported that count. */
export interface UsageRollup {
  rollup: true;
  kind: UsageRow['kind'];
  provider?: string;
  model?: string;
  calls: number;
  inputTokens?: number;
  outputTokens?: number;
  durationMs: number;
  /** `at` of the oldest and newest folded row. */
  since: string;
  until: string;
}

export type UsageEntry = UsageRow | UsageRollup;

const USAGE_KINDS = new Set<string>(['llm', 'image', 'voice']);

export function usageFile(projectRoot: string): string {
  // Resolved so appends and compaction share one lock key however the root is spelled.
  return path.join(path.resolve(projectRoot), '.studio', 'usage.jsonl');
}

const str = (value: unknown) => (typeof value === 'string' && value ? value : undefined);
const STATUSES = new Set<string>(['unset', 'ok', 'error']);
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

export function usageRowFromSpan(span: ReadableSpan): UsageRow | undefined {
  const kind = span.attributes[ATTR.kind];
  if (typeof kind !== 'string' || !USAGE_KINDS.has(kind)) return undefined;
  const { traceId, spanId } = span.spanContext();
  const provider = str(span.attributes[ATTR.provider]);
  const model = str(span.attributes[ATTR.responseModel]) ?? str(span.attributes[ATTR.model]);
  const inputTokens = num(span.attributes[ATTR.inputTokens]);
  const outputTokens = num(span.attributes[ATTR.outputTokens]);
  const nodeId = str(span.attributes[ATTR.nodeId]);
  return {
    traceId,
    spanId,
    kind: kind as UsageRow['kind'],
    ...(provider ? { provider } : {}),
    ...(model ? { model } : {}),
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    durationMs: Math.round(hrTimeToMilliseconds(span.duration) * 10) / 10,
    status: span.status.code === SpanStatusCode.ERROR ? 'error' : span.status.code === SpanStatusCode.OK ? 'ok' : 'unset',
    ...(nodeId ? { nodeId } : {}),
    at: new Date(hrTimeToMilliseconds(span.endTime)).toISOString(),
  };
}

export async function appendUsage(projectRoot: string, row: UsageRow): Promise<void> {
  const file = usageFile(projectRoot);
  try {
    await appendJsonLine(file, row);
  } catch (error) {
    log.warn({ err: error, file }, 'usage ledger append failed');
  }
}

const isDate = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value));
const optionalString = (value: unknown) => value === undefined || (typeof value === 'string' && value.length > 0);

/** One parsed line: a raw row, a rollup, or undefined when the line is malformed. */
function parseUsageLine(line: string): UsageEntry | undefined {
  let parsed: unknown;
  try { parsed = JSON.parse(line); } catch { return undefined; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
  const r = parsed as Record<string, unknown>;
  if (!USAGE_KINDS.has(r.kind as string) || !optionalString(r.provider) || !optionalString(r.model)) return undefined;
  if (typeof r.durationMs !== 'number' || !Number.isFinite(r.durationMs)) return undefined;
  if (r.inputTokens !== undefined && num(r.inputTokens) === undefined) return undefined;
  if (r.outputTokens !== undefined && num(r.outputTokens) === undefined) return undefined;
  if (r.rollup === true) {
    if (!Number.isInteger(r.calls) || (r.calls as number) < 1 || !isDate(r.since) || !isDate(r.until)) return undefined;
    return r as unknown as UsageRollup;
  }
  if (typeof r.traceId !== 'string' || typeof r.spanId !== 'string' || !isDate(r.at) || !STATUSES.has(r.status as string)) return undefined;
  return r as unknown as UsageRow;
}

const isRollup = (entry: UsageEntry): entry is UsageRollup => 'rollup' in entry && entry.rollup === true;
const rowKey = (row: UsageRow) => `${row.traceId}:${row.spanId}`;

/** `compactUsage` keeps the file to the retention window plus a few rollups, far below this. */
export const MAX_USAGE_BYTES = 64 * 1024 * 1024;

export async function readUsage(projectRoot: string): Promise<UsageEntry[]> {
  // Missing means nothing recorded yet. Any other failure (too large included) is unknown, which must not read as empty.
  const raw = await readOwnFile(usageFile(projectRoot), MAX_USAGE_BYTES);
  if (raw === undefined) return [];
  const seen = new Set<string>();
  const entries: UsageEntry[] = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    const entry = parseUsageLine(line);
    if (!entry) continue;
    if (!isRollup(entry)) {
      if (seen.has(rowKey(entry))) continue;
      seen.add(rowKey(entry));
    }
    entries.push(entry);
  }
  return entries;
}

function bucketKey(entry: UsageEntry) {
  return [entry.kind, entry.provider ?? '', entry.model ?? '', entry.inputTokens !== undefined, entry.outputTokens !== undefined].join('\0');
}

function fold(into: UsageRollup | undefined, entry: UsageEntry): UsageRollup {
  const calls = isRollup(entry) ? entry.calls : 1;
  const since = isRollup(entry) ? entry.since : entry.at;
  const until = isRollup(entry) ? entry.until : entry.at;
  if (!into) {
    return {
      rollup: true,
      kind: entry.kind,
      ...(entry.provider ? { provider: entry.provider } : {}),
      ...(entry.model ? { model: entry.model } : {}),
      calls,
      ...(entry.inputTokens !== undefined ? { inputTokens: entry.inputTokens } : {}),
      ...(entry.outputTokens !== undefined ? { outputTokens: entry.outputTokens } : {}),
      durationMs: entry.durationMs,
      since: new Date(Date.parse(since)).toISOString(),
      until: new Date(Date.parse(until)).toISOString(),
    };
  }
  into.calls += calls;
  if (into.inputTokens !== undefined) into.inputTokens += entry.inputTokens!;
  if (into.outputTokens !== undefined) into.outputTokens += entry.outputTokens!;
  into.durationMs += entry.durationMs;
  if (Date.parse(since) < Date.parse(into.since)) into.since = new Date(Date.parse(since)).toISOString();
  if (Date.parse(until) > Date.parse(into.until)) into.until = new Date(Date.parse(until)).toISOString();
  return into;
}

/**
 * Fold rows older than the trace retention into rollups, merge rollups of the same bucket, and drop duplicate and
 * malformed lines; written atomically under the append lock. The file is streamed, so even one past the read cap
 * can be compacted. Leaves the file untouched when there is nothing to change. Throws on I/O failure.
 */
export async function compactUsage(
  projectRoot: string,
  options: { now?: number; retentionDays?: number } = {},
): Promise<{ folded: number; kept: number; dropped: number }> {
  const file = usageFile(projectRoot);
  const cutoff = (options.now ?? Date.now()) - (options.retentionDays ?? traceRetentionDays()) * 86_400_000;
  return serialized(file, async () => {
    const buckets = new Map<string, UsageRollup>();
    const kept: UsageRow[] = [];
    const seen = new Set<string>();
    let folded = 0, dropped = 0, rollupLines = 0;
    await forEachOwnFileLine(file, (line) => {
      const entry = parseUsageLine(line);
      if (!entry) { dropped += 1; return; }
      if (isRollup(entry)) {
        rollupLines += 1;
      } else {
        if (seen.has(rowKey(entry))) { dropped += 1; return; }
        seen.add(rowKey(entry));
        if (Date.parse(entry.at) >= cutoff) { kept.push(entry); return; }
        folded += 1;
      }
      const key = bucketKey(entry);
      buckets.set(key, fold(buckets.get(key), entry));
    });
    if (!folded && !dropped && rollupLines === buckets.size) return { folded, kept: kept.length, dropped };
    const lines = [...buckets.values(), ...kept].map(entry => JSON.stringify(entry));
    await atomicWrite(file, lines.length ? lines.join('\n') + '\n' : '');
    log.info({ file, folded, kept: kept.length, dropped }, 'usage ledger compacted');
    return { folded, kept: kept.length, dropped };
  });
}

export interface UsageSummary {
  since: string | null;
  localTracing: boolean;
  /** Every observed call, whatever its billing. Token totals below also cover every row. */
  calls: number;
  inputTokens: number | null;
  inputReportedCalls: number;
  outputTokens: number | null;
  outputReportedCalls: number;
  /** Null when nothing was priced. A partial estimate iff `unpriced.noPrice` or `unpriced.missingUsage` > 0. */
  estimateUsd: number | null;
  pricedCalls: number;
  unpriced: { noPrice: number; missingUsage: number };
  /** Subset of the above billed through a subscription login. */
  subscription: { calls: number; inputTokens: number | null; outputTokens: number | null };
  localCalls: number;
  localDurationMs: number;
}

/**
 * Aggregates rows and rollups (a rollup counts as its `calls` rows). Unknown tokens or prices stay unknown: they
 * are counted, never treated as zero.
 */
export function summarizeUsage(entries: UsageEntry[], options: { localTracing: boolean }): UsageSummary {
  let sinceMs = Infinity;
  let calls = 0;
  let input = 0, inputCalls = 0, output = 0, outputCalls = 0;
  let estimate = 0, priced = 0, noPrice = 0, missingUsage = 0;
  let subCalls = 0, subIn = 0, subInCalls = 0, subOut = 0, subOutCalls = 0;
  let localCalls = 0, localDurationMs = 0;
  for (const row of entries) {
    const n = isRollup(row) ? row.calls : 1;
    calls += n;
    sinceMs = Math.min(sinceMs, Date.parse(isRollup(row) ? row.since : row.at));
    if (row.inputTokens !== undefined) { input += row.inputTokens; inputCalls += n; }
    if (row.outputTokens !== undefined) { output += row.outputTokens; outputCalls += n; }
    const price = priceFor(row.kind, row.provider, row.model);
    if (!price) { noPrice += n; continue; }
    if (price.billing === 'subscription') {
      subCalls += n;
      if (row.inputTokens !== undefined) { subIn += row.inputTokens; subInCalls += n; }
      if (row.outputTokens !== undefined) { subOut += row.outputTokens; subOutCalls += n; }
    } else if (price.billing === 'local') {
      localCalls += n;
      localDurationMs += row.durationMs;
    } else if (row.inputTokens === undefined || row.outputTokens === undefined) {
      missingUsage += n;
    } else {
      estimate += (row.inputTokens * price.inputPerMTokUsd + row.outputTokens * price.outputPerMTokUsd) / 1_000_000;
      priced += n;
    }
  }
  return {
    since: Number.isFinite(sinceMs) ? new Date(sinceMs).toISOString() : null,
    localTracing: options.localTracing,
    calls,
    inputTokens: inputCalls ? input : null,
    inputReportedCalls: inputCalls,
    outputTokens: outputCalls ? output : null,
    outputReportedCalls: outputCalls,
    estimateUsd: priced ? estimate : null,
    pricedCalls: priced,
    unpriced: { noPrice, missingUsage },
    subscription: { calls: subCalls, inputTokens: subInCalls ? subIn : null, outputTokens: subOutCalls ? subOut : null },
    localCalls,
    localDurationMs,
  };
}
