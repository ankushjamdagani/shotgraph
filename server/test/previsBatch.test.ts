import { cameraOf, oneCamera } from './helpers/cameras.js';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildProjectAsset } from '../src/domain/assets.js';
import {
  cancelPrevisBatchJob,
  clearPrevisBatchJobs,
  isShotBeingSetUp,
  setsToMake,
  startPrevisBatchJob,
  waitForPrevisBatchJob,
} from '../src/services/previsBatch.js';
import { ensurePrevisShot, ensureScenePrevis } from '../src/services/scenePrevisNode.js';
import { placeFiles } from '../src/domain/builtPlace.js';
import type { PrevisLayout } from '../src/services/previsLayout.js';
import { ProjectService, type FilmProject } from '../src/services/projectService.js';
import { listProjectJobs } from '../src/services/projectJobs.js';
import { clearPlaceJobs, listPlaceJobs, waitForPlaceJob } from '../src/services/builtPlaces.js';
import { makeSet } from '../src/services/setForShots.js';
import type { PlanBuiltPlaceOptions } from '../src/services/placePlan/plan.js';
import { makePlacePlan } from './helpers/placeProject.js';

/** These films have no script, and what a set is planned from is tested with the planner. */
vi.mock('../src/services/placePlan/input.js', async (original) => ({ ...await original<object>(), extractPlaceInput: () => ({ places: [], scenes: [] }) }));

const tempRoots: string[] = [];

afterEach(async () => {
  clearPrevisBatchJobs();
  clearPlaceJobs();
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })));
});

/** What a planned camera has beside its layout. */
const NOTHING = { missing: [], unplaced: [], problems: [] };

function sampleLayout(name: string): PrevisLayout {
  return {
    objects: [
      {
        name,
        shape: 'box',
        kind: 'actor',
        color: '#3366ff',
        position: [0, 0.9, 0],
        size: [0.5, 1.8, 0.4],
      },
    ],
    camera: {
      subjects: [name],
      angle: 'eye',
      side: 'front',
    },
  };
}

async function createSceneProject(panelCount = 2): Promise<FilmProject> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sg-previs-batch-'));
  tempRoots.push(root);
  await fs.mkdir(path.join(root, '.studio'), { recursive: true });
  const now = '2026-01-01T00:00:00.000Z';
  const panels = Array.from({ length: panelCount }, (_, idx) => ({
    id: `pnl-${idx + 1}`,
    label: `Panel 0${idx + 1}`,
    action: `Action beat ${idx + 1}`,
    notes: '',
    duration: 4,
    locationId: 'yard',
  }));
  const project: FilmProject = {
    id: 'proj_batch',
    name: 'Batch Project',
    projectRoot: root,
    aspectRatio: '16:9',
    fps: 24,
    schemaVersion: 11,
    revision: 0,
    scenes: [{ id: 'scene_1', name: 'Scene 1', order: 1, targetDurationSec: 15 }],
    timelines: {},
    edges: {},
    styleMarkdown: '',
    styleTokens: {},
    basePresetId: 'naturalist_doc',
    assets: { yard: { ...buildProjectAsset({ id: 'yard', name: 'Yard', category: 'environment' }), builtPlaceId: 'place-1' } },
    builtPlaces: {
      'place-1': {
        id: 'place-1', name: 'Yard', versionId: 'v1', createdAt: now, updatedAt: now,
        versions: [{ id: 'v1', kind: 'plan', createdAt: now, cost: { draws: 1, triangles: 2, bytes: 3, lights: 1 } }],
      },
    },
    nodes: {
      node_scene: {
        id: 'node_scene',
        stage: 'scene',
        type: 'scene',
        parentId: null,
        sceneId: 'scene_1',
        title: 'Scene 1',
        modelEngine: 'antigravity-cli',
        versionLabel: 'v1.0',
        prompt: '',
        position: { x: 300, y: 0 },
        shotList: panels,
        artifacts: {},
        metadata: { createdAt: now, status: 'ready' },
      },
    },
  };
  await fs.writeFile(path.join(root, '.studio', 'project.json'), JSON.stringify(project, null, 2), 'utf8');
  const plan = makePlacePlan();
  plan.shots[0].id = 'pnl-1';
  const file = path.join(root, placeFiles('place-1', 'v1').plan);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, gzipSync(JSON.stringify({ input: {}, plan })));
  return ProjectService.loadProject(root, { trackOpened: false });
}

