import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { StoredSpan } from '../../src/observability/localSink.js';
import { runsRoot } from '../../src/observability/localSink.js';
import { stampTrace } from '../../src/observability/lineage.js';
import { ratingsFile, type RatedOutput } from '../../src/observability/ratingLog.js';
import { recordRating } from '../../src/observability/ratings.js';
import { ATTR } from '../../src/observability/trace.js';
import {
  DEFAULT_EVAL_DATASET,
  configureEvalSync,
  evalItemId,
  evalSyncFile,
  evalTargetKey,
  flushEvalSync,
  MAX_INTENT_LOG_BYTES,
  producerSpan,
  reconcileEvalItem,
  reconcilePending,
  resetEvalSyncState,
} from '../../src/observability/evalDataset.js';
import { ProjectService, type FilmProject } from '../../src/services/projectService.js';

const HOST = 'http://langfuse.test:3300';
const ENV = { LANGFUSE_HOST: HOST, LANGFUSE_PUBLIC_KEY: 'pk-lf-test1234', LANGFUSE_SECRET_KEY: 'sk-lf-secret' } as NodeJS.ProcessEnv;
const ALLOWED_KEYS = ['datasetName', 'id', 'input', 'metadata', 'sourceObservationId', 'sourceTraceId', 'status'];
const ALLOWED_INPUT = ['negativePrompt', 'prompt', 'voiceDirection', 'voiceText'];
const ALLOWED_METADATA = ['model', 'note', 'observedOutput', 'outputId', 'outputKind', 'projectId', 'provider', 'ratedAt'];

interface Req { method: string; url: string; body?: any }

/** Fake Langfuse: records every request; `status(req)` decides the response (default 200, datasets exist). */
function fakeLangfuse(status: (req: Req) => number = () => 200) {
  const requests: Req[] = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const req: Req = { method: init?.method ?? 'GET', url: String(input), ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) };
    requests.push(req);
    return new Response('{}', { status: status(req) });
  }) as typeof fetch;
  const items = () => requests.filter((r) => r.method === 'POST' && r.url === `${HOST}/api/public/dataset-items`);
  return { requests, fetchFn, items };
}

const tempDirs: string[] = [];
const TRACE_A = 'a'.repeat(32);
const TRACE_B = 'b'.repeat(32);
const DAY = '2026-12-09';

beforeEach(() => resetEvalSyncState());
afterEach(async () => {
  await flushEvalSync();
  resetEvalSyncState();
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function makeProject(): Promise<{ root: string; project: FilmProject }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'eval-dataset-'));
  tempDirs.push(root);
  const project = await ProjectService.initProject(root, 'Eval Test', { initGit: false, basePresetId: 'naturalist_doc' });
  return { root, project };
}

/** Stored-span fixture in the shape `toStoredSpan` writes to `<runs>/<date>/<traceId>.jsonl`. */
function span(traceId: string, spanId: string, kind: string, attributes: Record<string, unknown> = {}, status: StoredSpan['status'] = 'ok', parentSpanId?: string): StoredSpan {
  return {
    traceId,
    spanId,
    ...(parentSpanId ? { parentSpanId } : {}),
    name: kind === 'request' ? 'POST /api/projects/:id/skills/execute' : `${kind}.call`,
    kind,
    start: `${DAY}T10:00:00.000Z`,
    end: `${DAY}T10:00:01.000Z`,
    durationMs: 1000,
    status,
    attributes: { [ATTR.kind]: kind, ...attributes },
    events: [],
    links: [],
  };
}

function imageTrace(traceId: string, attrs: Record<string, unknown> = {}): StoredSpan[] {
  return [
    span(traceId, '1000000000000001', 'request', { [ATTR.action]: 'skill.frame' }, 'unset'),
    span(traceId, '2000000000000002', 'image', {
      [ATTR.provider]: 'gemini',
      [ATTR.model]: 'gemini-2.5-flash-image',
      [ATTR.prompt]: 'A rainy street at night',
      [ATTR.negativePrompt]: 'blurry',
      [ATTR.references]: [{ assetId: 'ref1', path: '/Users/x/refs/a.png' }],
      [ATTR.output]: 'assets/frame.png',
      ...attrs,
    }, 'ok', '1000000000000001'),
  ];
}

async function writeTrace(root: string, spans: StoredSpan[]) {
  const dir = path.join(runsRoot(root), DAY);
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `${spans[0]!.traceId}.jsonl`);
  await fs.writeFile(file, spans.map((s) => JSON.stringify(s)).join('\n') + '\n');
  return file;
}

const NODE: Pick<RatedOutput, 'kind' | 'id'> = { kind: 'node', id: 'node_idea_01' };

async function rate(project: FilmProject, traceId: string, value: 'up' | 'down', note?: string, at?: string) {
  const res = await recordRating(project, { output: { ...NODE, traceId }, value, ...(note ? { note } : {}) }, { at });
  await flushEvalSync();
  return res;
}

async function readLog(root: string) {
  return JSON.parse(await fs.readFile(evalSyncFile(root), 'utf8'));
}

const targetKey = (env = ENV, dataset = DEFAULT_EVAL_DATASET) => evalTargetKey({ host: env.LANGFUSE_HOST!, publicKey: env.LANGFUSE_PUBLIC_KEY! }, dataset);

