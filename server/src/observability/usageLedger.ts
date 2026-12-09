import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { hrTimeToMilliseconds } from '@opentelemetry/core';
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import { serialized } from '../services/fileSafety.js';
import { log } from './logger.js';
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
    status: span.status.code === 2 ? 'error' : span.status.code === 1 ? 'ok' : 'unset',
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
  let raw: string;
  try {
    raw = await fs.readFile(usageFile(projectRoot), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const seen = new Set<string>();
  const rows: UsageRow[] = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    let parsed: unknown;
    try { parsed = JSON.parse(line); } catch { continue; }
    const r = parsed as Partial<UsageRow> | null;
    if (!r || typeof r !== 'object' || typeof r.traceId !== 'string' || typeof r.spanId !== 'string' || !USAGE_KINDS.has(r.kind as string)) continue;
    const key = `${r.traceId}:${r.spanId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push(r as UsageRow);
  }
  return rows;
}
