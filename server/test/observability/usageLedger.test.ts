import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SpanStatusCode } from '@opentelemetry/api';
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import { appendUsage, readUsage, summarizeUsage, usageFile, usageRowFromSpan, type UsageRow } from '../../src/observability/usageLedger.js';
import { ATTR } from '../../src/observability/trace.js';
import { log } from '../../src/observability/logger.js';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map(dir => fs.rm(dir, { recursive: true, force: true })));
});
async function tmp() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'usage-ledger-'));
  dirs.push(dir);
  return dir;
}

function fakeSpan(attributes: Record<string, unknown>, code = SpanStatusCode.UNSET, spanId = 'a'.repeat(16)): ReadableSpan {
  return {
    spanContext: () => ({ traceId: 't'.repeat(32), spanId, traceFlags: 1 }),
    name: 'x',
    attributes,
    startTime: [1_700_000_000, 0],
    endTime: [1_700_000_001, 500_000_000],
    duration: [1, 500_000_000],
    status: { code },
    events: [],
    links: [],
  } as unknown as ReadableSpan;
}

const row = (spanId: string, extra: Partial<UsageRow> = {}): UsageRow => ({
  traceId: 't'.repeat(32), spanId, kind: 'llm', durationMs: 5, status: 'ok', at: '2026-01-01T00:00:00.000Z', ...extra,
});

describe('usageRowFromSpan', () => {
  it('builds a row from an llm span', () => {
    const r = usageRowFromSpan(fakeSpan({
      [ATTR.kind]: 'llm', [ATTR.provider]: 'ollama', [ATTR.model]: 'qwen3:4b',
      [ATTR.inputTokens]: 10, [ATTR.outputTokens]: 4, [ATTR.nodeId]: 'n1',
    }, SpanStatusCode.OK))!;
    expect(r).toMatchObject({ kind: 'llm', provider: 'ollama', model: 'qwen3:4b', inputTokens: 10, outputTokens: 4, nodeId: 'n1', status: 'ok', durationMs: 1500 });
    expect(r.traceId).toBe('t'.repeat(32));
    expect(typeof r.at).toBe('string');
  });

  it('returns undefined for stage spans', () => {
    expect(usageRowFromSpan(fakeSpan({ [ATTR.kind]: 'stage' }))).toBeUndefined();
  });

  it('keeps tokens independent when only input is reported', () => {
    const r = usageRowFromSpan(fakeSpan({ [ATTR.kind]: 'image', [ATTR.inputTokens]: 7 }))!;
    expect(r.inputTokens).toBe(7);
    expect('outputTokens' in r).toBe(false);
  });

  it('maps status codes', () => {
    expect(usageRowFromSpan(fakeSpan({ [ATTR.kind]: 'voice' }, SpanStatusCode.ERROR))!.status).toBe('error');
    expect(usageRowFromSpan(fakeSpan({ [ATTR.kind]: 'voice' }, SpanStatusCode.OK))!.status).toBe('ok');
    expect(usageRowFromSpan(fakeSpan({ [ATTR.kind]: 'voice' }, SpanStatusCode.UNSET))!.status).toBe('unset');
  });
});

