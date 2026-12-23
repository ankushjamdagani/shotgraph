import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ShotPlan } from '../src/domain/storyboard.js';
import { cancelProjectJob, listProjectJobs } from '../src/services/projectJobs.js';
import { ProjectService, type FilmProject } from '../src/services/projectService.js';
import { clearShotPlanBatches, startShotPlanBatch, waitForShotPlanBatch, type ShotPlanner } from '../src/services/shotPlanBatch.js';

const roots: string[] = [];

afterEach(async () => {
  clearShotPlanBatches();
  await Promise.all(roots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

const shot = (id: string, extra: Partial<ShotPlan> = {}): ShotPlan => ({ id, label: id, action: `Action ${id}`, notes: '', duration: 2, ...extra });

async function film(planned: Record<string, ShotPlan[]> = {}): Promise<FilmProject> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sg-shot-plan-'));
  roots.push(root);
  await fs.mkdir(path.join(root, '.studio'), { recursive: true });
  const metadata = { createdAt: '2026-01-01T00:00:00.000Z', status: 'ready' };
  const scriptScenes = [1, 2, 3].map((n) => ({
    id: `s${n}`, setting: 'INT', locationId: 'loc', timeOfDay: 'NIGHT', slugline: `INT. ROOM ${n} - NIGHT`, objective: `Goal ${n}`,
    elements: [{ id: `b${n}`, kind: 'dialogue', speakerId: 'mara', speaker: 'MARA', line: `Line ${n}`, channel: 'on_screen' }],
  }));
  const project = {
    id: 'proj_plan', name: 'Plan', projectRoot: root, aspectRatio: '16:9', fps: 24, schemaVersion: 11, revision: 0,
    scenes: scriptScenes.map((scene, i) => ({ id: `p${i + 1}`, name: scene.slugline, order: i + 1, targetDurationSec: 10 })),
    timelines: {}, edges: {}, styleMarkdown: '', styleTokens: {}, basePresetId: 'naturalist_doc',
    assets: Object.fromEntries([['loc', 'Room', 'environment'], ['mara', 'Mara', 'character']].map(([id, name, category]) => [id, {
      id, name, category, coreDescription: '', defaultVariantId: `${id}_v`, createdAt: metadata.createdAt, updatedAt: metadata.createdAt,
      variants: [{ id: `${id}_v`, label: 'Base', promptDelta: '', createdAt: metadata.createdAt, updatedAt: metadata.createdAt }],
    }])),
    nodes: {
      script: { id: 'script', stage: 'script', type: 'script', parentId: null, title: 'Script', prompt: '', modelEngine: 'antigravity-cli', versionLabel: 'v1', metadata, artifacts: { scenes: scriptScenes } },
      ...Object.fromEntries([1, 2, 3].map((n) => [`n${n}`, {
        id: `n${n}`, stage: 'scene', type: 'scene', parentId: 'script', sceneId: `p${n}`, title: `Scene ${n}`, prompt: '', modelEngine: 'antigravity-cli',
        versionLabel: 'v1', plannedDurationSec: 10, metadata, artifacts: { scriptSceneId: `s${n}`, sceneNotes: n === 1 ? 'Stay close.' : undefined },
        ...(planned[`n${n}`] ? { shotList: planned[`n${n}`] } : {}),
      }])),
    },
  } as unknown as FilmProject;
  await fs.writeFile(path.join(root, '.studio', 'project.json'), JSON.stringify(project));
  // As the app leaves it: every save settles the scenes' names.
  return ProjectService.mutateProject(root, () => undefined);
}

const read = (project: FilmProject) => ProjectService.loadProject(project.projectRoot);
const everyScene = ['n1', 'n2', 'n3'];

describe('shot plan batch', () => {
  it('drafts shots for the scenes that have none, from what each scene says', async () => {
    const project = await film({ n2: [shot('mine')] });
    const inputs: Parameters<ShotPlanner>[0]['input'][] = [];
    const job = startShotPlanBatch({ project, projectRoot: project.projectRoot, nodeIds: everyScene, plan: async ({ input }) => {
      inputs.push(input);
      return { panels: [shot('pnl-1', { coverageGroupId: 'pnl-1', coverage: 'master', coverageDefault: true }), shot('pnl-2', { coverageGroupId: 'pnl-1', coverage: 'reaction' })] };
    } });
    expect((await waitForShotPlanBatch(job.id))?.status).toBe('complete');
    expect(inputs.map((input) => input.scene.objective)).toEqual(['Goal 1', 'Goal 3']);
    expect(inputs[0].scene).toMatchObject({ objective: 'Goal 1', notes: 'Stay close.', targetDurationSec: 10, scriptDialogue: expect.stringContaining('Line 1') });
    const { nodes } = await read(project);
    expect(nodes.n2.shotList?.map((plan) => plan.id)).toEqual(['mine']);
    const ids = [...nodes.n1.shotList!, ...nodes.n3.shotList!].map((plan) => plan.id);
    expect(new Set(ids).size).toBe(4);
    // Coverage still points at shots of the same scene.
    expect(new Set(nodes.n1.shotList!.map((plan) => plan.coverageGroupId))).toEqual(new Set([ids[0]]));
  });

  it('tells the planner who is in the scene, and keeps only people and props it names', async () => {
    const project = await film();
    let assets: unknown;
    const job = startShotPlanBatch({ project, projectRoot: project.projectRoot, nodeIds: ['n1'], plan: async ({ input }) => {
      assets = input.assets;
      return { panels: [shot('a', { subjectAssetIds: ['mara', 'loc', 'gone'] }), shot('b', { subjectAssetIds: [] }), shot('c')] };
    } });
    expect((await waitForShotPlanBatch(job.id))?.status).toBe('complete');
    expect(assets).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'mara' })]));
    expect((await read(project)).nodes.n1.shotList!.map((plan) => plan.subjectAssetIds)).toEqual([['mara'], [], undefined]);
  });

  it('keeps going when a scene fails, and says why on that scene', async () => {
    const project = await film();
    const job = startShotPlanBatch({ project, projectRoot: project.projectRoot, nodeIds: everyScene, plan: async ({ scene }) => {
      if (scene.id === 'n2') throw new Error('No answer.');
      return { panels: [shot('pnl-1')] };
    } });
    expect((await waitForShotPlanBatch(job.id))?.status).toBe('complete');
    const [listed] = await listProjectJobs(await read(project));
    expect(listed).toMatchObject({ registry: 'shot-plan', status: 'complete', title: 'Shot plans (3 scenes)' });
    expect(listed.items).toEqual([
      { nodeId: 'n1', status: 'done' },
      { nodeId: 'n2', status: 'failed', error: 'No answer.' },
      { nodeId: 'n3', status: 'done' },
    ]);
  });

  it('never replaces shots added while it was drafting', async () => {
    const project = await film();
    const job = startShotPlanBatch({ project, projectRoot: project.projectRoot, nodeIds: ['n1'], plan: async () => {
      await ProjectService.mutateProject(project.projectRoot, (fresh) => { fresh.nodes.n1.shotList = [shot('typed')]; });
      return { panels: [shot('pnl-1')] };
    } });
    expect((await waitForShotPlanBatch(job.id))?.scenes[0]).toMatchObject({ status: 'skipped', reason: 'already.planned' });
    expect((await read(project)).nodes.n1.shotList?.map((plan) => plan.id)).toEqual(['typed']);
  });

  it('stops from Activity and saves nothing after that', async () => {
    const project = await film();
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    const job = startShotPlanBatch({ project, projectRoot: project.projectRoot, nodeIds: everyScene, plan: async () => {
      await held;
      return { panels: [shot('pnl-1')] };
    } });
    expect(() => startShotPlanBatch({ project, projectRoot: project.projectRoot, nodeIds: ['n1'], plan: async () => ({ panels: [] }) })).toThrow('being planned');
    expect((await cancelProjectJob(project, job.id))?.status).toBe('cancelled');
    release();
    await waitForShotPlanBatch(job.id);
    expect((await listProjectJobs(await read(project)))[0]).toMatchObject({ status: 'cancelled', canCancel: false });
    expect(everyScene.some((id) => project.nodes[id].shotList?.length)).toBe(false);
    expect((await read(project)).nodes.n1.shotList ?? []).toEqual([]);
  });

  it('does not save shots planned from a scene that changed meanwhile', async () => {
    const project = await film();
    const job = startShotPlanBatch({ project, projectRoot: project.projectRoot, nodeIds: ['n1'], plan: async () => {
      await ProjectService.mutateProject(project.projectRoot, (fresh) => { fresh.nodes.n1.artifacts.sceneNotes = 'Keep far away.'; });
      return { panels: [shot('pnl-1')] };
    } });
    await waitForShotPlanBatch(job.id);
    expect((await read(project)).nodes.n1.shotList ?? []).toEqual([]);
    expect((await listProjectJobs(await read(project)))[0].status).toBe('failed');
  });
});
