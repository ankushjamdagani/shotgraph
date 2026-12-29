import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildProjectAsset } from '../src/domain/assets.js';
import {
  clearPrevisBatchJobs,
  startPrevisBatchJob,
  waitForPrevisBatchJob,
} from '../src/services/previsBatch.js';
import { ensurePrevisShot, ensureScenePrevis } from '../src/services/scenePrevisNode.js';
import type { PrevisLayout } from '../src/services/previsLayout.js';
import { ProjectService, type FilmProject } from '../src/services/projectService.js';

const tempRoots: string[] = [];

afterEach(async () => {
  clearPrevisBatchJobs();
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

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
    assets: {},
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
      generateLayout: async () => ({ layout: sampleLayout('Hero') }),
    });
    expect(job.panels.map(panel => panel.planId)).toEqual(['pnl-1']);
    await waitForPrevisBatchJob(job.id);
  });

  it("runs panels sequentially into the Scene's one Previs and marks panels done", async () => {
    const project = await createSceneProject(2);
    const order: string[] = [];
    const generateLayout = vi.fn(async ({ planId }) => {
      order.push(planId);
      return { layout: sampleLayout(`Hero_${planId}`), traceId: 'a'.repeat(32) };
    });

    const job = startPrevisBatchJob({
      project,
      projectRoot: project.projectRoot,
      nodeId: 'node_scene',
      generateLayout,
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
      expect(reloaded.nodes[panelState.previsId!]?.previsShots?.[panelState.planId]?.changes?.added?.[0]?.name).toBe(
        `Hero_${panelState.planId}`,
      );
    }
  });

  it.each(['action', 'look', 'lookTarget', 'travel'] as const)('skips a panel whose %s changed mid-run with panel.changed', async field => {
    const project = await createSceneProject(1);
    const generateLayout = vi.fn(async () => {
      await ProjectService.mutateProject(project.projectRoot, (fresh) => {
        fresh.nodes.node_scene.shotList![0][field] = 'Edited mid-run';
      });
      return { layout: sampleLayout('Actor') };
    });

    const job = startPrevisBatchJob({
      project,
      projectRoot: project.projectRoot,
      nodeId: 'node_scene',
      generateLayout,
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
    expect(reloaded.nodes[previsId]?.previsShots?.['pnl-1']?.changes).toBeUndefined();
  });

  it('skips a panel whose cast changed mid-run', async () => {
    const project = await createSceneProject(1);
    const job = startPrevisBatchJob({
      project, projectRoot: project.projectRoot, nodeId: 'node_scene',
      generateLayout: async () => {
        await ProjectService.mutateProject(project.projectRoot, (fresh) => {
          fresh.assets!.tom = buildProjectAsset({ id: 'tom', name: 'Tom' });
          fresh.nodes.node_scene.assetBindings = [{ assetId: 'tom' }];
        });
        return { layout: sampleLayout('Actor') };
      },
    });
    expect((await waitForPrevisBatchJob(job.id))?.panels[0]).toMatchObject({ status: 'skipped', reason: 'panel.changed' });
  });

  it('skips a panel removed mid-run with panel.removed', async () => {
    const project = await createSceneProject(2);
    const generateLayout = vi.fn(async ({ planId }) => {
      if (planId === 'pnl-1') {
        await ProjectService.mutateProject(project.projectRoot, (fresh) => {
          fresh.nodes.node_scene.shotList = fresh.nodes.node_scene.shotList!.filter(
            (p) => p.id !== 'pnl-2',
          );
        });
      }
      return { layout: sampleLayout('Actor') };
    });

    const job = startPrevisBatchJob({
      project,
      projectRoot: project.projectRoot,
      nodeId: 'node_scene',
      generateLayout,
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
      generateLayout: async () => ({ layout: sampleLayout('FirstPass') }),
    });
    await waitForPrevisBatchJob(firstJob.id);

    const afterFirst = await ProjectService.loadProject(project.projectRoot, { trackOpened: false });
    const generateSecond = vi.fn(async () => ({ layout: sampleLayout('SecondPass') }));
    const secondJob = startPrevisBatchJob({
      project: afterFirst,
      projectRoot: project.projectRoot,
      nodeId: 'node_scene',
      overwrite: false,
      generateLayout: generateSecond,
    });
    const finalSecond = await waitForPrevisBatchJob(secondJob.id);

    expect(generateSecond).toHaveBeenCalledTimes(1);
    expect(finalSecond?.panels[0]).toMatchObject({
      planId: 'pnl-1',
      status: 'skipped',
      reason: 'already.has_changes',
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
      generateLayout: async () => ({ layout: sampleLayout('Overwritten') }),
    });
    const finalOverwrite = await waitForPrevisBatchJob(overwriteJob.id);
    expect(finalOverwrite?.panels[0]).toMatchObject({ planId: 'pnl-1', status: 'done' });
    const afterOverwrite = await ProjectService.loadProject(project.projectRoot, { trackOpened: false });
    const previs1 = afterOverwrite.nodes[finalOverwrite?.panels[0].previsId!];
    expect(previs1.previsShots?.['pnl-1']?.changes?.added?.[0]?.name).toBe('Overwritten');
  });

  it("reuses the Scene's Previs when retrying a partial batch", async () => {
    const project = await createSceneProject(2);
    let failSecond = true;
    const generateLayout = vi.fn(async ({ planId }) => {
      if (planId === 'pnl-2' && failSecond) {
        throw new Error('Model timeout');
      }
      return { layout: sampleLayout(`Layout_${planId}`) };
    });

    const first = startPrevisBatchJob({
      project,
      projectRoot: project.projectRoot,
      nodeId: 'node_scene',
      generateLayout,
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
      generateLayout,
    });
    const retryResult = await waitForPrevisBatchJob(retry.id);

    expect(retryResult?.panels[0]).toMatchObject({
      planId: 'pnl-1',
      status: 'skipped',
      reason: 'already.has_changes',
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
    node.previsShots = { [panels[0].id]: {} };
    await ProjectService.saveProject(project);
    const generateLayout = vi.fn(async ({ planId }) => {
      return { layout: sampleLayout(`Hero_${planId}`) };
    });
    const job = startPrevisBatchJob({
      project: await ProjectService.loadProject(project.projectRoot, { trackOpened: false }),
      projectRoot: project.projectRoot,
      nodeId: 'node_scene',
      generateLayout,
    });
    const finalJob = await waitForPrevisBatchJob(job.id);
    expect(finalJob?.panels.map(panel => panel.status)).toEqual(['skipped', 'done', 'skipped']);
    expect(finalJob?.panels[0]?.reason).toBe('spec.skips_previs');
    const saved = await ProjectService.loadProject(project.projectRoot, { trackOpened: false });
    expect(saved.nodes.node_scene!.shotList).toEqual(panels);
    expect(generateLayout).toHaveBeenCalledTimes(1);
  });
});
