import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildProjectAsset } from '../../src/domain/assets.js';
import { seedPrevisShot } from '../../src/domain/rehearsalIntent.js';
import { rehearsalChange } from '../../src/domain/shotRehearsal.js';
import { shotLayout } from '../../src/domain/shotSet.js';
import { clearPrevisBatchJobs, waitForPrevisBatchJob } from '../../src/services/previsBatch.js';
import { ProjectService } from '../../src/services/projectService.js';
import { addSet, writeSetPlan } from '../helpers/setForFilm.js';
import { film, useApp } from '../helpers/undoFilm.js';

const planShotCamera = vi.hoisted(() => vi.fn());
vi.mock('../../src/services/shotCamera/plan.js', async (original) => ({ ...await original<object>(), planShotCamera }));
useApp();
beforeEach(() => { clearPrevisBatchJobs(); planShotCamera.mockReset(); });

const SCENE = 'node_scene_1', PREVIS = 'node_previs_1';

/** The sample film with a shot at a location that has no set and no camera, and two people in it. */
async function bare() {
  const made = await film();
  const planId = (await made.load()).nodes[SCENE].shotList![0].id;
  await made.change((project) => {
    delete project.nodes[PREVIS].previsShots?.[planId];
    delete project.nodes[PREVIS].previsBlocking;
    for (const [id, name] of [['mara', 'Mara'], ['tomas', 'Tomas']]) project.assets![id] = buildProjectAsset({ id, name, category: 'character' });
    project.nodes[SCENE].assetBindings = [{ assetId: 'mara' }, { assetId: 'tomas' }];
    Object.assign(project.nodes[SCENE].shotList![0], { locationId: 'loc_sample', noCamera: undefined });
  });
  const url = `/nodes/${PREVIS}/shots/${planId}`;
  const send = async (method: 'POST' | 'PATCH', path: string, body: object = {}, status = 200) => {
    const answer = await made.me.send(method, url + path, body);
    expect(answer.statusCode, answer.body).toBe(status);
    return answer.json();
  };
  const shot = async () => (await made.load()).nodes[PREVIS].previsShots![planId];
  const layout = async (cameraId: string) => {
    const project = await made.load();
    return shotLayout(project, project.nodes[PREVIS], project.nodes[SCENE].shotList, planId, cameraId);
  };
  const change = async (cameraId?: string) => { const project = await made.load(); return rehearsalChange(project, project.nodes[PREVIS], planId, cameraId); };
  return { ...made, planId, send, shot, layout, change };
}

