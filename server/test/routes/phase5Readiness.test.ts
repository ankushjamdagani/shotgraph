import { cameraOf } from '../helpers/cameras.js';
import { shotChanges } from '../../src/domain/shotSet.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { getDefaultPortsForType } from '../../src/services/graphEngine.js';
import { resolveStoryStyle } from '../../src/services/styleRefresh.js';
import { evaluateProjectReadiness } from '../../src/domain/readiness.js';
import { planPrevisCamera, plannedScreenTravel } from '../../src/domain/previs/camera.js';
import { emptyTimeline } from '../../src/domain/timeline.js';
import { currentGenerationRehearsal } from '../../src/services/rehearsalContext.js';
import { bindScreenplayAssets } from '../../src/domain/assetReferences.js';
import { ProjectService, type FilmProject } from '../../src/services/projectService.js';
import { syncFixtureScriptScenes } from '../helpers/scriptScenes.js';

let app: typeof import('../../src/index.js').default;
let root: string;
let headers: Record<string, string>;

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'phase5-readiness-'));
  vi.stubEnv('VERCEL', '1');
  app = (await import('../../src/index.js')).default;
  const host = { host: 'localhost:3030' };
  const session = await app.inject({ url: '/api/session', headers: host });
  expect(session.statusCode, session.body).toBe(200);
  headers = { ...host, 'x-studio-token': session.json().token };
}, 30_000);