async function waitFor(check: () => boolean, timeoutMs = 3000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

async function setup(attrs?: Record<string, unknown>) {
  const { root, project } = await makeProject();
  await writeTrace(root, imageTrace(TRACE_A, attrs));
  stampTrace(project.nodes.node_idea_01, TRACE_A, { action: 'skill.frame' });
  return { root, project };
}

describe('eval dataset sync', () => {
  it('down → ACTIVE item with only allowlisted keys and a stable id', async () => {
    const lf = fakeLangfuse();
    configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0] });
    const { root, project } = await setup();
    await rate(project, TRACE_A, 'down', 'Too dark', '2026-12-09T10:00:00.000Z');

    expect(lf.items()).toHaveLength(1);
    const body = lf.items()[0]!.body;
    expect(Object.keys(body).every((k) => ALLOWED_KEYS.includes(k))).toBe(true);
    expect(Object.keys(body.input).every((k) => ALLOWED_INPUT.includes(k))).toBe(true);
    expect(Object.keys(body.metadata).every((k) => ALLOWED_METADATA.includes(k))).toBe(true);
    expect(body).not.toHaveProperty('expectedOutput');
    expect(body).toEqual({
      id: evalItemId(DEFAULT_EVAL_DATASET, project.id, NODE),
      datasetName: 'studio-needs-work',
      status: 'ACTIVE',
      sourceTraceId: TRACE_A,
      sourceObservationId: '2000000000000002',
      input: { prompt: 'A rainy street at night', negativePrompt: 'blurry' },
      metadata: {
        projectId: project.id,
        outputKind: 'node',
        outputId: 'node_idea_01',
        provider: 'gemini',
        model: 'gemini-2.5-flash-image',
        note: 'Too dark',
        ratedAt: '2026-12-09T10:00:00.000Z',
        observedOutput: 'assets/frame.png',
      },
    });
    expect(JSON.stringify(body)).not.toContain('ref1');
    expect(evalItemId(DEFAULT_EVAL_DATASET, project.id, NODE)).toMatch(/^[0-9a-f]{64}$/);

    const log = await readLog(root);
    const entry = log[targetKey()][body.id];
    expect(entry).toMatchObject({ desired: 'ACTIVE', pending: false, everSent: true, ratingAt: '2026-12-09T10:00:00.000Z', producer: { sourceTraceId: TRACE_A, sourceObservationId: '2000000000000002' } });
  });

  it('down → up sends ARCHIVED (minimal DTO) with the same id; up with no prior intent sends nothing', async () => {
    const lf = fakeLangfuse();
    configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0] });
    const { project } = await setup();

    // up with no prior intent → noop, no request at all
    await rate(project, TRACE_A, 'up');
    expect(lf.requests).toHaveLength(0);

    await rate(project, TRACE_A, 'down');
    await rate(project, TRACE_A, 'up');
    const items = lf.items();
    expect(items.map((r) => r.body.status)).toEqual(['ACTIVE', 'ARCHIVED']);
    expect(items[1]!.body).toEqual({ id: items[0]!.body.id, datasetName: 'studio-needs-work', status: 'ARCHIVED', sourceTraceId: TRACE_A });
  });

  it('lost ack: ACTIVE sent but the log update was lost → restart → up still archives', async () => {
    const lf = fakeLangfuse();
    configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0] });
    const { root, project } = await setup();
    await rate(project, TRACE_A, 'down');
    expect(lf.items()).toHaveLength(1);

    // Simulate a crash after the send but before `pending: false, everSent: true` was written.
    const log = await readLog(root);
    const id = lf.items()[0]!.body.id;
    log[targetKey()][id] = { ...log[targetKey()][id], pending: true, everSent: false };
    await fs.writeFile(evalSyncFile(root), JSON.stringify(log));

    resetEvalSyncState();
    const lf2 = fakeLangfuse();
    configureEvalSync({ env: ENV, fetchFn: lf2.fetchFn, retryDelaysMs: [0, 0] });
    // Rate up before any sweep: the pending ACTIVE intent must trigger an archive.
    await rate(project, TRACE_A, 'up');
    expect(lf2.items().map((r) => r.body)).toEqual([{ id, datasetName: 'studio-needs-work', status: 'ARCHIVED', sourceTraceId: TRACE_A }]);
    expect((await readLog(root))[targetKey()][id]).toMatchObject({ desired: 'ARCHIVED', pending: false, everSent: true });
  });

  it('outage: down during 503 stays pending; the retry sweep sends ACTIVE once Langfuse is healthy', async () => {
    let healthy = false;
    const lf = fakeLangfuse(() => (healthy ? 200 : 503));
    configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0], sweepBackoffMs: [40, 40] });
    const { root, project } = await setup();
    const { datasetSyncPromise } = await rate(project, TRACE_A, 'down');
    expect(await datasetSyncPromise).toBe('failed');
    const id = evalItemId(DEFAULT_EVAL_DATASET, project.id, NODE);
    expect((await readLog(root))[targetKey()][id]).toMatchObject({ desired: 'ACTIVE', pending: true, everSent: false });

    healthy = true;
    await waitFor(() => lf.items().some((r) => r.body.status === 'ACTIVE' && lf.requests.at(-1) === r));
    await flushEvalSync();
    expect((await readLog(root))[targetKey()][id]).toMatchObject({ desired: 'ACTIVE', pending: false, everSent: true });
    const last = lf.items().at(-1)!.body;
    expect(last).toMatchObject({ status: 'ACTIVE', sourceTraceId: TRACE_A, input: { prompt: 'A rainy street at night' } });

    // No pending intents → the timer stops; nothing more is sent.
    const count = lf.requests.length;
    await new Promise((r) => setTimeout(r, 150));
    expect(lf.requests.length).toBe(count);
  });

  it('down → restart → trace file deleted → up sends metadata-only ARCHIVED', async () => {
    const lf = fakeLangfuse();
    configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0] });
    const { root, project } = await setup();
    await rate(project, TRACE_A, 'down');
    resetEvalSyncState();
    await fs.rm(path.join(runsRoot(root), DAY), { recursive: true, force: true });
    const lf2 = fakeLangfuse();
    configureEvalSync({ env: ENV, fetchFn: lf2.fetchFn, retryDelaysMs: [0, 0] });
    await rate(project, TRACE_A, 'up');
    expect(lf2.items().map((r) => r.body)).toEqual([{ id: evalItemId(DEFAULT_EVAL_DATASET, project.id, NODE), datasetName: 'studio-needs-work', status: 'ARCHIVED', sourceTraceId: TRACE_A }]);
  });

  it('crash right after the ratings append of an up (no intent written) → startup sweep archives', async () => {
    const lf = fakeLangfuse();
    configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0] });
    const { root, project } = await setup();
    await rate(project, TRACE_A, 'down', undefined, '2026-12-09T10:00:00.000Z');
    // Append an `up` record without going through recordRating (the process died before reconciling it).
    await fs.appendFile(ratingsFile(root), JSON.stringify({ output: { ...NODE, traceId: TRACE_A }, value: 'up', at: '2026-12-09T10:05:00.000Z' }) + '\n');

    resetEvalSyncState();
    const lf2 = fakeLangfuse();
    configureEvalSync({ env: ENV, fetchFn: lf2.fetchFn, retryDelaysMs: [0, 0] });
    await reconcilePending({ projects: [{ projectRoot: root, projectId: project.id }] });
    await flushEvalSync();
    expect(lf2.items().map((r) => r.body.status)).toEqual(['ARCHIVED']);
    const entry = (await readLog(root))[targetKey()][evalItemId(DEFAULT_EVAL_DATASET, project.id, NODE)];
    expect(entry).toMatchObject({ desired: 'ARCHIVED', pending: false, ratingAt: '2026-12-09T10:05:00.000Z' });
  });

  it('down on generation A → up on generation B archives with A as source and no input/metadata', async () => {
    const lf = fakeLangfuse();
    configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0] });
    const { root, project } = await setup();
    await writeTrace(root, imageTrace(TRACE_B, { [ATTR.prompt]: 'Generation B prompt' }));
    stampTrace(project.nodes.node_idea_01, TRACE_B, { action: 'skill.frame' });
    await rate(project, TRACE_A, 'down');
    await rate(project, TRACE_B, 'up');
    const archived = lf.items().at(-1)!.body;
    expect(archived).toEqual({ id: evalItemId(DEFAULT_EVAL_DATASET, project.id, NODE), datasetName: 'studio-needs-work', status: 'ARCHIVED', sourceTraceId: TRACE_A });
  });

  it('a project trace file symlinked outside .studio/runs is never sent', async () => {
    const lf = fakeLangfuse();
    configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0] });
    const { root, project } = await makeProject();
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'eval-outside-'));
    tempDirs.push(outside);
    const target = path.join(outside, `${TRACE_A}.jsonl`);
    await fs.writeFile(target, imageTrace(TRACE_A).map((s) => JSON.stringify(s)).join('\n') + '\n');
    const dir = path.join(runsRoot(root), DAY);
    await fs.mkdir(dir, { recursive: true });
    await fs.symlink(target, path.join(dir, `${TRACE_A}.jsonl`));
    stampTrace(project.nodes.node_idea_01, TRACE_A, { action: 'skill.frame' });
    const { datasetSyncPromise } = await rate(project, TRACE_A, 'down');
    expect(await datasetSyncPromise).toBe('skipped');
    expect(lf.requests).toHaveLength(0);
  });

  it('unchanged startup sweep sends nothing', async () => {
    const lf = fakeLangfuse();
    configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0] });
    const { root, project } = await setup();
    await rate(project, TRACE_A, 'down');
    resetEvalSyncState();
    const lf2 = fakeLangfuse();
    configureEvalSync({ env: ENV, fetchFn: lf2.fetchFn, retryDelaysMs: [0, 0] });
    await reconcilePending({ projects: [{ projectRoot: root, projectId: project.id }] });
    await flushEvalSync();
    expect(lf2.requests).toHaveLength(0);
  });

  it('target change uses a separate namespace and never archives across targets', async () => {
    const lf = fakeLangfuse();
    configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0] });
    const { root, project } = await setup();
    await rate(project, TRACE_A, 'down');
    const env2 = { ...ENV, LANGFUSE_PUBLIC_KEY: 'pk-lf-other5678' } as NodeJS.ProcessEnv;
    const lf2 = fakeLangfuse();
    configureEvalSync({ env: env2, fetchFn: lf2.fetchFn, retryDelaysMs: [0, 0] });
    await rate(project, TRACE_A, 'up');
    expect(lf2.requests).toHaveLength(0);
    const log = await readLog(root);
    const id = evalItemId(DEFAULT_EVAL_DATASET, project.id, NODE);
    expect(log[targetKey()][id]).toMatchObject({ desired: 'ACTIVE', pending: false });
    expect(log[targetKey(env2)]?.[id]).toBeUndefined();

    // A different dataset name is also its own namespace, with its own item id.
    const env3 = { ...ENV, STUDIO_LANGFUSE_EVAL_DATASET: 'other-set' } as NodeJS.ProcessEnv;
    const lf3 = fakeLangfuse();
    configureEvalSync({ env: env3, fetchFn: lf3.fetchFn, retryDelaysMs: [0, 0] });
    await rate(project, TRACE_A, 'down');
    expect(lf3.items()[0]!.body).toMatchObject({ datasetName: 'other-set', id: evalItemId('other-set', project.id, NODE) });
    expect(evalItemId('other-set', project.id, NODE)).not.toBe(id);
  });

  it('redacts secrets and scrubs paths in prompt, note and output; hashes mode sends sha256 values', async () => {
    const home = os.homedir();
    const secret = 'sk-ABCDEFGHIJKLMNOPQRSTUV123';
    const lf = fakeLangfuse();
    configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0] });
    const { root, project } = await setup({
      [ATTR.prompt]: `Use key ${secret} with /Users/x/project/refs/a.png and ${home}/Pictures/b.png`,
      [ATTR.output]: `wrote ${path.join(os.tmpdir(), 'zz', 'out.png')}`,
    });
    await rate(project, TRACE_A, 'down', `note ${secret} at ${root}/assets/f.png`);
    const body = lf.items()[0]!.body;
    const text = JSON.stringify(body);
    expect(text).not.toContain(secret);
    expect(text).not.toContain('/Users/x');
    expect(text).not.toContain(home);
    expect(text).not.toContain(root);
    expect(body.input.prompt).toBe('Use key [REDACTED] with [PATH] and [PATH]');
    expect(body.metadata.note).toBe('note [REDACTED] at [PATH]');
    expect(body.metadata.observedOutput).toBe('wrote [PATH]');

    const lfH = fakeLangfuse();
    configureEvalSync({ env: { ...ENV, STUDIO_TRACE_PAYLOADS: 'hashes' }, fetchFn: lfH.fetchFn, retryDelaysMs: [0, 0] });
    await rate(project, TRACE_A, 'down', 'hashed note');
    const hashed = lfH.items()[0]!.body;
    expect(hashed.input.prompt).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(hashed.input.negativePrompt).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(hashed.metadata.note).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(hashed.metadata.observedOutput).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(JSON.stringify(hashed)).not.toContain('hashed note');
  });

  it('omits $blob inputs and never reads a traversal $blob', async () => {
    const lf = fakeLangfuse();
    configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0] });
    const { root, project } = await makeProject();
    // A file a traversal ref would hit if it were joined into a path.
    await fs.mkdir(path.join(root, '.studio'), { recursive: true });
    await fs.writeFile(path.join(root, '.studio', 'leak.txt'), 'LEAKED_CONTENT');
    const blobSha = 'c'.repeat(64);
    await fs.mkdir(path.join(runsRoot(root), 'blobs'), { recursive: true });
    await fs.writeFile(path.join(runsRoot(root), 'blobs', `${blobSha}.txt`), 'SPILLED_PROMPT');
    await writeTrace(root, imageTrace(TRACE_A, {
      [ATTR.prompt]: { $blob: blobSha, bytes: 40000 },
      [ATTR.negativePrompt]: { $blob: '../../leak', bytes: 10 },
      [ATTR.output]: { $blob: blobSha, bytes: 40000 },
    }));
    stampTrace(project.nodes.node_idea_01, TRACE_A, { action: 'skill.frame' });
    await rate(project, TRACE_A, 'down');
    const body = lf.items()[0]!.body;
    expect(body.input).toBeUndefined();
    expect(body.metadata.observedOutput).toBeUndefined();
    expect(body.sourceObservationId).toBe('2000000000000002');
    expect(JSON.stringify(body)).not.toContain('LEAKED_CONTENT');
    expect(JSON.stringify(body)).not.toContain('SPILLED_PROMPT');
  });

  it('truncates observedOutput to 2000 chars', async () => {
    const lf = fakeLangfuse();
    configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0] });
    const { project } = await setup({ [ATTR.output]: 'x'.repeat(5000) });
    await rate(project, TRACE_A, 'down');
    expect(lf.items()[0]!.body.metadata.observedOutput).toHaveLength(2000);
  });

  it('producerSpan: ambiguous or failed-only producers → metadata only; llm prompt and voice text are read', async () => {
    const T = TRACE_A;
    const req = span(T, '1000000000000001', 'request', {}, 'unset');
    const img = (id: string, status: StoredSpan['status'] = 'ok') => span(T, id, 'image', { [ATTR.prompt]: 'p' }, status, req.spanId);
    expect(producerSpan([req, img('2000000000000002'), img('3000000000000003')])).toBeUndefined();
    expect(producerSpan([req, img('2000000000000002', 'error')])).toBeUndefined();
    expect(producerSpan([req, img('2000000000000002', 'error'), img('3000000000000003')])?.spanId).toBe('3000000000000003');
    expect(producerSpan([req])).toBeUndefined();

    const lf = fakeLangfuse();
    configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0] });

    // Two image spans → metadata only.
    const { root, project } = await makeProject();
    await writeTrace(root, [req, img('2000000000000002'), img('3000000000000003')]);
    stampTrace(project.nodes.node_idea_01, T, { action: 'skill.frame' });
    await rate(project, T, 'down');
    let body = lf.items().at(-1)!.body;
    expect(body.input).toBeUndefined();
    expect(body.sourceObservationId).toBeUndefined();
    expect(body.metadata.provider).toBeUndefined();
    expect(body.sourceTraceId).toBe(T);

    // One failed + zero ok → metadata only.
    await writeTrace(root, [req, img('2000000000000002', 'error')]);
    await rate(project, T, 'down');
    body = lf.items().at(-1)!.body;
    expect(body.input).toBeUndefined();
    expect(body.sourceObservationId).toBeUndefined();

    // LLM prompt from ATTR.prompt; structured output stringified.
    await writeTrace(root, [req, span(T, '4000000000000004', 'llm', { [ATTR.provider]: 'claude-cli', [ATTR.prompt]: 'Sharpen the idea', [ATTR.output]: { logline: 'A heist' } }, 'ok', req.spanId)]);
    await rate(project, T, 'down');
    body = lf.items().at(-1)!.body;
    expect(body.input).toEqual({ prompt: 'Sharpen the idea' });
    expect(body.sourceObservationId).toBe('4000000000000004');
    expect(body.metadata).toMatchObject({ provider: 'claude-cli', observedOutput: '{"logline":"A heist"}' });

    // Voice text and direction from the voice payload attributes.
    await writeTrace(root, [req, span(T, '5000000000000005', 'voice', { [ATTR.provider]: 'gemini', [ATTR.voiceText]: 'Hello there', [ATTR.voiceDirection]: 'whisper' }, 'ok', req.spanId)]);
    await rate(project, T, 'down');
    body = lf.items().at(-1)!.body;
    expect(body.input).toEqual({ voiceText: 'Hello there', voiceDirection: 'whisper' });
  });

  it('retries 409 and 429, not 400; 400 stays pending', async () => {
    const statuses = [409, 429, 200];
    const lf = fakeLangfuse((req) => (req.url.endsWith('/dataset-items') ? statuses.shift() ?? 200 : 200));
    configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0], sweepBackoffMs: [60_000] });
    const { root, project } = await setup();
    const ok = await rate(project, TRACE_A, 'down');
    expect(await ok.datasetSyncPromise).toBe('sent');
    expect(lf.items()).toHaveLength(3);

    const lf2 = fakeLangfuse((req) => (req.url.endsWith('/dataset-items') ? 400 : 200));
    configureEvalSync({ env: ENV, fetchFn: lf2.fetchFn, retryDelaysMs: [0, 0], sweepBackoffMs: [60_000] });
    const bad = await rate(project, TRACE_A, 'down', 'again');
    expect(await bad.datasetSyncPromise).toBe('failed');
    expect(lf2.items()).toHaveLength(1);
    expect((await readLog(root))[targetKey()][evalItemId(DEFAULT_EVAL_DATASET, project.id, NODE)]).toMatchObject({ pending: true });
  });

  it('unconfigured → skipped with no request', async () => {
    const lf = fakeLangfuse();
    configureEvalSync({ env: {} as NodeJS.ProcessEnv, fetchFn: lf.fetchFn });
    const { root, project } = await setup();
    const { datasetSyncPromise } = await rate(project, TRACE_A, 'down');
    expect(await datasetSyncPromise).toBe('skipped');
    expect(await reconcileEvalItem(root, project.id, NODE)).toBe('skipped');
    await reconcilePending({ projects: [{ projectRoot: root, projectId: project.id }] });
    expect(lf.requests).toHaveLength(0);
  });

  it('creates a missing dataset once per target key', async () => {
    let exists = false;
    const lf = fakeLangfuse((req) => {
      if (req.method === 'GET' && req.url.includes('/api/public/v2/datasets/')) return exists ? 200 : 404;
      if (req.method === 'POST' && req.url.endsWith('/api/public/v2/datasets')) { exists = true; return 200; }
      return 200;
    });
    configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0] });
    const { root, project } = await setup();
    await rate(project, TRACE_A, 'down');
    await rate(project, TRACE_A, 'up');
    project.nodes.node_story_01!.artifacts = project.nodes.node_story_01!.artifacts ?? {};
    stampTrace(project.nodes.node_story_01, TRACE_A, { action: 'skill.frame' });
    await recordRating(project, { output: { kind: 'node', id: 'node_story_01', traceId: TRACE_A }, value: 'down' });
    await flushEvalSync();
    const gets = lf.requests.filter((r) => r.method === 'GET');
    const creates = lf.requests.filter((r) => r.method === 'POST' && r.url.endsWith('/api/public/v2/datasets'));
    expect(gets.map((r) => r.url)).toEqual([`${HOST}/api/public/v2/datasets/studio-needs-work`]);
    expect(creates.map((r) => r.body)).toEqual([{ name: 'studio-needs-work' }]);
    expect(lf.items()).toHaveLength(3);
    // Every request goes to one of the three allowed endpoints.
    for (const r of lf.requests) {
      expect([`${HOST}/api/public/v2/datasets/studio-needs-work`, `${HOST}/api/public/v2/datasets`, `${HOST}/api/public/dataset-items`]).toContain(r.url);
    }
    void root;
  });

  it('does not send a metadata-only ACTIVE for a new generation over an item built from another one', async () => {
    const lf = fakeLangfuse();
    configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0] });
    const { root, project } = await setup();
    // Generation B's trace is readable but has no producer span.
    await writeTrace(root, [span(TRACE_B, '1000000000000009', 'request', {}, 'unset')]);
    stampTrace(project.nodes.node_idea_01, TRACE_B, { action: 'skill.frame' });
    await rate(project, TRACE_A, 'down');
    const res = await rate(project, TRACE_B, 'down');
    expect(await res.datasetSyncPromise).toBe('skipped');
    expect(lf.items()).toHaveLength(1);
    expect(lf.items()[0]!.body).toMatchObject({ sourceTraceId: TRACE_A, sourceObservationId: '2000000000000002', input: { prompt: 'A rainy street at night' } });
    const id = evalItemId(DEFAULT_EVAL_DATASET, project.id, NODE);
    expect((await readLog(root))[targetKey()][id]).toMatchObject({ producer: { sourceTraceId: TRACE_A } });

    // With a producer span on B, the item moves to B with B's input and observation.
    await writeTrace(root, imageTrace(TRACE_B, { [ATTR.prompt]: 'Generation B prompt' }));
    await rate(project, TRACE_B, 'down');
    expect(lf.items().at(-1)!.body).toMatchObject({ sourceTraceId: TRACE_B, sourceObservationId: '2000000000000002', input: { prompt: 'Generation B prompt' } });
  });

  it('moves a corrupt intent log aside instead of overwriting it', async () => {
    const lf = fakeLangfuse();
    configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0] });
    const { root, project } = await setup();
    await fs.mkdir(runsRoot(root), { recursive: true });
    await fs.writeFile(evalSyncFile(root), '{"half": ');
    const res = await rate(project, TRACE_A, 'down');
    expect(await res.datasetSyncPromise).toBe('sent');
    const names = await fs.readdir(runsRoot(root));
    const aside = names.filter((n) => n.startsWith('eval-sync.json.corrupt-'));
    expect(aside).toHaveLength(1);
    expect(await fs.readFile(path.join(runsRoot(root), aside[0]!), 'utf8')).toBe('{"half": ');
    expect((await readLog(root))[targetKey()][evalItemId(DEFAULT_EVAL_DATASET, project.id, NODE)]).toMatchObject({ desired: 'ACTIVE', pending: false });
  });

  it('moves an intent log over the size cap aside without reading it whole', async () => {
    const lf = fakeLangfuse();
    configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0] });
    const { root, project } = await setup();
    await fs.mkdir(runsRoot(root), { recursive: true });
    await fs.writeFile(evalSyncFile(root), '');
    await fs.truncate(evalSyncFile(root), MAX_INTENT_LOG_BYTES + 1); // sparse: refused from its size alone
    const res = await rate(project, TRACE_A, 'down');
    expect(await res.datasetSyncPromise).toBe('sent');
    const aside = (await fs.readdir(runsRoot(root))).filter((n) => n.startsWith('eval-sync.json.corrupt-'));
    expect(aside).toHaveLength(1);
    expect((await fs.stat(path.join(runsRoot(root), aside[0]!))).size).toBe(MAX_INTENT_LOG_BYTES + 1);
    expect((await readLog(root))[targetKey()][evalItemId(DEFAULT_EVAL_DATASET, project.id, NODE)]).toMatchObject({ desired: 'ACTIVE', pending: false });
  });

  it('drops malformed intent entries and keeps valid ones', async () => {
    const lf = fakeLangfuse();
    configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0] });
    const { root, project } = await setup();
    const id = evalItemId(DEFAULT_EVAL_DATASET, project.id, NODE);
    const sibling = { desired: 'ACTIVE', pending: false, everSent: true, ratingAt: '2026-12-01T00:00:00.000Z', producer: { sourceTraceId: TRACE_B }, updatedAt: '2026-12-01T00:00:00.000Z' };
    await fs.mkdir(runsRoot(root), { recursive: true });
    await fs.writeFile(evalSyncFile(root), JSON.stringify({
      [targetKey()]: {
        [id]: { desired: 'ACTIVE', pending: true, everSent: true, ratingAt: 'x', producer: { sourceTraceId: 42 }, updatedAt: 'x' },
        sibling,
      },
    }));
    // The malformed entry is ignored, so `up` has no prior intent: nothing to archive.
    const res = await rate(project, TRACE_A, 'up');
    expect(await res.datasetSyncPromise).toBe('noop');
    expect(lf.requests).toHaveLength(0);
    await rate(project, TRACE_A, 'down');
    const log = await readLog(root);
    expect(log[targetKey()].sibling).toEqual(sibling);
    expect(log[targetKey()][id]).toMatchObject({ desired: 'ACTIVE', pending: false, producer: { sourceTraceId: TRACE_A } });
  });

  it('re-checks and recreates the dataset after an item POST returns 404', async () => {
    let datasetExists = true;
    let itemStatuses = [404];
    const lf = fakeLangfuse((req) => {
      if (req.method === 'GET') return datasetExists ? 200 : 404;
      if (req.url.endsWith('/api/public/v2/datasets')) { datasetExists = true; return 200; }
      return itemStatuses.shift() ?? 200;
    });
    configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0], sweepBackoffMs: [60_000] });
    const { project } = await setup();
    const first = await rate(project, TRACE_A, 'down');
    expect(await first.datasetSyncPromise).toBe('failed');
    datasetExists = false; // deleted in Langfuse
    const second = await rate(project, TRACE_A, 'down', 'retry');
    expect(await second.datasetSyncPromise).toBe('sent');
    const summary = lf.requests.map((r) => `${r.method} ${r.url.replace(HOST, '')}`);
    expect(summary).toEqual([
      'GET /api/public/v2/datasets/studio-needs-work',
      'POST /api/public/dataset-items',
      'GET /api/public/v2/datasets/studio-needs-work',
      'POST /api/public/v2/datasets',
      'POST /api/public/dataset-items',
    ]);
    void itemStatuses;
  });

  it('does not move the item to a new generation whose prompt is only in a $blob', async () => {
    const lf = fakeLangfuse();
    configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0] });
    const { root, project } = await setup();
    await writeTrace(root, imageTrace(TRACE_B, { [ATTR.prompt]: { $blob: 'd'.repeat(64), bytes: 40000 }, [ATTR.negativePrompt]: undefined }));
    stampTrace(project.nodes.node_idea_01, TRACE_B, { action: 'skill.frame' });
    await rate(project, TRACE_A, 'down');
    const res = await rate(project, TRACE_B, 'down');
    expect(await res.datasetSyncPromise).toBe('skipped');
    expect(lf.items()).toHaveLength(1);
    expect(lf.items()[0]!.body).toMatchObject({ sourceTraceId: TRACE_A, input: { prompt: 'A rainy street at night' } });
    expect((await readLog(root))[targetKey()][evalItemId(DEFAULT_EVAL_DATASET, project.id, NODE)]).toMatchObject({ producer: { sourceTraceId: TRACE_A } });
  });
  describe('a skipped new generation settles an older pending intent', () => {
    const A_AT = '2026-12-09T10:00:00.000Z';
    const UP_AT = '2026-12-09T10:02:00.000Z';
    const B_AT = '2026-12-09T10:05:00.000Z';

    /** Generation B: a readable trace with no producer span, so a `down` on it has no inline input. */
    async function stampNoInputB(root: string, project: FilmProject) {
      await writeTrace(root, [span(TRACE_B, '1000000000000009', 'request', {}, 'unset')]);
      stampTrace(project.nodes.node_idea_01, TRACE_B, { action: 'skill.frame' });
    }

    it('retries the pending ACTIVE for A from its own trace and rating, then the timer stops', async () => {
      let healthy = false;
      const lf = fakeLangfuse(() => (healthy ? 200 : 503));
      configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0], sweepBackoffMs: [40, 40] });
      const { root, project } = await setup();
      const id = evalItemId(DEFAULT_EVAL_DATASET, project.id, NODE);
      expect(await (await rate(project, TRACE_A, 'down', 'Too dark', A_AT)).datasetSyncPromise).toBe('failed');
      await stampNoInputB(root, project);
      expect(await (await rate(project, TRACE_B, 'down', 'B note', B_AT)).datasetSyncPromise).toBe('failed');
      expect((await readLog(root))[targetKey()][id]).toMatchObject({ desired: 'ACTIVE', pending: true, ratingAt: B_AT, producer: { sourceTraceId: TRACE_A } });

      healthy = true;
      await waitFor(() => lf.items().some((r) => r.body.status === 'ACTIVE' && lf.requests.at(-1) === r));
      await flushEvalSync();
      const sent = lf.items().at(-1)!.body;
      expect(sent).toMatchObject({ status: 'ACTIVE', sourceTraceId: TRACE_A, sourceObservationId: '2000000000000002', input: { prompt: 'A rainy street at night' }, metadata: { note: 'Too dark', ratedAt: A_AT } });
      expect((await readLog(root))[targetKey()][id]).toMatchObject({ desired: 'ACTIVE', pending: false, everSent: true, ratingAt: B_AT, producer: { sourceTraceId: TRACE_A } });

      // Nothing pending and the B rating is handled: the timer stops, and a restart sweep sends nothing.
      const count = lf.requests.length;
      await new Promise((r) => setTimeout(r, 150));
      expect(lf.requests.length).toBe(count);
      resetEvalSyncState();
      const lf2 = fakeLangfuse();
      configureEvalSync({ env: ENV, fetchFn: lf2.fetchFn, retryDelaysMs: [0, 0] });
      await reconcilePending({ projects: [{ projectRoot: root, projectId: project.id }] });
      await flushEvalSync();
      expect(lf2.requests).toHaveLength(0);
    });

    it('retries a pending ARCHIVED with the status-only body for the stored producer', async () => {
      let healthy = true;
      const lf = fakeLangfuse(() => (healthy ? 200 : 503));
      configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0], sweepBackoffMs: [60_000] });
      const { root, project } = await setup();
      const id = evalItemId(DEFAULT_EVAL_DATASET, project.id, NODE);
      await rate(project, TRACE_A, 'down', undefined, A_AT);
      healthy = false;
      expect(await (await rate(project, TRACE_A, 'up', undefined, UP_AT)).datasetSyncPromise).toBe('failed');
      healthy = true;
      await stampNoInputB(root, project);
      expect(await (await rate(project, TRACE_B, 'down', undefined, B_AT)).datasetSyncPromise).toBe('skipped');
      expect(lf.items().at(-1)!.body).toEqual({ id, datasetName: 'studio-needs-work', status: 'ARCHIVED', sourceTraceId: TRACE_A });
      expect((await readLog(root))[targetKey()][id]).toMatchObject({ desired: 'ARCHIVED', pending: false, everSent: true, ratingAt: B_AT, producer: { sourceTraceId: TRACE_A } });
    });

    it('gives up a pending ACTIVE whose trace is unreadable, keeping everSent', async () => {
      const lf = fakeLangfuse((req) => (req.url.endsWith('/dataset-items') ? 503 : 200));
      configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0], sweepBackoffMs: [60_000] });
      const { root, project } = await setup();
      const id = evalItemId(DEFAULT_EVAL_DATASET, project.id, NODE);
      await rate(project, TRACE_A, 'down', undefined, A_AT);
      await fs.rm(path.join(runsRoot(root), DAY, `${TRACE_A}.jsonl`));
      await stampNoInputB(root, project);
      const sentBefore = lf.items().length;
      expect(await (await rate(project, TRACE_B, 'down', undefined, B_AT)).datasetSyncPromise).toBe('skipped');
      expect(lf.items()).toHaveLength(sentBefore);
      expect((await readLog(root))[targetKey()][id]).toMatchObject({ desired: 'ACTIVE', pending: false, everSent: false, ratingAt: B_AT, producer: { sourceTraceId: TRACE_A } });

      resetEvalSyncState();
      const lf2 = fakeLangfuse();
      configureEvalSync({ env: ENV, fetchFn: lf2.fetchFn, retryDelaysMs: [0, 0] });
      await reconcilePending({ projects: [{ projectRoot: root, projectId: project.id }] });
      await flushEvalSync();
      expect(lf2.requests).toHaveLength(0);
    });

    it('settles a pending ACTIVE for A when the newest down points at a deleted trace, then the timer stops', async () => {
      let healthy = false;
      const lf = fakeLangfuse(() => (healthy ? 200 : 503));
      configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0], sweepBackoffMs: [40, 40] });
      const { root, project } = await setup();
      const id = evalItemId(DEFAULT_EVAL_DATASET, project.id, NODE);
      expect(await (await rate(project, TRACE_A, 'down', 'Too dark', A_AT)).datasetSyncPromise).toBe('failed');
      // Generation B's trace was written, then deleted (retention) before its rating reconciled.
      const fileB = await writeTrace(root, imageTrace(TRACE_B));
      stampTrace(project.nodes.node_idea_01, TRACE_B, { action: 'skill.frame' });
      await fs.rm(fileB);
      expect(await (await rate(project, TRACE_B, 'down', 'B note', B_AT)).datasetSyncPromise).toBe('failed');

      healthy = true;
      await waitFor(() => lf.items().some((r) => r.body.status === 'ACTIVE' && lf.requests.at(-1) === r));
      await flushEvalSync();
      expect(lf.items().at(-1)!.body).toMatchObject({ status: 'ACTIVE', sourceTraceId: TRACE_A, metadata: { note: 'Too dark', ratedAt: A_AT } });
      // A settled; B's rating is not marked handled (nothing was sent for it), but nothing is pending.
      expect((await readLog(root))[targetKey()][id]).toMatchObject({ desired: 'ACTIVE', pending: false, everSent: true, ratingAt: A_AT, producer: { sourceTraceId: TRACE_A } });
      const count = lf.requests.length;
      await new Promise((r) => setTimeout(r, 150));
      expect(lf.requests.length).toBe(count);
    });

    it('records the rating as handled when the stored intent is settled', async () => {
      const lf = fakeLangfuse();
      configureEvalSync({ env: ENV, fetchFn: lf.fetchFn, retryDelaysMs: [0, 0] });
      const { root, project } = await setup();
      await rate(project, TRACE_A, 'down', undefined, A_AT);
      await stampNoInputB(root, project);
      await rate(project, TRACE_B, 'down', undefined, B_AT);
      const id = evalItemId(DEFAULT_EVAL_DATASET, project.id, NODE);
      expect((await readLog(root))[targetKey()][id]).toMatchObject({ desired: 'ACTIVE', pending: false, everSent: true, ratingAt: B_AT });
      const count = lf.requests.length;
      await reconcilePending({ projects: [{ projectRoot: root, projectId: project.id }] });
      await flushEvalSync();
      expect(lf.requests.length).toBe(count);
    });
  });
});
