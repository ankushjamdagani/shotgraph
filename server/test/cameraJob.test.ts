import { afterEach, expect, it, vi } from 'vitest';
import type { PrevisLayout } from '../src/services/previsLayout.js';
import { ProjectService, type FilmProject } from '../src/services/projectService.js';
import { validateProject } from '../src/services/projectValidation.js';
import { addSet, writeSetPlan } from './helpers/setForFilm.js';
import { film, useApp } from './helpers/undoFilm.js';

/** What the model answers, decided by each test. */
const layout = vi.hoisted(() => ({ make: undefined as undefined | (() => Promise<unknown>) }));
vi.mock('../src/services/shotCamera/plan.js', () => ({
  planShotCamera: async () => ({ layout: await layout.make!(), missing: [], unplaced: [], problems: [] }),
}));
useApp();
afterEach(async () => (await import('../src/services/previsBatch.js')).clearPrevisBatchJobs());

const SCENE = 'node_scene_1', PREVIS = 'node_previs_1';
const mara = { objects: [{ name: 'Mara', shape: 'box', kind: 'actor', color: '#3366ff', position: [1, 0.9, 0], size: [0.5, 1.8, 0.4] }] } as unknown as PrevisLayout;

async function setUp() {
  const made = await film();
  const planId = (await made.load()).nodes[SCENE].shotList![0].id;
  await made.change((project) => addSet(project, 'loc_sample'));
  await writeSetPlan(made.projectRoot);
  const url = `/nodes/${PREVIS}/shots/${planId}`;
  const ok = async (sent: ReturnType<typeof made.me.send>, status = 200) => {
    const response = await sent;
    expect(response.statusCode, response.body).toBe(status);
    return response.json();
  };
  const { cameraId: one } = await ok(made.me.send('PATCH', `${url}/cameras/in-use`, { revision: (await made.load()).revision ?? 0, camera: { cameraMovement: 'orbit' } }));
  // It was set up in the set, so it can be approved.
  await made.change((project) => { project.nodes[PREVIS].previsShots![planId].cameras[0].stagedIn = { placeId: 'place-1', versionId: 'v1' }; });
  const shot = async () => (await made.load()).nodes[PREVIS].previsShots![planId];
  const done = async (jobId: string) => (await import('../src/services/previsBatch.js')).waitForPrevisBatchJob(jobId);
  let finish!: (value: unknown) => void, fail!: (error: Error) => void;
  layout.make = () => new Promise((resolve, reject) => { finish = resolve; fail = reject; });
  const start = async () => {
    const answer = await ok(made.me.send('POST', `${url}/cameras`, { fromPlan: true }));
    await vi.waitFor(() => expect(finish).toBeDefined());
    return answer as { cameraId: string; job: { id: string }; project: FilmProject };
  };
  return { ...made, planId, url, ok, one, shot, done, start, finish: (value: unknown = mara) => finish(value), fail: (error: Error) => fail(error) };
}

it('adds a camera at the click, and puts it in use once its job has filled it', async () => {
  const { start, shot, one, finish, done, load, ok, me, url } = await setUp();
  const { cameraId, job } = await start();
  expect(await shot()).toMatchObject({ inUse: one, lastNumber: 2, cameras: [{ id: one }, { id: cameraId, number: 2, making: job.id }] });
  await ok(me.send('POST', `${url}/cameras`, { fromPlan: true }), 422);
  await ok(me.send('POST', `${url}/cameras/${cameraId}/approve`), 422);
  finish();
  expect(await done(job.id)).toMatchObject({ status: 'complete' });
  const filled = (await shot()).cameras[1];
  expect(filled.making).toBeUndefined();
  expect(filled.changes).toBeDefined();
  expect((await shot()).inUse).toBe(cameraId);
  validateProject(await load());
});

it('leaves another pick made meanwhile in use', async () => {
  const { start, shot, one, finish, done, ok, me, url } = await setUp();
  const { cameraId: two } = await ok(me.send('POST', `${url}/cameras`, { copyOf: one }));
  const { job } = await start();
  await ok(me.send('POST', `${url}/cameras/${one}/use`));
  finish();
  await done(job.id);
  expect((await shot()).inUse).toBe(one);
  expect((await shot()).cameras.map(({ id }) => id)).toContain(two);
});

it('takes the camera out again when its job fails or is cancelled', async () => {
  const { start, shot, one, fail, done, ok, me } = await setUp();
  const failed = await start();
  fail(new Error('The model did not answer.'));
  expect(await done(failed.job.id)).toMatchObject({ status: 'failed', error: 'The model did not answer.' });
  expect((await shot()).cameras.map(({ id }) => id)).toEqual([one]);
  const cancelled = await start();
  await ok(me.send('POST', `/jobs/${cancelled.job.id}/cancel`));
  expect(await done(cancelled.job.id)).toMatchObject({ status: 'cancelled' });
  expect(await shot()).toMatchObject({ inUse: one, cameras: [{ id: one }] });
});

