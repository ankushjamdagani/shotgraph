import { cameraOf, oneCamera } from '../helpers/cameras.js';
import { activeShot } from '../../src/domain/activeChoices.js';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { bindScreenplayAssets } from '../../src/domain/assetReferences.js';
import { buildProjectAsset, resolveNodeAssets } from '../../src/domain/assets.js';
import { shotCameraOf } from '../../src/domain/shotCameras.js';
import { rehearsalChange } from '../../src/domain/shotRehearsal.js';
import { inheritedLayout, previsAt, shotLayout } from '../../src/domain/shotSet.js';
import { takeFlag } from '../../src/domain/takeFreshness.js';
import { ProjectService, type VersionNode } from '../../src/services/projectService.js';
import { resolveRehearsalContext } from '../../src/services/rehearsalContext.js';
import { shotRehearsalState } from '../../src/services/shotRehearsalState.js';
import { syncFixtureScriptScenes } from '../helpers/scriptScenes.js';

let app: typeof import('../../src/index.js').default;
let root: string;
let headers: Record<string, string>;

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'where-'));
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

const thing = (name: string, kind: string, x: number) =>
  ({ id: name.toLowerCase(), name, kind, shape: 'box', color: '#aabbcc', position: [x, 0.9, 0], size: [0.5, 1.8, 0.4] });
const hallSet = { objects: [thing('Mara', 'actor', 0), thing('Desk', 'table', 2)] };
const rig = { key: { source: 'window', hardness: 'soft' }, keyToFill: 4 };

/** A hall scene of four shots, `b` to `d` cutting to a car, with a library that has both places. */
async function setup(name: string) {
  const project = await ProjectService.initProject(path.join(root, name), name, { initGit: false, basePresetId: 'naturalist_doc' });
  const request = async (method: InjectOptions['method'], route: string, payload?: Record<string, unknown>, status = 200) => {
    const response = await app.inject({ method, url: `/api/projects/${project.id}${route}`, headers, payload });
    expect(response.statusCode, response.body).toBe(status);
    return response.json();
  };
  const script = Object.values(project.nodes).find(node => node.stage === 'script')!;
  script.artifacts.scenes = bindScreenplayAssets(project, script, [
    { id: 'hall', slugline: 'INT. HALL - DAY', objective: '', elements: [
      { id: 'l1', kind: 'action', description: 'Mara answers the phone.' },
      { id: 'l2', kind: 'action', description: 'A car waits.' },
    ] },
    { id: 'end', slugline: 'EXT. ROAD - NIGHT', objective: '', elements: [{ id: 'l3', kind: 'action', description: 'She leaves.' }] },
  ]).scenes;
  const car = buildProjectAsset({ name: 'Car', category: 'environment', coreDescription: 'An old saloon' });
  const badge = buildProjectAsset({ name: 'Badge', category: 'prop' });
  Object.assign(project.assets!, { [car.id]: car, [badge.id]: badge });
  syncFixtureScriptScenes(project, script.id);
  await ProjectService.saveProject(project);
  const load = () => ProjectService.loadProject(project.projectRoot);
  const saved = await load();
  const scene = Object.values(saved.nodes).find(node => node.stage === 'scene' && node.artifacts.scriptSceneId === 'hall')!;
  const plan = (id: string, beat: string, extra = {}) =>
    ({ id, label: id, action: `Shot ${id}.`, notes: '', shotType: 'WS', duration: 2, beatIds: [beat], ...extra });
  const plans = [plan('a', 'l1'), plan('b', 'l2'), plan('c', 'l2'), plan('d', 'l2')];
  await request('PATCH', `/nodes/${scene.id}`, { shotList: plans });
  const previs = Object.values(saved.nodes).find(node => node.stage === 'previs' && node.parentId === scene.id)!;
  const setBlocking = async (locationId?: string, blocking: unknown = hallSet, status = 200) =>
    request('PUT', `/nodes/${previs.id}/previs-blocking`, { blocking, locationId, revision: (await load()).revision ?? 0 }, status);
  const move = async (ids: string[], locationId: string | undefined, status = 200, moveCameras?: boolean) => {
    const list = (await load()).nodes[scene.id].shotList!;
    return request('PATCH', `/nodes/${scene.id}`, {
      shotList: list.map(item => ids.includes(item.id) ? { ...item, locationId } : item),
      ...(moveCameras ? { moveCameras } : {}),
    }, status);
  };
  return { request, load, plans, sceneId: scene.id, previsId: previs.id, scriptId: script.id, car: car.id, badge: badge.id, setBlocking, move, project };
}
const hallOf = (project: { nodes: Record<string, VersionNode> }, scriptId: string): string => project.nodes[scriptId].artifacts.scenes![0].locationId!;

