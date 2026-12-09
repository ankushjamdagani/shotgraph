import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SpanStatusCode } from '@opentelemetry/api';
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import { appendUsage, readUsage, usageFile, usageRowFromSpan, type UsageRow } from '../../src/observability/usageLedger.js';
import { ATTR } from '../../src/observability/trace.js';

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
    await fs.mkdir(path.join(root, '.studio'));
    await fs.chmod(path.join(root, '.studio'), 0o500);
    try {
      await expect(appendUsage(root, row('s1'))).resolves.toBeUndefined();
    } finally {
      await fs.chmod(path.join(root, '.studio'), 0o700);
    }
    expect(await readUsage(root)).toEqual([]);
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
