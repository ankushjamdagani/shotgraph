import fs from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildProjectAsset } from '../../src/domain/assets.js';
import { placeFiles } from '../../src/domain/builtPlace.js';
import type { PlacePlan } from '../../src/domain/placePlan.js';
import { clearPrevisBatchJobs, waitForPrevisBatchJob } from '../../src/services/previsBatch.js';
import type { ShotCameraResult } from '../../src/services/shotCamera/plan.js';
import { seedPrevisShot } from '../../src/domain/rehearsalIntent.js';
import { addCamera, planFacts } from '../../src/domain/shotCameras.js';
import { shotLayout } from '../../src/domain/shotSet.js';
import { ProjectService } from '../../src/services/projectService.js';
import { film, useApp } from '../helpers/undoFilm.js';
import { makePlacePlan } from '../helpers/placeProject.js';

const planShotCamera = vi.hoisted(() => vi.fn());
vi.mock('../../src/services/shotCamera/plan.js', () => ({ planShotCamera }));
useApp();

const SCENE = 'node_scene_1', PREVIS = 'node_previs_1';
const made: ShotCameraResult = {
  layout: {
    objects: [{ name: 'Mara', kind: 'actor', shape: 'cylinder', color: '#75869b', size: [0.5, 1.7, 0.36], position: [0, 0.85, 0], facingDeg: 0 }],
    camera: { subjects: ['Mara'], angle: 'eye', side: 'front' },
  },
  missing: [], unplaced: [], problems: [],
};
beforeEach(() => { clearPrevisBatchJobs(); planShotCamera.mockReset().mockResolvedValue(made); });

/** The sample film with its first shot in a 3D set, and no camera yet. */
async function inSet(objects: PlacePlan['objects'] = []) {
  const sample = await film();
  const planId = (await sample.load()).nodes[SCENE].shotList![0].id;
  await sample.change((project) => {
    const at = '2026-01-01T00:00:00.000Z';
    project.assets!.yard = { ...buildProjectAsset({ id: 'yard', name: 'Yard', category: 'environment' }), builtPlaceId: 'place-1' };
    project.builtPlaces = { 'place-1': { id: 'place-1', name: 'Yard', versionId: 'v1', createdAt: at, updatedAt: at,
      versions: [{ id: 'v1', kind: 'plan', createdAt: at, cost: { draws: 1, triangles: 2, bytes: 3, lights: 1 } }] } };
    Object.assign(project.nodes[SCENE].shotList![0], { locationId: 'yard', noCamera: undefined });
    delete project.nodes[PREVIS].previsShots?.[planId];
  });
  const file = path.join(sample.projectRoot, placeFiles('place-1', 'v1').plan);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, gzipSync(JSON.stringify({ input: {}, plan: { ...makePlacePlan(), objects } })));
  const base = `/nodes/${PREVIS}/shots/${planId}/cameras`;
  const first = async () => (await sample.me.send('POST', base, { ifNone: true })).json();
  const shot = async () => (await sample.load()).nodes[PREVIS].previsShots?.[planId];
  return { ...sample, base, planId, first, shot };
}

describe('the first camera of a shot in a set', () => {
  it('is made once, also when two pages ask at the same time', async () => {
    const { first, shot, me } = await inSet();
    const answers = await Promise.all([first(), first()]);
    const jobs = answers.flatMap(({ job }) => job ? [job.id as string] : []);
    expect(jobs).toHaveLength(1);
    await waitForPrevisBatchJob(jobs[0]);
    expect(planShotCamera).toHaveBeenCalledTimes(1);
    const { cameras, inUse } = (await shot())!;
    expect(cameras).toHaveLength(1);
    expect(cameras[0]).toMatchObject({ id: inUse, stagedIn: { placeId: 'place-1', versionId: 'v1' } });
    expect(cameras[0].making).toBeUndefined();
    expect((await first()).job).toBeUndefined();
    expect((await me.history()).undo?.label ?? '').not.toMatch(/first camera/);
  });

  it('is not made for a shot that needs none, or where there is no set', async () => {
    const { first, change, shot } = await inSet();
    await change((project) => { project.nodes[SCENE].shotList![0].noCamera = true; });
    expect((await first()).job).toBeUndefined();
    await change((project) => { delete project.nodes[SCENE].shotList![0].noCamera; delete project.assets!.yard.builtPlaceId; });
    expect((await first()).job).toBeUndefined();
    expect(await shot()).toBeUndefined();
  });

  it('takes over a camera nobody worked on, from before the scene had a location', async () => {
    const { first, shot, change, planId } = await inSet();
    await change((project) => {
      const plan = project.nodes[SCENE].shotList![0];
      (project.nodes[PREVIS].previsShots ??= {})[planId] = { cameras: [], lastNumber: 0 };
      addCamera(project.nodes[PREVIS].previsShots![planId], { ...seedPrevisShot(plan, undefined, project.aspectRatio), locationId: '', madeFor: planFacts(plan) });
      plan.action = 'Mara runs for the gate.';
    });
    expect(await waitForPrevisBatchJob((await first()).job.id)).toMatchObject({ status: 'complete' });
    const { cameras } = (await shot())!;
    expect(cameras).toHaveLength(1);
    expect(cameras[0]).toMatchObject({ number: 1, locationId: 'yard', stagedIn: { placeId: 'place-1' }, madeFor: { action: 'Mara runs for the gate.' } });
  });

  it('is not made when the location loses its set while it is read', async () => {
    const { first, change, shot } = await inSet();
    const mutate = ProjectService.mutateProject.bind(ProjectService);
    const spy = vi.spyOn(ProjectService, 'mutateProject').mockImplementationOnce(async (...args) => {
      await change((project) => { delete project.assets!.yard.builtPlaceId; });
      return mutate(...args);
    });
    try { expect((await first()).job).toBeUndefined(); } finally { spy.mockRestore(); }
    expect(await shot()).toBeUndefined();
  });

  it('leaves no camera behind when it cannot be made', async () => {
    planShotCamera.mockRejectedValue(new Error('The model is away.'));
    const { first, shot } = await inSet();
    const { job } = await first();
    expect(await waitForPrevisBatchJob(job.id)).toMatchObject({ status: 'failed' });
    expect((await shot())?.cameras ?? []).toEqual([]);
  });
});