it('undoes the click while the camera is made, and stops the job', async () => {
  const { start, shot, one, done, me } = await setUp();
  const { job } = await start();
  expect((await me.step('undo')).statusCode).toBe(200);
  expect(await done(job.id)).toMatchObject({ status: 'cancelled' });
  expect(await shot()).toMatchObject({ inUse: one, cameras: [{ id: one }] });
  const redo = await me.step('redo');
  expect(redo.statusCode, redo.body).toBe(409);
  expect(redo.json().error).toContain('Make it again from the plan');
});

it('undoes the click after the job, unless somebody worked on the camera since', async () => {
  const { start, shot, one, finish, done, me, other, ok, url, load } = await setUp();
  const first = await start();
  finish();
  await done(first.job.id);
  expect((await me.step('undo')).statusCode).toBe(200);
  expect(await shot()).toMatchObject({ inUse: one, cameras: [{ id: one }] });
  expect((await me.step('redo')).statusCode).toBe(200);
  expect((await shot()).cameras[1]).toMatchObject({ id: first.cameraId, changes: {} });

  await ok(other.send('PATCH', `${url}/cameras/${first.cameraId}`, { revision: (await load()).revision, plannedDurationSec: 9 }));
  expect((await me.step('undo')).statusCode).toBe(409);
  expect((await shot()).cameras).toHaveLength(2);
});

it('drops a camera whose job ended with the server', async () => {
  const { start, shot, one, ok, me, url } = await setUp();
  await start();
  (await import('../src/services/previsBatch.js')).clearPrevisBatchJobs();
  await ok(me.send('POST', `${url}/cameras`, { copyOf: one }));
  expect((await shot()).cameras.map(({ number }) => number)).toEqual([1, 3]);
});

it('does not copy a camera that is still being made into a new Previs', async () => {
  const { start, finish, done, load, one } = await setUp();
  const { job, cameraId } = await start();
  const copy = await ProjectService.branchVersionNode(await load(), PREVIS, '', '');
  const planId = Object.keys(copy.previsShots!)[0];
  expect(copy.previsShots![planId].cameras.map(({ id }) => id)).toEqual([one]);
  expect(copy.previsShots![planId].approved).toBeUndefined();
  finish();
  await done(job.id);
  const project = await load();
  expect(project.nodes[copy.id].previsShots![planId].cameras).toHaveLength(1);
  expect(project.nodes[PREVIS].previsShots![planId].inUse).toBe(cameraId);
});

it('goes back to the camera that was in use at the click, not to the approved one', async () => {
  const { start, shot, one, finish, done, me, ok, url } = await setUp();
  await ok(me.send('POST', `${url}/cameras/${one}/approve`));
  const { cameraId: two } = await ok(me.send('POST', `${url}/cameras`, { copyOf: one }));
  const { job, cameraId } = await start();
  finish();
  await done(job.id);
  expect(await shot()).toMatchObject({ approved: one, inUse: cameraId });
  expect((await me.step('undo')).statusCode).toBe(200);
  expect(await shot()).toMatchObject({ approved: one, inUse: two });
});

it('brings a deleted shot back without the camera that was not finished', async () => {
  const { start, shot, one, finish, done, me, ok, load, change, planId } = await setUp();
  await change((project) => { project.nodes[SCENE].shotList!.push({ id: 'p2', label: 'Close', action: '', notes: '', duration: 2 }); });
  const { job, cameraId } = await start();
  await ok(me.send('DELETE', `/nodes/${SCENE}/shots/${planId}`, { revision: (await load()).revision ?? 0 }));
  expect(await shot()).toBeUndefined();
  finish();
  expect(await done(job.id)).toMatchObject({ status: 'cancelled' });
  const undone = await me.step('undo');
  expect(undone.statusCode, undone.body).toBe(200);
  expect((await shot()).cameras.map(({ id }) => id)).toEqual([one]);
  expect((await shot()).cameras.map(({ id }) => id)).not.toContain(cameraId);
  validateProject(await load());
});

it('does not fill a camera of a shot that moved to another place meanwhile', async () => {
  const { start, shot, one, finish, done, change, planId } = await setUp();
  const { job } = await start();
  await change((project) => {
    project.assets!.loc_other = { ...structuredClone(project.assets!.loc_sample), id: 'loc_other', name: 'Harbour' };
    project.nodes[SCENE].shotList!.find(({ id }) => id === planId)!.locationId = 'loc_other';
  });
  finish();
  expect(await done(job.id)).toMatchObject({ status: 'failed', error: expect.stringContaining('moved to another place') });
  expect((await shot()).cameras.map(({ id }) => id)).toEqual([one]);
});
