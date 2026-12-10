import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { homedir } from 'node:os';
import { hrTimeToMilliseconds } from '@opentelemetry/core';
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace';
import { DEFAULT_TRACE_RETENTION_DAYS, traceRetentionDays } from './retention.js';
import { ATTR } from './trace.js';
import { appendUsage, usageRowFromSpan } from './usageLedger.js';

/** One finished span as stored in `<project>/.studio/runs/<date>/<traceId>.jsonl`. */
export interface StoredSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind?: string;
  start: string;
  end: string;
  durationMs: number;
  status: 'ok' | 'error' | 'unset';
  statusMessage?: string;
  attributes: Record<string, unknown>;
  events: { name: string; time: string; attributes: Record<string, unknown> }[];
  links: { traceId: string; spanId: string }[];
}

export const BLOB_THRESHOLD = 32 * 1024;
export const RUNS_DIR = path.join('.studio', 'runs');

export function runsRoot(projectRoot: string | undefined) {
  return projectRoot ? path.join(projectRoot, RUNS_DIR) : process.env.STUDIO_GLOBAL_RUNS_DIR || path.join(process.env.STUDIO_HOME || path.join(homedir(), '.studio'), 'runs');
}

const BLOB_SHA = /^[0-9a-f]{64}$/;

export function isBlobRef(value: unknown): value is { $blob: string; bytes: number } {
  return !!value && typeof value === 'object' && typeof (value as any).$blob === 'string' && BLOB_SHA.test((value as any).$blob);
}

const TRACE_ID = /^[0-9a-f]{32}$/;
const ENC_ATTRS = new Set<string>([ATTR.input, ATTR.output, ATTR.promptSections, ATTR.references, ATTR.contextSources, ATTR.errorDetail]);

function iso(time: [number, number]) {
  return new Date(hrTimeToMilliseconds(time)).toISOString();
}

/**
 * Writes every finished span as one JSON line, grouped per trace and routed to the project that the span
 * belongs to (`studio.project.root`). Spans of a trace whose project is not yet known wait in memory until
 * a sibling reveals it or the trace's root span ends (then they go to the global `~/.studio/runs`).
 * Large values are spilled to content-addressed blobs so trace files stay greppable.
 */
export class LocalTraceExporter implements SpanExporter {
  private readonly traceRoots = new Map<string, { root?: string; date: string }>();
  private readonly pending = new Map<string, { spans: ReadableSpan[]; since: number }>();
  private readonly writeChains = new Map<string, Promise<unknown>>();
  private readonly prunedRoots = new Set<string>();
  private readonly retentionDays: number;

  constructor(options: { retentionDays?: number } = {}) {
    const days = options.retentionDays ?? traceRetentionDays();
    this.retentionDays = Number.isFinite(days) && days > 0 ? days : DEFAULT_TRACE_RETENTION_DAYS;
  }

  export(spans: ReadableSpan[], resultCallback: (result: { code: number; error?: Error }) => void): void {
    this.exportAsync(spans).then(() => resultCallback({ code: 0 }), error => resultCallback({ code: 1, error }));
  }

  private async exportAsync(spans: ReadableSpan[]) {
    const writes: Promise<unknown>[] = [];
    for (const span of spans) {
      const traceId = span.spanContext().traceId;
      const known = this.traceRoots.get(traceId);
      const root = (span.attributes[ATTR.projectRoot] as string | undefined) ?? known?.root;
      const date = known?.date ?? iso(span.startTime).slice(0, 10);
      if (root) {
        this.remember(traceId, root, date);
        const waiting = this.pending.get(traceId);
        if (waiting) {
          this.pending.delete(traceId);
          for (const queued of waiting.spans) writes.push(this.write(root, date, queued));
        }
        writes.push(this.write(root, date, span));
        continue;
      }
      if (known) { // trace root already ended without a project: keep late spans beside it
        writes.push(this.write(undefined, date, span));
        continue;
      }
      const isTraceRoot = !span.parentSpanContext;
      const waiting = this.pending.get(traceId) ?? { spans: [], since: Date.now() };
      waiting.spans.push(span);
      if (isTraceRoot) {
        this.pending.delete(traceId);
        this.remember(traceId, undefined, date);
        for (const queued of waiting.spans) writes.push(this.write(undefined, date, queued));
      } else {
        this.pending.set(traceId, waiting);
      }
    }
    writes.push(...this.flushStale());
    await Promise.all(writes);
  }