describe('previsBatch', () => {
  it('queues only the coverage default in a previs batch', async () => {
    const project = await createSceneProject(2);
    const panels = project.nodes.node_scene.shotList!;
    Object.assign(panels[0], { coverageGroupId: 'g', coverageDefault: true });
    panels[1].coverageGroupId = 'g';
    await ProjectService.saveProject(project);
    const job = startPrevisBatchJob({
      project, projectRoot: project.projectRoot, nodeId: 'node_scene',
      planCamera: async () => ({ ...NOTHING, layout: sampleLayout('Hero') }),
    });
    expect(job.panels.map(panel => panel.planId)).toEqual(['pnl-1']);
    await waitForPrevisBatchJob(job.id);
  });

  it("runs panels sequentially into the Scene's one Previs and marks panels done", async () => {
    const project = await createSceneProject(2);
    const order: string[] = [];
    const planCamera = vi.fn(async ({ planId }: { planId: string }) => {
      order.push(planId);
      return { ...NOTHING, layout: sampleLayout(`Hero_${planId}`), traceId: 'a'.repeat(32) };
    });

    const job = startPrevisBatchJob({
      project,
      projectRoot: project.projectRoot,
      nodeId: 'node_scene',
      planCamera,
    });
    const finalJob = await waitForPrevisBatchJob(job.id);

    expect(order).toEqual(['pnl-1', 'pnl-2']);
    // One Previs per Scene holds both shots.
    expect(new Set(finalJob?.panels.map(panel => panel.previsId)).size).toBe(1);
    expect(finalJob?.status).toBe('complete');
    expect(finalJob?.panels.map((p) => p.status)).toEqual(['done', 'done']);

    const reloaded = await ProjectService.loadProject(project.projectRoot, { trackOpened: false });
    for (const panelState of finalJob?.panels ?? []) {
      expect(panelState.previsId).toBeTruthy();
      expect(cameraOf(reloaded.nodes[panelState.previsId!]?.previsShots?.[panelState.planId])?.changes?.added?.[0]?.name).toBe(
        `Hero_${panelState.planId}`,
      );
    }
  });

  it.each(['action', 'look', 'lookTarget', 'travel'] as const)('skips a panel whose %s changed mid-run with panel.changed', async field => {
    const project = await createSceneProject(1);
    const planCamera = vi.fn(async () => {
      await ProjectService.mutateProject(project.projectRoot, (fresh) => {
        fresh.nodes.node_scene.shotList![0][field] = 'Edited mid-run';
      });
      return { ...NOTHING, layout: sampleLayout('Actor') };
    });

    const job = startPrevisBatchJob({
      project,
      projectRoot: project.projectRoot,
      nodeId: 'node_scene',
      planCamera,
    });
    const finalJob = await waitForPrevisBatchJob(job.id);

    expect(finalJob?.status).toBe('complete');
    expect(finalJob?.panels[0]).toMatchObject({
      planId: 'pnl-1',
      status: 'skipped',
      reason: 'panel.changed',
    });
    const reloaded = await ProjectService.loadProject(project.projectRoot, { trackOpened: false });
    const previsId = finalJob?.panels[0].previsId!;
    expect(cameraOf(reloaded.nodes[previsId]?.previsShots?.['pnl-1'])?.changes).toBeUndefined();
  });

  it('skips a panel whose cast changed mid-run', async () => {
    const project = await createSceneProject(1);
    const job = startPrevisBatchJob({
      project, projectRoot: project.projectRoot, nodeId: 'node_scene',
      planCamera: async () => {
        await ProjectService.mutateProject(project.projectRoot, (fresh) => {
          fresh.assets!.tom = buildProjectAsset({ id: 'tom', name: 'Tom' });
          fresh.nodes.node_scene.assetBindings = [{ assetId: 'tom' }];
        });
        return { ...NOTHING, layout: sampleLayout('Actor') };
      },
    });
    expect((await waitForPrevisBatchJob(job.id))?.panels[0]).toMatchObject({ status: 'skipped', reason: 'panel.changed' });
  });

  it('skips a panel removed mid-run with panel.removed', async () => {
    const project = await createSceneProject(2);
    const planCamera = vi.fn(async ({ planId }: { planId: string }) => {
      if (planId === 'pnl-1') {
        await ProjectService.mutateProject(project.projectRoot, (fresh) => {
          fresh.nodes.node_scene.shotList = fresh.nodes.node_scene.shotList!.filter(
            (p) => p.id !== 'pnl-2',
          );
        });
      }
      return { ...NOTHING, layout: sampleLayout('Actor') };
    });

    const job = startPrevisBatchJob({
      project,
      projectRoot: project.projectRoot,
      nodeId: 'node_scene',
      planCamera,
    });
    const finalJob = await waitForPrevisBatchJob(job.id);

    expect(finalJob?.status).toBe('complete');
    expect(finalJob?.panels).toEqual([
      expect.objectContaining({ planId: 'pnl-1', status: 'done' }),
      expect.objectContaining({ planId: 'pnl-2', status: 'skipped', reason: 'panel.removed' }),
    ]);
  });

  it('skips panels that already have blocking unless overwrite is true', async () => {
    const project = await createSceneProject(2);
    const firstJob = startPrevisBatchJob({
      project,
      projectRoot: project.projectRoot,
      nodeId: 'node_scene',
      planIds: ['pnl-1'],
      planCamera: async () => ({ ...NOTHING, layout: sampleLayout('FirstPass') }),
    });
    await waitForPrevisBatchJob(firstJob.id);

    const afterFirst = await ProjectService.loadProject(project.projectRoot, { trackOpened: false });
    const generateSecond = vi.fn(async () => ({ ...NOTHING, layout: sampleLayout('SecondPass') }));
    const secondJob = startPrevisBatchJob({
      project: afterFirst,
      projectRoot: project.projectRoot,
      nodeId: 'node_scene',
      overwrite: false,
      planCamera: generateSecond,
    });
    const finalSecond = await waitForPrevisBatchJob(secondJob.id);

    expect(generateSecond).toHaveBeenCalledTimes(1);
    expect(finalSecond?.panels[0]).toMatchObject({
      planId: 'pnl-1',
      status: 'skipped',
      reason: 'camera.placed',
    });
    expect(finalSecond?.panels[1]).toMatchObject({
      planId: 'pnl-2',
      status: 'done',
    });

    const afterSecond = await ProjectService.loadProject(project.projectRoot, { trackOpened: false });
    const overwriteJob = startPrevisBatchJob({
      project: afterSecond,
      projectRoot: project.projectRoot,
      nodeId: 'node_scene',
      planIds: ['pnl-1'],
      overwrite: true,
      planCamera: async () => ({ ...NOTHING, layout: sampleLayout('Overwritten') }),
    });
    const finalOverwrite = await waitForPrevisBatchJob(overwriteJob.id);
    expect(finalOverwrite?.panels[0]).toMatchObject({ planId: 'pnl-1', status: 'done' });
    const afterOverwrite = await ProjectService.loadProject(project.projectRoot, { trackOpened: false });
    const previs1 = afterOverwrite.nodes[finalOverwrite?.panels[0].previsId!];
    expect(cameraOf(previs1.previsShots?.['pnl-1'])?.changes?.added?.[0]?.name).toBe('Overwritten');
  });

  it("reuses the Scene's Previs when retrying a partial batch", async () => {
    const project = await createSceneProject(2);
    let failSecond = true;
    const planCamera = vi.fn(async ({ planId }: { planId: string }) => {
      if (planId === 'pnl-2' && failSecond) {
        throw new Error('Model timeout');
      }
      return { ...NOTHING, layout: sampleLayout(`Layout_${planId}`) };
    });

    const first = startPrevisBatchJob({
      project,
      projectRoot: project.projectRoot,
      nodeId: 'node_scene',
      planCamera,
    });
    const firstResult = await waitForPrevisBatchJob(first.id);
    expect(firstResult?.panels[0].status).toBe('done');
    expect(firstResult?.panels[1].status).toBe('failed');
    const pnl1PrevisId = firstResult?.panels[0].previsId;
    const pnl2PrevisId = firstResult?.panels[1].previsId;
    expect(pnl1PrevisId).toBeTruthy();
    expect(pnl2PrevisId).toBeTruthy();

    failSecond = false;
    const reloaded = await ProjectService.loadProject(project.projectRoot, { trackOpened: false });
    const retry = startPrevisBatchJob({
      project: reloaded,
      projectRoot: project.projectRoot,
      nodeId: 'node_scene',
      planCamera,
    });
    const retryResult = await waitForPrevisBatchJob(retry.id);

    expect(retryResult?.panels[0]).toMatchObject({
      planId: 'pnl-1',
      status: 'skipped',
      reason: 'camera.placed',
      previsId: pnl1PrevisId,
    });
    expect(retryResult?.panels[1]).toMatchObject({
      planId: 'pnl-2',
      status: 'done',
      previsId: pnl2PrevisId,
    });
  });
  it('keeps all three camera choices through record creation and reload', async () => {
    const project = await createSceneProject(3);
    const scene = project.nodes.node_scene!;
    const { node } = ensureScenePrevis(project, scene);
    const panels = scene.shotList!;
    panels[0].noCamera = true;
    panels[1].noCamera = false;
    for (const panel of panels) ensurePrevisShot(project, node, scene, panel);
    await ProjectService.saveProject(project);
    const saved = await ProjectService.loadProject(project.projectRoot, { trackOpened: false });
    expect(saved.nodes.node_scene.shotList!.map(panel => panel.noCamera)).toEqual([true, false, undefined]);
  });

  it('skips a static Insert or ECU panel (its keyframe needs no rehearsal) and constrains the others to their spec', async () => {
    const project = await createSceneProject(3);
    const panels = project.nodes.node_scene!.shotList!;
    panels[0]!.shotType = 'Insert';
    panels[0]!.movement = 'Static';
    panels[1]!.shotType = 'Insert';
    panels[1]!.movement = 'Push-In';
    panels[2]!.shotType = 'ECU';
    panels[2]!.movement = 'Static';
    panels[2]!.action = 'Hero_pnl-3 blinks';
    const { node } = ensureScenePrevis(project, project.nodes.node_scene!);
    node.previsShots = { [panels[0].id]: oneCamera() };
    await ProjectService.saveProject(project);
    const planCamera = vi.fn(async ({ planId }: { planId: string }) => {
      return { ...NOTHING, layout: sampleLayout(`Hero_${planId}`) };
    });
    const job = startPrevisBatchJob({
      project: await ProjectService.loadProject(project.projectRoot, { trackOpened: false }),
      projectRoot: project.projectRoot,
      nodeId: 'node_scene',
      planCamera,
    });
    const finalJob = await waitForPrevisBatchJob(job.id);
    expect(finalJob?.panels.map(panel => panel.status)).toEqual(['skipped', 'done', 'skipped']);
    expect(finalJob?.panels[0]?.reason).toBe('spec.skips_previs');
    const saved = await ProjectService.loadProject(project.projectRoot, { trackOpened: false });
    expect(saved.nodes.node_scene!.shotList).toEqual(panels);
    expect(planCamera).toHaveBeenCalledTimes(1);
  });
});

