import { expect, test } from 'vitest';
import { PerspectiveCamera } from 'three';
import type { CameraPath } from '../../src/domain/previs/camera.js';
import { createRehearsalTrajectory } from '../../src/domain/previs/trajectory.js';

const path: CameraPath = {
  easing: 'linear',
  keys: [
    { at: 0.25, position: [0,1,4], target: [0,1,0], fov: 40 },
    { at: 0.75, position: [4,1,4], target: [4,1,0], fov: 60 },
  ],
};

function pose(duration: number, t: number, source = path) {
  const camera = new PerspectiveCamera();
  const track = createRehearsalTrajectory('static', duration, '35mm', undefined, undefined, undefined,
    undefined, 16/9, undefined, source);
  const distance = track.evaluate(t, camera);
  return [camera.position.x, camera.fov, distance];
}

test('holds the first and last camera poses and interpolates aim and lens', () => {
  expect(pose(4,0)).toEqual([0,40,4]);
  expect(pose(4,2)).toEqual([2,50,4]);
  expect(pose(4,4)).toEqual([4,60,4]);
  expect(pose(4,2)).toEqual(pose(10,5));
});

test('easing follows shot time, including after a duration change', () => {
  const smooth = { ...path, easing: 'smooth' as const };
  expect(pose(4,1.5,smooth)).toEqual([0.625,43.125,4]);
  expect(pose(8,3,smooth)).toEqual(pose(4,1.5,smooth));
  expect(path.keys.map(key => key.at)).toEqual([0.25,0.75]);
});
