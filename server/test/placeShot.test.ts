import { expect, it, vi } from 'vitest';
import { keepsItsCamera, putCameraInSet, setOfShot } from '../src/services/placeShot.js';
import { cameraOf, oneCamera } from './helpers/cameras.js';
import { placeProject } from './helpers/placeProject.js';

const made = {
  layout: {
    objects: [{ name: 'Bob', kind: 'actor' as const, shape: 'cylinder' as const, color: '#75869b', size: [0.5, 1.8, 0.35] as [number, number, number], position: [4, 0.9, 1] as [number, number, number] }],
    camera: { subjects: ['Bob'], angle: 'eye' as const, side: 'front' as const },
  },
  missing: [], unplaced: [], problems: [],
};

it('writes a camera that inherits no scenery from the scene\'s stage', async () => {
  const { project, previs, plan, set } = placeProject();
  previs.previsShots = { [plan.id]: oneCamera({ camera: { path: { easing: 'linear', keys: [{ at: 0, position: [0, 1, 2], target: [0, 1, 0], fov: 45 }] } }, unplaced: [{ name: 'Alice', suggest: [0, 0, 0] }] }) };
  putCameraInSet(project, previs.id, plan.id, 'cam_1', set, { ...made, missing: [{ name: 'Swing' }] });
  const camera = cameraOf(previs.previsShots[plan.id]);
  expect(camera).toMatchObject({ stagedIn: { placeId: 'place-1', versionId: 'v1' }, missing: [{ name: 'Swing' }] });
  expect(camera.camera?.path).toBeUndefined();
  expect(camera.unplaced).toBeUndefined();
  const { shotLayout } = await import('../src/domain/shotSet.js');
  const scene = project.nodes[previs.parentId!];
  expect(shotLayout(project, previs, scene.shotList, plan.id)!.objects.map(({ name }) => name)).toEqual(['Bob']);
});

it('distinguishes an unreadable plan from a missing set', async () => {
  const { project, scene, plan } = placeProject();
  const read = vi.fn(async () => undefined);
  expect(await setOfShot(project, scene, plan, read)).toEqual({ placeId: 'place-1', versionId: 'v1' });
  delete project.builtPlaces;
  expect(await setOfShot(project, scene, plan, read)).toBeUndefined();
  expect(read).toHaveBeenCalledTimes(1);
});

it('keeps cameras somebody placed, moved or approved, and gives approval priority', () => {
  const { project, previs, plan } = placeProject();
  const kept = (camera: Parameters<typeof oneCamera>[0], replace = false) => {
    previs.previsShots = { [plan.id]: oneCamera(camera) };
    if (camera?.approvedRehearsal) previs.previsShots[plan.id].approved = 'cam_1';
    return keepsItsCamera(project, previs, plan.id, replace);
  };
  const stagedIn = { placeId: 'place-1', versionId: 'v1' };
  expect(kept({})).toBeUndefined();
  expect(kept({ stagedIn })).toBe('camera.placed');
  expect(kept({ changes: { hidden: ['lamp'] } })).toBe('already.has_changes');
  expect(kept({ camera: { path: { easing: 'linear', keys: [{ at: 0, position: [0, 1, 2], target: [0, 1, 0], fov: 45 }] } } })).toBe('camera.custom');
  expect(kept({ stagedIn, approvedRehearsal: { id: 'approved' } as never })).toBe('camera.approved');
  expect(kept({ stagedIn }, true)).toBeUndefined();
  expect(kept({ approvedRehearsal: { id: 'approved' } as never }, true)).toBe('camera.approved');
});