describe('previsBatch in a location with a 3D set', () => {
  /** Shots 1 and 2 play in a set that was planned for shot 1 only; shot 3 plays somewhere without a set. */
  async function setProject(withPlan = true): Promise<FilmProject> {
    const project = await createSceneProject(3);
    project.assets!.road = buildProjectAsset({ id: 'road', name: 'Road', category: 'environment' });
    home = Object.values(project.assets!).find(({ builtPlaceId }) => builtPlaceId)!.id;
    project.nodes.node_scene.shotList![2].locationId = 'road';
    await ProjectService.saveProject(project);
    if (!withPlan) await fs.rm(path.join(project.projectRoot, placeFiles('place-1', 'v1').plan));
    return ProjectService.loadProject(project.projectRoot, { trackOpened: false });
  }
  const inSet = { layout: sampleLayout('Hero'), missing: [{ name: 'Swing' }], unplaced: [], problems: [] };
  const load = (project: FilmProject) => ProjectService.loadProject(project.projectRoot, { trackOpened: false });
  type Options = Partial<Parameters<typeof startPrevisBatchJob>[0]>;
  async function run(project: FilmProject, options: Options = {}, planCamera = vi.fn(async () => inSet)) {
    const job = startPrevisBatchJob({ project, projectRoot: project.projectRoot, nodeId: 'node_scene', planCamera, ...options });
    return { job: (await waitForPrevisBatchJob(job.id))!, planCamera };
  }

  it('films shots inside the set, whatever the set was planned for, and none elsewhere', async () => {
    const project = await setProject();
    const { job, planCamera } = await run(project);

    expect(job.panels).toEqual([
      expect.objectContaining({ planId: 'pnl-1', status: 'done' }),
      expect.objectContaining({ planId: 'pnl-2', status: 'done' }),
      expect.objectContaining({ planId: 'pnl-3', status: 'skipped', reason: 'set.missing' }),
    ]);
    expect(planCamera).toHaveBeenCalledTimes(2);
    expect(planCamera).toHaveBeenCalledWith(expect.objectContaining({ planId: 'pnl-2', placeId: 'place-1' }));

    const shots = (await load(project)).nodes[job.panels[0].previsId!].previsShots!;
    expect(cameraOf(shots['pnl-1']).stagedIn).toMatchObject({ placeId: 'place-1' });
    expect(cameraOf(shots['pnl-2'])).toMatchObject({ stagedIn: { placeId: 'place-1', versionId: 'v1' }, missing: [{ name: 'Swing' }] });
    expect(shots['pnl-3']).toBeUndefined();
  });

  it('tells the page why a shot was skipped', async () => {
    const project = await setProject(false);
    const { job } = await run(project);
    const listed = (await listProjectJobs(await load(project))).find((item) => item.id === job.id)!;
    expect(listed.items?.[1]).toMatchObject({ planId: 'pnl-2', status: 'skipped', reason: 'set.no_plan' });
  });

  it('never invents scenery where the set has no readable plan', async () => {
    const project = await setProject(false);
    const { job, planCamera } = await run(project, { planIds: ['pnl-1'] });
    expect(job.panels[0]).toMatchObject({ status: 'skipped', reason: 'set.no_plan' });
    expect(planCamera).not.toHaveBeenCalled();
  });

  it('drops a camera when its set gets a new version meanwhile, and saves nothing for a cancelled job', async () => {
    const project = await setProject();
    const { job } = await run(project, { planIds: ['pnl-1'] }, vi.fn(async () => {
      await ProjectService.mutateProject(project.projectRoot, (fresh) => {
        const place = fresh.builtPlaces!['place-1'];
        place.versions.push({ ...place.versions[0], id: 'v2' });
        place.versionId = 'v2';
      });
      return inSet;
    }));
    expect(job.panels[0]).toMatchObject({ status: 'skipped', reason: 'panel.changed' });

    const planCamera = vi.fn(async ({ signal }: { signal?: AbortSignal }) => { cancelPrevisBatchJob(running.projectId, running.id); signal?.throwIfAborted(); return inSet; });
    const again = await setProject();
    const running = startPrevisBatchJob({ project: again, projectRoot: again.projectRoot, nodeId: 'node_scene', planIds: ['pnl-1'], planCamera: planCamera as never });
    await waitForPrevisBatchJob(running.id);
    expect(planCamera).toHaveBeenCalledTimes(1);
    const shots = Object.values((await load(again)).nodes).find(({ stage }) => stage === 'previs')!.previsShots!;
    expect(cameraOf(shots['pnl-1']).stagedIn).toBeUndefined();
    expect(cameraOf(shots['pnl-1']).changes).toBeUndefined();
  });

  it.each(['pnl-1'])('leaves the approved camera of %s alone, even when it overwrites', async (planId) => {
    const project = await setProject();
    const { job } = await run(project, { planIds: [planId] });
    const previsId = job.panels[0].previsId!;
    await ProjectService.mutateProject(project.projectRoot, (fresh) => {
      const shot = fresh.nodes[previsId].previsShots![planId];
      cameraOf(shot).approvedRehearsal = { id: 'approved' } as never;
      shot.approved = shot.inUse;
    });
    const before = (await load(project)).nodes[previsId].previsShots![planId];
    const again = await run(await load(project), { planIds: [planId], overwrite: true });
    expect(again.job.panels[0]).toMatchObject({ status: 'skipped', reason: 'camera.approved' });
    expect(again.planCamera).not.toHaveBeenCalled();
    expect((await load(project)).nodes[previsId].previsShots![planId]).toEqual(before);
  });

  it.each(['pnl-1'])('plans a second camera of %s with the settings that camera gets', async (planId) => {
    const project = await setProject();
    const { job } = await run(project, { planIds: [planId] });
    const previsId = job.panels[0].previsId!;
    await ProjectService.mutateProject(project.projectRoot, (fresh) => {
      const camera = cameraOf(fresh.nodes[previsId].previsShots![planId]);
      camera.camera = { ...camera.camera, lensFocalLength: '135mm', cameraMovement: 'orbit' };
    });
    const asked: unknown[] = [];
    const settingsOf = (at: FilmProject, id?: string) => at.nodes[previsId].previsShots![planId].cameras.find((camera) => camera.id === id)?.camera;
    const look = (options: { project: FilmProject; cameraId?: string }) => asked.push(settingsOf(options.project, options.cameraId));
    const again = await run(await load(project), { planIds: [planId], overwrite: true },
      vi.fn(async (options) => { look(options); return inSet; }) as never);
    expect(again.job.panels[0]).toMatchObject({ status: 'done' });
    const shot = (await load(project)).nodes[previsId].previsShots![planId];
    expect(shot.cameras).toHaveLength(2);
    expect(asked).toEqual([shot.cameras[1].camera]);
    expect(shot.cameras[1].camera?.lensFocalLength).not.toBe('135mm');
    expect(shot.cameras[0].camera?.lensFocalLength).toBe('135mm');
  });

  it('saves no camera for a shot that was marked as needing none meanwhile', async () => {
    const project = await setProject();
    const { job } = await run(project, { planIds: ['pnl-1'] }, vi.fn(async () => {
      await ProjectService.mutateProject(project.projectRoot, (fresh) => { fresh.nodes.node_scene.shotList![0].noCamera = true; });
      return inSet;
    }));
    expect(job.panels[0]).toMatchObject({ status: 'skipped', reason: 'panel.changed' });
  });

  it('counts a shot as being set up only in the Previs the work is for', async () => {
    const project = await setProject();
    const { job } = await run(project, { planIds: ['pnl-1'] });
    const previsId = job.panels[0].previsId!;
    const seen: boolean[] = [];
    await run(await load(project), { planIds: ['pnl-1'], overwrite: true }, vi.fn(async () => {
      seen.push(...[previsId, 'another'].map((id) => isShotBeingSetUp(project.id, 'node_scene', 'pnl-1', id)));
      return inSet;
    }));
    expect(seen).toEqual([true, false]);
  });

  /** A planner that makes a set the way the real one does, as far as the project goes. */
  const planner = (made = vi.fn()) => vi.fn(async (project: FilmProject, options: PlanBuiltPlaceOptions) => {
    options.onPhase?.('Planning');
    await made(options);
    options.signal?.throwIfAborted();
    const placeId = options.placeId ?? `place-of-${options.assetIds[0]}`, versionId = `v-${placeId}`;
    const file = path.join(project.projectRoot, placeFiles(placeId, versionId).plan);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, gzipSync(JSON.stringify({ input: {}, plan: makePlacePlan() })));
    const at = '2026-01-01T00:00:00.000Z';
    const updated = await ProjectService.mutateProject(project.projectRoot, (fresh) => {
      fresh.builtPlaces![placeId] = {
        id: placeId, name: 'Made', versionId, createdAt: at, updatedAt: at,
        versions: [...(fresh.builtPlaces![placeId]?.versions ?? []), { id: versionId, kind: 'plan', createdAt: at, cost: { draws: 1, triangles: 2, bytes: 3, lights: 1 } }],
      };
      for (const id of options.assetIds) fresh.assets![id].builtPlaceId = placeId;
    });
    return { placeId, versionId, place: updated.builtPlaces![placeId], project: updated, manifest: {} as never };
  });

  const EVERY = { get locationIds() { return ['pier', 'road', home]; } };
  let home = '';

  /** Three shots at three places, two of them without a set. */
  async function threePlaces() {
    const project = await setProject();
    project.assets!.pier = buildProjectAsset({ id: 'pier', name: 'Pier', category: 'environment' });
    project.nodes.node_scene.shotList![1].locationId = 'pier';
    await ProjectService.saveProject(project);
    return load(project);
  }

  it('makes the sets that are missing first, and one that fails holds back only its own shots', async () => {
    const project = await threePlaces();
    const order: string[] = [];
    const planSet = planner(vi.fn(async ({ assetIds }: PlanBuiltPlaceOptions) => {
      order.push(`set ${assetIds[0]}`);
      if (assetIds[0] === 'pier') throw new Error('The model did not answer.');
    }));
    const { job } = await run(project, { makeSets: EVERY, planSet }, vi.fn(async ({ planId }: { planId: string }) => { order.push(planId); return inSet; }) as never);
    expect(job.panels).toEqual([
      expect.objectContaining({ planId: 'pnl-1', status: 'done' }),
      expect.objectContaining({ planId: 'pnl-2', status: 'failed', reason: 'The model did not answer.' }),
      expect.objectContaining({ planId: 'pnl-3', status: 'done' }),
    ]);
    expect(order.filter((entry) => entry.startsWith('set'))).toEqual(['set pier', 'set road']);
    expect(order.at(-1)).toBe('pnl-3');
    expect((await load(project)).assets!.road.builtPlaceId).toBe('place-of-road');
  });

  it('names the sets it would make, but none for a shot that needs no camera', async () => {
    const project = await threePlaces();
    const plans = project.nodes.node_scene.shotList!;
    const names = async () => (await setsToMake(project, 'node_scene', plans.map(({ id }) => id))).map(({ name }) => name);
    expect(await names()).toEqual(['Pier', 'Road']);
    Object.assign(plans[2], { shotType: 'Insert', movement: 'Static' });
    expect(await names()).toEqual(['Pier']);
  });

  it('leaves a set alone that came while it waited its turn, and starts none that nobody agreed to', async () => {
    const project = await threePlaces();
    const make = planner();
    const planSet = planner(vi.fn(async ({ assetIds }: PlanBuiltPlaceOptions) => {
      if (assetIds[0] === 'pier') await make(project, { assetIds: ['road'] });
    }));
    const { job } = await run(project, { makeSets: EVERY, planSet });
    expect(job.panels.map(({ status }) => status)).toEqual(['done', 'done', 'done']);
    expect(planSet).toHaveBeenCalledTimes(1);

    const other = await threePlaces();
    const asked = planner();
    const { job: second } = await run(other, { makeSets: { locationIds: ['road'] }, planSet: asked });
    expect(second.panels.map(({ status, reason }) => [status, reason])).toEqual([
      ['done', undefined], ['failed', 'Pier has no 3D set yet.'], ['done', undefined]]);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('plans a new version of a set that has no plan', async () => {
    const project = await setProject(false);
    const planSet = planner();
    const { job } = await run(project, { planIds: ['pnl-1'], makeSets: EVERY, planSet });
    expect(planSet).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ placeId: 'place-1', previousPlan: undefined }));
    expect(job.panels[0]).toMatchObject({ status: 'done' });
    expect((await load(project)).builtPlaces!['place-1'].versions).toHaveLength(2);
  });

  it('makes one new version when two jobs find the same set without a plan', async () => {
    const project = await setProject(false);
    const planSet = planner();
    const both = await Promise.all([1, 2].map(() => run(project, { planIds: ['pnl-1'], makeSets: EVERY, planSet })));
    expect(both.map(({ job }) => job.panels[0].status).sort()).toEqual(['done', 'skipped']);
    expect(planSet).toHaveBeenCalledTimes(1);
  });

  it('makes one set for two jobs, and stops it only when nobody waits any more', async () => {
    const project = await threePlaces();
    let finish = () => {};
    const planSet = planner(vi.fn(() => new Promise<void>((resolve) => { finish = resolve; })));
    const start = () => startPrevisBatchJob({
      project, projectRoot: project.projectRoot, nodeId: 'node_scene', planIds: ['pnl-3'], planCamera: vi.fn(async () => inSet), makeSets: EVERY, planSet,
    });
    const one = start(), two = start();
    await vi.waitFor(() => expect(planSet).toHaveBeenCalled());
    await vi.waitFor(() => expect([one, two].map(({ panels }) => panels[0].status)).toEqual(['waiting_for_set', 'waiting_for_set']));
    // Both have joined the wait once neither can take another step.
    await new Promise((resolve) => setTimeout(resolve, 50));
    cancelPrevisBatchJob(project.id, one.id);
    await waitForPrevisBatchJob(one.id);
    expect(listPlaceJobs(project.id)[0].status).toBe('running');
    finish();
    expect((await waitForPrevisBatchJob(two.id))!.panels[0]).toMatchObject({ status: 'done' });
    expect(planSet).toHaveBeenCalledTimes(1);

    const again = await threePlaces();
    const alone = startPrevisBatchJob({
      project: again, projectRoot: again.projectRoot, nodeId: 'node_scene', planIds: ['pnl-3'], planCamera: vi.fn(async () => inSet), makeSets: EVERY, planSet,
    });
    await vi.waitFor(() => expect(planSet).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 50));
    cancelPrevisBatchJob(again.id, alone.id);
    await waitForPrevisBatchJob(alone.id);
    expect(listPlaceJobs(again.id).at(-1)!.status).toBe('cancelled');
    finish();
  });

  it('says after a restart that a set was stopped', async () => {
    const project = await threePlaces();
    let finish = () => {};
    const started = await makeSet(project, 'road', {}, planner(vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }))));
    const file = path.join(project.projectRoot, '.studio', 'set-jobs.json');
    await vi.waitFor(async () => expect(JSON.parse(await fs.readFile(file, 'utf8'))).toHaveLength(1));
    const ended = waitForPlaceJob(started.id);
    clearPlaceJobs();
    const listed = (await listProjectJobs(project)).find(({ id }) => id === started.id);
    expect(listed).toMatchObject({ registry: 'place', status: 'failed', assetIds: ['road'], error: 'It stopped when the app was closed.' });
    expect(JSON.parse(await fs.readFile(file, 'utf8'))).toEqual([]);
    finish();
    await ended;
  });
});
