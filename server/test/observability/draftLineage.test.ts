import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { context } from '@opentelemetry/api';
import { initTracing } from '../../src/observability/otel.js';
import { log } from '../../src/observability/logger.js';
import { currentTraceId, withScope, withSpan } from '../../src/observability/trace.js';
import { applyNodeSaveAttribution, resolveAppliedDraftEntries } from '../../src/observability/lineage.js';
import { findTraceFile } from '../../src/observability/traceStore.js';
import {
  captureLineageSafely,
  readLineageSnapshot,
  type LineageRef,
} from '../../src/observability/lineageSnapshot.js';
import {
  draftLineageFile,
  draftLineageFor,
  generateDraftWithLineage,
  recordDraftLineage,
} from '../../src/observability/draftLineage.js';
import { GenerationCache } from '../../src/services/generationCache.js';
import { ProjectService, type FilmProject } from '../../src/services/projectService.js';
import { attachSkillResult } from '../../src/services/skillAttachment.js';

let tracing: ReturnType<typeof initTracing>;
const tempDirs: string[] = [];

beforeAll(() => {
  tracing = initTracing({ env: { STUDIO_TRACE_LOCAL: 'on' } as NodeJS.ProcessEnv });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});
afterAll(async () => {
  await tracing.shutdown();
});

async function tmp(prefix: string) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function makeProject() {
  const root = await tmp('draft-lineage-');
  const project = await ProjectService.initProject(root, 'Draft Lineage', { initGit: false, basePresetId: 'naturalist_doc' });
  return { root, project, cache: new GenerationCache(path.join(root, '.studio', 'cache')) };
}

/** Run `fn` as its own request trace bound to the project, like a route handler. */
async function inTrace<T>(root: string, project: FilmProject, action: string, fn: (traceId: string) => Promise<T>): Promise<T> {
  return context.with(withScope({ projectId: project.id, projectRoot: root, action }), () =>
    withSpan(`request ${action}`, 'request', {}, async () => fn(currentTraceId()!)),
  );
}

const ref = (n: number): LineageRef => ({ snapshot: n.toString(16).padStart(64, '0'), capturedAt: `2026-12-0${n}T00:00:00.000Z` });
const T = (n: number) => n.toString(16).padStart(32, '0');

describe('draft lineage map', () => {
  it('appends refs, lets the last entry for a trace win and skips malformed lines', async () => {
    const root = await tmp('draft-map-');
    await recordDraftLineage(root, T(1), ref(1));
    await recordDraftLineage(root, T(2), ref(2));
    // A torn write without a trailing newline must not swallow the next append.
    await fs.appendFile(draftLineageFile(root), '{"traceId":"' + T(9));
    await recordDraftLineage(root, T(1), ref(3));
    await fs.appendFile(draftLineageFile(root), 'not json\n{"traceId":"' + T(4) + '","lineage":{"snapshot":"zz","capturedAt":"x"}}\n');

    expect(await draftLineageFor(root, T(1))).toEqual(ref(3));
    expect(await draftLineageFor(root, T(2))).toEqual(ref(2));
    expect(await draftLineageFor(root, T(4))).toBeUndefined();
    expect(await draftLineageFor(root, T(9))).toBeUndefined();
    expect(await draftLineageFor(root, T(5))).toBeUndefined();
  });

  it('never throws: bad input and unwritable or unreadable stores warn and return undefined', async () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined);
    const root = await tmp('draft-map-bad-');
    await expect(recordDraftLineage(root, 'not-a-trace', ref(1))).resolves.toBeUndefined();
    await expect(recordDraftLineage(root, T(1), { snapshot: 'nope', capturedAt: 'x' } as LineageRef)).resolves.toBeUndefined();
    expect(await draftLineageFor(root, 'not-a-trace')).toBeUndefined();
    // `.studio/runs` is a file: appends and reads fail.
    await fs.mkdir(path.join(root, '.studio'), { recursive: true });
    await fs.writeFile(path.join(root, '.studio', 'runs'), 'x');
    await expect(recordDraftLineage(root, T(1), ref(1))).resolves.toBeUndefined();
    expect(await draftLineageFor(root, T(1))).toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });

  it('refuses a draft map that resolves outside the project', async () => {
    vi.spyOn(log, 'warn').mockImplementation(() => undefined);
    const root = await tmp('draft-map-escape-');
    const outside = await tmp('draft-map-outside-');
    await recordDraftLineage(outside, T(1), ref(1));
    await fs.mkdir(path.join(root, '.studio'), { recursive: true });
    await fs.symlink(path.join(outside, '.studio', 'runs'), path.join(root, '.studio', 'runs'));
    expect(await draftLineageFor(root, T(1))).toBeUndefined();
  });
});

