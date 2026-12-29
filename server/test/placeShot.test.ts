import { cameraOf, oneCamera } from './helpers/cameras.js';
import { expect, it, vi } from 'vitest';
import { placeShotInSet, setOfShot } from '../src/services/placeShot.js';
import { placeProject } from './helpers/placeProject.js';

it('places a shot and records its set', () => {
  const { project, previs, scene, plan, set } = placeProject();
  expect(placeShotInSet(project, previs, scene, plan, set)).toEqual({ placed: true });
  expect(cameraOf(previs.previsShots![plan.id])).toMatchObject({
    stagedIn: { placeId: set.placeId, versionId: 'v1' }, camera: { path: { keys: expect.any(Array) } },
  });
});

it('distinguishes an unreadable plan from a missing set', async () => {
  const { project, scene, plan } = placeProject();
  const read = vi.fn(async () => undefined);
  expect(await setOfShot(project, scene, plan, read)).toEqual({ placeId: 'place-1', versionId: 'v1' });
  delete project.builtPlaces;
  expect(await setOfShot(project, scene, plan, read)).toBeUndefined();
  expect(read).toHaveBeenCalledTimes(1);
});

it('leaves no record when the set cannot supply a camera', () => {
  const { project, previs, scene, plan, set } = placeProject();
  delete previs.previsShots;
  const place = () => placeShotInSet(project, previs, scene, plan, set);
  set.plan.shots[0].camera = [];
  expect(place()).toEqual({ placed: false, reason: 'set.no_camera_keys' });
  set.plan.shots = [];
  expect(place()).toEqual({ placed: false, reason: 'set.shot_missing' });
  expect(previs.previsShots).toBeUndefined();
});

it('protects handmade layouts and gives approval priority over prior placement', () => {
  const { project, previs, scene, plan, set } = placeProject();
  const place = (replace = false) => placeShotInSet(project, previs, scene, plan, set, { replace });
  previs.previsShots = { [plan.id]: oneCamera({ changes: { hidden: ['lamp'] } }) };
  expect(place()).toEqual({ placed: false, reason: 'already.has_changes' });
  expect(place(true)).toEqual({ placed: true });
  const shot = previs.previsShots![plan.id];
  // The camera made by hand stays; the placed one stands beside it.
  expect(shot.cameras.map(({ number, changes, stagedIn }) => [number, changes?.hidden?.includes('lamp') ?? false, Boolean(stagedIn)])).toEqual([[1, true, false], [2, false, true]]);
  expect(shot.inUse).toBe(shot.cameras[1].id);
  shot.cameras[1].approvedRehearsal = { id: 'approved' } as never;
  const approved = shot.approved = shot.inUse;
  expect(place()).toEqual({ placed: false, reason: 'camera.approved' });
  expect(shot.approved).toBeDefined();
  expect(place(true)).toEqual({ placed: true });
  expect(shot.approved).toBe(approved);
  expect(shot.cameras).toHaveLength(3);
  expect(shot.inUse).toBe(shot.cameras[2].id);
});