  private remember(traceId: string, root: string | undefined, date: string) {
    if (!root && this.traceRoots.get(traceId)?.root) return;
    this.traceRoots.set(traceId, { root, date });
    if (this.traceRoots.size > 5000) this.traceRoots.delete(this.traceRoots.keys().next().value!);
  }

  private flushStale(maxAgeMs = 10 * 60_000) {
    const writes: Promise<unknown>[] = [];
    const now = Date.now();
    for (const [traceId, waiting] of this.pending) {
      if (now - waiting.since < maxAgeMs) continue;
      this.pending.delete(traceId);
      for (const span of waiting.spans) writes.push(this.write(undefined, iso(span.startTime).slice(0, 10), span));
    }
    return writes;
  }

  private write(projectRoot: string | undefined, date: string, span: ReadableSpan) {
    const dir = runsRoot(projectRoot);
    const file = path.join(dir, date, `${span.spanContext().traceId}.jsonl`);
    const previous = this.writeChains.get(file) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(async () => {
      if (!this.prunedRoots.has(dir)) {
        this.prunedRoots.add(dir);
        await pruneRuns(dir, this.retentionDays).catch(() => undefined);
      }
      const stored = await toStoredSpan(span, dir);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.appendFile(file, JSON.stringify(stored) + '\n');
      if (projectRoot) {
        const usage = usageRowFromSpan(span);
        if (usage) await appendUsage(projectRoot, usage); // never throws; best-effort, no retry
      }
    });
    this.writeChains.set(file, next);
    next.finally(() => { if (this.writeChains.get(file) === next) this.writeChains.delete(file); }).catch(() => undefined);
    return next;
  }

  async forceFlush(): Promise<void> {
    await Promise.all([...this.flushStale(0), ...this.writeChains.values()]);
  }

  async shutdown(): Promise<void> {
    await this.forceFlush();
  }
}

async function spill(value: unknown, dir: string): Promise<unknown> {
  if (typeof value !== 'string' || value.length <= BLOB_THRESHOLD) return value;
  const sha = createHash('sha256').update(value).digest('hex');
  const file = path.join(dir, 'blobs', `${sha}.txt`);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, value, { flag: 'wx' }).catch(error => { if (error.code !== 'EEXIST') throw error; });
  return { $blob: sha, bytes: Buffer.byteLength(value) };
}

/** JSON-encoded attributes are decoded so trace files read as structured data, not escaped strings. */
function decode(key: string, value: unknown) {
  if (typeof value !== 'string' || !ENC_ATTRS.has(key)) return value;
  try { return JSON.parse(value); } catch { return value; }
}

export async function toStoredSpan(span: ReadableSpan, dir: string): Promise<StoredSpan> {
  const attributes: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(span.attributes)) {
    const spilled = await spill(value, dir);
    attributes[key] = isBlobRef(spilled) ? spilled : decode(key, spilled);
  }
  const events = await Promise.all(span.events.map(async event => {
    const eventAttrs: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(event.attributes ?? {})) eventAttrs[key] = await spill(value, dir);
    return { name: event.name, time: iso(event.time), attributes: eventAttrs };
  }));
  return {
    traceId: span.spanContext().traceId,
    spanId: span.spanContext().spanId,
    ...(span.parentSpanContext ? { parentSpanId: span.parentSpanContext.spanId } : {}),
    name: span.name,
    ...(typeof span.attributes[ATTR.kind] === 'string' ? { kind: span.attributes[ATTR.kind] as string } : {}),
    start: iso(span.startTime),
    end: iso(span.endTime),
    durationMs: Math.round(hrTimeToMilliseconds(span.duration) * 10) / 10,
    status: span.status.code === 2 ? 'error' : span.status.code === 1 ? 'ok' : 'unset',
    ...(span.status.message ? { statusMessage: span.status.message } : {}),
    attributes,
    events,
    links: span.links.map(link => ({ traceId: link.context.traceId, spanId: link.context.spanId })),
  };
}

/** Delete dated trace folders older than `retentionDays`. Blobs are left (content-addressed, may be shared). */
export async function pruneRuns(dir: string, retentionDays: number) {
  const cutoff = new Date(Date.now() - retentionDays * 86_400_000).toISOString().slice(0, 10);
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (entry.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(entry.name) && entry.name < cutoff) {
      await fs.rm(path.join(dir, entry.name), { recursive: true, force: true });
    }
  }
}

export function isTraceId(value: string) {
  return TRACE_ID.test(value);
}
