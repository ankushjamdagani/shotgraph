import { cameraOf } from '../helpers/cameras.js';
import { filmedPlan } from '../../src/domain/reframe.js';
import { rehearsalChange, sceneChangeReach } from '../../src/domain/shotRehearsal.js';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bindScreenplayAssets } from '../../src/domain/assetReferences.js';
import { ProjectService, type FilmProject } from '../../src/services/projectService.js';
import { syncFixtureScriptScenes } from '../helpers/scriptScenes.js';
import { currentGenerationRehearsal, rehearsalCameraFrames } from '../../src/services/rehearsalContext.js';

let app: typeof import('../../src/index.js').default;
let root: string;
let headers: Record<string, string>;

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'previs-shot-sync-'));
  vi.stubEnv('VERCEL', '1');
  app = (await import('../../src/index.js')).default;
  const host = { host: 'localhost:3030' };
  const session = await app.inject({ url: '/api/session', headers: host });
  headers = { ...host, 'x-studio-token': session.json().token };
}, 30_000);

afterAll(async () => {
  await app?.close();
  if (root) await fs.rm(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

async function setup(name = 'sync', framing: { lens?: string; movement?: string } = {}) {
  const project = await ProjectService.initProject(path.join(root, name), name, { initGit: false, basePresetId: 'naturalist_doc' });
  const request = async (method: InjectOptions['method'], route: string, payload?: Record<string, unknown>, status = 200) => {
    const response = await app.inject({ method, url: `/api/projects/${project.id}${route}`, headers, payload });
    expect(response.statusCode, response.body).toBe(status);
    return response.json();
  };
  const script = Object.values(project.nodes).find(node => node.stage === 'script')!;
  script.artifacts.scenes = bindScreenplayAssets(project, script, [
    { id: 'hall', slugline: 'INT. HALL - DAY', objective: '', elements: [{ id: 'a1', kind: 'action', description: 'Hall.' }] },
  ]).scenes;
  syncFixtureScriptScenes(project, script.id);
  await ProjectService.saveProject(project);
  const saved = await ProjectService.loadProject(project.projectRoot);
  const scene = Object.values(saved.nodes).find(node => node.stage === 'scene' && node.artifacts.scriptSceneId === 'hall')!;
  await request('PATCH', `/nodes/${scene.id}`, { shotList: [
    { id: 'wide', label: 'Hall', action: 'She enters.', notes: '', shotType: 'WS', duration: 4, ...framing },
    { id: 'over', label: 'Over her shoulder', action: 'She reads.', notes: '', shotType: 'OTS', duration: 3 },
  ] });
  const previs = (await request('POST', '/nodes', { stage: 'previs', parentId: scene.id, planId: 'wide' })).node;
  await request('POST', '/nodes', { stage: 'previs', parentId: scene.id, planId: 'over' });
  const load = () => ProjectService.loadProject(project.projectRoot);
  return { request, sceneId: scene.id, previsId: previs.id as string, load };
}

const plan = (project: FilmProject, sceneId: string, id: string) => project.nodes[sceneId]!.shotList!.find(item => item.id === id)!;

describe('Previs shot record ↔ shot plan', () => {
  it('records a manual camera request on the plan', async () => {
    const { sceneId, load } = await setup();
    expect(plan(await load(), sceneId, 'wide').noCamera).toBe(false);
  });

  it('approves this camera without changing the set or masking later plan edits', async () => {
    const { request, sceneId, previsId, load } = await setup('camera-choice', { lens: '24mm', movement: 'Static' });
    const url = '/nodes/' + previsId;
    const wide = url + '/shots/wide';
    const blocking = {
      objects: [{ name: 'Mara', shape: 'box', kind: 'actor', color: '#3366ff', position: [0, 0.9, 0], size: [0.5, 1.8, 0.4] }],
      camera: { subjects: ['Mara'], angle: 'eye', side: 'left', lensMm: 24, fill: 0.5 },
    };
    await request('PUT', url + '/previs-blocking', { blocking: { objects: blocking.objects }, revision: (await load()).revision });
    await request('PUT', url + '/shots/wide/cameras/in-use/blocking', { blocking, revision: (await load()).revision });
    await request('POST', wide + '/cameras/in-use/approve');
    const before = await load();
    const original = cameraOf(before.nodes[previsId]!.previsShots!.wide).approvedRehearsal!;
    await request('PATCH', wide + '/cameras/in-use', { revision: before.revision, camera: {
      shotType: 'wide_establishing', lensFocalLength: '85mm', cameraMovement: 'tracking',
    } });
    await request('POST', wide + '/cameras/in-use/approve');
    const project = await load();
    const node = project.nodes[previsId]!;
    const approved = cameraOf(node.previsShots!.wide).approvedRehearsal!;
    expect(approved.blocking?.camera).toMatchObject({ lensMm: 85, follow: true });
    expect(rehearsalCameraFrames(approved)![0]!.fov).toBeLessThan(rehearsalCameraFrames(original)![0]!.fov);
    expect(node.previsBlocking).toEqual(before.nodes[previsId]!.previsBlocking);
    const written = plan(project, sceneId, 'wide');
    expect(written).toMatchObject({ lens: '24mm', movement: 'Static' });
    expect(rehearsalChange(project, node, 'wide')).toBe('current');
    for (const change of [{ lens: '50mm' }, { movement: 'Pan' }, { shotType: 'CU' }]) {
      const saved = { ...written };
      Object.assign(written, change);
      expect(rehearsalChange(project, node, 'wide')).toBe('scene');
      Object.assign(written, saved);
    }
  });

  it('keeps the recorded path when changing the preset settings', async () => {
    const { request, previsId, load } = await setup('recorded', { lens: '24mm' });
    const wide = '/nodes/' + previsId + '/shots/wide';
    const path = { easing: 'linear', keys: [{ at: 0, position: [0, 1, 3], target: [0, 1, 0], fov: 48 }] };
    for (const lensFocalLength of ['24mm', '85mm']) {
      await request('PATCH', wide + '/cameras/in-use', { revision: (await load()).revision, camera: { path, lensFocalLength, cameraMovement: 'static' } });
    }
    await request('POST', wide + '/cameras/in-use/approve');
    const approved = cameraOf((await load()).nodes[previsId]!.previsShots!.wide).approvedRehearsal!;
    expect(approved.camera.path).toEqual(path);
    expect(rehearsalCameraFrames(approved)![0]!.fov).toBe(48);
  });

  it('reframing or retiming a camera leaves the written plan alone, and the shot is filmed as the camera says', async () => {
    const { request, sceneId, previsId, load } = await setup(expect.getState().currentTestName!.replace(/\W+/g, '-').slice(-40));
    let project = await load();
    await request('PATCH', `/nodes/${previsId}/shots/wide/cameras/in-use`, { revision: project.revision ?? 0, camera: { shotType: 'close_up', cameraMovement: 'static' }, plannedDurationSec: 2.5 });
    project = await load();
    expect(plan(project, sceneId, 'wide')).toMatchObject({ shotType: 'WS', duration: 4 });
    expect(filmedPlan(project, sceneId, plan(project, sceneId, 'wide'))).toMatchObject({ shotType: 'CU', duration: 2.5 });
    expect(cameraOf(project.nodes[previsId]!.previsShots!.wide)).toMatchObject({ plannedDurationSec: 2.5, camera: { shotType: 'close_up' } });

    // An OTS rehearses as a medium shot: keeping that size keeps the OTS; a new size replaces it.
    await request('PATCH', `/nodes/${previsId}/shots/over/cameras/in-use`, { revision: project.revision ?? 0, camera: { shotType: 'medium_shot', cameraMovement: 'static' } });
    project = await load();
    expect(filmedPlan(project, sceneId, plan(project, sceneId, 'over')).shotType).toBe('OTS');
    await request('PATCH', `/nodes/${previsId}/shots/over/cameras/in-use`, { revision: project.revision ?? 0, camera: { shotType: 'extreme_close_up', cameraMovement: 'static' } });
    project = await load();
    expect(filmedPlan(project, sceneId, plan(project, sceneId, 'over')).shotType).toBe('ECU');
    expect(plan(project, sceneId, 'over').shotType).toBe('OTS');
  });

  it('approves at look detail and stays current when preview quality changes', async () => {
    const { request, previsId, load } = await setup('preview-quality');
    const url = '/nodes/' + previsId;
    await request('PATCH', url, { previsDetailLevel: 'blocking' });
    await request('POST', url + '/shots/wide/cameras/in-use/approve');
    await request('PATCH', url, { previsDetailLevel: 'staging' });
    const project = await load();
    const node = project.nodes[previsId]!;
    expect(node.previsDetailLevel).toBe('staging');
    expect(rehearsalChange(project, node, 'wide')).toBe('current');
    expect(cameraOf(node.previsShots!.wide).approvedRehearsal!.detailLevel).toBe('look');
  });

  it('keeps only inherited changes, preserving the capture until the next edit', async () => {
    const { request, previsId, load } = await setup('keep-camera');
    const url = '/nodes/' + previsId;
    const wide = url + '/shots/wide';
    await request('POST', wide + '/cameras/in-use/approve');
    const before = await load();
    const approved = cameraOf(before.nodes[previsId].previsShots!.wide).approvedRehearsal!;
    await request('PATCH', url, { lightRig: { key: { source: 'window', hardness: 'soft' }, keyToFill: 4 } });
    await request('POST', wide + '/cameras/in-use/keep');
    const kept = await load();
    expect(currentGenerationRehearsal(kept, kept.nodes[previsId], 'wide')).toMatchObject(approved);
    await request('PATCH', url, { lightRig: { key: { source: 'window', hardness: 'soft' }, keyToFill: 5 } });
    const next = await load();
    expect(rehearsalChange(next, next.nodes[previsId], 'wide')).toBe('scene');
    await request('PATCH', wide + '/cameras/in-use', { revision: next.revision, camera: { shotType: 'close_up', cameraMovement: 'static' } });
    const changed = await load();
    expect(rehearsalChange(changed, changed.nodes[previsId], 'wide')).toBe('shot');
    expect(await request('POST', wide + '/cameras/in-use/keep', {}, 422)).toMatchObject({ error: 'Approve the camera again.' });
  });

  it('compares a stale editor with the resolved layout and saves only its changes', async () => {
    const { request, previsId, load } = await setup('resolved-save');
    const url = '/nodes/' + previsId + '/previs-blocking';
    const table = { name: 'Desk', kind: 'prop', shape: 'box', color: '#886644', size: [1,1,1], position: [0,0,0] };
    await request('PUT',url,{blocking:{objects:[table]},revision:(await load()).revision});
    const project = await load();
    const base = project.nodes[previsId].previsBlocking!;
    expect(base.objects[0].id).toBe('desk');
    const own = '/nodes/' + previsId + '/shots/wide/cameras/in-use/blocking';
    const edit = {revision:project.revision,base,blocking:{objects:[{...base.objects[0],name:'Counter'}]}};
    await request('PUT',url,{blocking:{objects:[{...base.objects[0],color:'#123456'}]},revision:project.revision});
    await request('PUT',own,edit,409);
    const updated = (await load()).nodes[previsId].previsBlocking!;
    await request('PUT',own,{...edit,base:updated,blocking:{objects:[{...updated.objects[0],name:'Counter'}]}});
    expect(cameraOf((await load()).nodes[previsId].previsShots!.wide).changes).toEqual({items:{desk:{fields:{name:'Counter'}}}});
  });

  it('counts only visible inherited set edits', async () => {
    const { request, previsId, load } = await setup('reach');
    const url = '/nodes/' + previsId;
    const table = { name: 'Desk', kind: 'prop', shape: 'box', color: '#886644', size: [1,1,1], position: [0,0,0] };
    await request('PUT', url + '/previs-blocking', { blocking: {objects:[table]}, revision: (await load()).revision });
    await request('PATCH', url + '/shots/over/cameras/in-use', { revision: (await load()).revision, camera: { shotType: 'close_up', cameraMovement: 'static' } });
    const seen = await load();
    const base = seen.nodes[previsId].previsBlocking!;
    await request('PUT', url + '/shots/over/cameras/in-use/blocking', { revision: seen.revision, base, blocking: { objects: [] } });
    for (const id of ['over','wide']) await request('POST', url + '/shots/' + id + '/cameras/in-use/approve');
    const project = await load();
    const node = project.nodes[previsId];
    const next = structuredClone(node);
    next.previsBlocking!.objects[0].position[0] = 5;
    expect(sceneChangeReach(project, node, next)).toEqual(['wide']);
    expect(rehearsalChange(project, next, 'over')).toBe('current');
    expect(rehearsalChange(project, next, 'wide')).toBe('scene');
  });

  it('a light rig or set change makes approved shots stale and keeps their capture', async () => {
    const { request, previsId, load } = await setup(expect.getState().currentTestName!.replace(/\W+/g, '-').slice(-40));
    await request('POST', `/nodes/${previsId}/shots/wide/cameras/in-use/approve`);
    let project = await load();
    expect(currentGenerationRehearsal(project, project.nodes[previsId], 'wide')).toBeDefined();

    await request('PATCH', `/nodes/${previsId}`, { lightRig: { key: { source: 'window', hardness: 'soft' }, keyToFill: 4 } });
    project = await load();
    expect(currentGenerationRehearsal(project, project.nodes[previsId], 'wide')).toBeUndefined();
    expect(cameraOf(project.nodes[previsId]!.previsShots!.wide).approvedRehearsal).toBeDefined();

    await request('POST', `/nodes/${previsId}/shots/wide/cameras/in-use/approve`);
    project = await load();
    expect(currentGenerationRehearsal(project, project.nodes[previsId], 'wide')).toBeDefined();
    const set = { objects: [{ name: 'Table', kind: 'prop', shape: 'box', color: '#886644', size: [1, 0.8, 1], position: [0, 0.4, 2] }] };
    await request('PUT', `/nodes/${previsId}/previs-blocking`, { blocking: set, revision: project.revision ?? 0, base: project.nodes[previsId]!.previsBlocking ?? null });
    project = await load();
    expect(currentGenerationRehearsal(project, project.nodes[previsId], 'wide')).toBeUndefined();
    expect(cameraOf(project.nodes[previsId]!.previsShots!.wide).approvedRehearsal).toBeDefined();
  });
});