it('refuses to approve a camera that stands in something solid, and says in what', async () => {
  const { first, base, me } = await inSet([{ id: 'block', what: 'concrete block', center: [0, 5, 0], size: [40, 10, 40], turn: 0, solid: true, part: 'main' }]);
  await waitForPrevisBatchJob((await first()).job.id);
  const refused = await me.send('POST', `${base}/in-use/approve`, {});
  expect(refused.statusCode, refused.body).toBe(422);
  expect(refused.json()).toMatchObject({ issues: [expect.objectContaining({ code: 'camera.in_solid', severity: 'block' })], reasons: [expect.stringContaining('the block')] });
});

it('refuses to approve a camera whose set cannot be read', async () => {
  const { first, base, me, projectRoot } = await inSet();
  await waitForPrevisBatchJob((await first()).job.id);
  await fs.rm(path.join(projectRoot, placeFiles('place-1', 'v1').plan));
  const refused = await me.send('POST', `${base}/in-use/approve`, {});
  expect(refused.statusCode, refused.body).toBe(422);
  expect(refused.json().error).toContain('3D set of Yard could not be read');
});

it('keeps people where they were put in the set, and stops missing whoever has a place', async () => {
  planShotCamera.mockResolvedValue({ ...made, unplaced: [{ name: 'Tomas', suggest: [1, 0, 0] }] });
  const { first, base, me, shot, change, projectRoot } = await inSet();
  await change((project) => { project.nodes[PREVIS].previsBlocking = { objects: [{ ...made.layout.objects[0], id: 'mara', position: [7, 0.85, 7] }] }; });
  await waitForPrevisBatchJob((await first()).job.id);
  expect((await shot())!.cameras[0].unplaced).toHaveLength(1);
  const project = await ProjectService.loadProject(projectRoot, { trackOpened: false });
  const tomas = { ...made.layout.objects[0], name: 'Tomas', position: [1, 0.85, 0] as [number, number, number] };
  const saved = await me.send('PUT', `${base}/in-use/blocking`, { revision: project.revision ?? 0, blocking: { ...made.layout, objects: [...made.layout.objects, tomas] } });
  expect(saved.statusCode, saved.body).toBe(200);
  expect((await shot())!.cameras[0].unplaced).toBeUndefined();
  await change((fresh) => { fresh.nodes[PREVIS].previsBlocking = { objects: [] }; });
  const after = await ProjectService.loadProject(projectRoot, { trackOpened: false });
  const layout = shotLayout(after, after.nodes[PREVIS], after.nodes[SCENE].shotList, after.nodes[SCENE].shotList![0].id)!;
  expect(layout.objects.map(({ name, position }) => [name, position])).toEqual([['Mara', [0, 0.85, 0]], ['Tomas', [1, 0.85, 0]]]);
});

it('does without someone who has no place', async () => {
  planShotCamera.mockResolvedValue({ ...made, unplaced: [{ name: 'Tomas', suggest: [1, 0, 0] }, { name: 'Ines', suggest: [2, 0, 0] }] });
  const { first, base, me, shot, projectRoot } = await inSet();
  await waitForPrevisBatchJob((await first()).job.id);
  const leaveOut = async (name: string) => me.send('PATCH', `${base}/in-use`, { revision: (await ProjectService.loadProject(projectRoot, { trackOpened: false })).revision ?? 0, leaveOut: name });
  expect((await leaveOut('Tomas')).statusCode).toBe(200);
  expect((await shot())!.cameras[0].unplaced).toEqual([{ name: 'Ines', suggest: [2, 0, 0] }]);
  await leaveOut('Ines');
  expect((await shot())!.cameras[0].unplaced).toBeUndefined();
});

it('keeps an approved camera only while nothing in its set is in the way', async () => {
  const { first, base, me, projectRoot, shot } = await inSet();
  await waitForPrevisBatchJob((await first()).job.id);
  const approved = await me.send('POST', `${base}/in-use/approve`, {});
  expect(approved.statusCode, approved.body).toBe(200);
  const id = (await shot())!.approved!;
  const block = { id: 'block', what: 'concrete block', center: [0, 5, 0], size: [40, 10, 40], turn: 0, solid: true, part: 'main' };
  await fs.writeFile(path.join(projectRoot, placeFiles('place-1', 'v1').plan), gzipSync(JSON.stringify({ input: {}, plan: { ...makePlacePlan(), objects: [block] } })));
  const kept = await me.send('POST', `${base}/${id}/keep`, {});
  expect(kept.statusCode, kept.body).toBe(422);
  expect(kept.json().reasons).toEqual([expect.stringContaining('the block')]);
});