it('gives each place its own set and light, and only the shots there follow them', async () => {
  const { load, move, setBlocking, request, sceneId, previsId, car, scriptId } = await setup('places');
  await setBlocking();
  await move(['b', 'c'], car);
  let project = await load();
  let previs = project.nodes[previsId];
  const plans = project.nodes[sceneId].shotList!;
  const names = (id: string) => shotLayout(project, previs, plans, id)?.objects.map(item => item.name);
  // A new place starts with the scene's people and none of its furniture.
  expect(names('a')).toEqual(['Mara', 'Desk']);
  expect(names('b')).toEqual(['Mara']);

  await setBlocking(car, { objects: [thing('Mara', 'actor', 5), thing('Wheel', 'prop', 6)] });
  await request('PATCH', `/nodes/${previsId}`, { lightRig: rig, locationId: car });
  project = await load();
  previs = project.nodes[previsId];
  expect(names('a')).toEqual(['Mara', 'Desk']);
  expect(names('d')).toEqual(['Mara', 'Desk']);
  expect(names('c')).toEqual(['Mara', 'Wheel']);
  expect(previs.lightRig).toBeUndefined();
  expect(previsAt(previs, car).lightRig).toMatchObject(rig);

  const context = (id: string) => resolveRehearsalContext(project, project.nodes[sceneId], plans.find(item => item.id === id)!, '16:9', previs);
  const hall = hallOf(project, scriptId);
  expect(context('b').scene).toMatchObject({ title: 'Car', environment: { location: 'Car — An old saloon', lightRig: rig } });
  expect(context('b').assets.map(item => item.id)).toContain(car);
  expect(context('b').assets.map(item => item.id)).not.toContain(hall);
  expect(context('a').assets.map(item => item.id)).toContain(hall);
  expect(context('a').scene.environment?.lightRig).toBeUndefined();
});

it('starts a person where the previous shot at the same place left them', async () => {
  const { load, move, setBlocking, sceneId, previsId, car } = await setup('where-people-stand');
  await setBlocking();
  await move(['b'], car);
  const project = await load();
  const previs = project.nodes[previsId];
  const walk = (x: number) => ({ items: { mara: { place: { position: [0, 0.9, 0], endPosition: [x, 0.9, 0] } } } });
  previs.previsShots = { a: oneCamera({ changes: walk(3) as never }), b: oneCamera({ changes: walk(9) as never }) };
  const start = (id: string) => inheritedLayout(project, previs, project.nodes[sceneId].shotList, id)!.objects[0].position[0];
  expect(start('b')).toBe(0);
  expect(start('c')).toBeCloseTo(3);
});