afterAll(async () => {
  await app?.close();
  if (root) await fs.rm(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

async function setup(name: string) {
  const project = await ProjectService.initProject(path.join(root, name), name, {
    initGit: false, basePresetId: 'naturalist_doc',
  });
  const request = async (method: InjectOptions['method'], route: string, payload?: Record<string, unknown>) => {
    const response = await app.inject({ method, url: `/api/projects/${project.id}${route}`, headers, payload });
    expect(response.statusCode, response.body).toBe(200);
    return response.json();
  };
  const script = Object.values(project.nodes).find(node => node.stage === 'script')!;
  script.artifacts.scenes = bindScreenplayAssets(project, script, [
    { id: 'hall', slugline: 'INT. HALL - DAY', objective: '', elements: [{ id: 'a1', kind: 'action', description: 'Hall.' }] },
    { id: 'roof', slugline: 'EXT. ROOF - NIGHT', objective: '', elements: [{ id: 'a2', kind: 'action', description: 'Roof.' }] },
  ]).scenes;
  syncFixtureScriptScenes(project, script.id);
  await ProjectService.saveProject(project);
  // The Script owns its Scene nodes: "hall" got one when the scenes were saved.
  const saved = await ProjectService.loadProject(project.projectRoot);
  const scene = Object.values(saved.nodes).find(node => node.stage === 'scene' && node.artifacts.scriptSceneId === 'hall')!;
  return { request, project: saved, sceneId: scene.id, scriptId: script.id };
}

async function setupRehearsal(name: string) {
  const { request, sceneId } = await setup(name);
  const panel = { id: 'panel', action: 'Enter.', notes: '', duration: 2 };
  const board = { node: { id: sceneId } };
  await request('PATCH', `/nodes/${board.node.id}`, { shotList: [panel] });
  const previs = await request('POST', '/nodes', { stage: 'previs', parentId: board.node.id, planId: panel.id });
  const approvalRoute = `/nodes/${previs.node.id}/shots/${panel.id}/cameras/in-use/approve`;
  await request('POST', approvalRoute);
  const shot = await request('POST', '/nodes', { stage: 'shot', parentId: previs.node.id, planId: panel.id });
  return { request, panel, board, previs, approvalRoute, shot };
}

describe('Phase 5 entry points', () => {
  it('uses screenplay sluglines for Scene titles and retains explicit renames when the slugline changes', async () => {
    const { request, project, sceneId, scriptId } = await setup('scene-titles');
    const productionId = project.nodes[sceneId].sceneId;
    expect(project.nodes[sceneId]).toMatchObject({ title: 'INT. HALL - DAY', titleSource: 'script' });
    expect(project.scenes.find(scene => scene.id === productionId)?.name).toBe('INT. HALL - DAY');

    const rebind = await app.inject({ method: 'PATCH', url: `/api/projects/${project.id}/nodes/${sceneId}`, headers, payload: { artifacts: { scriptSceneId: 'roof' } } });
    expect(rebind.statusCode, rebind.body).toBe(400);

    await request('PATCH', `/nodes/${sceneId}`, { title: 'The lookout' });
    const latest = await ProjectService.loadProject(project.projectRoot);
    const scenes = structuredClone(latest.nodes[scriptId].artifacts.scenes!);
    scenes[0] = { ...scenes[0], timeOfDay: 'NIGHT' };
    const edited = await request('PATCH', `/nodes/${scriptId}`, { artifacts: { ...latest.nodes[scriptId].artifacts, scenes } });
    expect(edited.project.nodes[sceneId]).toMatchObject({ title: 'The lookout', titleSource: 'user' });
    expect(edited.project.scenes.find((scene: { id: string }) => scene.id === productionId)?.name).toBe('The lookout');
  });

  it('refreshes persisted style on Story and Script activation and respects user overrides', async () => {
    let project = await ProjectService.initProject(path.join(root, 'branch-style'), 'Branch style', {
      initGit: false,
      basePresetId: 'naturalist_doc',
      genesisConfig: {
        pacing: 'Measured',
        branches: [
          { id: 1, title: 'Clay', aesthetic: 'claymation at sunset' },
          { id: 2, title: 'Location', aesthetic: 'live action in hard shadow' },
        ],
      },
    });
    const [clay] = Object.values(project.nodes).filter(node => node.stage === 'story');
    const location = {
      ...clay,
      id: 'node_story_02',
      title: 'Location',
      variantLabel: 'Variant B',
      versionOfId: clay.id,
      artifacts: { ...clay.artifacts, metadata: { ...clay.artifacts?.metadata, aesthetic: 'live action in hard shadow' } },
    };
    project.nodes[location.id] = location;
    const script = {
      ...clay, id: 'clay-script', stage: 'script' as const, parentId: clay.id, title: 'Clay script', artifacts: {},
    };
    project.nodes[script.id] = script;
    Object.values(project.nodes).find((n) => n.stage === 'ideation')!.creativeBrief = { style: '3D animation' };
    project.nodes.treatment_loc = {
      ...clay,
      id: 'treatment_loc',
      stage: 'treatment',
      type: 'treatment',
      parentId: null,
      ...getDefaultPortsForType('treatment'),
      treatment: { lookWords: 'live action in hard shadow' },
      artifacts: {},
    };
    project.edges = {
      ...project.edges,
      edge_tr_loc: {
        id: 'edge_tr_loc',
        sourceNodeId: 'treatment_loc',
        sourcePortId: 'out_treatment',
        targetNodeId: location.id,
        targetPortId: 'in_treatment',
        type: 'treatment',
      },
    };
    await ProjectService.saveProject(project);
    const activate = async (nodeId: string) => {
      const response = await app.inject({
        method: 'POST', url: `/api/projects/${project.id}/nodes/${nodeId}/activate-variant`,
        headers, payload: { revision: project.revision },
      });
      expect(response.statusCode, response.body).toBe(200);
      project = response.json().project;
    };
    const initialTokens = structuredClone(project.styleTokens);
    await activate(location.id);
    expect(project.styleTokens).toEqual(initialTokens);
    expect(resolveStoryStyle(project, location)).toMatchObject({
      renderStyle: 'photographic',
      lightingMood: 'High-Contrast Noir',
    });
    await activate(script.id);
    expect(project.activeStoryId).toBe(clay.id);
    expect(project.styleTokens).toEqual(initialTokens);
    expect(resolveStoryStyle(project, clay)).toMatchObject({
      renderStyle: 'stop_motion',
      lightingMood: 'Warm Morning Dawn',
    });
  });

  it('reports panel-to-rehearsal and Shot drift and keeps the length of the camera when it is approved again', async () => {
    const { request, panel, board, previs, approvalRoute, shot } = await setupRehearsal('duration');
    const { project: edited } = await request('PATCH', `/nodes/${board.node.id}`, { shotList: [{ ...panel, duration: 3 }] });
    expect(evaluateProjectReadiness(edited).items.find(item => item.category === 'duration')).toMatchObject({
      severity: 'warning', nodeId: shot.node.id,
      message: expect.stringContaining('Shot plan 3s, Previs draft 2s, Approved rehearsal 2s'),
    });
    expect(currentGenerationRehearsal(edited, edited.nodes[previs.node.id], 'panel')).toBeUndefined();
    const { project: reapproved } = await request('POST', approvalRoute);
    expect(cameraOf(reapproved.nodes[previs.node.id].previsShots!.panel).plannedDurationSec).toBe(2);
    expect(currentGenerationRehearsal(reapproved, reapproved.nodes[previs.node.id], 'panel')?.durationSec).toBe(2);
    expect(evaluateProjectReadiness(reapproved).items.find(item => item.category === 'duration')).toBeUndefined();
  });

  it('reports a one-frame Shot plan edit and invalidates rehearsal approval', async () => {
    const { request, panel, board, previs, shot } = await setupRehearsal('one-frame-edit');
    const { project } = await request('PATCH', `/nodes/${board.node.id}`, {
      shotList: [{ ...panel, duration: panel.duration + 1 / shot.project.fps }],
    });
    expect(evaluateProjectReadiness(project).items.find(item => item.category === 'duration'))
      .toMatchObject({ severity: 'warning', nodeId: shot.node.id });
    expect(currentGenerationRehearsal(project, project.nodes[previs.node.id], 'panel')).toBeUndefined();
  });

  it('keeps rehearsal approval and reports no duration drift when the timeline is trimmed', async () => {
    const { previs, shot } = await setupRehearsal('timeline-trim');
    const project = shot.project as FilmProject;
    const doc = emptyTimeline(project.fps, 320, 240);
    doc.sequence.push({ id: 'trimmed', shotId: shot.node.id, frames: 8, sourceStartSec: 0.5, volume: 1 });
    project.activeWorkingCutId = 'trim-test';
    project.timelines['trim-test'] = doc;
    expect(evaluateProjectReadiness(project).items.filter(item => item.category === 'duration')).toEqual([]);
    expect(currentGenerationRehearsal(project, project.nodes[previs.node.id], 'panel')?.durationSec).toBe(2);
  });

  it('exports a master conform when every placed Shot has an imported video Take', async () => {
    const { request, shot } = await setupRehearsal('master-conform');
    await request('POST', '/film-timeline');
    const take = await request('POST', '/nodes', { stage: 'footage', parentId: shot.node.id, title: 'Imported Take' });
    const fixture = path.join(root, 'take.mp4');
    await promisify(execFile)('ffmpeg', [
      '-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=32x32:r=24:d=1',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', fixture,
    ]);
    const imported = await app.inject({
      method: 'POST',
      url: `/api/projects/${shot.project.id}/nodes/${take.node.id}/media?filename=take.mp4&start=0&duration=1`,
      headers: { ...headers, 'content-type': 'application/octet-stream' },
      payload: await fs.readFile(fixture),
    });
    expect(imported.statusCode, imported.body).toBe(200);
    const { project } = imported.json<{ project: FilmProject }>();
    const cutId = project.activeWorkingCutId!;
    const cut = project.timelines[cutId];
    cut.sequence = [{
      id: 'placed-shot', shotId: shot.node.id, sourceId: take.node.id,
      sceneId: shot.node.sceneId, frames: 12, sourceStartSec: 0, volume: 1,
    }];
    await ProjectService.saveProject(project);
    const exported = await app.inject({
      method: 'POST', url: '/api/export/davinci', headers,
      payload: { projectId: project.id, bundleIntent: 'master_conform' },
    });
    expect(exported.statusCode, exported.body).toBe(200);
    expect(await fs.readdir(path.join(exported.json().bundlePath, 'V1_footage')))
      .toEqual([expect.stringMatching(/\.mp4$/)]);
  });

  it('exports a still-only DaVinci bundle offline and refuses master conform', async () => {
    const { project } = await setup('offline');
    const doc = project.timelines[project.activeWorkingCutId!] ?? emptyTimeline(project.fps, 320, 240);
    const cutId = project.activeWorkingCutId ?? 'editor';
    project.nodes[cutId] ??= {
      id: cutId, type: 'editor.video', stage: 'assembly', parentId: null, title: 'Video',
      versionLabel: 'v1', modelEngine: 'external', prompt: '', artifacts: {},
      metadata: { status: 'ready', createdAt: '2026-01-01T00:00:00Z' },
    };
    project.timelines[cutId] = doc;
    project.activeWorkingCutId = cutId;
    const mediaUrl = 'storyboard.png';
    await fs.writeFile(path.join(project.projectRoot, mediaUrl), Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==', 'base64',
    ));
    project.nodes.picture = {
      id: 'picture', stage: 'footage', type: 'source.film-picture', parentId: null, title: 'Opening storyboard',
      versionLabel: 'v1', modelEngine: 'external', prompt: '', artifacts: { mediaUrl, metadata: { image: true } },
      filmTimelineSource: { kind: 'panel', ownerId: 'board', itemId: 'panel', placeholder: false },
      metadata: { status: 'ready', createdAt: '2026-01-01T00:00:00Z' },
    };
    doc.sequence = [{ id: 'opening', sourceId: 'picture', frames: 48, sourceStartSec: 0, volume: 1 }];
    await ProjectService.saveProject(project);
    const exportBundle = (bundleIntent: string) => app.inject({
      method: 'POST', url: '/api/export/davinci', headers, payload: { projectId: project.id, bundleIntent },
    });
    const offline = await exportBundle('offline_edit');
    expect(offline.statusCode, offline.body).toBe(200);
    expect(offline.json().warnings).toEqual(['Offline export uses still images for Opening storyboard.']);
    await expect(fs.readFile(path.join(offline.json().bundlePath, 'V1_footage', '1_storyboard.png'))).resolves.toBeInstanceOf(Buffer);
    const master = await exportBundle('master_conform');
    expect(master.statusCode, master.body).toBe(422);
    expect(master.json()).toMatchObject({ code: 'REAL_TAKE_REQUIRED', error: expect.stringContaining('Opening storyboard') });

    // The DaVinci export recorded itself in the project's export history, so continue from the saved project.
    const fresh = await ProjectService.loadProject(project.projectRoot, { trackOpened: false });
    expect(fresh.exportHistory?.map((entry) => entry.detail)).toEqual(['FCPXML · offline edit']);
    fresh.timelines[cutId].deliveryProfile = 'prores_422_hq';
    await ProjectService.saveProject(fresh);
    const route = `/api/projects/${project.id}/timelines/${cutId}`;
    const render = await app.inject({
      method: 'POST', url: `${route}/export`, headers, payload: { revision: fresh.revision },
    });
    expect(render.statusCode, render.body).toBe(200);
    await expect.poll(async () => {
      const status = await app.inject({ url: `${route}/status`, headers });
      return status.json().job;
    }).toMatchObject({ status: 'failed', error: expect.stringContaining('Master export requires a real video Take') });

  });

  it('refuses to approve a previs whose planned camera crosses the line the panel asks for', async () => {
    const { request, project, sceneId } = await setup('screen-direction');
    const scene = project.nodes[sceneId];
    // A 16:9 panel in this 9:16 project: the server frames the panel's own aspect, as this test plans it.
    const panel = { id: 'walk', action: 'Mara walks across the hall.', notes: '', duration: 2, aspectRatio: '16:9', shotType: 'MS', lens: '35mm', movement: 'Static', travel: 'L -> R', look: 'R->L' };
    const board = { node: { id: scene.id } };
    await request('PATCH', `/nodes/${board.node.id}`, { shotList: [panel] });
    const layout = {
      camera: { subjects: ['Mara'], angle: 'eye', side: 'left', follow: false },
      objects: [{ name: 'Mara', kind: 'actor', shape: 'cylinder', color: '#aabbcc', size: [0.5, 1.7, 0.5], position: [0, 0.85, 0], endPosition: [0, 0.85, 2] }],
    };
    const previs = await request('POST', '/nodes', { stage: 'previs', parentId: board.node.id, planId: panel.id });
    const withLayout = previs.project as FilmProject;
    cameraOf(withLayout.nodes[previs.node.id]!.previsShots![panel.id]).changes = shotChanges(undefined, layout as never);
    await ProjectService.saveProject(withLayout);
    const route = `/api/projects/${project.id}/nodes/${previs.node.id}/shots/${panel.id}/cameras/in-use/approve`;
    const accepted = await app.inject({ method: 'POST', url: route, headers });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json().warnings).toMatchObject([{ severity: 'warn', code: 'look_direction' }]);

    // Swing the camera with a framing offset until the walk reads right-to-left, as a user dragging it round could.
    const parsed = (await import('../../src/services/previsLayout.js')).previsLayoutSchema.parse(layout);
    const offsets: [number, number, number][] = [[0, 0, -10], [0, 0, 10], [-10, 0, 0], [10, 0, 0], [-10, 0, -10], [10, 0, 10], [10, 0, -10], [-10, 0, 10]];
    const crossing = offsets.find(offset => (plannedScreenTravel(parsed, planPrevisCamera(parsed, 'static', 2, '35mm', 16 / 9, undefined, offset)) ?? 1) < 0);
    expect(crossing, 'some framing offset crosses the line').toBeDefined();
    const { revision } = (await ProjectService.loadProject(withLayout.projectRoot));
    await request('PATCH', `/nodes/${previs.node.id}/shots/${panel.id}/cameras/in-use`, { revision: revision ?? 0, camera: { cameraMovement: 'static', lensFocalLength: '35mm', cameraOffset: crossing } });
    const refused = await app.inject({ method: 'POST', url: route, headers });
    expect(refused.statusCode, refused.body).toBe(422);
    expect(refused.json().issues.map((issue: { code: string }) => issue.code)).toContain('screen_direction');
  });

  it('falls back to the remaining script when the active one is deleted', async () => {
    const { request, project } = await setup('script-fallback');
    const original = Object.values(project.nodes).find(node => node.stage === 'script')!;
    const scratch = await request('POST', '/nodes', { stage: 'script', parentId: original.parentId });
    expect(scratch.project.activeScriptId).toBe(scratch.node.id);
    const deleted = await request('DELETE', `/nodes/${scratch.node.id}`);
    expect(deleted.project.activeScriptId).toBe(original.id);
  });
});

