import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { SpanKind, SpanStatusCode, TraceFlags, type AttributeValue, type Attributes } from '@opentelemetry/api';
import { ExportResultCode, millisToHrTime } from '@opentelemetry/core';
import { resourceFromAttributes, type Resource } from '@opentelemetry/resources';
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace';
import type { StoredSpan } from './localSink.js';
import { isInside } from '../services/fileSafety.js';
import { MAX_TRACE_BYTES, inlineBlobs, readTraceSpans } from './traceStore.js';

/**
 * Re-sends traces from the local store (`.studio/runs`) to the remote OTLP target, for spans recorded while
 * Langfuse was down. Spans keep their trace and span ids, so Langfuse stores a re-sent span over the same
 * observation and replaying a range twice does not duplicate it.
 */

export const REPLAY_SCOPE = { name: 'shotgraph-studio.replay' };
/** Keep each OTLP request well under typical body limits; a single larger span is still sent alone. */
const MAX_BATCH_BYTES = 2 * 1024 * 1024;

export interface ReplayOptions {
  /** `.studio/runs` folders to read (per project, plus the global one). */
  roots: string[];
  /** Only traces whose first span started at or after this time. */
  since?: Date;
  /** Only traces whose first span started before this time. */
  until?: Date;
  /** Only these trace ids. */
  traceIds?: string[];
  /** Exporter to send through; replay calls `export` only, so the caller owns flush and shutdown. */
  exporter: SpanExporter;
  resource?: Resource;
  /** Read and count only; send nothing. */
  dryRun?: boolean;
  onTrace?: (event: { traceId: string; file: string; spans: number; start: string; error?: string }) => void;
}

export interface ReplayResult {
  traces: number;
  spans: number;
  failedTraces: { traceId: string; file: string; error: string }[];
}

/** `24h`, `90m`, `7d`, or any date `Date` can parse. Relative values count back from `now`. */
export function parseReplayTime(value: string, now = new Date()): Date {
  const relative = /^(\d+(?:\.\d+)?)\s*(m|h|d)$/i.exec(value.trim());
  if (relative) {
    const unit = { m: 60_000, h: 3_600_000, d: 86_400_000 }[relative[2].toLowerCase() as 'm' | 'h' | 'd'];
    return new Date(now.getTime() - Number(relative[1]) * unit);
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error(`Not a time: ${value}. Use e.g. 24h, 7d, 2026-12-01 or an ISO timestamp.`);
  return date;
}

/** OTLP attributes are primitives or arrays of one primitive type; anything else travels as JSON text. */
export function toAttributeValue(value: unknown): AttributeValue | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value) && value.length && value.every(item => typeof item === typeof value[0] && ['string', 'number', 'boolean'].includes(typeof item))) {
    return value as AttributeValue;
  }
  return JSON.stringify(value);
}

function toAttributes(record: Record<string, unknown>): Attributes {
  const out: Attributes = {};
  for (const [key, value] of Object.entries(record)) {
    const converted = toAttributeValue(value);
    if (converted !== undefined) out[key] = converted;
  }
  return out;
}

const STATUS: Record<StoredSpan['status'], SpanStatusCode> = { ok: SpanStatusCode.OK, error: SpanStatusCode.ERROR, unset: SpanStatusCode.UNSET };

/** Rebuilds an exportable span from its stored JSON line (blobs already inlined). */
export function storedToReadable(span: StoredSpan, resource: Resource): ReadableSpan {
  const startMs = Date.parse(span.start);
  const durationMs = Number.isFinite(span.durationMs) ? span.durationMs : Math.max(0, Date.parse(span.end) - startMs);
  const spanContext = { traceId: span.traceId, spanId: span.spanId, traceFlags: TraceFlags.SAMPLED };
  return {
    name: span.name,
    kind: SpanKind.INTERNAL,
    spanContext: () => spanContext,
    ...(span.parentSpanId ? { parentSpanContext: { traceId: span.traceId, spanId: span.parentSpanId, traceFlags: TraceFlags.SAMPLED } } : {}),
    startTime: millisToHrTime(startMs),
    endTime: millisToHrTime(startMs + durationMs),
    duration: millisToHrTime(durationMs),
    status: { code: STATUS[span.status] ?? SpanStatusCode.UNSET, ...(span.statusMessage ? { message: span.statusMessage } : {}) },
    attributes: toAttributes(span.attributes),
    links: (span.links ?? []).map(link => ({ context: { traceId: link.traceId, spanId: link.spanId, traceFlags: TraceFlags.SAMPLED } })),
    events: (span.events ?? []).map(event => ({ name: event.name, time: millisToHrTime(Date.parse(event.time)), attributes: toAttributes(event.attributes ?? {}), droppedAttributesCount: 0 })),
    ended: true,
    resource,
    instrumentationScope: REPLAY_SCOPE,
    droppedAttributesCount: 0,
    droppedEventsCount: 0,
    droppedLinksCount: 0,
  };
}

