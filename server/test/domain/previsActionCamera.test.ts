import { describe, expect, test } from 'vitest';
import { Box3, PerspectiveCamera, Ray, Vector3 } from 'three';
import { parseRehearsalMove, storyboardRehearsalCamera } from '../../src/domain/rehearsalIntent.js';
import { planPrevisCamera } from '../../src/domain/previs/camera.js';
import { CameraSplineTrajectory, createRehearsalTrajectory } from '../../src/domain/previs/trajectory.js';
import { completePrevisCamera, normalizeGeneratedPrevis, previsLayoutSchema, type PrevisLayout } from '../../src/services/previsLayout.js';
import { plannedPanelCount } from '../../src/skills/storyboard/shotListPlanner.js';
import { samplePrevisObject } from '../../src/domain/previs/motion.js';

const chase: PrevisLayout = {
  camera: { subjects: ['Hero car', 'Armored truck'], angle: 'low', side: 'rear_three_quarter', follow: true },
  objects: [
    { name: 'Highway', kind: 'road', shape: 'box', color: '#1f2226', position: [0, 0.05, 150], size: [14, 0.1, 400] },
    {
      name: 'Hero car', kind: 'vehicle', shape: 'box', color: '#111111', position: [0, 0.7, 0], size: [1.9, 1.3, 4.6],
      motion: [{ at: 0, position: [-3, 0.7, 0] }, { at: 1, position: [-1, 0.7, 220] }],
    },
    {
      name: 'Armored truck', kind: 'vehicle', shape: 'box', color: '#555555', position: [0, 1.6, 20], size: [2.5, 3.2, 8],
      motion: [{ at: 0, position: [2, 1.6, 20] }, { at: 1, position: [2, 1.6, 230] }],
    },
  ],
};

