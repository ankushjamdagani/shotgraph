import { readFileSync } from 'node:fs';
import { Box3, PerspectiveCamera, Ray, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { isRod, planPrevisCamera, plannedScreenTravel, previsCutawayWalls, previsHoldsScreenDirection, resolvePrevisCameraSubjects, type CameraKeyframe } from '../../src/domain/previs/camera.js';
import { shotSpecFromPanel } from '../../src/domain/shotSpec.js';
import { samplePrevisObject } from '../../src/domain/previs/motion.js';
import { previsLayoutSchema, validatePrevisAgainstSpec, type PrevisLayout, type PrevisObject } from '../../src/services/previsLayout.js';

// "The Measured Ascent" panel 01 (WS, 24mm, static, eyeline L -> R): Arthur and Barnaby climb a spiral stair inside a
// walled tower with a central column. The planner used to put the lens in front of the tower, where the column
// hides the climbers mid-shot and a tread hides the cat at the end.
const layout = previsLayoutSchema.parse(JSON.parse(readFileSync(new URL('../fixtures/lighthouseStairPrevis.json', import.meta.url), 'utf8')));
const duration = 3;
const aspect = 16 / 9;

const box = (object: PrevisObject, progress: number) => {
  const { position } = samplePrevisObject(object, progress);
  return new Box3().setFromCenterAndSize(position, new Vector3(...object.size));
};

// Independent of the planner (balusters, being rods, excepted): a 3x3x3 grid of points inside each subject, seen when in frame and not behind a solid.
function visibility(frame: CameraKeyframe, subject: PrevisObject, progress: number) {
  const camera = new PerspectiveCamera(frame.fov, aspect, 0.1, 500);
  camera.position.set(...frame.position);
  camera.lookAt(...frame.target);
  camera.updateMatrixWorld();
  const cut = new Set(previsCutawayWalls(layout, camera.position, progress));
  const subjects = resolvePrevisCameraSubjects(layout);
  const solids = layout.objects.filter(object => !subjects.includes(object) && !cut.has(object) && !isRod(object)).map(object => box(object, progress));
  const { position, yaw } = samplePrevisObject(subject, progress);
  const ray = new Ray();
  const hit = new Vector3();
  let seen = 0;
  for (const x of [-0.4, 0, 0.4]) for (const y of [-0.4, 0, 0.4]) for (const z of [-0.4, 0, 0.4]) {
    const point = new Vector3(x * subject.size[0], y * subject.size[1], z * subject.size[2]).applyAxisAngle(new Vector3(0, 1, 0), yaw).add(position);
    const ndc = point.clone().project(camera);
    if (Math.abs(ndc.x) >= 1 || Math.abs(ndc.y) >= 1 || ndc.z >= 1) continue;
    const away = point.clone().sub(camera.position);
    const length = away.length();
    ray.set(camera.position, away.normalize());
    if (!solids.some(solid => ray.intersectBox(solid, hit) && hit.distanceTo(camera.position) < length - 0.05)) seen += 1;
  }
  return seen / 27;
}

describe('previs camera for a stair inside a walled tower', () => {
  const frames = planPrevisCamera(layout, 'static', duration, '24mm', aspect, 'wide_establishing')!;
  const subjects = resolvePrevisCameraSubjects(layout);
  const times = Array.from({ length: 9 }, (_, index) => index / 8);

  it('plans deterministically', () => {
    expect(planPrevisCamera(layout, 'static', duration, '24mm', aspect, 'wide_establishing')).toEqual(frames);
    expect(subjects.map(subject => subject.name)).toEqual(['Arthur', 'Barnaby']);
  });

  it('keeps both named subjects unoccluded and in frame at the start and the end', () => {
    for (const progress of [0, 1]) {
      const frame = frames.find(candidate => Math.abs(candidate.timeSec - progress * duration) < 1e-6)!;
      for (const subject of subjects) expect(visibility(frame, subject, progress), `${subject.name} at ${progress}`).toBeGreaterThanOrEqual(0.85);
    }
  });

  it('does not let the central column hide the climbers mid-shot', () => {
    for (const progress of times) {
      const frame = frames.reduce((nearest, candidate) =>
        Math.abs(candidate.timeSec - progress * duration) < Math.abs(nearest.timeSec - progress * duration) ? candidate : nearest);
      for (const subject of subjects) expect(visibility(frame, subject, progress), `${subject.name} at ${progress}`).toBeGreaterThanOrEqual(0.65);
    }
  });

  it('keeps the L -> R screen direction: both subjects move right across the frame', () => {
    const screenX = (progress: number, subject: PrevisObject) => {
      const frame = frames.find(candidate => Math.abs(candidate.timeSec - progress * duration) < 1e-6)!;
      const camera = new PerspectiveCamera(frame.fov, aspect, 0.1, 500);
      camera.position.set(...frame.position);
      camera.lookAt(...frame.target);
      camera.updateMatrixWorld();
      return samplePrevisObject(subject, progress).position.project(camera).x;
    };
    for (const subject of subjects) {
      const start = screenX(0, subject), end = screenX(1, subject);
      expect(end, subject.name).toBeGreaterThan(start + 0.1);
    }
  });

  it('pulls out only wild walls, never the column or the stair', () => {
    const frame = frames[0]!;
    const cut = previsCutawayWalls(layout, new Vector3(...frame.position), 0);
    expect(cut.length).toBeGreaterThan(0);
    expect(cut.every(object => object.kind === 'wall')).toBe(true);
    // A static camera keeps one set of cut walls for the whole shot: no wall pops in or out.
    const names = (progress: number) => previsCutawayWalls(layout, new Vector3(...frame.position), progress).map(object => object.name).sort();
    for (const progress of [0.25, 0.5, 0.75, 1]) expect(names(progress)).toEqual(names(0));
    // A reveal hides a subject behind a wall on purpose: nothing is cut then.
    const reveal = { ...layout, camera: { ...layout.camera!, reveal: { subject: 'Arthur', at: 0.5 } } } as PrevisLayout;
    expect(previsCutawayWalls(reveal, new Vector3(...frame.position), 0)).toEqual([]);
  });

  it('the spec check judges the planned camera: it passes this plan and catches one that crossed the line', () => {
    const spec = shotSpecFromPanel({ id: 'pnl-1', shotSize: 'WS', lens: '24mm', movement: 'Static', eyeline: 'L -> R' } as Parameters<typeof shotSpecFromPanel>[0]);
    expect(previsHoldsScreenDirection(layout, 'static', 'wide_establishing')).toBe(true);
    const check = (planned: CameraKeyframe[]) => validatePrevisAgainstSpec(layout, spec, {}, {
      holdsDirection: true, screenTravel: plannedScreenTravel(layout, planned),
    }).filter(issue => issue.code === 'screen_direction');
    expect(plannedScreenTravel(layout, frames)).toBeGreaterThan(0.02);
    expect(check(frames)).toEqual([]);
    // The first wild-wall planner put the lens behind the back wall: still "side: left" in the layout, but R -> L on screen.
    const crossed = frames.map(frame => ({ ...frame, position: [2.21, 5.43, -10.07] as CameraKeyframe['position'], target: [-0.1, 2.13, -1.28] as CameraKeyframe['target'] }));
    expect(layout.camera?.side).toBe('left');
    expect(check(crossed)).toHaveLength(1);
    expect(check(crossed)[0]!.message).toMatch(/right to left.*crossed the line/);
  });
});

