import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { context } from '@opentelemetry/api';
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import { initTracing } from '../../src/observability/otel.js';
import { applyNodeSaveAttribution, resolveAppliedDraftEntries, stampTrace } from '../../src/observability/lineage.js';
import { toRemoteAttributes } from '../../src/observability/remoteExporter.js';
import { sanitizeOutbound } from '../../src/observability/redact.js';
import { ratingsFile, readRatings, readRatingsSnapshot } from '../../src/observability/ratingLog.js';
import { flushRatingMirrors, langfuseScoreId, recordRating } from '../../src/observability/ratings.js';
import { ATTR, cancelledError, recordError, withScope, withSpan } from '../../src/observability/trace.js';
import { listTraces } from '../../src/observability/traceStore.js';
import { configureEvalSync, evalItemId, evalSyncFile, flushEvalSync, resetEvalSyncState } from '../../src/observability/evalDataset.js';
import { ProjectService } from '../../src/services/projectService.js';

let tracing: ReturnType<typeof initTracing>;
const exportedSpans: ReadableSpan[] = [];
const tempDirs: string[] = [];

beforeAll(() => {
  tracing = initTracing({
    env: { STUDIO_TRACE_LOCAL: 'on' } as NodeJS.ProcessEnv,
    extraExporters: [{
      export(spans, cb) {
        exportedSpans.push(...spans);
        cb({ code: 0 });
      },
      shutdown: () => Promise.resolve(),
    }],
  });
});

beforeEach(() => {
  resetEvalSyncState();
  configureEvalSync({ env: {} as NodeJS.ProcessEnv });
});