describe('captureLineageSafely', () => {
  it('stores the snapshot and returns a ref; failures warn and return undefined', async () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined);
    const { root, project } = await makeProject();
    const captured = await captureLineageSafely(root, project, 'node_story_01');
    expect(captured?.snapshot).toMatch(/^[0-9a-f]{64}$/);
    expect(Date.parse(captured!.capturedAt)).not.toBeNaN();
    expect((await readLineageSnapshot(root, captured!.snapshot))?.targetNodeId).toBe('node_story_01');

    expect(await captureLineageSafely(root, project, 'missing-node')).toBeUndefined();
    // Saving fails: the lineage dir is a file.
    const broken = await tmp('capture-broken-');
    await fs.mkdir(path.join(broken, '.studio'), { recursive: true });
    await fs.writeFile(path.join(broken, '.studio', 'lineage'), 'x');
    await expect(captureLineageSafely(broken, project, 'node_story_01')).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });
});

describe('generation cache producer trace', () => {
  it('reports the producing trace for fresh, disk-hit and shared results', async () => {
    const { root, project, cache } = await makeProject();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let producer = '';
    const fresh = inTrace(root, project, 'a', async (traceId) => {
      producer = traceId;
      return cache.run(project.id, 'skill-v1', ['in'], async () => { await gate; return 'text'; });
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const shared = inTrace(root, project, 'b', () => cache.run(project.id, 'skill-v1', ['in'], async () => 'unexpected'));
    release();
    expect((await fresh).producerTraceId).toBe(producer);
    expect(await shared).toMatchObject({ shared: true, producerTraceId: producer });
    const disk = await inTrace(root, project, 'c', () => new GenerationCache(path.join(root, '.studio', 'cache')).run(project.id, 'skill-v1', ['in'], async () => 'unexpected'));
    expect(disk).toMatchObject({ cached: true, producerTraceId: producer });
    const unscoped = await inTrace(root, project, 'd', async (traceId) => ({ traceId, result: await cache.run(undefined, 'skill-v1', ['in'], async () => 'x') }));
    expect(unscoped.result.producerTraceId).toBe(unscoped.traceId);
  });
});

describe.each([
  { route: 'skill', task: 'skill-v1', nodeId: 'node_story_01' },
  { route: 'previs', task: 'previs-layout-raw-v1', nodeId: 'node_shot_01' },
])('$route drafts through the generation cache', ({ task, nodeId }) => {
  it('cold: records its own ref under its trace before returning', async () => {
    const { root, project, cache } = await makeProject();
    const out = await inTrace(root, project, task, async (traceId) => {
      const result = await generateDraftWithLineage(cache, { scope: project.id, task, inputs: ['cold'], projectRoot: root, project, nodeId, generate: async () => 'v' });
      return { traceId, result, stored: await draftLineageFor(root, traceId) };
    });
    expect(out.result.cached).toBe(false);
    expect(out.result.lineage).toBeDefined();
    expect(out.stored).toEqual(out.result.lineage);
    expect((await readLineageSnapshot(root, out.result.lineage!.snapshot))?.targetNodeId).toBe(nodeId);
  });

  it('disk hit: copies the producer ref under the current trace', async () => {
    const { root, project, cache } = await makeProject();
    const first = await inTrace(root, project, task, async (traceId) => ({
      traceId,
      result: await generateDraftWithLineage(cache, { scope: project.id, task, inputs: ['disk'], projectRoot: root, project, nodeId, generate: async () => 'v' }),
    }));
    // A later revision of the graph: the hit must still carry the producer's context, not this one.
    project.nodes[nodeId]!.prompt = 'edited after the producer ran';
    const restarted = new GenerationCache(path.join(root, '.studio', 'cache'));
    const second = await inTrace(root, project, task, async (traceId) => ({
      traceId,
      result: await generateDraftWithLineage(restarted, { scope: project.id, task, inputs: ['disk'], projectRoot: root, project, nodeId, generate: async () => 'unexpected' }),
    }));
    expect(second.result.cached).toBe(true);
    expect(second.traceId).not.toBe(first.traceId);
    expect(second.result.lineage).toEqual(first.result.lineage);
    expect(await draftLineageFor(root, second.traceId)).toEqual(first.result.lineage);
  });

  it('shared in-flight: the waiter finds the producer mapping when it resumes and copies it', async () => {
    const { root, project, cache } = await makeProject();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let producerTrace = '';
    const producer = inTrace(root, project, task, async (traceId) => {
      producerTrace = traceId;
      return generateDraftWithLineage(cache, { scope: project.id, task, inputs: ['shared'], projectRoot: root, project, nodeId, generate: async () => { await gate; return 'v'; } });
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    // Both waiters join while the producer's generate() is blocked on the gate.
    let atResume: LineageRef | undefined;
    const rawWaiter = inTrace(root, project, task, async () => {
      const raw = await cache.run(project.id, task, ['shared'], async () => 'unexpected');
      atResume = await draftLineageFor(root, raw.producerTraceId!);
      return raw;
    });
    const waiter = inTrace(root, project, task, async (traceId) => ({
      traceId,
      result: await generateDraftWithLineage(cache, { scope: project.id, task, inputs: ['shared'], projectRoot: root, project, nodeId, generate: async () => 'unexpected' }),
    }));
    release();
    const produced = await producer;
    const raw = await rawWaiter;
    const waited = await waiter;
    expect(raw).toMatchObject({ shared: true, producerTraceId: producerTrace });
    expect(atResume).toEqual(produced.lineage);
    expect(waited.result.shared).toBe(true);
    expect(waited.result.lineage).toEqual(produced.lineage);
    expect(await draftLineageFor(root, waited.traceId)).toEqual(produced.lineage);
  });

  it('a producer without a ref gives none to later readers', async () => {
    const { root, project, cache } = await makeProject();
    await inTrace(root, project, task, () =>
      generateDraftWithLineage(cache, { scope: project.id, task, inputs: ['noref'], projectRoot: root, project, nodeId: 'missing-node', generate: async () => 'v' }));
    const hit = await inTrace(root, project, task, async (traceId) => ({
      traceId,
      result: await generateDraftWithLineage(cache, { scope: project.id, task, inputs: ['noref'], projectRoot: root, project, nodeId, generate: async () => 'unexpected' }),
    }));
    expect(hit.result.cached).toBe(true);
    expect(hit.result.lineage).toBeUndefined();
    expect(await draftLineageFor(root, hit.traceId)).toBeUndefined();
  });
});

describe('cached results reused for a different node record no lineage', () => {
  // `skill-v1` keys leave out the target node, so one result can serve two nodes.
  const run = (cache: GenerationCache, root: string, project: FilmProject, nodeId: string, generate: () => Promise<string>) =>
    inTrace(root, project, 'skill', async (traceId) => ({
      traceId,
      result: await generateDraftWithLineage(cache, { scope: project.id, task: 'skill-v1', inputs: ['same input'], projectRoot: root, project, nodeId, generate }),
    }));

  it('node B hitting node A\'s disk entry gets no ref', async () => {
    const { root, project, cache } = await makeProject();
    const a = await run(cache, root, project, 'node_story_01', async () => 'v');
    expect(a.result.lineage).toBeDefined();
    const b = await run(new GenerationCache(path.join(root, '.studio', 'cache')), root, project, 'node_idea_01', async () => 'unexpected');
    expect(b.result.cached).toBe(true);
    expect(b.result.lineage).toBeUndefined();
    expect(await draftLineageFor(root, b.traceId)).toBeUndefined();
  });

  it('node B waiting on node A\'s in-flight job gets no ref', async () => {
    const { root, project, cache } = await makeProject();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const a = run(cache, root, project, 'node_story_01', async () => { await gate; return 'v'; });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const b = run(cache, root, project, 'node_idea_01', async () => 'unexpected');
    release();
    expect((await a).result.lineage).toBeDefined();
    const waited = await b;
    expect(waited.result.shared).toBe(true);
    expect(waited.result.lineage).toBeUndefined();
    expect(await draftLineageFor(root, waited.traceId)).toBeUndefined();
  });

  it('an unreadable producer snapshot gives no ref', async () => {
    const { root, project, cache } = await makeProject();
    const a = await run(cache, root, project, 'node_story_01', async () => 'v');
    await fs.rm(path.join(root, '.studio', 'lineage', `${a.result.lineage!.snapshot}.json`));
    const b = await run(new GenerationCache(path.join(root, '.studio', 'cache')), root, project, 'node_story_01', async () => 'unexpected');
    expect(b.result.cached).toBe(true);
    expect(b.result.lineage).toBeUndefined();
  });
});

describe('save routes stamp the generation-time ref', () => {
  async function skillDraft(root: string, project: FilmProject, cache: GenerationCache, input: string) {
    return inTrace(root, project, 'skill.skill-story-arc', async (traceId) => {
      const result = await withSpan('skill skill-story-arc', 'stage', { 'studio.skill.id': 'skill-story-arc' }, () =>
        generateDraftWithLineage(cache, { scope: project.id, task: 'skill-v1', inputs: [input], projectRoot: root, project, nodeId: 'node_story_01', generate: async () => ({ synopsis: input }) }));
      return { draftId: traceId, lineage: result.lineage! };
    });
  }

  it('skill draft, upstream edit, then save carries the ref from generation time', async () => {
    const { root, project, cache } = await makeProject();
    const originalIdea = project.nodes.node_idea_01!.prompt;
    const draft = await skillDraft(root, project, cache, 'first');

    const latest = await ProjectService.loadProject(root, { trackOpened: false });
    latest.nodes.node_idea_01!.prompt = 'A different idea entirely';
    await ProjectService.saveProject(latest);
    await tracing.flush();

    const resolved = await resolveAppliedDraftEntries(root, [draft.draftId]);
    expect(resolved[0]).toMatchObject({ traceId: draft.draftId, action: 'skill.skill-story-arc', skillId: 'skill-story-arc', lineage: draft.lineage });
    const node = latest.nodes.node_story_01!;
    applyNodeSaveAttribution(node, { appliedDrafts: resolved, changesContent: true });
    expect(node.artifacts.metadata?.traceHistory[0]).toMatchObject({ traceId: draft.draftId, kind: 'generated', lineage: draft.lineage });
    const snapshot = await readLineageSnapshot(root, draft.lineage.snapshot);
    expect(snapshot?.chain.find((entry) => entry.nodeId === 'node_idea_01')?.inputs.prompt).toBe(originalIdea);
    expect(originalIdea).not.toBe('A different idea entirely');
  });

  it('an immediate save, before the draft trace file is written, still finds the ref', async () => {
    const { root, project, cache } = await makeProject();
    // Save while the draft request span is still open: no span of that trace has been exported yet.
    await inTrace(root, project, 'skill.skill-story-arc', async (draftId) => {
      const { lineage } = await generateDraftWithLineage(cache, { scope: project.id, task: 'skill-v1', inputs: ['now'], projectRoot: root, project, nodeId: 'node_story_01', generate: async () => 'v' });
      expect(lineage).toBeDefined();
      expect(await findTraceFile(root, draftId, { includeShared: false })).toBeUndefined();
      const resolved = await resolveAppliedDraftEntries(root, [draftId]);
      expect(resolved).toEqual([{ traceId: draftId, action: 'draft.apply', lineage }]);
    });
  });

  it('two drafts from different revisions in one save keep distinct refs', async () => {
    const { root, project, cache } = await makeProject();
    const first = await skillDraft(root, project, cache, 'one');
    project.nodes.node_idea_01!.prompt = 'Revised idea';
    await ProjectService.saveProject(project);
    const second = await skillDraft(root, await ProjectService.loadProject(root, { trackOpened: false }), cache, 'two');
    expect(second.lineage.snapshot).not.toBe(first.lineage.snapshot);

    const resolved = await resolveAppliedDraftEntries(root, [second.draftId, first.draftId]);
    const node = project.nodes.node_story_01!;
    applyNodeSaveAttribution(node, { appliedDrafts: resolved, changesContent: true });
    const history = node.artifacts.metadata?.traceHistory;
    expect(history.find((entry: any) => entry.traceId === first.draftId).lineage).toEqual(first.lineage);
    expect(history.find((entry: any) => entry.traceId === second.draftId).lineage).toEqual(second.lineage);
  });

  it('manual edits get no ref', async () => {
    const { project } = await makeProject();
    const node = project.nodes.node_story_01!;
    applyNodeSaveAttribution(node, { changesContent: true, requestTraceId: T(7) });
    expect(node.artifacts.metadata?.traceHistory[0]).toMatchObject({ kind: 'manual-edit' });
    expect(node.artifacts.metadata?.traceHistory[0].lineage).toBeUndefined();
  });

  it('previs draft then blocking save carries the ref', async () => {
    const { root, project, cache } = await makeProject();
    const draft = await inTrace(root, project, 'previs-layout', async (traceId) => ({
      draftId: traceId,
      result: await generateDraftWithLineage(cache, { scope: project.id, task: 'previs-layout-raw-v1', inputs: ['layout'], projectRoot: root, project, nodeId: 'node_shot_01', generate: async () => ({ objects: [] }) }),
    }));
    const resolved = await resolveAppliedDraftEntries(root, [draft.draftId], 'previs-layout');
    const node = project.nodes.node_shot_01!;
    applyNodeSaveAttribution(node, { appliedDrafts: resolved, changesContent: true });
    expect(node.artifacts.metadata?.traceHistory[0]).toMatchObject({ traceId: draft.draftId, lineage: draft.result.lineage });
    expect(draft.result.lineage).toBeDefined();
  });

  it('auto-attach stamps the ref on traceHistory[0]', async () => {
    const { root, project } = await makeProject();
    const lineage = await captureLineageSafely(root, project, 'node_story_01');
    await inTrace(root, project, 'skill.skill-story-arc', async () => {
      const result = await attachSkillResult(project, 'node_story_01', { synopsis: 'Attached' }, { skillId: 'skill-story-arc', lineage });
      expect(result.status).toBe('attached');
    });
    const saved = await ProjectService.loadProject(root, { trackOpened: false });
    expect(saved.nodes.node_story_01!.artifacts.metadata?.traceHistory[0].lineage).toEqual(lineage);
  });
});