it('changing Where leaves the camera at its place, flags the take and brings the camera back with the shot', async () => {
  const { load, move, setBlocking, request, sceneId, previsId, car } = await setup('approved');
  await setBlocking();
  const blocking = shotLayout(await load(), (await load()).nodes[previsId], (await load()).nodes[sceneId].shotList, 'b')!;
  const turned = { ...blocking, objects: blocking.objects.map(item => item.name === 'Desk' ? { ...item, position: [4, 0.9, 1] } : item) };
  await request('PUT', `/nodes/${previsId}/shots/b/cameras/in-use/blocking`, { blocking: turned, revision: (await load()).revision ?? 0 });
  for (const id of ['a', 'b']) await request('POST', `/nodes/${previsId}/shots/${id}/cameras/in-use/approve`);
  let project = await load();
  const changes = cameraOf(project.nodes[previsId].previsShots!.b).changes;
  expect(changes?.items?.desk).toBeTruthy();
  const shotId = activeShot(project, sceneId, 'b')!.id;
  const take = { ...structuredClone(project.nodes[shotId]), id: 'take_b', stage: 'footage', parentId: shotId, shotId,
    generatedAgainst: { startFrameId: 'f1' }, artifacts: {} } as VersionNode;
  project.nodes.take_b = take;
  await ProjectService.saveProject(project);

  const { code, needsDecision } = await move(['b'], car, 409);
  expect(code).toBe('cameras_change_place');
  expect(needsDecision).toEqual([expect.objectContaining({ planId: 'b', shot: 'b', cameras: [1], from: 'HALL', to: 'Car' })]);
  expect((await load()).nodes[sceneId].shotList![1].locationId).toBeUndefined();
  await move(['b'], car, 200, true);
  project = await load();
  expect(rehearsalChange(project, project.nodes[previsId], 'b')).toBe('none');
  expect(rehearsalChange(project, project.nodes[previsId], 'a')).toBe('current');
  expect(shotCameraOf(project, project.nodes[previsId], 'b')).toBeUndefined();
  expect(shotRehearsalState(project, project.nodes[shotId]).kind).toBe('outdated');
  expect(takeFlag(project.nodes[shotId], project.nodes.take_b)).toBe('camera_changed');
  expect(project.nodes.take_b.isStale).toBe(true);
  expect(resolveNodeAssets(project, shotId).map(entry => entry.asset.id)).toContain(car);

  // A light change here must not touch the shots elsewhere.
  await request('PATCH', `/nodes/${previsId}`, { lightRig: rig, locationId: car });
  project = await load();
  expect(rehearsalChange(project, project.nodes[previsId], 'a')).toBe('current');

  await move(['b'], undefined);
  project = await load();
  expect(shotCameraOf(project, project.nodes[previsId], 'b')?.changes).toEqual(changes);
  expect(rehearsalChange(project, project.nodes[previsId], 'b')).toBe('current');
});

it('asks before the script moves a scene away from its cameras, and names the shots that follow the scene', async () => {
  const { load, move, setBlocking, request, sceneId, previsId, scriptId, car } = await setup('scene moves');
  await setBlocking();
  await move(['d'], car);
  for (const id of ['a', 'b', 'd']) await request('POST', `/nodes/${previsId}/shots/${id}/cameras/in-use/approve`);
  const inCar = async (more = {}) => {
    const { artifacts } = (await load()).nodes[scriptId];
    return { artifacts: { scenes: artifacts.scenes!.map(scene => scene.id === 'hall' ? { ...scene, locationId: car } : scene) }, ...more };
  };
  const { code, needsDecision } = await request('PATCH', `/nodes/${scriptId}`, await inCar(), 409);
  expect(code).toBe('cameras_change_place');
  expect(needsDecision.map((item: { planId: string; scriptSceneId: string; cameras: number[] }) => [item.planId, item.scriptSceneId, item.cameras]))
    .toEqual([['a', 'hall', [1]], ['b', 'hall', [1]]]);
  expect(shotCameraOf(await load(), (await load()).nodes[previsId], 'a')).toBeDefined();

  await request('PATCH', `/nodes/${scriptId}`, await inCar({ moveCameras: true }));
  const project = await load();
  expect(shotCameraOf(project, project.nodes[previsId], 'a')).toBeUndefined();
  expect(shotCameraOf(project, project.nodes[previsId], 'd')).toBeDefined();
  expect(project.nodes[previsId].previsShots!.a.cameras).toHaveLength(1);
  expect(project.nodes[sceneId].shotList).toHaveLength(4);
  // Words that change nothing about the place never ask.
  const { artifacts } = project.nodes[scriptId];
  await request('PATCH', `/nodes/${scriptId}`, { artifacts: { scenes: artifacts.scenes!.map(scene => ({ ...scene, objective: 'Leave.' })) } });
});

it('stores the scene’s own place as none, refuses other assets and protects a place in use', async () => {
  const { load, move, request, setBlocking, sceneId, scriptId, car, badge } = await setup('guards');
  await move(['b'], hallOf(await load(), scriptId));
  expect((await load()).nodes[sceneId].shotList![1].locationId).toBeUndefined();
  await move(['b'], badge, 400);
  await move(['b'], 'missing', 400);
  await setBlocking(badge, hallSet, 400);
  await move(['b'], car);
  const refused = await request('DELETE', `/assets/${car}`, undefined, 409);
  expect(refused.needsDecision).toMatchObject([{ kind: 'shot', planId: 'b' }]);
  await move(['b'], undefined);
  await request('DELETE', `/assets/${car}`);
});