describe('action camera vocabulary', () => {
  test('maps free-text action movements onto previs moves instead of static', () => {
    expect(parseRehearsalMove('Whip Pan')).toBe('whip_pan');
    expect(parseRehearsalMove('Crash Zoom')).toBe('crash_zoom');
    expect(parseRehearsalMove('FPV Drone Dive')).toBe('drone_dive');
    expect(parseRehearsalMove('Car Mount')).toBe('chase');
    expect(parseRehearsalMove('Dolly')).toBe('tracking');
    expect(parseRehearsalMove('Dolly Zoom')).toBe('dolly_zoom');
    expect(parseRehearsalMove('Push-In')).toBe('push_in');
    expect(parseRehearsalMove('something odd')).toBe('static');
    expect(storyboardRehearsalCamera({ id: 'p', label: 'P', action: '', notes: '', duration: 2, movement: 'Snap zoom' } as never).cameraMovement)
      .toBe('crash_zoom');
  });

  test('accepts long roads and fast vehicles in the layout schema', () => {
    expect(() => previsLayoutSchema.parse(chase)).not.toThrow();
  });

  test('infers car rigs, dutch roll and shake from storyboard notes', () => {
    const layout = completePrevisCamera(chase, 'Front bumper cam aimed at the truck, dutch angle, heavy shake on impact', 'chase', 'Hero car closes on Armored truck');
    expect(layout.camera?.mount).toBe('front_bumper');
    expect(layout.camera?.roll).toBe(18);
    expect(layout.camera?.shake).toBe(0.5);
    expect(layout.camera?.follow).toBe(true);
  });

  test('a mounted camera rides with its vehicle and aims at the second subject', () => {
    const layout: PrevisLayout = { ...chase, camera: { ...chase.camera!, mount: 'front_bumper', shake: 0 } };
    const keys = planPrevisCamera(layout, 'chase', 4, '24mm', 16 / 9)!;
    const hero = chase.objects[1];
    for (const t of [0, 0.5, 1]) {
      const key = keys.find(frame => Math.abs(frame.timeSec - t * 4) < 1e-6)!;
      const car = samplePrevisObject(hero, t).position;
      expect(new Vector3(...key.position).distanceTo(car)).toBeLessThan(4);
      const truck = samplePrevisObject(chase.objects[2], t).position;
      expect(key.target).toEqual(truck.toArray());
    }
  });

  test('crash zoom narrows the field of view sharply mid-shot', () => {
    const keys = planPrevisCamera({ ...chase, camera: { ...chase.camera!, follow: false } }, 'crash_zoom', 3, '35mm', 16 / 9)!;
    const first = keys[0].fov;
    const last = keys[keys.length - 1].fov;
    expect(last).toBeLessThan(first * 0.5);
    const beforeSlam = keys.filter(frame => frame.timeSec < 3 * 0.35);
    expect(beforeSlam.every(frame => Math.abs(frame.fov - first) < 1e-6)).toBe(true);
  });

  test('drone dive descends from high above to near road level', () => {
    const keys = planPrevisCamera(chase, 'drone_dive', 4, '24mm', 16 / 9)!;
    const heightAboveCar = (index: number) => keys[index].position[1];
    expect(heightAboveCar(0)).toBeGreaterThan(8);
    expect(heightAboveCar(keys.length - 1)).toBeLessThan(3);
  });

  test('roll and shake are deterministic and applied by the trajectory', () => {
    const layout: PrevisLayout = { ...chase, camera: { ...chase.camera!, roll: 20, shake: 0.6 } };
    const a = planPrevisCamera(layout, 'chase', 4, '24mm', 16 / 9)!;
    const b = planPrevisCamera(layout, 'chase', 4, '24mm', 16 / 9)!;
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(90);
    expect(a.some(frame => frame.roll && Math.abs(frame.roll - 20) > 0.1)).toBe(true);

    const trajectory = new CameraSplineTrajectory([
      { timeSec: 0, position: [0, 1, 5], target: [0, 1, 0], fov: 40, roll: 30 },
      { timeSec: 1, position: [0, 1, 5], target: [0, 1, 0], fov: 40, roll: 30 },
    ], 1, true);
    const camera = new PerspectiveCamera();
    trajectory.evaluate(0.5, camera);
    const cameraUp = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    expect(cameraUp.y).toBeCloseTo(Math.cos(Math.PI / 6), 5);
  });

  test('only a right pan follows a car passing to the right', () => {
    const car: PrevisLayout = {
      camera: { subjects: ['Hero car'], angle: 'eye', side: 'front', travel: 'L->R', follow: true },
      objects: [{ ...chase.objects[1], motion: [{ at: 0, position: [0, 0.7, 0] }, { at: 1, position: [6, 0.7, 0] }] }],
    };
    for (const move of ['pan_right', 'pan_left', 'tilt_down'] as const) {
      const frames = planPrevisCamera(car, move, 4, '35mm', 16 / 9)!;
      const last = frames.at(-1)!;
      expect(last.position).toEqual(frames[0].position);
      if (move === 'pan_right') expect(last.target[0]).toBeCloseTo(6);
      if (move === 'pan_left') expect(last.target[0]).toBeLessThan(frames[0].target[0]);
      if (move === 'tilt_down') expect(last.target[1]).toBeLessThan(frames[0].target[1]);
    }
  });

  test('whip pan holds away from the subject then lands on it', () => {
    const static_ = createRehearsalTrajectory('whip_pan', 3, '35mm', undefined, undefined, 'medium_shot', chase);
    const camera = new PerspectiveCamera();
    const hero = (t: number) => samplePrevisObject(chase.objects[1], t).position;
    const lookError = (t: number) => {
      static_.evaluate(t * 3, camera);
      const forward = new Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      return forward.angleTo(hero(t).sub(camera.position));
    };
    expect(lookError(0.1)).toBeGreaterThan(0.5);
    expect(lookError(0.9)).toBeLessThan(0.3);
  });

  test('turns roads given long along X so lanes run the way traffic drives', () => {
    const layout = normalizeGeneratedPrevis({ objects: [
      { name: 'Highway', kind: 'road', shape: 'box', color: '#1f2226', position: [0, 0.05, 0], size: [360, 0.1, 12] },
    ] });
    expect(layout.objects[0].size).toEqual([12, 0.1, 360]);
    expect(layout.objects[0].facingDeg).toBe(90);
  });

  test('an interior rig aimed at the driver sits on the dash facing them', () => {
    const driver = { name: 'Kael', kind: 'actor' as const, shape: 'box' as const, color: '#333333', position: [-3.3, 0.8, 0] as [number, number, number], size: [0.55, 1.15, 0.55] as [number, number, number],
      motion: [{ at: 0, position: [-3.3, 0.8, 0] as [number, number, number] }, { at: 1, position: [-1.3, 0.8, 220] as [number, number, number] }] };
    const layout: PrevisLayout = { objects: [chase.objects[1], driver], camera: { subjects: ['Hero car', 'Kael'], angle: 'eye', side: 'front', mount: 'interior', shake: 0 } };
    const keys = planPrevisCamera(layout, 'handheld', 4, '35mm', 16 / 9)!;
    const mid = keys.find(frame => Math.abs(frame.timeSec - 2) < 1e-6)!;
    const face = samplePrevisObject(driver, 0.5).position;
    const gap = new Vector3(...mid.position).distanceTo(face);
    expect(gap).toBeGreaterThan(0.5);
    expect(gap).toBeLessThan(1.2);
    expect(mid.position[2]).toBeGreaterThan(face.z);
  });

  test('shot plan count follows the director and the pace of the scene', () => {
    expect(plannedPanelCount({ instruction: 'crazy angles, 6-8 short panels' })).toBe(7);
    expect(plannedPanelCount({ instruction: 'give me 5 panels' })).toBe(5);
    expect(plannedPanelCount({ scene: { slugline: '', objective: 'High-speed chase on the highway', targetDurationSec: 10 } })).toBe(6);
    expect(plannedPanelCount({ scene: { slugline: '', objective: 'Two friends talk over coffee', targetDurationSec: 14 } })).toBe(4);
    expect(plannedPanelCount({ targetPanels: 2, instruction: '8 panels' })).toBe(2);
    expect(plannedPanelCount({})).toBe(4);
  });

  test('a side rig blocked by its own car or traffic moves to a clear side', () => {
    // Facing +Z, the rig's right is -X, so a right-side rig looks at the truck (+X) straight through its own car.
    const layout: PrevisLayout = { ...chase, camera: { ...chase.camera!, side: 'right', mount: 'side', shake: 0 } };
    const keys = planPrevisCamera(layout, 'chase', 4, '24mm', 16 / 9)!;
    const mid = keys.find(frame => Math.abs(frame.timeSec - 2) < 1e-6)!;
    const hero = samplePrevisObject(chase.objects[1], 0.5).position;
    expect(mid.position[0]).toBeGreaterThan(hero.x);

    const clear: PrevisLayout = { ...chase, camera: { ...chase.camera!, side: 'left', mount: 'side', shake: 0 } };
    expect(planPrevisCamera(clear, 'chase', 4, '24mm', 16 / 9)).toEqual(keys);
  });
  test('a subject inside another object is framed through its container instead of dodging it', () => {
    const truck = chase.objects[2];
    const core = { name: 'Engine core', kind: 'prop' as const, shape: 'box' as const, color: '#33ccff', position: [2, 1.6, 22] as [number, number, number], size: [0.6, 0.6, 0.6] as [number, number, number],
      motion: [{ at: 0, position: [2, 1.6, 22] as [number, number, number] }, { at: 1, position: [2, 1.6, 232] as [number, number, number] }] };
    const camera = { subjects: ['Engine core'], angle: 'eye' as const, side: 'right' as const, follow: true };
    const inside = planPrevisCamera({ objects: [chase.objects[0], truck, core], camera }, 'tracking', 4, '35mm', 16 / 9)!;
    const alone = planPrevisCamera({ objects: [chase.objects[0], core], camera }, 'tracking', 4, '35mm', 16 / 9)!;
    expect(inside).toEqual(alone);

    // Traffic parked in the default sightline must still make the camera move, container or not.
    const mid = alone.find(frame => Math.abs(frame.timeSec - 2) < 1e-6)!;
    const between = new Vector3(...mid.position).lerp(new Vector3(...mid.target), 0.5);
    const traffic = { name: 'Bollard', kind: 'prop' as const, shape: 'box' as const, color: '#aa2222', position: between.toArray() as [number, number, number], size: [0.3, 1, 0.3] as [number, number, number],
      motion: [0, 1].map(at => ({ at, position: new Vector3(...between.toArray()).setZ(between.z - 105 + at * 210).toArray() as [number, number, number] })) };
    const dodged = planPrevisCamera({ objects: [chase.objects[0], traffic, core], camera }, 'tracking', 4, '35mm', 16 / 9)!;
    const dodgedInside = planPrevisCamera({ objects: [chase.objects[0], traffic, truck, core], camera }, 'tracking', 4, '35mm', 16 / 9)!;
    const clearOfBollard = (keys: typeof alone) => {
      const frame = keys.find(key => Math.abs(key.timeSec - 2) < 1e-6)!;
      const from = new Vector3(...frame.position);
      const to = samplePrevisObject(core, 0.5).position;
      const post = samplePrevisObject(traffic, 0.5).position;
      const box = new Box3().setFromCenterAndSize(post, new Vector3(...traffic.size));
      return new Ray(from, to.clone().sub(from).normalize()).intersectBox(box, new Vector3()) === null;
    };
    expect(clearOfBollard(alone)).toBe(false);
    expect(clearOfBollard(dodged)).toBe(true);
    expect(clearOfBollard(dodgedInside)).toBe(true);
  });
});