afterEach(async () => {
  await flushRatingMirrors();
  await flushEvalSync();
  resetEvalSyncState();
  exportedSpans.length = 0;
  vi.restoreAllMocks();
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

afterAll(async () => {
  await tracing.shutdown();
});

async function makeProject(name = 'Ratings Test') {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ratings-test-'));
  tempDirs.push(root);
  const project = await ProjectService.initProject(root, name, { initGit: false, basePresetId: 'naturalist_doc' });
  return { root, project };
}

async function emitProjectTrace(
  projectId: string,
  root: string,
  action: string,
  nodeId: string,
): Promise<string> {
  let traceId = '';
  await context.with(withScope({ projectId, projectRoot: root, action }), () =>
    withSpan(`request ${action}`, 'request', { [ATTR.nodeId]: nodeId }, (s) => {
      traceId = s.spanContext().traceId;
    }),
  );
  await tracing.flush();
  return traceId;
}

describe('output ratings', () => {
  it('validates output existence and server-stamped trace match, rejecting legacy/unknown/cross-project outputs', async () => {
    const { project: projA } = await makeProject('Project A');
    const { project: projB } = await makeProject('Project B');

    const traceA = 'a'.repeat(32);
    const traceB = 'b'.repeat(32);
    stampTrace(projA.nodes.node_idea_01, traceA, { action: 'skill.skill-idea-sharpen' });
    stampTrace(projB.nodes.node_idea_01, traceB, { action: 'skill.skill-idea-sharpen' });
    projB.nodes.node_only_b = {
      ...projB.nodes.node_idea_01,
      id: 'node_only_b',
      artifacts: { metadata: { traceHistory: [{ traceId: traceB, action: 'skill.skill-idea-sharpen', at: new Date().toISOString(), kind: 'generated' }], lastTraceId: traceB } },
    };

    // Client-supplied lastTraceId without server traceHistory entry is rejected
    projA.nodes.node_story_01.artifacts.metadata = { lastTraceId: traceB };
    await expect(
      recordRating(projA, {
        output: { kind: 'node', id: 'node_story_01', traceId: traceB },
        value: 'up',
      }),
    ).rejects.toMatchObject({ statusCode: 422 });

    // Unknown output
    await expect(
      recordRating(projA, {
        output: { kind: 'node', id: 'missing_node', traceId: traceA },
        value: 'up',
      }),
    ).rejects.toMatchObject({ statusCode: 404 });

    // Cross-project: node only exists in project B
    await expect(
      recordRating(projA, {
        output: { kind: 'node', id: 'node_only_b', traceId: traceB },
        value: 'up',
      }),
    ).rejects.toMatchObject({ statusCode: 404 });

    // Cross-project: same nodeId, wrong traceId (from project B)
    await expect(
      recordRating(projA, {
        output: { kind: 'node', id: 'node_idea_01', traceId: traceB },
        value: 'down',
      }),
    ).rejects.toMatchObject({ statusCode: 422 });

    // Legacy voice node / controller-level takes are rejected; only line-level voice takes are accepted
    projA.nodes.voice_legacy = {
      ...projA.nodes.node_story_01,
      id: 'voice_legacy',
      type: 'source.voice',
      stage: 'voice_take' as any,
      artifacts: { metadata: { traceHistory: [{ traceId: traceA, action: 'voice.generate', at: new Date().toISOString(), kind: 'generated' }], lastTraceId: traceA } },
    };
    await expect(
      recordRating(projA, { output: { kind: 'voiceTake', id: 'voice_legacy', traceId: traceA }, value: 'up' }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('recovers queue without unhandled rejections when a write fails before a subsequent write', async () => {
    const { root, project } = await makeProject();
    const traceId = '1'.repeat(32);
    stampTrace(project.nodes.node_idea_01, traceId, { action: 'skill.skill-idea-sharpen' });

    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    try {
      // Block the ratings log without interfering with traces written during project creation.
      const logPath = ratingsFile(root);
      await fs.mkdir(logPath, { recursive: true });

      await expect(
        recordRating(project, { output: { kind: 'node', id: 'node_idea_01', traceId }, value: 'down', note: 'Fail' }),
      ).rejects.toMatchObject({ code: 'EISDIR' });

      await fs.rmdir(logPath);
      const { rating, mirrorPromise } = await recordRating(project, {
        output: { kind: 'node', id: 'node_idea_01', traceId },
        value: 'up',
      });
      await mirrorPromise;
      expect(rating.value).toBe('up');
      expect((await readRatings(root))['node:node_idea_01']?.value).toBe('up');
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('stores local votes for unverified/foreign draftIds while skipping Langfuse mirror', async () => {
    const { root: rootA, project: projA } = await makeProject('Proj A');
    const { root: rootB } = await makeProject('Proj B');
    const foreignTraceB = await emitProjectTrace('proj-b', rootB, 'skill.skill-idea-sharpen', 'node_idea_01');

    // Simulate node-save attributing an unverified foreign draftId (server accepts draftIds not yet flushed).
    const resolved = await resolveAppliedDraftEntries(rootA, [foreignTraceB], 'draft.apply');
    applyNodeSaveAttribution(projA.nodes.node_idea_01, { appliedDrafts: resolved, changesContent: true });

    const mockFetch = vi.fn(async () => new Response('{}', { status: 200 })) as unknown as typeof fetch;
    const env = {
      LANGFUSE_HOST: 'http://langfuse.test:3300',
      LANGFUSE_PUBLIC_KEY: 'pk_test',
      LANGFUSE_SECRET_KEY: 'sk_test',
    } as NodeJS.ProcessEnv;

    const { rating, mirrorPromise } = await recordRating(
      projA,
      { output: { kind: 'node', id: 'node_idea_01', traceId: foreignTraceB }, value: 'down', note: 'Foreign trace' },
      { env, fetchFn: mockFetch },
    );
    expect(rating.value).toBe('down');
    expect((await readRatings(rootA))['node:node_idea_01']?.value).toBe('down');
    expect(await mirrorPromise).toBe('skipped');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('stores ratings across frame/take/voiceTake/soundTake and replaces votes across producer traces and days', async () => {
    const { root, project } = await makeProject();
    const frameTrace = '1'.repeat(32);
    const takeTrace = '2'.repeat(32);
    const voiceTrace = '3'.repeat(32);
    const soundTrace = '4'.repeat(32);
    const producer1 = await emitProjectTrace(project.id, root, 'skill.skill-idea-sharpen', 'node_idea_01');
    const producer2 = await emitProjectTrace(project.id, root, 'skill.skill-idea-sharpen', 'node_idea_01');

    const sb = Object.values(project.nodes).find((n) => n.stage === 'scene')!;
    sb.shotList = [{
      id: 'panel_1',
      action: 'Rainy street',
      notes: '',
      frame: { id: 'frame_1', mediaUrl: 'assets/f1.png', source: 'generated', traceId: frameTrace, createdAt: new Date().toISOString() },
    }];
    project.nodes.take_1 = {
      ...project.nodes.node_shot_01,
      id: 'take_1',
      stage: 'footage',
      artifacts: { mediaUrl: 'assets/t1.mp4', metadata: {} },
    };
    stampTrace(project.nodes.take_1, takeTrace, { action: 'shot.generate' });
    project.nodes.script_1 = {
      ...project.nodes.node_story_01,
      id: 'script_1',
      type: 'story.master_script',
      stage: 'script',
      artifacts: {
        scenes: [{
          id: 'sc_1',
          setting: 'INT',
          locationId: 'loc_1',
          timeOfDay: 'DAY',
          slugline: 'INT. ROOM - DAY',
          objective: '',
          elements: [{
            id: 'el_1',
            kind: 'dialogue',
            speakerId: 'char_1',
            speaker: 'Mara',
            line: 'Hello',
            channel: 'on_screen',
            voice: {
              takes: [{
                id: 'vtake_1',
                label: 'Take 1',
                audioUrl: 'assets/v1.wav',
                durationSec: 1.2,
                sampleRate: 24000,
                channels: 1,
                waveform: [],
                contentHash: 'h',
                transcriptSnapshot: 'Hello',
                inputFingerprint: 'fp',
                settingsSnapshot: { providerId: 'gemini', modelId: 'm', voiceId: 'Kore', language: 'en-US', deliveryPreset: 'neutral', directionText: '' },
                traceId: voiceTrace,
                createdAt: new Date().toISOString(),
              }],
            },
          }],
        }],
      },
    };
    project.nodes.sound_1 = {
      ...project.nodes.node_story_01,
      id: 'sound_1',
      stage: 'scene',
      soundItems: [{ id: 'si_1', title: 'Door', spec: {
        role: 'sfx',
        takes: [{
          id: 'stake_1',
          label: 'Take 1',
          origin: 'foley',
          audioUrl: 'assets/s1.wav',
          durationSec: 2,
          sampleRate: 24000,
          channels: 1,
          waveform: [],
          contentHash: 'h',
          traceId: soundTrace,
          createdAt: new Date().toISOString(),
        }],
        loop: false,
        gainDb: 0,
        fadeInSec: 0,
        fadeOutSec: 0,
      } }],
    };

    stampTrace(project.nodes.node_idea_01, producer1, { action: 'skill.skill-idea-sharpen' });
    stampTrace(project.nodes.node_idea_01, producer2, { action: 'skill.skill-idea-sharpen' });

    const scoreCalls: any[] = [];
    const mockFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      scoreCalls.push(JSON.parse(String(init?.body ?? '{}')));
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    const env = {
      LANGFUSE_HOST: 'http://langfuse.test:3300',
      LANGFUSE_PUBLIC_KEY: 'pk_test',
      LANGFUSE_SECRET_KEY: 'sk_test',
    } as NodeJS.ProcessEnv;

    const day1 = '2026-12-08T10:00:00.000Z';
    const day2 = '2026-12-09T11:30:00.000Z';
    const r1 = await recordRating(
      project,
      { output: { kind: 'node', id: 'node_idea_01', traceId: producer1 }, value: 'down', note: 'Framing tight' },
      { at: day1, env, fetchFn: mockFetch, retryDelaysMs: [1] },
    );
    await r1.mirrorPromise;
    const r2 = await recordRating(
      project,
      { output: { kind: 'node', id: 'node_idea_01', traceId: producer2 }, value: 'up' },
      { at: day2, env, fetchFn: mockFetch, retryDelaysMs: [1] },
    );
    await r2.mirrorPromise;

    expect(scoreCalls).toHaveLength(2);
    const expectedId = langfuseScoreId(project.id, { kind: 'node', id: 'node_idea_01' });
    expect(scoreCalls[0]).toMatchObject({ id: expectedId, traceId: producer1, timestamp: day1, value: 0, comment: 'Framing tight' });
    expect(scoreCalls[1]).toMatchObject({ id: expectedId, traceId: producer2, timestamp: day1, value: 1, comment: '' });

    await recordRating(project, { output: { kind: 'frame', id: 'frame_1', traceId: frameTrace }, value: 'up' });
    await recordRating(project, { output: { kind: 'take', id: 'take_1', traceId: takeTrace }, value: 'down', note: 'Flicker' });
    await recordRating(project, { output: { kind: 'voiceTake', id: 'vtake_1', traceId: voiceTrace }, value: 'up' });
    await recordRating(project, { output: { kind: 'soundTake', id: 'stake_1', traceId: soundTrace }, value: 'down', note: 'Too loud' });

    const lines = (await fs.readFile(ratingsFile(root), 'utf8')).trim().split('\n');
    expect(lines).toHaveLength(6);

    const snapshot = await readRatingsSnapshot(root);
    expect(Object.keys(snapshot.ratings).sort()).toEqual([
      'frame:frame_1',
      'node:node_idea_01',
      'soundTake:stake_1',
      'take:take_1',
      'voiceTake:vtake_1',
    ]);
    expect(snapshot.ratings['node:node_idea_01']).toMatchObject({
      value: 'up',
      output: { kind: 'node', id: 'node_idea_01', traceId: producer2 },
    });
    expect(snapshot.ratings['node:node_idea_01'].note).toBeUndefined();
    expect(snapshot.version).toBeGreaterThanOrEqual(6);
  });

  it('scrubs local paths from the score comment exactly as the dataset note does', async () => {
    const { root, project } = await makeProject();
    const traceId = await emitProjectTrace(project.id, root, 'skill.skill-idea-sharpen', 'node_idea_01');
    stampTrace(project.nodes.node_idea_01, traceId, { action: 'skill.skill-idea-sharpen' });
    const bodies: any[] = [];
    const fetchFn = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body ?? '{}')));
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    const env = { LANGFUSE_HOST: 'http://langfuse.test:3300', LANGFUSE_PUBLIC_KEY: 'pk_test', LANGFUSE_SECRET_KEY: 'sk_test' } as NodeJS.ProcessEnv;
    const note = `Wrong ref ${path.join(root, 'assets', 'a.png')} and /Users/someone/refs/b.png`;
    const res = await recordRating(project, { output: { kind: 'node', id: 'node_idea_01', traceId }, value: 'down', note }, { env, fetchFn, retryDelaysMs: [1] });
    expect(await res.mirrorPromise).toBe('sent');
    expect(bodies).toHaveLength(1);
    expect(bodies[0].comment).toBe('Wrong ref [PATH] and [PATH]');
    expect(bodies[0].comment).toBe(sanitizeOutbound(note, root, { env }));
  });

  it('queues Langfuse mirrors per output off the HTTP path, retries 500s, and hashes notes in hashes mode', async () => {
    const { root, project } = await makeProject();
    const traceId = await emitProjectTrace(project.id, root, 'skill.skill-idea-sharpen', 'node_idea_01');
    stampTrace(project.nodes.node_idea_01, traceId, { action: 'skill.skill-idea-sharpen' });

    const calls: Array<{ body: any }> = [];
    let releaseDownRetry!: () => void;
    const downGate = new Promise<void>((r) => { releaseDownRetry = r; });
    let firstDown = true;

    const orderedFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (firstDown && body.value === 0) {
        firstDown = false;
        await downGate;
        calls.push({ body });
        return new Response('Server Error', { status: 500 });
      }
      calls.push({ body });
      return new Response(JSON.stringify({ id: 'ok' }), { status: 200 });
    }) as unknown as typeof fetch;

    const envHashes = {
      LANGFUSE_HOST: 'http://langfuse.test:3300',
      LANGFUSE_PUBLIC_KEY: 'pk_test',
      LANGFUSE_SECRET_KEY: 'sk_test',
      STUDIO_TRACE_PAYLOADS: 'hashes',
    } as NodeJS.ProcessEnv;

    const secretNote = 'SENSITIVE_RATING_NOTE_XYZ';
    let downRes!: Awaited<ReturnType<typeof recordRating>>;
    await context.with(withScope({ projectId: project.id, projectRoot: root }), () =>
      withSpan('request POST /ratings', 'request', {}, async () => {
        downRes = await recordRating(
          project,
          { output: { kind: 'node', id: 'node_idea_01', traceId }, value: 'down', note: secretNote },
          { env: envHashes, fetchFn: orderedFetch, retryDelaysMs: [5] },
        );
      }),
    );
    await tracing.flush();

    // Queue a newer upvote on the same output while the first downvote mirror is blocked on the gate.
    const upRes = await recordRating(
      project,
      { output: { kind: 'node', id: 'node_idea_01', traceId }, value: 'up' },
      { env: envHashes, fetchFn: orderedFetch, retryDelaysMs: [5] },
    );

    // recordRating returned before releasing downGate (mirrors run off the HTTP response path).
    expect(calls).toHaveLength(0);
    releaseDownRetry();
    expect(await downRes.mirrorPromise).toBe('sent');
    expect(await upRes.mirrorPromise).toBe('sent');

    // Per-output queue guaranteed downvote (500 + retry) finished BEFORE upvote was sent.
    expect(calls.map((c) => c.body.value)).toEqual([0, 0, 1]);
    expect(calls[0].body.comment).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(calls[0].body.comment).not.toContain(secretNote);
    expect(calls[2].body.comment).toBe('');

    const ratingSpan = exportedSpans.find((s) => s.attributes[ATTR.ratingNote] === secretNote);
    expect(ratingSpan).toBeDefined();
    const remoteAttrs = toRemoteAttributes(ratingSpan!, 'hashes');
    expect(remoteAttrs[ATTR.ratingNote]).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(JSON.stringify(remoteAttrs)).not.toContain(secretNote);

    // Persistent 500 settles cleanly with 'failed' and leaves local vote intact.
    const always500 = vi.fn(async () => new Response('down', { status: 500 })) as unknown as typeof fetch;
    const failRes = await recordRating(
      project,
      { output: { kind: 'node', id: 'node_idea_01', traceId }, value: 'down', note: 'Still bad' },
      { env: { ...envHashes, STUDIO_TRACE_PAYLOADS: 'full' }, fetchFn: always500, retryDelaysMs: [1, 1] },
    );
    expect(await failRes.mirrorPromise).toBe('failed');
    expect(always500).toHaveBeenCalledTimes(3);
    expect((await readRatings(root))['node:node_idea_01']?.value).toBe('down');
  });

  it('filters listTraces by ?rating=down and returns real cancelled spans when includeCancelled is set', async () => {
    const { root, project } = await makeProject();
    const downTrace = await emitProjectTrace(project.id, root, 'skill.skill-idea-sharpen', 'node_idea_01');
    const upTrace = await emitProjectTrace(project.id, root, 'skill.skill-story-arc', 'node_story_01');

    let cancelTrace = '';
    await context.with(withScope({ projectId: project.id, projectRoot: root, action: 'skill.skill-idea-sharpen' }), () =>
      withSpan('request cancelled', 'request', { [ATTR.nodeId]: 'node_idea_01' }, (s) => {
        cancelTrace = s.spanContext().traceId;
        recordError(cancelledError(), s);
      }),
    );
    await tracing.flush();

    stampTrace(project.nodes.node_idea_01, downTrace, { action: 'skill.skill-idea-sharpen' });
    stampTrace(project.nodes.node_story_01, upTrace, { action: 'skill.skill-story-arc' });

    await recordRating(project, { output: { kind: 'node', id: 'node_idea_01', traceId: downTrace }, value: 'down', note: 'Too generic' });
    await recordRating(project, { output: { kind: 'node', id: 'node_story_01', traceId: upTrace }, value: 'up' });

    const downOnly = await listTraces(root, { rating: 'down' });
    expect(downOnly.map((t) => t.traceId)).toEqual([downTrace]);

    // Real cancelled span (status === 'unset', studio.cancelled === true) appears when includeCancelled is true
    expect((await listTraces(root, { nodeId: 'node_idea_01', status: 'error' })).map((t) => t.traceId)).toEqual([]);
    const errorOrCancelled = await listTraces(root, { nodeId: 'node_idea_01', status: 'error', includeCancelled: true });
    expect(errorOrCancelled).toHaveLength(1);
    expect(errorOrCancelled[0]).toMatchObject({ traceId: cancelTrace, status: 'unset', cancelled: true });

    // Replacing vote with 'up' removes it from ?rating=down
    await recordRating(project, { output: { kind: 'node', id: 'node_idea_01', traceId: downTrace }, value: 'up' });
    expect(await listTraces(root, { rating: 'down' })).toEqual([]);
  });

  it('dataset sync is independent of score delivery: score mirror fails, dataset item still sent', async () => {
    const { root, project } = await makeProject();
    const traceId = await emitProjectTrace(project.id, root, 'skill.skill-idea-sharpen', 'node_idea_01');
    stampTrace(project.nodes.node_idea_01, traceId, { action: 'skill.skill-idea-sharpen' });
    const env = { LANGFUSE_HOST: 'http://langfuse.test:3300', LANGFUSE_PUBLIC_KEY: 'pk_test', LANGFUSE_SECRET_KEY: 'sk_test' } as NodeJS.ProcessEnv;
    const datasetBodies: any[] = [];
    configureEvalSync({
      env,
      retryDelaysMs: [0, 0],
      fetchFn: (async (url: string | URL | Request, init?: RequestInit) => {
        if (String(url).endsWith('/api/public/dataset-items')) datasetBodies.push(JSON.parse(String(init?.body)));
        return new Response('{}', { status: 200 });
      }) as typeof fetch,
    });
    const scoreFail = vi.fn(async () => new Response('down', { status: 500 })) as unknown as typeof fetch;
    const res = await recordRating(
      project,
      { output: { kind: 'node', id: 'node_idea_01', traceId }, value: 'down' },
      { env, fetchFn: scoreFail, retryDelaysMs: [0] },
    );
    expect(await res.mirrorPromise).toBe('failed');
    expect(await res.datasetSyncPromise).toBe('sent');
    expect(datasetBodies).toEqual([expect.objectContaining({ status: 'ACTIVE', sourceTraceId: traceId })]);
  });

  it('rapid down → up → down ends with an ACTIVE dataset item', async () => {
    const { root, project } = await makeProject();
    const traceId = await emitProjectTrace(project.id, root, 'skill.skill-idea-sharpen', 'node_idea_01');
    stampTrace(project.nodes.node_idea_01, traceId, { action: 'skill.skill-idea-sharpen' });
    const env = { LANGFUSE_HOST: 'http://langfuse.test:3300', LANGFUSE_PUBLIC_KEY: 'pk_test', LANGFUSE_SECRET_KEY: 'sk_test' } as NodeJS.ProcessEnv;
    const statuses: string[] = [];
    configureEvalSync({
      env,
      retryDelaysMs: [0, 0],
      fetchFn: (async (url: string | URL | Request, init?: RequestInit) => {
        if (String(url).endsWith('/api/public/dataset-items')) statuses.push(JSON.parse(String(init?.body)).status);
        return new Response('{}', { status: 200 });
      }) as typeof fetch,
    });
    const output = { kind: 'node' as const, id: 'node_idea_01', traceId };
    await recordRating(project, { output, value: 'down' });
    await recordRating(project, { output, value: 'up' });
    await recordRating(project, { output, value: 'down' });
    await flushEvalSync();
    expect(statuses.at(-1)).toBe('ACTIVE');
    const log = JSON.parse(await fs.readFile(evalSyncFile(root), 'utf8'));
    const entry = Object.values(log)[0] as Record<string, any>;
    expect(entry[evalItemId('studio-needs-work', project.id, output)]).toMatchObject({ desired: 'ACTIVE', pending: false });
  });
});
