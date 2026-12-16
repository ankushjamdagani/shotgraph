import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bindScreenplayAssets } from '../../src/domain/assetReferences.js';
import { ProjectService, type FilmProject } from '../../src/services/projectService.js';
import { syncFixtureScriptScenes } from '../helpers/scriptScenes.js';
import { currentGenerationRehearsal } from '../../src/services/rehearsalContext.js';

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

async function setup(name = 'sync') {
  const project = await ProjectService.initProject(path.join(root, name), name, { initGit: false, basePresetId: 'naturalist_doc' });
  const request = async (method: InjectOptions['method'], route: string, payload?: Record<string, unknown>) => {
    const response = await app.inject({ method, url: `/api/projects/${project.id}${route}`, headers, payload });
    expect(response.statusCode, response.body).toBe(200);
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
    { id: 'wide', label: 'Hall', action: 'She enters.', notes: '', shotType: 'WS', duration: 4 },
    { id: 'over', label: 'Over her shoulder', action: 'She reads.', notes: '', shotType: 'OTS', duration: 3 },
  ] });
  const previs = (await request('POST', '/nodes', { stage: 'previs', parentId: scene.id, planId: 'wide' })).node;
  await request('POST', '/nodes', { stage: 'previs', parentId: scene.id, planId: 'over' });
  const load = () => ProjectService.loadProject(project.projectRoot);
  return { request, sceneId: scene.id, previsId: previs.id as string, load };
}

const plan = (project: FilmProject, sceneId: string, id: string) => project.nodes[sceneId]!.shotList!.find(item => item.id === id)!;

describe('Previs shot record ↔ shot plan', () => {
  it('reframing a shot in Previs renames its shot type and retiming sets its duration', async () => {
    const { request, sceneId, previsId, load } = await setup(expect.getState().currentTestName!.replace(/\W+/g, '-').slice(-40));
    let project = await load();
    await request('PATCH', `/nodes/${previsId}/shots/wide`, { revision: project.revision ?? 0, camera: { shotType: 'close_up', cameraMovement: 'static' }, plannedDurationSec: 2.5 });
    project = await load();
    expect(plan(project, sceneId, 'wide')).toMatchObject({ shotType: 'CU', duration: 2.5 });
    expect(project.nodes[previsId]!.previsShots!.wide).toMatchObject({ plannedDurationSec: 2.5, camera: { shotType: 'close_up' } });

    // An OTS rehearses as a medium shot: keeping that size keeps the OTS; a new size replaces it.
    await request('PATCH', `/nodes/${previsId}/shots/over`, { revision: project.revision ?? 0, camera: { shotType: 'medium_shot', cameraMovement: 'static' } });
    project = await load();
    expect(plan(project, sceneId, 'over').shotType).toBe('OTS');
    await request('PATCH', `/nodes/${previsId}/shots/over`, { revision: project.revision ?? 0, camera: { shotType: 'extreme_close_up', cameraMovement: 'static' } });
    project = await load();
    expect(plan(project, sceneId, 'over').shotType).toBe('ECU');
  });

  it('a light rig or set change makes approved shots stale and keeps their capture', async () => {
    const { request, previsId, load } = await setup(expect.getState().currentTestName!.replace(/\W+/g, '-').slice(-40));
    await request('POST', `/nodes/${previsId}/shots/wide/approve`);
    let project = await load();
    expect(currentGenerationRehearsal(project, project.nodes[previsId], 'wide')).toBeDefined();

    await request('PATCH', `/nodes/${previsId}`, { lightRig: { key: { source: 'window', hardness: 'soft' }, keyToFill: 4 } });
    project = await load();
    expect(currentGenerationRehearsal(project, project.nodes[previsId], 'wide')).toBeUndefined();
    expect(project.nodes[previsId]!.previsShots!.wide.approvedRehearsal).toBeDefined();

    await request('POST', `/nodes/${previsId}/shots/wide/approve`);
    project = await load();
    expect(currentGenerationRehearsal(project, project.nodes[previsId], 'wide')).toBeDefined();
    const set = { objects: [{ name: 'Table', kind: 'prop', shape: 'box', color: '#886644', size: [1, 0.8, 1], position: [0, 0.4, 2] }] };
    await request('PUT', `/nodes/${previsId}/previs-blocking`, { blocking: set, revision: project.revision ?? 0, base: project.nodes[previsId]!.previsBlocking ?? null });
    project = await load();
    expect(currentGenerationRehearsal(project, project.nodes[previsId], 'wide')).toBeUndefined();
    expect(project.nodes[previsId]!.previsShots!.wide.approvedRehearsal).toBeDefined();
  });
});
