import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { context, trace } from '@opentelemetry/api';
import { InMemorySpanExporter, type ReadableSpan } from '@opentelemetry/sdk-trace';

vi.mock('../../src/services/providerPreferences.js', () => ({
  getProviderPreferences: async () => ({ defaults: {} }),
  requireProviderAccess: async () => undefined,
}));
vi.mock('../../src/runners/antigravityRunner.js', () => ({
  runAntigravityCLIJson: vi.fn(async (prompt: string) => {
    if (prompt.includes('FAIL')) {
      throw Object.assign(new Error('Antigravity returned invalid JSON. Retry or choose another engine.', { cause: new SyntaxError('Unexpected token') }), { stdout: 'not json at all', stderr: 'warning: model overloaded' });
    }
    return { data: { ok: true }, rawText: '{"ok":true}' };
  }),
}));

const { initTracing } = await import('../../src/observability/otel.js');
const { ATTR, bindProject, cancelledError, currentTraceId, withScope, withSpan } = await import('../../src/observability/trace.js');
const { runModelJson } = await import('../../src/runners/modelRunner.js');
const { generationFailure } = await import('../../src/services/generationPolicy.js');
const { BLOB_THRESHOLD } = await import('../../src/observability/localSink.js');
const { loadTrace, listTraces } = await import('../../src/observability/traceStore.js');
const { redact, redactText, collectEnvSecrets } = await import('../../src/observability/redact.js');
const { toRemoteAttributes } = await import('../../src/observability/remoteExporter.js');

const memory = new InMemorySpanExporter();
let handle: ReturnType<typeof initTracing>;
let projectRoot: string;

beforeAll(async () => {
  projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-trace-'));
  process.env.STUDIO_GLOBAL_RUNS_DIR = path.join(projectRoot, 'global-runs');
  handle = initTracing({ extraExporters: [memory], env: { STUDIO_TRACE_LOCAL: 'on' } as NodeJS.ProcessEnv });
});
afterAll(async () => {
  await handle.shutdown();
  await fs.rm(projectRoot, { recursive: true, force: true });
});
beforeEach(() => memory.reset());

const byName = (spans: ReadableSpan[], name: string) => spans.find(span => span.name === name)!;
const inRequest = <T>(fn: () => Promise<T>) =>
  context.with(withScope({ projectId: 'p1', projectRoot }), () => withSpan('request POST /test', 'request', {}, fn));