describe('usage ledger file', () => {
  it('places the file under .studio', () => {
    expect(usageFile('/p')).toBe(path.join('/p', '.studio', 'usage.jsonl'));
  });

  it('dedups on read by traceId:spanId and skips malformed lines', async () => {
    const root = await tmp();
    await appendUsage(root, row('s1'));
    await appendUsage(root, row('s1'));
    await fs.appendFile(usageFile(root), 'not json\n{"half":\n');
    await appendUsage(root, row('s2'));
    const rows = await readUsage(root);
    expect(rows.map(r => r.spanId)).toEqual(['s1', 's2']);
  });

  it('returns [] when the file is missing', async () => {
    expect(await readUsage(await tmp())).toEqual([]);
  });

  it('survives a file ending in an unterminated record', async () => {
    const root = await tmp();
    await appendUsage(root, row('s1'));
    await fs.appendFile(usageFile(root), '{"traceId":"broken"');
    await appendUsage(root, row('s2'));
    const rows = await readUsage(root);
    expect(rows.map(r => r.spanId)).toEqual(['s1', 's2']);
  });

  it('logs and does not throw when the append fails', async () => {
    const root = await tmp();
    // A directory in place of the file fails the append regardless of user privileges.
    await fs.mkdir(usageFile(root), { recursive: true });
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined);
    try {
      await expect(appendUsage(root, row('s1'))).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it('returns [] and warns when the ledger is unreadable', async () => {
    const root = await tmp();
    await fs.mkdir(usageFile(root), { recursive: true });
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined);
    try {
      expect(await readUsage(root)).toEqual([]);
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it('skips rows with an unparseable timestamp so since stays valid', async () => {
    const root = await tmp();
    await appendUsage(root, row('ok1', { at: '2026-03-01T00:00:00.000Z' }));
    await appendUsage(root, row('bad', { at: 'not-a-date' }));
    await appendUsage(root, row('ok2', { at: '2026-02-01T00:00:00.000Z' }));
    const rows = await readUsage(root);
    expect(rows.map(r => r.spanId)).toEqual(['ok1', 'ok2']);
    expect(summarizeUsage(rows, { localTracing: true }).since).toBe('2026-02-01T00:00:00.000Z');
  });

  it('skips rows whose field types are wrong', async () => {
    const root = await tmp();
    await appendUsage(root, row('good', { inputTokens: 3 }));
    const bad = [
      { ...row('b1'), durationMs: 'x' }, { ...row('b2'), durationMs: null }, { ...row('b3'), at: 5 },
      { ...row('b4'), status: 'weird' }, { ...row('b5'), inputTokens: '7' }, { ...row('b6'), outputTokens: null },
    ];
    await fs.appendFile(usageFile(root), bad.map(r => JSON.stringify(r)).join('\n') + '\n');
    expect((await readUsage(root)).map(r => r.spanId)).toEqual(['good']);
  });

  it('writes whole lines for concurrent appends', async () => {
    const root = await tmp();
    await Promise.all(Array.from({ length: 50 }, (_, i) => appendUsage(root, row(`s${i}`, { model: 'm'.repeat(2000) }))));
    const raw = await fs.readFile(usageFile(root), 'utf8');
    const lines = raw.split('\n').filter(Boolean);
    expect(lines).toHaveLength(50);
    for (const line of lines) expect(() => JSON.parse(line)).not.toThrow();
    expect(await readUsage(root)).toHaveLength(50);
  });
});

describe('summarizeUsage', () => {
  const r = (spanId: string, extra: Partial<UsageRow>) => row(spanId, extra);
  const proTts = { kind: 'voice' as const, provider: 'gemini', model: 'gemini-2.5-pro-preview-tts' };

  it('is all nulls and zeros when empty', () => {
    expect(summarizeUsage([], { localTracing: true })).toEqual({
      since: null, localTracing: true, calls: 0,
      inputTokens: null, inputReportedCalls: 0, outputTokens: null, outputReportedCalls: 0,
      estimateUsd: null, pricedCalls: 0, unpriced: { noPrice: 0, missingUsage: 0 },
      subscription: { calls: 0, inputTokens: null, outputTokens: null },
      localCalls: 0, localDurationMs: 0,
    });
  });

  it('passes localTracing false through', () => {
    expect(summarizeUsage([], { localTracing: false }).localTracing).toBe(false);
  });

  it('prices a token-billed row and reports since as the earliest row', () => {
    const s = summarizeUsage([
      r('a', { ...proTts, inputTokens: 1_000_000, outputTokens: 500_000, at: '2026-02-01T00:00:00.000Z' }),
      r('b', { ...proTts, inputTokens: 0, outputTokens: 0, at: '2026-01-05T00:00:00.000Z' }),
    ], { localTracing: true });
    expect(s.since).toBe('2026-01-05T00:00:00.000Z');
    expect(s.estimateUsd).toBeCloseTo(11, 10);
    expect(s.pricedCalls).toBe(2);
    expect(s.unpriced).toEqual({ noPrice: 0, missingUsage: 0 });
    expect(s.inputTokens).toBe(1_000_000);
    expect(s.inputReportedCalls).toBe(2);
  });

  it('counts an unlisted model of a priced provider as noPrice and keeps estimate null', () => {
    const s = summarizeUsage([r('a', { kind: 'voice', provider: 'gemini', model: 'other', inputTokens: 5, outputTokens: 5 })], { localTracing: true });
    expect(s.unpriced).toEqual({ noPrice: 1, missingUsage: 0 });
    expect(s.estimateUsd).toBeNull();
    expect(s.pricedCalls).toBe(0);
    expect(s.inputTokens).toBe(5);
  });

  it('counts a priced row missing either direction as missingUsage, never as zero', () => {
    const s = summarizeUsage([
      r('a', { ...proTts, inputTokens: 1_000_000 }),
      r('b', { ...proTts, outputTokens: 1_000_000 }),
      r('c', { ...proTts }),
      r('d', { ...proTts, inputTokens: 1_000_000, outputTokens: 0 }),
    ], { localTracing: true });
    expect(s.unpriced).toEqual({ noPrice: 0, missingUsage: 3 });
    expect(s.pricedCalls).toBe(1);
    expect(s.estimateUsd).toBeCloseTo(1, 10);
    expect(s.inputReportedCalls).toBe(2);
    expect(s.outputReportedCalls).toBe(2);
  });

  it('summarizes subscription-only usage without unpriced calls', () => {
    const s = summarizeUsage([
      r('a', { provider: 'codex-cli', inputTokens: 10, outputTokens: 2 }),
      r('b', { provider: 'claude-cli', inputTokens: 5 }),
      r('c', { kind: 'image', provider: 'chatgpt' }),
    ], { localTracing: true });
    expect(s.subscription).toEqual({ calls: 3, inputTokens: 15, outputTokens: 2 });
    expect(s.unpriced).toEqual({ noPrice: 0, missingUsage: 0 });
    expect(s.estimateUsd).toBeNull();
    expect(s.calls).toBe(3);
  });

  it('gives null subscription token sums when none reported', () => {
    const s = summarizeUsage([r('a', { provider: 'codex-cli' })], { localTracing: true });
    expect(s.subscription).toEqual({ calls: 1, inputTokens: null, outputTokens: null });
  });

  it('sums local calls and duration, never unpriced', () => {
    const s = summarizeUsage([
      r('a', { provider: 'ollama', durationMs: 100.5 }),
      r('b', { kind: 'image', provider: 'comfyui', durationMs: 50 }),
    ], { localTracing: true });
    expect(s.localCalls).toBe(2);
    expect(s.localDurationMs).toBeCloseTo(150.5, 10);
    expect(s.estimateUsd).toBeNull();
    expect(s.unpriced).toEqual({ noPrice: 0, missingUsage: 0 });
  });

  it('counts rows without a provider as noPrice', () => {
    expect(summarizeUsage([r('a', {})], { localTracing: true }).unpriced).toEqual({ noPrice: 1, missingUsage: 0 });
  });
});
