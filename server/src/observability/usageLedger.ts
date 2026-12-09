import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { SpanStatusCode } from '@opentelemetry/api';
import { hrTimeToMilliseconds } from '@opentelemetry/core';
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import { serialized } from '../services/fileSafety.js';
import { log } from './logger.js';
import { priceFor } from './pricing.js';
import { ATTR } from './trace.js';

/**
 * Raw record of observed model invocations, one JSON line per `llm`/`image`/`voice` span, in
 * `<project>/.studio/usage.jsonl`. Best-effort: appends never throw. Dedup happens on read.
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

const USAGE_KINDS = new Set<string>(['llm', 'image', 'voice']);

export function usageFile(projectRoot: string): string {
  return path.join(projectRoot, '.studio', 'usage.jsonl');
}

const str = (value: unknown) => (typeof value === 'string' && value ? value : undefined);
const STATUSES = new Set<string>(['unset', 'ok', 'error']);
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

export function usageRowFromSpan(span: ReadableSpan): UsageRow | undefined {
  const kind = span.attributes[ATTR.kind];
  if (typeof kind !== 'string' || !USAGE_KINDS.has(kind)) return undefined;
  const { traceId, spanId } = span.spanContext();
  const provider = str(span.attributes[ATTR.provider]);
  const model = str(span.attributes[ATTR.model]);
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

async function endsWithNewline(file: string): Promise<boolean> {
  let handle: fs.FileHandle | undefined;
  try {
    handle = await fs.open(file, 'r');
    const { size } = await handle.stat();
    if (size === 0) return true;
    const buffer = Buffer.alloc(1);
    await handle.read(buffer, 0, 1, size - 1);
    return buffer[0] === 0x0a;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true;
    throw error;
  } finally {
    await handle?.close();
  }
}

export async function appendUsage(projectRoot: string, row: UsageRow): Promise<void> {
  const file = usageFile(projectRoot);
  try {
    await serialized(file, async () => {
      await fs.mkdir(path.dirname(file), { recursive: true });
      const prefix = (await endsWithNewline(file)) ? '' : '\n';
      await fs.appendFile(file, `${prefix}${JSON.stringify(row)}\n`);
    });
  } catch (error) {
    log.warn({ err: error, file }, 'usage ledger append failed');
  }
}

export async function readUsage(projectRoot: string): Promise<UsageRow[]> {
  const file = usageFile(projectRoot);
  let raw: string;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') log.warn({ err: error, file }, 'usage ledger read failed');
    return [];
  }
  const seen = new Set<string>();
  const rows: UsageRow[] = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    let parsed: unknown;
    try { parsed = JSON.parse(line); } catch { continue; }
    const r = parsed as Partial<UsageRow> | null;
    if (!r || typeof r !== 'object' || typeof r.traceId !== 'string' || typeof r.spanId !== 'string' || !USAGE_KINDS.has(r.kind as string)) continue;
    if (typeof r.durationMs !== 'number' || !Number.isFinite(r.durationMs) || typeof r.at !== 'string' || Number.isNaN(Date.parse(r.at)) || !STATUSES.has(r.status as string)) continue;
    if (r.inputTokens !== undefined && num(r.inputTokens) === undefined) continue;
    if (r.outputTokens !== undefined && num(r.outputTokens) === undefined) continue;
    const key = `${r.traceId}:${r.spanId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push(r as UsageRow);
  }
  return rows;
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

/** Aggregates rows. Unknown tokens or prices stay unknown: they are counted, never treated as zero. */
export function summarizeUsage(rows: UsageRow[], options: { localTracing: boolean }): UsageSummary {
  let sinceMs = Infinity;
  let input = 0, inputCalls = 0, output = 0, outputCalls = 0;
  let estimate = 0, priced = 0, noPrice = 0, missingUsage = 0;
  let subCalls = 0, subIn = 0, subInCalls = 0, subOut = 0, subOutCalls = 0;
  let localCalls = 0, localDurationMs = 0;
  for (const row of rows) {
    sinceMs = Math.min(sinceMs, Date.parse(row.at));
    if (row.inputTokens !== undefined) { input += row.inputTokens; inputCalls += 1; }
    if (row.outputTokens !== undefined) { output += row.outputTokens; outputCalls += 1; }
    const price = priceFor(row.kind, row.provider, row.model);
    if (!price) { noPrice += 1; continue; }
    if (price.billing === 'subscription') {
      subCalls += 1;
      if (row.inputTokens !== undefined) { subIn += row.inputTokens; subInCalls += 1; }
      if (row.outputTokens !== undefined) { subOut += row.outputTokens; subOutCalls += 1; }
    } else if (price.billing === 'local') {
      localCalls += 1;
      localDurationMs += row.durationMs;
    } else if (row.inputTokens === undefined || row.outputTokens === undefined) {
      missingUsage += 1;
    } else {
      estimate += (row.inputTokens * price.inputPerMTokUsd + row.outputTokens * price.outputPerMTokUsd) / 1_000_000;
      priced += 1;
    }
  }
  return {
    since: Number.isFinite(sinceMs) ? new Date(sinceMs).toISOString() : null,
    localTracing: options.localTracing,
    calls: rows.length,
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