describe('llm.call spans', () => {
  it('nest under the request and hold the prompt, engine and parsed output', async () => {
    await inRequest(() => runModelJson('Describe the scene', 'antigravity-cli', { model: 'gemini-x' }));
    await handle.flush();
    const spans = memory.getFinishedSpans();
    const request = byName(spans, 'request POST /test');
    const llm = byName(spans, 'llm.call');
    expect(llm.parentSpanContext?.spanId).toBe(request.spanContext().spanId);
    expect(llm.attributes[ATTR.kind]).toBe('llm');
    expect(llm.attributes[ATTR.provider]).toBe('antigravity-cli');
    expect(llm.attributes[ATTR.model]).toBe('gemini-x');
    expect(llm.attributes[ATTR.prompt]).toBe('Describe the scene');
    expect(JSON.parse(llm.attributes[ATTR.output] as string)).toEqual({ ok: true });
    expect(llm.attributes[ATTR.projectRoot]).toBe(projectRoot); // copied from request scope at span start
  });

  it('keep the real error, cause and process output while users get the friendly message', async () => {
    let diagnostics: ReturnType<typeof generationFailure> | undefined;
    await inRequest(async () => {
      try { await runModelJson('FAIL please', 'antigravity-cli'); } catch (error) { diagnostics = generationFailure(error, 'antigravity-cli', 12); }
    });
    await handle.flush();
    const llm = byName(memory.getFinishedSpans(), 'llm.call');
    const detail = JSON.parse(llm.attributes[ATTR.errorDetail] as string);
    expect(detail.message).toContain('invalid JSON');
    expect(detail.cause.message).toContain('Unexpected token');
    expect(detail.stdout).toBe('not json at all');
    expect(detail.stderr).toBe('warning: model overloaded');
    expect(diagnostics).toMatchObject({ code: 'INVALID_JSON', message: 'The engine did not return valid JSON. Retry or choose another engine.' });
    expect(diagnostics!.traceId).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe('cancellation', () => {
  it('marks a user stop as cancelled, not failed, while timeouts stay errors', async () => {
    let traceId: string | undefined;
    await inRequest(async () => {
      traceId = currentTraceId();
      await withSpan('stopped', 'job', {}, async () => { throw cancelledError(); }).catch(() => undefined);
      await withSpan('timed out', 'llm', {}, async () => { throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }); }).catch(() => undefined);
    });
    await handle.flush();
    const spans = memory.getFinishedSpans();
    expect(byName(spans, 'stopped').status.code).not.toBe(2);
    expect(byName(spans, 'stopped').attributes['studio.cancelled']).toBe(true);
    expect(byName(spans, 'timed out').status.code).toBe(2);
    const summary = (await listTraces(projectRoot)).find(item => item.traceId === traceId);
    expect(summary).toMatchObject({ cancelled: true, status: 'error' });
  });
});

describe('local trace store', () => {
  it('writes the trace beside the project and reads it back as a tree', async () => {
    let traceId = '';
    await inRequest(async () => {
      traceId = currentTraceId()!;
      await withSpan('stage one', 'stage', { [ATTR.nodeId]: 'node_a' }, () => withSpan('llm.call', 'llm', {}, async () => undefined));
    });
    await handle.flush();
    const loaded = await loadTrace(projectRoot, traceId);
    expect(loaded?.summary).toMatchObject({ traceId, name: 'request POST /test', spanCount: 3, llmCalls: 1, nodeIds: ['node_a'] });
    expect(loaded!.summary.file.startsWith(path.join(projectRoot, '.studio', 'runs'))).toBe(true);
    expect(loaded!.tree[0]!.children[0]!.name).toBe('stage one');
    expect(loaded!.tree[0]!.children[0]!.children[0]!.name).toBe('llm.call');
    const listed = await listTraces(projectRoot, { nodeId: 'node_a' });
    expect(listed.map(item => item.traceId)).toContain(traceId);
  });

  it('spills large values to blobs and inlines them on read', async () => {
    const big = 'frame '.repeat(BLOB_THRESHOLD / 4);
    let traceId = '';
    await inRequest(async () => {
      traceId = currentTraceId()!;
      trace.getActiveSpan()!.setAttribute(ATTR.prompt, big);
    });
    await handle.flush();
    const dir = path.join(projectRoot, '.studio', 'runs');
    const dated = (await fs.readdir(dir)).find(name => /^\d{4}-/.test(name))!;
    const raw = await fs.readFile(path.join(dir, dated, `${traceId}.jsonl`), 'utf8');
    expect(raw).toContain('"$blob"');
    expect(raw.length).toBeLessThan(BLOB_THRESHOLD);
    const loaded = await loadTrace(projectRoot, traceId);
    expect(loaded!.tree[0]!.attributes[ATTR.prompt]).toBe(big);
  });

  it('routes spans that learn their project late (body-bound routes) to that project', async () => {
    let traceId = '';
    const lateRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-late-'));
    await context.with(withScope({}), () => withSpan('request POST /api/export', 'request', {}, async () => {
      traceId = currentTraceId()!;
      await withSpan('before bind', 'step', {}, async () => undefined);
      bindProject('p2', lateRoot);
    }));
    await handle.flush();
    const loaded = await loadTrace(lateRoot, traceId);
    expect(loaded?.summary.spanCount).toBe(2);
    await fs.rm(lateRoot, { recursive: true, force: true });
  });

  it('holds a project-less trace until its root ends, then writes it to the global folder', async () => {
    let traceId = '';
    await context.with(withScope({}), () => withSpan('request POST /api/ai/suggest-moods', 'request', {}, async () => {
      traceId = currentTraceId()!;
      await withSpan('llm.call', 'llm', {}, async () => undefined);
    }));
    await handle.flush();
    const loaded = await loadTrace(undefined, traceId);
    expect(loaded?.summary.spanCount).toBe(2);
    expect(loaded!.summary.file.startsWith(process.env.STUDIO_GLOBAL_RUNS_DIR!)).toBe(true);
  });
});

describe('redaction', () => {
  it('masks secret-named keys but keeps plural token fields such as styleTokens', () => {
    const out = redact({ 'x-studio-token': 'abc123456789', apiKey: 'k', styleTokens: { palette: ['#fff'] }, maxTokens: 400, nested: { authorization: 'Basic xyz' } });
    expect(out).toEqual({ 'x-studio-token': '[REDACTED]', apiKey: '[REDACTED]', styleTokens: { palette: ['#fff'] }, maxTokens: 400, nested: { authorization: '[REDACTED]' } });
  });

  it('scrubs known secret values and key formats from free text', () => {
    collectEnvSecrets({ GEMINI_API_KEY: 'super-secret-value-123' } as NodeJS.ProcessEnv);
    expect(redactText('using super-secret-value-123 and sk-abcdefghijklmnopqrstu and AIzaSyA1234567890123456789')).toBe('using [REDACTED] and [REDACTED] and [REDACTED]');
  });
});

describe('remote export mapping', () => {
  it('maps llm spans to Langfuse generations and hashes payloads in hashes mode', async () => {
    await inRequest(() => runModelJson('Describe the scene', 'antigravity-cli', { model: 'gemini-x' }));
    await handle.flush();
    const llm = byName(memory.getFinishedSpans(), 'llm.call');
    const full = toRemoteAttributes(llm, 'full');
    expect(full['langfuse.observation.type']).toBe('generation');
    expect(full['langfuse.observation.input']).toBe('Describe the scene');
    expect(full['gen_ai.request.model']).toBe('gemini-x');
    expect(full['langfuse.session.id']).toBe('p1');
    expect(full[ATTR.projectRoot]).toBeUndefined();
    const hashed = toRemoteAttributes(llm, 'hashes');
    expect(hashed['langfuse.observation.input']).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(JSON.stringify(hashed)).not.toContain('Describe the scene');
  });
});
