import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cancelProjectJob, listProjectJobs } from '../src/services/projectJobs.js';
import { ProjectService, type FilmProject } from '../src/services/projectService.js';
import type { ShotVideoProvider } from '../src/services/shotVideoProviders.js';
import { clearTakeBatches, shotsForTakes, startTakeBatch, waitForTakeBatch } from '../src/services/takeBatch.js';

vi.mock('../src/services/frameFreshness.js', async (original) => ({
  ...(await original<typeof import('../src/services/frameFreshness.js')>()),
  // Whether an approval still holds has its own tests; here a shot has one or it does not.
  shotApprovalState: (_: unknown, shot: { keyframes?: { approval?: unknown } }) => ({ status: shot.keyframes?.approval ? 'approved' : 'none', reasons: [] }),
}));

const roots: string[] = [];
afterEach(async () => {
  clearTakeBatches();
  await Promise.all(roots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

const metadata = { createdAt: '2026-01-01T00:00:00.000Z', status: 'ready' };
const node = (id: string, stage: string, parentId: string | null, extra: object = {}) => ({
  id, stage, type: stage, parentId, title: id, prompt: '', modelEngine: 'external', versionLabel: 'v1', metadata, artifacts: {}, ...extra,
});

/** Shots a, b and c have approved frames, d has none, and c already has a take. */
async function film(): Promise<FilmProject> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sg-takes-'));
  roots.push(root);
  await fs.mkdir(path.join(root, '.studio'), { recursive: true });
  const ids = ['a', 'b', 'c', 'd'];
  const frame = (id: string) => ({ id: `f-${id}`, kind: 'keyframe', which: 'start', mediaUrl: `assets/${id}.png`, createdAt: metadata.createdAt, source: 'imported' });
  const project = {
    id: 'proj_takes', name: 'Takes', projectRoot: root, aspectRatio: '16:9', fps: 24, schemaVersion: 11, revision: 0,
    scenes: [{ id: 'p1', name: 'One', order: 1, targetDurationSec: 10 }],
    timelines: {}, edges: {}, styleMarkdown: '', styleTokens: {}, basePresetId: 'naturalist_doc', assets: {},
    nodes: {
      scene: node('scene', 'scene', null, { sceneId: 'p1', shotList: ids.map((id) => ({ id, action: id, notes: '', duration: 2 })) }),
      previs: node('previs', 'previs', 'scene', { sceneId: 'p1' }),
      ...Object.fromEntries(ids.map((id) => [`shot-${id}`, node(`shot-${id}`, 'shot', 'previs', {
        sceneId: 'p1', artifacts: { metadata: { planId: id } },
        keyframes: { takes: [frame(id)], selection: {}, ...(id === 'd' ? {} : { approval: { startFrameId: `f-${id}`, approvedAt: metadata.createdAt } }) },
      })])),
      made: node('made', 'footage', 'shot-c', { sceneId: 'p1', artifacts: { mediaUrl: 'assets/c.mp4' } }),
    },
  } as unknown as FilmProject;
  await fs.writeFile(path.join(root, '.studio', 'project.json'), JSON.stringify(project));
  return ProjectService.loadProject(root);
}

/** Finishes each job on its second look, except those of the shots in `failing`. */
function provider(failing: string[] = [], finishes = true) {
  const started: object[] = [];
  const looks = new Map<string, number>();
  const cancelled: string[] = [];
  const value = {
    id: 'comfyui', label: 'ComfyUI',
    review: async () => ({ reviewId: 'r' }),
    start: async (_: unknown, request: { nodeId: string }) => {
      started.push(request);
      return { id: `job-${request.nodeId}`, nodeId: request.nodeId, status: 'waiting' };
    },
    get: async (_: unknown, id: string) => {
      looks.set(id, (looks.get(id) ?? 0) + 1);
      if (!finishes || looks.get(id)! < 2) return { id, status: 'waiting' };
      return failing.some((shot) => id === `job-${shot}`) ? { id, status: 'failed', error: 'Out of memory.' } : { id, status: 'complete' };
    },
    cancel: async (_: unknown, id: string) => void cancelled.push(id),
  } as unknown as ShotVideoProvider;
  return { value, cancelled, started };
}

describe('take batch', () => {
  it('makes takes for the approved shots that have none, and keeps going when one fails', async () => {
    const project = await film();
    expect(shotsForTakes(project, 'scene').map((shot) => shot.planId)).toEqual(['a', 'b']);
    const saved: string[] = [];
    let clashes = 1;
    const job = startTakeBatch({
      project, projectRoot: project.projectRoot, sceneId: 'scene', provider: provider(['shot-a']).value, modelId: 'wf', pollMs: 1,
      save: async (id) => {
        // Someone else saved the project first.
        if (clashes-- > 0) throw Object.assign(new Error('This project changed in another session.'), { statusCode: 409 });
        saved.push(id);
      },
    });
    expect((await waitForTakeBatch(job.id))?.status).toBe('complete');
    expect(saved).toEqual(['job-shot-b']);
    const [listed] = await listProjectJobs(project);
    expect(listed).toMatchObject({ registry: 'take-batch', nodeId: 'scene', items: [
      { planId: 'a', status: 'failed', error: 'Out of memory.' }, { planId: 'b', status: 'done' },
    ] });
  });

  it('never makes a second take, even for a named shot, and refuses when no frame is approved', async () => {
    const project = await film();
    expect(shotsForTakes(project, 'scene', ['b', 'c', 'd']).map((shot) => shot.planId)).toEqual(['b']);
    expect(() => startTakeBatch({ project, projectRoot: project.projectRoot, sceneId: 'scene', provider: provider().value, modelId: 'wf', planIds: ['d'], save: async () => undefined }))
      .toThrow('Approve its frame first');
  });

  it('makes another take of a shot that has one only when asked, with its note', async () => {
    const project = await film();
    const { value, started } = provider();
    const saved: string[] = [];
    const job = startTakeBatch({
      project, projectRoot: project.projectRoot, sceneId: 'scene', provider: value, modelId: 'wf', pollMs: 1,
      planIds: ['c'], another: { note: 'Slower turn.' }, save: async (id) => void saved.push(id),
    });
    expect((await waitForTakeBatch(job.id))?.shots).toMatchObject([{ planId: 'c', status: 'done' }]);
    expect(started).toMatchObject([{ nodeId: 'shot-c', fresh: true, note: 'Slower turn.' }]);
    expect(saved).toEqual(['job-shot-c']);
    // Another take still needs an approved frame.
    expect(shotsForTakes(project, 'scene', ['d'], true)).toEqual([]);
  });

  it('leaves a shot alone that left the cut while it waited', async () => {
    const project = await film();
    const saved: string[] = [];
    const job = startTakeBatch({
      project, projectRoot: project.projectRoot, sceneId: 'scene', provider: provider().value, modelId: 'wf', pollMs: 1,
      save: async (id) => {
        saved.push(id);
        await ProjectService.mutateProject(project.projectRoot, (fresh) => {
          const [a, b] = fresh.nodes.scene.shotList!;
          Object.assign(a, { coverageGroupId: 'a', coverageDefault: true });
          b.coverageGroupId = 'a';
        });
      },
    });
    await waitForTakeBatch(job.id);
    expect(saved).toEqual(['job-shot-a']);
    expect(job.shots[1]).toMatchObject({ planId: 'b', status: 'skipped' });
  });

  it('finishes for the Previs it started with when another one is chosen meanwhile', async () => {
    const project = await film();
    const saved: string[] = [];
    const job = startTakeBatch({
      project, projectRoot: project.projectRoot, sceneId: 'scene', provider: provider().value, modelId: 'wf', pollMs: 1,
      save: async (id) => {
        saved.push(id);
        await ProjectService.mutateProject(project.projectRoot, (fresh) => {
          fresh.nodes.other ??= { ...structuredClone(fresh.nodes.previs), id: 'other', versionOfId: 'previs', variantFamilyId: 'previs' };
          fresh.variantChoices = { project: { previs: 'other' } };
        });
      },
    });
    await waitForTakeBatch(job.id);
    expect(saved).toEqual(['job-shot-a', 'job-shot-b']);
    expect(shotsForTakes(await ProjectService.loadProject(project.projectRoot), 'scene')).toEqual([]);
  });

  it('starts nothing when it is stopped while a take is being checked', async () => {
    const project = await film();
    const { value } = provider();
    let release = () => {};
    const review = vi.fn(() => new Promise<{ reviewId: string }>((resolve) => { release = () => resolve({ reviewId: 'r' }); }));
    const start = vi.fn();
    const job = startTakeBatch({
      project, projectRoot: project.projectRoot, sceneId: 'scene', provider: { ...value, review, start } as unknown as ShotVideoProvider,
      modelId: 'wf', pollMs: 1, save: async () => undefined,
    });
    await vi.waitFor(() => expect(review).toHaveBeenCalled());
    const done = waitForTakeBatch(job.id);
    await cancelProjectJob(project, job.id);
    release();
    await done;
    expect(start).not.toHaveBeenCalled();
  });

  it('stops: the running shot is cancelled and the rest are not started', async () => {
    const project = await film();
    const { value, cancelled } = provider([], false);
    const save = vi.fn();
    const job = startTakeBatch({ project, projectRoot: project.projectRoot, sceneId: 'scene', provider: value, modelId: 'wf', pollMs: 5, save });
    // The same shots are not queued twice.
    expect(shotsForTakes(project, 'scene')).toEqual([]);
    await vi.waitFor(() => expect(job.shots[0].status).toBe('running'));
    await new Promise((resolve) => setTimeout(resolve, 30));
    await cancelProjectJob(project, job.id);
    await waitForTakeBatch(job.id);
    expect(job.status).toBe('cancelled');
    expect(job.shots.map((shot) => shot.status)).toEqual(['skipped', 'skipped']);
    expect(cancelled).toEqual(['job-shot-a']);
    expect(save).not.toHaveBeenCalled();
  });
});