async function datedDirs(root: string) {
  const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  return entries.filter(entry => entry.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(entry.name)).map(entry => entry.name).sort();
}

/** Trace files under the roots, oldest day first, skipping day folders outside [since, until). */
export async function traceFiles(roots: string[], since?: Date, until?: Date): Promise<string[]> {
  const firstDay = since?.toISOString().slice(0, 10);
  const lastDay = until?.toISOString().slice(0, 10);
  const files: string[] = [];
  for (const root of [...new Set(roots.map(root => path.resolve(root)))]) {
    for (const day of await datedDirs(root)) {
      if ((firstDay && day < firstDay) || (lastDay && day > lastDay)) continue;
      const names = await fs.readdir(path.join(root, day)).catch(() => []);
      for (const name of names.filter(name => /^[0-9a-f]{32}\.jsonl$/.test(name)).sort()) files.push(path.join(root, day, name));
    }
  }
  return files;
}

function batches(spans: ReadableSpan[]): ReadableSpan[][] {
  const out: ReadableSpan[][] = [];
  let current: ReadableSpan[] = [];
  let bytes = 0;
  for (const span of spans) {
    const size = JSON.stringify(span.attributes).length + JSON.stringify(span.events).length + 512;
    if (current.length && bytes + size > MAX_BATCH_BYTES) { out.push(current); current = []; bytes = 0; }
    current.push(span);
    bytes += size;
  }
  if (current.length) out.push(current);
  return out;
}

/** Export errors from the OTLP exporter can carry an empty message (e.g. an AggregateError of ECONNREFUSED). */
export function describeExportError(error: unknown): string {
  if (!(error instanceof Error)) return String(error ?? '') || 'Export failed.';
  const inner = error instanceof AggregateError ? error.errors.find(item => item instanceof Error) as Error | undefined : undefined;
  const cause = error.cause instanceof Error ? error.cause : undefined;
  const code = (error as NodeJS.ErrnoException).code ?? (inner as NodeJS.ErrnoException | undefined)?.code ?? (cause as NodeJS.ErrnoException | undefined)?.code;
  const message = error.message || inner?.message || cause?.message;
  return [message, code && !message?.includes(code) ? code : undefined].filter(Boolean).join(' ') || error.name || 'Export failed.';
}

function send(exporter: SpanExporter, spans: ReadableSpan[]) {
  return new Promise<void>((resolve, reject) => {
    exporter.export(spans, result => {
      if (result.code === ExportResultCode.SUCCESS) resolve();
      else reject(result.error ?? new Error('Export failed.'));
    });
  });
}

export async function replayTraces(options: ReplayOptions): Promise<ReplayResult> {
  const resource = options.resource ?? resourceFromAttributes({ 'service.name': process.env.OTEL_SERVICE_NAME || 'shotgraph-studio' });
  const wanted = options.traceIds?.length ? new Set(options.traceIds) : undefined;
  const seen = new Set<string>();
  const result: ReplayResult = { traces: 0, spans: 0, failedTraces: [] };

  for (const file of await traceFiles(options.roots, wanted ? undefined : options.since, wanted ? undefined : options.until)) {
    const traceId = path.basename(file, '.jsonl');
    if (wanted && !wanted.has(traceId)) continue;
    if (seen.has(traceId)) continue; // a trace that crossed midnight is stored under its first day only, but be safe
    const runs = options.roots.map(root => path.resolve(root)).find(root => isInside(root, path.resolve(file)));
    if (!runs) continue;
    // Roots are `<project>/.studio/runs` folders (plus the global one). For a project root, also require that
    // the runs dir does not resolve outside its project; the global root has no project to check against.
    const projectRoot = runs.endsWith(path.join('.studio', 'runs')) ? path.dirname(path.dirname(runs)) : undefined;
    const stored = await readTraceSpans(runs, path.relative(runs, path.resolve(file)), { maxBytes: MAX_TRACE_BYTES, ...(projectRoot ? { projectRoot } : {}) });
    if (!stored.length) continue;
    const start = stored.reduce((min, span) => (span.start < min ? span.start : min), stored[0].start);
    if (!wanted && options.since && Date.parse(start) < options.since.getTime()) continue;
    if (!wanted && options.until && Date.parse(start) >= options.until.getTime()) continue;
    seen.add(traceId);
    const spans = (await inlineBlobs(stored, runs, projectRoot ? { projectRoot } : { trustedRoot: true })).map(span => storedToReadable(span, resource));
    try {
      if (!options.dryRun) for (const batch of batches(spans)) await send(options.exporter, batch);
      result.traces += 1;
      result.spans += spans.length;
      options.onTrace?.({ traceId, file, spans: spans.length, start });
    } catch (error) {
      const message = describeExportError(error);
      result.failedTraces.push({ traceId, file, error: message });
      options.onTrace?.({ traceId, file, spans: spans.length, start, error: message });
    }
  }
  return result;
}
