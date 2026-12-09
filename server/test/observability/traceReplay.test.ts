import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ROOT_CONTEXT, SpanStatusCode, trace, type Attributes } from '@opentelemetry/api';
import { ExportResultCode, hrTimeToMilliseconds } from '@opentelemetry/core';
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider, type ReadableSpan, type SpanExporter } from '@opentelemetry/sdk-trace';
import { toStoredSpan } from '../../src/observability/localSink.js';
import { RemoteTraceExporter } from '../../src/observability/remoteExporter.js';
import { ATTR } from '../../src/observability/trace.js';
import { describeExportError, parseReplayTime, replayTraces, toAttributeValue, traceFiles } from '../../src/observability/traceReplay.js';

let dir: string;
let runs: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'replay-'));
  runs = path.join(dir, '.studio', 'runs');
});
afterEach(async () => { await fs.rm(dir, { recursive: true, force: true }); });

/** Records real spans, then writes them the way the local sink does. */
async function record(build: (tracer: ReturnType<TracerProvider['getTracer']>) => void) {
  const memory = new InMemorySpanExporter();
  const provider = new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter: memory })], spanLimits: { attributeValueLengthLimit: Infinity } });
  build(provider.getTracer('test'));
  await provider.forceFlush();
  const spans = memory.getFinishedSpans();
  for (const span of spans) {
    const stored = await toStoredSpan(span, runs);
    const file = path.join(runs, stored.start.slice(0, 10), `${stored.traceId}.jsonl`);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.appendFile(file, JSON.stringify(stored) + '\n');
  }
  await provider.shutdown();
  return spans;
}

function collector(failWith?: string) {
  const sent: ReadableSpan[][] = [];
  const exporter: SpanExporter = {
    export(spans, done) {
      if (failWith) return done({ code: ExportResultCode.FAILED, error: new Error(failWith) });
      sent.push(spans);
      done({ code: ExportResultCode.SUCCESS });
    },
    shutdown: async () => undefined,
  };
  return { exporter, sent, all: () => sent.flat() };
}

