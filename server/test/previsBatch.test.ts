import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearPrevisBatchJobs,
  startPrevisBatchJob,
  waitForPrevisBatchJob,
} from '../src/services/previsBatch.js';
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

async function createStoryboardProject(panelCount = 2): Promise<FilmProject> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sg-previs-batch-'));
  tempRoots.push(root);
  await fs.mkdir(path.join(root, '.studio'), { recursive: true });
  const now = '2026-01-01T00:00:00.000Z';
  const panels = Array.from({ length: panelCount }, (_, idx) => ({
    id: `pnl-${idx + 1}`,
    label: `Panel 0${idx + 1}`,
    beat: `Action beat ${idx + 1}`,
    notes: '',
    duration: 4,
  }));
  const project: FilmProject = {
    id: 'proj_batch',
    name: 'Batch Project',
    projectRoot: root,
    targetDurationSec: 15,
    aspectRatio: '16:9',
    fps: 24,
    schemaVersion: 5,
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
        position: { x: 0, y: 0 },
        artifacts: {},
        metadata: { createdAt: now, status: 'ready' },
      },
      node_board: {
        id: 'node_board',
        stage: 'storyboard',
        type: 'storyboard',
        parentId: 'node_scene',
        sceneId: 'scene_1',
        title: 'Storyboard 1',
        modelEngine: 'antigravity-cli',
        versionLabel: 'v1.0',
        prompt: '',
        position: { x: 300, y: 0 },
        storyboardPanels: panels,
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
    const project = await createStoryboardProject(2);
    const panels = project.nodes.node_board.storyboardPanels!;
    Object.assign(panels[0], { coverageGroupId: 'g', coverageDefault: true });
    panels[1].coverageGroupId = 'g';
    await ProjectService.saveProject(project);
    const job = startPrevisBatchJob({
      project, projectRoot: project.projectRoot, nodeId: 'node_board',
      generateLayout: async () => ({ layout: sampleLayout('Hero') }),
    });
    expect(job.panels.map(panel => panel.panelId)).toEqual(['pnl-1']);
    await waitForPrevisBatchJob(job.id);
  });

  it('runs panels sequentially, creates/links Previs nodes, and marks panels done', async () => {
    const project = await createStoryboardProject(2);
    const order: string[] = [];
    const generateLayout = vi.fn(async ({ project: proj, nodeId }) => {
      const panelId = proj.nodes[nodeId].artifacts.metadata?.storyboardPanelId;
      order.push(panelId);
      return { layout: sampleLayout(`Hero_${panelId}`), traceId: 'a'.repeat(32) };
    });

    const job = startPrevisBatchJob({
      project,
      projectRoot: project.projectRoot,
      nodeId: 'node_board',
      generateLayout,
    });
    const finalJob = await waitForPrevisBatchJob(job.id);

    expect(order).toEqual(['pnl-1', 'pnl-2']);
    expect(finalJob?.status).toBe('complete');
    expect(finalJob?.panels.map((p) => p.status)).toEqual(['done', 'done']);

    const reloaded = await ProjectService.loadProject(project.projectRoot, { trackOpened: false });
    for (const panelState of finalJob?.panels ?? []) {
      expect(panelState.previsId).toBeTruthy();
      expect(reloaded.nodes[panelState.previsId!]?.previsBlocking?.objects[0]?.name).toBe(
        `Hero_${panelState.panelId}`,
      );
    }
  });

  it.each(['beat', 'look', 'lookTarget', 'travel'] as const)('skips a panel whose %s changed mid-run with panel.changed', async field => {
    const project = await createStoryboardProject(1);
    const generateLayout = vi.fn(async () => {
      await ProjectService.mutateProject(project.projectRoot, (fresh) => {
        fresh.nodes.node_board.storyboardPanels![0][field] = 'Edited mid-run';
      });
      return { layout: sampleLayout('Actor') };
    });

    const job = startPrevisBatchJob({
      project,
      projectRoot: project.projectRoot,
      nodeId: 'node_board',
      generateLayout,
    });
    const finalJob = await waitForPrevisBatchJob(job.id);

    expect(finalJob?.status).toBe('complete');
    expect(finalJob?.panels[0]).toMatchObject({
      panelId: 'pnl-1',
      status: 'skipped',
      reason: 'panel.changed',
    });
    const reloaded = await ProjectService.loadProject(project.projectRoot, { trackOpened: false });
    const previsId = finalJob?.panels[0].previsId!;
    expect(reloaded.nodes[previsId]?.previsBlocking).toBeUndefined();
  });

  it('skips a panel removed mid-run with panel.removed', async () => {
    const project = await createStoryboardProject(2);
    const generateLayout = vi.fn(async ({ project: proj, nodeId }) => {
      const panelId = proj.nodes[nodeId].artifacts.metadata?.storyboardPanelId;
      if (panelId === 'pnl-1') {
        await ProjectService.mutateProject(project.projectRoot, (fresh) => {
          fresh.nodes.node_board.storyboardPanels = fresh.nodes.node_board.storyboardPanels!.filter(
            (p) => p.id !== 'pnl-2',
          );
        });
      }
      return { layout: sampleLayout('Actor') };
    });

    const job = startPrevisBatchJob({
      project,
      projectRoot: project.projectRoot,
      nodeId: 'node_board',
      generateLayout,
    });
    const finalJob = await waitForPrevisBatchJob(job.id);

    expect(finalJob?.status).toBe('complete');
    expect(finalJob?.panels).toEqual([
      expect.objectContaining({ panelId: 'pnl-1', status: 'done' }),
      expect.objectContaining({ panelId: 'pnl-2', status: 'skipped', reason: 'panel.removed' }),
    ]);
  });

  it('skips panels that already have blocking unless overwrite is true', async () => {
    const project = await createStoryboardProject(2);
    const firstJob = startPrevisBatchJob({
      project,
      projectRoot: project.projectRoot,
      nodeId: 'node_board',
      panelIds: ['pnl-1'],
      generateLayout: async () => ({ layout: sampleLayout('FirstPass') }),
    });
    await waitForPrevisBatchJob(firstJob.id);

    const afterFirst = await ProjectService.loadProject(project.projectRoot, { trackOpened: false });
    const generateSecond = vi.fn(async () => ({ layout: sampleLayout('SecondPass') }));
    const secondJob = startPrevisBatchJob({
      project: afterFirst,
      projectRoot: project.projectRoot,
      nodeId: 'node_board',
      overwrite: false,
      generateLayout: generateSecond,
    });
    const finalSecond = await waitForPrevisBatchJob(secondJob.id);

    expect(generateSecond).toHaveBeenCalledTimes(1);
    expect(finalSecond?.panels[0]).toMatchObject({
      panelId: 'pnl-1',
      status: 'skipped',
      reason: 'already.has_blocking',
    });
    expect(finalSecond?.panels[1]).toMatchObject({
      panelId: 'pnl-2',
      status: 'done',
    });

    const afterSecond = await ProjectService.loadProject(project.projectRoot, { trackOpened: false });
    const overwriteJob = startPrevisBatchJob({
      project: afterSecond,
      projectRoot: project.projectRoot,
      nodeId: 'node_board',
      panelIds: ['pnl-1'],
      overwrite: true,
      generateLayout: async () => ({ layout: sampleLayout('Overwritten') }),
    });
    const finalOverwrite = await waitForPrevisBatchJob(overwriteJob.id);
    expect(finalOverwrite?.panels[0]).toMatchObject({ panelId: 'pnl-1', status: 'done' });
    const afterOverwrite = await ProjectService.loadProject(project.projectRoot, { trackOpened: false });
    const previs1 = afterOverwrite.nodes[finalOverwrite?.panels[0].previsId!];
    expect(previs1.previsBlocking?.objects[0]?.name).toBe('Overwritten');
  });

  it('reuses completed links when retrying a partial batch', async () => {
    const project = await createStoryboardProject(2);
    let failSecond = true;
    const generateLayout = vi.fn(async ({ project: proj, nodeId }) => {
      const panelId = proj.nodes[nodeId].artifacts.metadata?.storyboardPanelId;
      if (panelId === 'pnl-2' && failSecond) {
        throw new Error('Model timeout');
      }
      return { layout: sampleLayout(`Layout_${panelId}`) };
    });

    const first = startPrevisBatchJob({
      project,
      projectRoot: project.projectRoot,
      nodeId: 'node_board',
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
      nodeId: 'node_board',
      generateLayout,
    });
    const retryResult = await waitForPrevisBatchJob(retry.id);

    expect(retryResult?.panels[0]).toMatchObject({
      panelId: 'pnl-1',
      status: 'skipped',
      reason: 'already.has_blocking',
      previsId: pnl1PrevisId,
    });
    expect(retryResult?.panels[1]).toMatchObject({
      panelId: 'pnl-2',
      status: 'done',
      previsId: pnl2PrevisId,
    });
  });
  it('skips a static Insert or ECU panel (its keyframe needs no rehearsal) and constrains the others to their spec', async () => {
    const project = await createStoryboardProject(3);
    const panels = project.nodes.node_board!.storyboardPanels!;
    panels[0]!.shotSize = 'Insert';
    panels[0]!.movement = 'Static';
    panels[1]!.shotSize = 'Insert';
    panels[1]!.movement = 'Push-In';
    panels[2]!.shotSize = 'ECU';
    panels[2]!.movement = 'Static';
    panels[2]!.beat = 'Hero_pnl-3 blinks';
    await ProjectService.saveProject(project);
    const generateLayout = vi.fn(async ({ project: proj, nodeId }) => {
      const panelId = proj.nodes[nodeId].artifacts.metadata?.storyboardPanelId;
      return { layout: sampleLayout(`Hero_${panelId}`) };
    });
    const job = startPrevisBatchJob({
      project: await ProjectService.loadProject(project.projectRoot, { trackOpened: false }),
      projectRoot: project.projectRoot,
      nodeId: 'node_board',
      generateLayout,
    });
    const finalJob = await waitForPrevisBatchJob(job.id);
    expect(finalJob?.panels.map(panel => panel.status)).toEqual(['skipped', 'done', 'skipped']);
    expect(finalJob?.panels[0]?.reason).toBe('spec.skips_previs');
    expect(generateLayout).toHaveBeenCalledTimes(1);
  });
});