describe('a camera set up by hand', () => {
  it('stands the cast in a row on a plain floor, without a model', async () => {
    const { send, shot, layout, load, planId } = await bare();
    const { cameraId } = await send('POST', '/cameras', { byHand: true });
    const [camera] = (await shot()).cameras;
    expect(camera).toMatchObject({ id: cameraId, floor: true, locationId: 'loc_sample' });
    expect(camera.stagedIn).toBeUndefined();
    const plan = (await load()).nodes[SCENE].shotList!.find(({ id }) => id === planId)!;
    expect(camera.camera).toMatchObject({ shotType: seedPrevisShot(plan, undefined, '16:9').camera.shotType });
    const { objects, camera: framing } = (await layout(cameraId))!;
    expect(objects.map(({ name }) => name)).toEqual(expect.arrayContaining(['Mara', 'Tomas']));
    expect(new Set(objects.map(({ position }) => position[0])).size).toBe(objects.length);
    expect(framing!.subjects.length).toBeGreaterThan(0);
    expect(planShotCamera).not.toHaveBeenCalled();
    // Asked again, the same camera is there.
    expect((await send('POST', '/cameras', { byHand: true })).cameraId).toBe(cameraId);
  });

  it('counts until its location has a set, and then cannot be kept or approved', async () => {
    const { send, change, shot, projectRoot } = await bare();
    const { cameraId } = await send('POST', '/cameras', { byHand: true });
    await send('POST', `/cameras/${cameraId}/approve`);
    expect(await change(cameraId)).toBe('current');
    const { approvedRehearsal } = (await shot()).cameras[0];

    await ProjectService.mutateProject(projectRoot, (project) => { addSet(project, 'loc_sample'); });
    await writeSetPlan(projectRoot);
    expect(await change(cameraId)).toBe('scene');
    expect((await send('POST', `/cameras/${cameraId}/keep`, {}, 422)).error).toContain('not in the 3D set');
    expect((await send('POST', `/cameras/${cameraId}/approve`, {}, 422)).error).toContain('not in the 3D set');
    expect((await shot()).cameras[0].approvedRehearsal).toEqual(approvedRehearsal);
  });

  it('is placed in the set with its size, side, height, lens and move', async () => {
    const { send, shot, layout, projectRoot } = await bare();
    const { cameraId } = await send('POST', '/cameras', { byHand: true });

    const settings = { ...(await shot()).cameras[0].camera, shotType: 'close_up', lensFocalLength: '85mm', cameraMovement: 'orbit', cameraOffset: [1, 0, 0] };
    await send('PATCH', `/cameras/${cameraId}`, { revision: (await ProjectService.loadProject(projectRoot)).revision, camera: settings, plannedDurationSec: 6 });
    await ProjectService.mutateProject(projectRoot, (project) => { addSet(project, 'loc_sample'); });
    await writeSetPlan(projectRoot);
    const floor = (await layout(cameraId))!;
    planShotCamera.mockResolvedValue({ layout: floor, missing: [], unplaced: [], problems: [] });
    const { job } = await send('POST', '/cameras', { fromPlan: true, like: cameraId });
    expect(await waitForPrevisBatchJob(job.id)).toMatchObject({ status: 'complete' });
    expect(planShotCamera).toHaveBeenCalledWith(expect.objectContaining({ keep: { side: floor.camera!.side, angle: floor.camera!.angle } }));
    const [, placed] = (await shot()).cameras;
    expect(placed).toMatchObject({
      stagedIn: { placeId: 'place-1', versionId: 'v1' }, plannedDurationSec: 6,
      camera: { shotType: 'close_up', lensFocalLength: '85mm', cameraMovement: 'orbit' },
    });
    expect(placed.floor).toBeUndefined();
    expect(placed.camera!.cameraOffset).toBeUndefined();
  });

  it('takes over the framing of a sketch, with a model that takes pictures', async () => {
    const { send, shot, layout, projectRoot, planId } = await bare();
    const { cameraId } = await send('POST', '/cameras', { byHand: true });
    const floor = (await layout(cameraId))!;
    const frame = { id: 'sketch-1', mediaUrl: 'assets/storyboard/sketch-1.png', source: 'imported', createdAt: '2026-12-31T00:00:00.000Z' };
    await ProjectService.mutateProject(projectRoot, (project) => { Object.assign(project.nodes[SCENE].shotList!.find(({ id }) => id === planId)!, { frame }); });
    const ask = (framing: object, status?: number) => send('POST', '/cameras', { fromPlan: true, framing: { sketchId: frame.id, engine: 'codex-cli', ...framing } }, status);

    expect((await ask({}, 422)).error).toContain('no 3D set');
    await ProjectService.mutateProject(projectRoot, (project) => { addSet(project, 'loc_sample'); });
    await writeSetPlan(projectRoot);
    expect((await ask({ engine: 'claude-cli' }, 422)).error).toContain('no pictures');
    expect((await ask({ sketchId: 'gone' }, 404)).error).toContain('gone');
    expect((await shot()).cameras).toHaveLength(1);

    planShotCamera.mockResolvedValue({ layout: floor, missing: [], unplaced: [], problems: [], sketched: true });
    const { job } = await ask({});
    expect(await waitForPrevisBatchJob(job.id)).toMatchObject({ status: 'complete' });
    expect(planShotCamera).toHaveBeenLastCalledWith(expect.objectContaining({ framing: { path: frame.mediaUrl, engine: 'codex-cli' } }));
    expect((await shot()).cameras.map(({ id }) => id)).toEqual([cameraId, expect.any(String)]);

    // A camera that does not follow the sketch is not what was asked for.
    planShotCamera.mockResolvedValue({ layout: floor, missing: [], unplaced: [], problems: [] });
    const second = await ask({});
    expect(await waitForPrevisBatchJob(second.job.id)).toMatchObject({ status: 'failed', error: expect.stringContaining('framing of the sketch') });
    expect((await shot()).cameras).toHaveLength(2);
  });

  it('stands in the set when there is one, and asks for the set again when that has no plan', async () => {
    const { send, shot, layout, projectRoot, me, load, planId } = await bare();

    await ProjectService.mutateProject(projectRoot, (project) => { addSet(project, 'loc_sample'); });
    expect((await send('POST', '/cameras', { byHand: true }, 422)).error).toContain('has no plan');
    const batch = await me.send('POST', `/nodes/${SCENE}/previs-batch`, { revision: (await load()).revision ?? 0, planIds: [planId], overwrite: true });
    expect([batch.statusCode, batch.json()]).toMatchObject([409, { code: 'sets_missing', needsDecision: [{ locationId: 'loc_sample' }] }]);
    expect(await send('POST', '/cameras', { ifNone: true }, 409)).toMatchObject({ code: 'sets_missing', needsDecision: [{ locationId: 'loc_sample' }] });
    await writeSetPlan(projectRoot);
    const { cameraId } = await send('POST', '/cameras', { byHand: true });
    expect((await shot()).cameras[0]).toMatchObject({ stagedIn: { placeId: 'place-1' } });
    expect((await shot()).cameras[0].floor).toBeUndefined();
    await ProjectService.mutateProject(projectRoot, (project) => {
      project.builtPlaces!.other = { ...structuredClone(project.builtPlaces!['place-1']), id: 'other' };
      project.assets!.loc_sample.builtPlaceId = 'other';
    });
    // The location was given another set, so this camera has to be placed in that one.
    expect((await send('POST', `/cameras/${cameraId}/approve`, {}, 422)).error).toContain('not in the 3D set');
    expect((await layout(cameraId))!.objects.length).toBeGreaterThan(0);
  });
});