describe('trace replay', () => {
  it('rebuilds spans from the local store with ids, parentage, status, attributes and events', async () => {
    const big = 'x'.repeat(40 * 1024); // spilled to a blob by the local sink
    const original = await record(tracer => {
      const root = tracer.startSpan('storyboard.generate', { attributes: { [ATTR.kind]: 'skill' } });
      const child = tracer.startSpan('llm.call', {}, trace.setSpan(ROOT_CONTEXT, root));
      child.setAttributes({ [ATTR.kind]: 'llm', [ATTR.prompt]: big, [ATTR.input]: JSON.stringify({ shot: 3 }), 'studio.tags': ['a', 'b'], 'studio.count': 2 });
      child.addEvent('retry', { attempt: 2 });
      child.setStatus({ code: SpanStatusCode.ERROR, message: 'quota' });
      child.end();
      root.end();
    });

    const { exporter, all } = collector();
    const result = await replayTraces({ roots: [runs], exporter });
    expect(result).toEqual({ traces: 1, spans: 2, failedTraces: [] });

    const replayed = new Map(all().map(span => [span.spanContext().spanId, span]));
    for (const span of original) {
      const copy = replayed.get(span.spanContext().spanId)!;
      expect(copy.spanContext().traceId).toBe(span.spanContext().traceId);
      expect(copy.parentSpanContext?.spanId).toBe(span.parentSpanContext?.spanId);
      expect(copy.name).toBe(span.name);
      expect(copy.status.code).toBe(span.status.code);
      expect(Math.abs(hrTimeToMilliseconds(copy.startTime) - hrTimeToMilliseconds(span.startTime))).toBeLessThan(1);
      expect(Math.abs(hrTimeToMilliseconds(copy.duration) - hrTimeToMilliseconds(span.duration))).toBeLessThan(0.1);
    }
    const llm = all().find(span => span.name === 'llm.call')!;
    expect(llm.attributes[ATTR.prompt]).toBe(big);
    expect(llm.attributes[ATTR.input]).toBe(JSON.stringify({ shot: 3 }));
    expect(llm.attributes['studio.tags']).toEqual(['a', 'b']);
    expect(llm.attributes['studio.count']).toBe(2);
    expect(llm.status.message).toBe('quota');
    expect(llm.events.map(event => [event.name, event.attributes])).toEqual([['retry', { attempt: 2 }]]);
  });

  it('maps replayed spans to Langfuse generations like the live exporter', async () => {
    await record(tracer => {
      const span = tracer.startSpan('llm.call', { attributes: { [ATTR.kind]: 'llm', [ATTR.prompt]: 'a sparrow', [ATTR.model]: 'gemma' } });
      span.end();
    });
    const { exporter, all } = collector();
    await replayTraces({ roots: [runs], exporter: new RemoteTraceExporter(exporter, 'full') });
    expect(all()[0].attributes).toMatchObject({ 'langfuse.observation.type': 'generation', 'langfuse.observation.input': 'a sparrow', 'gen_ai.request.model': 'gemma' });
  });

  it('selects traces by start time or by id, and dry runs send nothing', async () => {
    const spans = await record(tracer => { tracer.startSpan('one').end(); tracer.startSpan('two').end(); });
    const [first] = spans.map(span => span.spanContext().traceId);

    const future = collector();
    expect((await replayTraces({ roots: [runs], since: new Date(Date.now() + 60_000), exporter: future.exporter })).traces).toBe(0);
    const past = collector();
    expect((await replayTraces({ roots: [runs], until: new Date(Date.now() - 86_400_000 * 2), exporter: past.exporter })).traces).toBe(0);

    const byId = collector();
    const picked = await replayTraces({ roots: [runs], since: new Date(Date.now() + 60_000), traceIds: [first], exporter: byId.exporter });
    expect(picked.traces).toBe(1);
    expect(byId.all().map(span => span.spanContext().traceId)).toEqual([first]);

    const dry = collector();
    expect((await replayTraces({ roots: [runs], exporter: dry.exporter, dryRun: true })).traces).toBe(2);
    expect(dry.sent).toEqual([]);
  });

  it('reports traces that fail to send and keeps going', async () => {
    await record(tracer => { tracer.startSpan('one').end(); tracer.startSpan('two').end(); });
    const { exporter } = collector('ECONNREFUSED');
    const result = await replayTraces({ roots: [runs], exporter });
    expect(result.traces).toBe(0);
    expect(result.failedTraces).toHaveLength(2);
    expect(result.failedTraces[0].error).toBe('ECONNREFUSED');
  });

  it('skips a trace file symlinked outside the runs root', async () => {
    await record(tracer => { tracer.startSpan('one').end(); });
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'replay-outside-'));
    try {
      const [file] = await traceFiles([runs]);
      await fs.rename(file!, path.join(outside, 'moved.jsonl'));
      await fs.symlink(path.join(outside, 'moved.jsonl'), file!);
      const { exporter, sent } = collector();
      const result = await replayTraces({ roots: [runs], exporter });
      expect(result).toEqual({ traces: 0, spans: 0, failedTraces: [] });
      expect(sent).toEqual([]);
    } finally {
      await fs.rm(outside, { recursive: true, force: true });
    }
  });

  it('splits a large trace into several requests', async () => {
    await record(tracer => {
      const root = tracer.startSpan('root');
      for (let i = 0; i < 6; i += 1) tracer.startSpan('big', { attributes: { [ATTR.output]: 'y'.repeat(600 * 1024) } }, trace.setSpan(ROOT_CONTEXT, root)).end();
      root.end();
    });
    const { exporter, sent } = collector();
    const result = await replayTraces({ roots: [runs], exporter });
    expect(result).toMatchObject({ traces: 1, spans: 7 });
    expect(sent.length).toBeGreaterThan(1);
  });

  it('skips day folders outside the window and dedupes roots', async () => {
    for (const day of ['2026-12-01', '2026-12-05']) {
      await fs.mkdir(path.join(runs, day), { recursive: true });
      await fs.writeFile(path.join(runs, day, `${'a'.repeat(31)}${day.at(-1)}.jsonl`), '');
    }
    await fs.writeFile(path.join(runs, '2026-12-05', 'notes.txt'), '');
    const files = await traceFiles([runs, runs + '/'], new Date('2026-12-03T00:00:00Z'));
    expect(files.map(file => path.basename(path.dirname(file)))).toEqual(['2026-12-05']);
  });
});

describe('replay helpers', () => {
  it('parses relative and absolute times', () => {
    const now = new Date('2026-12-09T12:00:00Z');
    expect(parseReplayTime('24h', now).toISOString()).toBe('2026-12-08T12:00:00.000Z');
    expect(parseReplayTime('90m', now).toISOString()).toBe('2026-12-09T10:30:00.000Z');
    expect(parseReplayTime('7d', now).toISOString()).toBe('2026-12-02T12:00:00.000Z');
    expect(parseReplayTime('2026-12-01T00:00:00Z').toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(() => parseReplayTime('yesterday')).toThrow('Not a time');
  });

  it('describes export errors that have no message', () => {
    const refused = Object.assign(new Error(''), { code: 'ECONNREFUSED' });
    expect(describeExportError(new AggregateError([refused], ''))).toBe('ECONNREFUSED');
    expect(describeExportError(new Error('fetch failed', { cause: refused }))).toBe('fetch failed ECONNREFUSED');
    expect(describeExportError(new Error('Bad Request'))).toBe('Bad Request');
    expect(describeExportError(undefined)).toBe('Export failed.');
  });

  it('keeps OTLP-safe values and serializes the rest', () => {
    const cases: [unknown, Attributes[string]][] = [
      ['a', 'a'], [1, 1], [false, false], [['a', 'b'], ['a', 'b']],
      [{ a: 1 }, '{"a":1}'], [[{ a: 1 }], '[{"a":1}]'], [['a', 1], '["a",1]'], [null, undefined],
    ];
    for (const [input, expected] of cases) expect(toAttributeValue(input)).toEqual(expected);
  });
});
