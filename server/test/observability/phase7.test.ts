import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SpanStatusCode } from '@opentelemetry/api';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace';
import Fastify from 'fastify';
import { expect, it } from 'vitest';
import { registerTracing } from '../../src/observability/fastifyTracing.js';
import { createServerLogStream } from '../../src/observability/logFile.js';
import { initTracing } from '../../src/observability/otel.js';
import { responseModelCostUsd } from '../../src/observability/pricing.js';
import { toRemoteAttributes } from '../../src/observability/remoteExporter.js';
import { ATTR, currentTraceId, recordError, withSpan } from '../../src/observability/trace.js';
import { loadTrace } from '../../src/observability/traceStore.js';
import { executeProcess } from '../../src/runners/base.js';

it('keeps caught errors and 500s in ERROR, and correlates wizard and project spans', async () => {
  const memory = new InMemorySpanExporter();
  const handle = initTracing({ extraExporters: [memory], env: { STUDIO_TRACE_LOCAL: 'off' } });
  const server = Fastify();
  registerTracing(server, {
    resolveProjectRoot: async () => '/project',
    resolveProjectDraft: async () => 'persisted-draft',
  });
  server.get('/api/wizard', async () => withSpan('success', 'job', {}, () => ({ success: true })));
  server.post('/api/projects/:id/failure', async (_req, reply) => {
    await withSpan('caught child', 'job', {}, () => {
      recordError(new Error('job failed'));
    });
    recordError(new Error('request failed'));
    return reply.code(422).send({});
  });
  server.post('/api/failure', async (_req, reply) => reply.code(503).send({}));
  try {
    await server.inject({ method: 'GET', url: '/api/wizard', headers: { 'x-studio-draft': 'wizard-draft' } });
    await server.inject({ method: 'POST', url: '/api/projects/project-1/failure', headers: { 'x-studio-draft': 'other-draft' } });
    await server.inject({ method: 'POST', url: '/api/failure' });
    const spans = memory.getFinishedSpans();
    const span = (name: string) => spans.find(item => item.name === name)!;
    expect(span('success').status.code).toBe(SpanStatusCode.OK);
    expect(span('GET /api/wizard').status.code).toBe(SpanStatusCode.OK);
    expect(span('GET /api/wizard').attributes[ATTR.draftId]).toBe('wizard-draft');
    expect(toRemoteAttributes(span('success'), 'full')['langfuse.session.id']).toBe('wizard-draft');
    expect(span('caught child').status.code).toBe(SpanStatusCode.ERROR);
    const failed = span('POST /api/projects/:id/failure');
    expect(failed.status).toEqual({ code: SpanStatusCode.ERROR, message: 'request failed' });
    expect(failed.attributes[ATTR.projectId]).toBe('project-1');
    expect(toRemoteAttributes(failed, 'full')['langfuse.session.id']).toBe('persisted-draft');
    expect(span('POST /api/failure').status).toEqual({ code: SpanStatusCode.ERROR, message: 'HTTP 503' });
  } finally {
    await server.close();
    await handle.shutdown();
  }
});

it('redacts process args, stdout and stderr before spilling full payloads', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'phase7-spill-'));
  const handle = initTracing({ env: { STUDIO_TRACE_LOCAL: 'on' } });
  const secret = 'sk-abcdefghijklmnopqrstuv';
  const body = JSON.stringify({ payload: 'x'.repeat(70_000) + ' ' + secret + ' end', password: 'plaintext' });
  try {
    let traceId: string | undefined;
    await withSpan('test', 'job', { [ATTR.projectRoot]: root }, async () => {
      traceId = currentTraceId();
      await executeProcess(process.execPath, ['-e', 'console.log(process.argv[1]); console.error(process.argv[1])', body]);
    });
    await handle.flush();
    const runs = path.join(root, '.studio', 'runs');
    const date = (await readdir(runs)).find(name => /^\d{4}-/.test(name))!;
    const raw = await readFile(path.join(runs, date, `${traceId}.jsonl`), 'utf8');
    expect(raw.match(/\$blob/g)).toHaveLength(2);
    const trace = await loadTrace(root, traceId!);
    const attrs = trace!.tree[0]!.children[0]!.attributes;
    const expected = JSON.stringify({ payload: 'x'.repeat(70_000) + ' [REDACTED] end', password: '[REDACTED]' });
    expect((attrs['process.command_args'] as string[]).at(-1)).toBe(expected);
    expect(attrs[ATTR.output]).toEqual({ stdout: expected, stderr: expected });
  } finally {
    await handle.shutdown();
    await rm(root, { force: true, recursive: true });
  }
});

it('keeps unknown and unmetered costs null', () => {
  expect(responseModelCostUsd('unknown', { input: 1, output: 2 })).toBeNull();
  expect(responseModelCostUsd('gpt-5', { input: 1 })).toBeNull();
  expect(responseModelCostUsd('gpt-5', { input: 1, output: 2 }, 'codex-cli')).toBeNull();
  expect(responseModelCostUsd('gpt-5', { input: 1_000_000, output: 1_000_000 })).toBe(11.25);
});

it('uses STUDIO_HOME, rotates at midnight UTC and keeps seven dates', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'phase7-logs-'));
  const previousHome = process.env.STUDIO_HOME;
  process.env.STUDIO_HOME = root;
  let now = new Date('2026-12-08T23:59:59Z');
  const logs = createServerLogStream({ now: () => now });
  try {
    await new Promise<void>((resolve, reject) => logs.write('day eight\n', error => error ? reject(error) : resolve()));
    const dir = path.join(root, 'logs');
    await writeFile(path.join(dir, 'server-2026-12-02.log'), 'old');
    await writeFile(path.join(dir, 'server-2026-12-03.log'), 'keep');
    await writeFile(path.join(dir, 'other.log'), 'unrelated');
    now = new Date('2026-12-09T00:00:00Z');
    logs.end('day nine\n');
    await once(logs, 'finish');
    expect((await readdir(dir)).sort()).toEqual([
      'other.log', 'server-2026-12-03.log', 'server-2026-12-08.log', 'server-2026-12-09.log',
    ]);
    expect(await readFile(path.join(dir, 'server-2026-12-08.log'), 'utf8')).toBe('day eight\n');
    expect(await readFile(path.join(dir, 'server-2026-12-09.log'), 'utf8')).toBe('day nine\n');
  } finally {
    if (previousHome === undefined) delete process.env.STUDIO_HOME;
    else process.env.STUDIO_HOME = previousHome;
    await rm(root, { force: true, recursive: true });
  }
});
