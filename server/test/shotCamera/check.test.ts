import { describe, expect, it } from 'vitest';
import type { PlacePlan, PlacePlanObject } from '../../src/domain/placePlan.js';
import type { CameraKeyframe } from '../../src/domain/previs/camera.js';
import { CameraSplineTrajectory } from '../../src/domain/previs/trajectory.js';
import type { ShotPlan } from '../../src/domain/storyboard.js';
import { cameraProblemWords, checkShotCamera } from '../../src/services/shotCamera/check.js';
import type { PrevisLayout, PrevisObject } from '../../src/services/previsLayout.js';

const box = (id: string, center: PlacePlanObject['center'], size: PlacePlanObject['size'], solid = true, turn = 0): PlacePlanObject =>
  ({ id, what: id, center, size, turn, solid, part: 'main' });
const wall = box('wall', [0, 1.5, 0], [6, 3, 0.1]);
const actor = (position: PrevisObject['position'], extra: Partial<PrevisObject> = {}): PrevisObject =>
  ({ name: 'Mara', kind: 'actor', shape: 'cylinder', color: '#888888', size: [0.5, 1.7, 0.36], position, ...extra });
const key = (timeSec: number, position: CameraKeyframe['position'], target: CameraKeyframe['target'] = [0, 1, -4]): CameraKeyframe => ({ timeSec, position, target, fov: 40 });
const away = [key(0, [3, 1.5, 8]), key(4, [3, 1.5, 8])];
function check({ objects = [wall], people = [] as PrevisObject[], camera, keys = away, plan = {}, linear = false }: {
  objects?: PlacePlanObject[]; people?: PrevisObject[]; camera?: Partial<NonNullable<PrevisLayout['camera']>>; keys?: CameraKeyframe[]; plan?: Partial<ShotPlan>; linear?: boolean;
}) {
  const set: PlacePlan = { name: 'Room', period: '', summary: '', area: { min: [-9, -9], max: [9, 9] }, objects, small: [], light: '', performers: [], shots: [] };
  return checkShotCamera({
    set, durationSec: 4, plan: { id: 'p', action: '', notes: '', ...plan } as ShotPlan, trajectory: new CameraSplineTrajectory(structuredClone(keys), 4, linear),
    layout: { objects: people, ...(camera ? { camera: { subjects: ['Mara'], angle: 'eye', side: 'front', ...camera } } : {}) },
  });
}

describe('the camera and solid things', () => {
  it('blocks a camera in a wall, and not one beside it or in something not solid', () => {
    const still = (z: number) => [key(0, [0, 1.5, z]), key(4, [0, 1.5, z])];
    expect(check({ keys: still(0.04) })).toEqual([{ severity: 'block', code: 'camera.in_solid', what: 'wall', atSec: 0 }]);
    expect(check({ keys: still(0.06) })).toEqual([]);
    expect(check({ keys: still(0.04), objects: [{ ...wall, solid: false }] })).toEqual([]);
  });

  it('blocks a camera that only passes through a thin wall between two samples, and says when', () => {
    const [problem, ...rest] = check({ keys: [key(0, [0, 1.5, 40]), key(4, [0, 1.5, -40])], linear: true });
    expect(rest).toEqual([]);
    expect(problem).toMatchObject({ code: 'camera.in_solid', what: 'wall' });
    expect(problem.atSec).toBeGreaterThan(1.9);
    expect(problem.atSec).toBeLessThan(2.3);
    expect(cameraProblemWords(problem)).toBe('The camera is inside or goes through the wall at 2.1 s.');
  });

  it('blocks a camera under the ground', () => {
    expect(check({ keys: [key(0, [3, 0.02, 8]), key(4, [3, 0.02, 8])] })[0]).toMatchObject({ code: 'camera.in_solid', what: 'ground' });
    expect(check({ keys: [key(0, [3, 0.04, 8]), key(4, [3, 0.04, 8])] })).toEqual([]);
  });
});

describe('people in the set', () => {
  const platform = box('platform', [0, 0.5, 5], [2, 1, 2]);
  it('allows feet 5 cm from what they stand on', () => {
    const on = (y: number) => check({ objects: [platform], people: [actor([0, y + 0.85, 5])] });
    expect(on(1.04)).toEqual([]);
    expect(on(1.06)).toEqual([{ severity: 'warn', code: 'feet.in_air', who: 'Mara', atSec: 0 }]);
    expect(check({ people: [actor([5, 0.85 + 0.04, 5])] })).toEqual([]);
  });

  it('lets somebody jump, ride in a vehicle or sit on a bench', () => {
    const jump = actor([5, 0.85, 5], { motion: [{ at: 0, position: [5, 0.85, 5] }, { at: 0.45, position: [5, 0.85, 5] }, { at: 0.5, position: [5, 1.4, 5] }, { at: 0.55, position: [5, 0.85, 5] }, { at: 1, position: [5, 0.85, 5] }] });
    expect(check({ people: [jump] })).toEqual([]);
    const van: PrevisObject = { name: 'Van', kind: 'vehicle', shape: 'box', color: '#888888', position: [5, 1.2, 5], size: [2, 2.4, 5] };
    expect(check({ people: [van, actor([5, 1.4, 5])] })).toEqual([]);
    const bench = box('bench', [0, 0.25, 5], [2, 0.5, 0.5]);
    expect(check({ objects: [bench], people: [actor([0, 0.3 + 0.85, 5], { stance: 'sit' })] })).toEqual([]);
  });

  it('warns of a way through a wall, and not of one past it or through a door', () => {
    const walk = (x: number) => [actor([x, 0.85, 3], { motion: [{ at: 0, position: [x, 0.85, 3] }, { at: 1, position: [x, 0.85, -3] }] })];
    expect(check({ people: walk(0) })).toEqual([expect.objectContaining({ severity: 'warn', code: 'path.through_wall', who: 'Mara', what: 'wall' })]);
    expect(check({ people: walk(3.2) })).toEqual([]);
    expect(check({ people: walk(0), objects: [box('front-door', [0, 1, 0], [0.9, 2, 0.1])] })).toEqual([]);
    expect(check({ people: [actor([0, 0.85, 0])] })[0]).toMatchObject({ code: 'path.through_wall' });
  });

  it('warns when the main person is hidden for more than half the shot', () => {
    const behind = [actor([0, 0.85, -4])];
    // The camera leaves the wall's shadow: later in one, sooner in the other.
    const move = (at: number) => [key(0, [0, 1.5, 4]), key(at, [0, 1.5, 4]), key(at + 0.01, [12, 1.5, 0.3]), key(4, [12, 1.5, 0.3])];
    expect(check({ people: behind, camera: {}, keys: move(2.4) })).toEqual([expect.objectContaining({ severity: 'warn', code: 'lead.hidden', who: 'Mara', what: 'wall' })]);
    expect(check({ people: behind, camera: {}, keys: move(1.6) })).toEqual([]);
    expect(check({ people: behind, camera: { reveal: { subject: 'Mara', at: 0.8 } }, keys: move(2.4) })).toEqual([]);
    expect(check({ people: behind, camera: { mount: 'pov' }, keys: move(2.4) })).toEqual([]);
  });
});
