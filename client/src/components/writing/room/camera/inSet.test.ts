import { expect, it } from 'vitest';
import type { PlacePlan } from '../../../../../../server/src/domain/placePlan';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import type { CameraPath } from '../../../../../../server/src/domain/previs/camera';
import { createRehearsalTrajectory } from '../../../../../../server/src/domain/previs/trajectory';
import { checkShotCamera } from '../../../../../../server/src/services/shotCamera/check';
import type { PrevisLayout } from '../../../../../../server/src/services/previsLayout';
import { moveOut, outOfPicture } from './inSet';

const wall = (z: number) => ({ id: 'wall', what: 'wall', center: [0, 1.5, z], size: [8, 3, 0.4], turn: 0, solid: true, part: 'wall' });
const held = (...objects: object[]) => ({
  layout: { objects: [] }, set: { area: { min: [-9, -9], max: [9, 9] }, objects } as unknown as PlacePlan,
  plan: { id: 'a', action: '', notes: '' } as ShotPlan, durationSec: 4,
});
const along = (path: CameraPath) => createRehearsalTrajectory('static', 4, '35mm', undefined, undefined, 'MS', undefined, 16 / 9, undefined, path);
const back: CameraPath = { easing: 'linear', keys: [
  { at: 0, position: [0, 1.6, 5], target: [0, 1.6, 0], fov: 40 }, { at: 1, position: [0, 1.6, 6], target: [0, 1.6, 0], fov: 40 },
] };

it('pulls a camera out of a wall and keeps where it looks', () => {
  const set = held(wall(6)), clear = moveOut(set, along(back), along)!;
  expect(checkShotCamera({ ...set, trajectory: along(clear) })).toEqual([]);
  expect(clear.keys.at(-1)!.position[2]).toBeLessThan(5.8);
  expect(clear.keys.at(-1)!.position[2]).toBeGreaterThan(5);
  expect(clear.keys.map(({ target }) => target)).toEqual(back.keys.map(({ target }) => target));
});
it('offers nothing when the camera is clear or no way out exists', () => {
  expect(moveOut(held(wall(-6)), along(back), along)).toBeUndefined();
  expect(moveOut(held({ ...wall(3), size: [8, 3, 9] }), along(back), along)).toBeUndefined();
});

it('says who leaves the picture of a still camera, which stays as close as asked', () => {
  const mara = (far: number) => ({
    objects: [{ name: 'Mara', kind: 'actor', shape: 'cylinder', color: '#75869b', size: [0.5, 1.7, 0.36], position: [-far, 0.85, 0], facingDeg: 90,
      ...(far ? { motion: [{ at: 0, position: [-far, 0.85, 0] }, { at: 1, position: [far, 0.85, 0] }] } : {}) }],
    camera: { subjects: ['Mara'], angle: 'eye', side: 'left', fill: 1.8 },
  }) as PrevisLayout;
  const seen = (far: number, move: 'static' | 'tracking') => {
    const layout = mara(far);
    return outOfPicture(layout, createRehearsalTrajectory(move, 4, '35mm', undefined, undefined, 'medium_shot', layout, 9 / 16), 9 / 16, 4);
  };
  expect(seen(1, 'static')).toEqual({ who: 'Mara', atSec: 0 });
  expect(seen(1, 'tracking')).toBeUndefined();
  expect(seen(0, 'static')).toBeUndefined();
});
