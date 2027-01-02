import { describe, expect, test } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { planPrevisCamera } from '../../src/domain/previs/camera.js';
import { samplePrevisObject, samplePrevisPose } from '../../src/domain/previs/motion.js';
import { filmCameraApproach } from '../../src/domain/treatment.js';
import { completePrevisCamera, normalizeGeneratedPrevis, type PrevisObject } from '../../src/services/previsLayout.js';

const sparrow: PrevisObject = {
  name: 'Parent Sparrow', kind: 'bird', shape: 'sphere', color: '#8a6a4a', position: [0, 30.04, 0], size: [0.23, 0.08, 0.15],
  motion: [
    { at: 0, position: [0, 30.04, 0] },
    { at: 0.2, position: [0, 30.04, 0], easing: 'hold' },
    { at: 0.45, position: [6, 22, 8] },
    { at: 0.7, position: [4, 12, 20] },
    { at: 1, position: [-6, 8, 30] },
  ],
};

describe('bird previs', () => {
  test('recognizes birds and buildings the model gave generic kinds', () => {
    const layout = normalizeGeneratedPrevis({
      objects: [
        { name: 'Parent Sparrow', kind: 'actor', shape: 'cylinder', color: '#8a6a4a', position: [0, 1, 0], size: [0.5, 1.7, 0.5] },
        { name: 'Hawk', kind: 'prop', shape: 'sphere', color: '#5a4a3a', position: [5, 40, 5], size: [1.1, 0.25, 0.5] },
        { name: 'Sparrow nest', kind: 'prop', shape: 'cylinder', color: '#6b5032', position: [0, 30, 0], size: [0.2, 0.08, 0.2] },
        { name: 'Glass office tower', kind: 'wall', shape: 'box', color: '#6f8090', position: [20, 40, 0], size: [20, 80, 20] },
        { name: 'Cafe awning', kind: 'prop', shape: 'box', color: '#aa3333', position: [0, 3, 0], size: [4, 0.2, 2] },
      ],
    });
    expect(layout.objects.map(object => object.kind)).toEqual(['bird', 'bird', 'prop', 'building', 'prop']);
    // A sparrow sized like a person falls back to sparrow scale; a plausible hawk keeps its size.
    expect(layout.objects[0].size).toEqual([0.23, 0.08, 0.15]);
    expect(layout.objects[1].size).toEqual([1.1, 0.25, 0.5]);
  });

  test('flies a smooth path through every mark at its time', () => {
    for (const mark of sparrow.motion!) {
      expect(samplePrevisObject(sparrow, mark.at).position.distanceTo(new Vector3(...mark.position))).toBeLessThan(1e-6);
    }
    // Between marks the curve leaves the straight chord (a polyline would stay on it).
    const mid = samplePrevisObject(sparrow, 0.575).position;
    const chord = new Vector3(6, 22, 8).lerp(new Vector3(4, 12, 20), 0.5);
    expect(mid.distanceTo(chord)).toBeGreaterThan(0.2);
  });

  test('pitches into a dive, banks into turns and faces its take-off while perched', () => {
    const perched = samplePrevisPose(sparrow, 0.1, 3);
    expect(perched.speed).toBeLessThan(0.01);
    expect(perched.yaw).toBeCloseTo(Math.atan2(6, 8), 5);
    const diving = samplePrevisPose(sparrow, 0.55, 3);
    expect(diving.pitch).toBeLessThan(-0.3);
    expect(diving.speed).toBeGreaterThan(8);
    // Heading swings from +X toward -X (yaw falls): a right turn banks negative.
    expect(samplePrevisPose(sparrow, 0.75, 3).bank).toBeLessThan(-0.1);
  });

  test('a head-mounted sparrow cam rides the bird and looks along its flight', () => {
    const layout = completePrevisCamera(
      normalizeGeneratedPrevis({ objects: [{ ...sparrow, kind: 'prop' }, { name: 'Nest', kind: 'prop', shape: 'cylinder', color: '#6b5032', position: [-0.3, 30, 0], size: [0.2, 0.08, 0.2] }],
        camera: { subjects: ['Nest', 'Parent Sparrow'], angle: 'overhead', side: 'front' } }),
      "Head-mounted sparrow cam as it plunges, bird's-eye view of the canyon", 'drone_dive', 'The parent sparrow dives off the ledge',
    );
    expect(layout.camera).toMatchObject({ mount: 'pov', angle: 'high' });
    expect(layout.camera?.subjects[0]).toBe('Parent Sparrow');
    const keys = planPrevisCamera(layout, 'drone_dive', 3, '24mm', 16 / 9, 'pov')!;
    for (const key of keys) {
      const bird = samplePrevisObject(layout.objects[0], key.timeSec / 3).position;
      expect(new Vector3(...key.position).distanceTo(bird)).toBeLessThan(0.15);
    }
    const diving = keys.find(key => Math.abs(key.timeSec - 1.65) < 0.05)!;
    expect(diving.target[1]).toBeLessThan(diving.position[1] - 5);
    expect(keys.some(key => Math.abs(key.roll ?? 0) > 10)).toBe(true);
  });

  test("reads the film's camera approach from the idea", () => {
    const nodes = { idea: { id: 'idea', stage: 'ideation', prompt: "A day in a sparrow's life. Shot from a head-mounted 'sparrow cam' POV. It ends at sunset." } };
    expect(filmCameraApproach({ nodes } as never)).toBe("Shot from a head-mounted 'sparrow cam' POV.");
  });

  test('frames an overhead from above the whole path when a bird dives off a ledge', () => {
    const layout = {
      camera: { subjects: ['Parent Sparrow', 'Nest'], angle: 'overhead' as const, side: 'front' as const, follow: false },
      objects: [
        sparrow,
        { name: 'Nest', kind: 'prop' as const, shape: 'cylinder' as const, color: '#6b5032', position: [-0.4, 29.95, 0] as [number, number, number], size: [0.16, 0.07, 0.16] as [number, number, number] },
      ],
    };
    const keys = planPrevisCamera(layout, 'static', 3, '24mm', 16 / 9, 'wide_establishing')!;
    // The lens stays above the ledge the bird leaves, not halfway down the drop.
    for (const key of keys) expect(key.position[1]).toBeGreaterThan(30.1);
  });

  test('a following overhead rides the diving bird down instead of framing the wall beside it', () => {
    const coping = { name: 'Coping', kind: 'wall' as const, shape: 'box' as const, color: '#aaaaaa', position: [0, 29.95, 0] as [number, number, number], size: [0.4, 0.1, 12] as [number, number, number] };
    const completed = completePrevisCamera({
      camera: { subjects: ['Parent Sparrow', 'Coping'], angle: 'overhead', side: 'front' },
      objects: [sparrow, coping],
    }, 'Top-down drone dive with the sparrow', 'drone_dive', 'The parent sparrow dives off the coping');
    expect(completed.camera?.follow).toBe(true);
    const keys = planPrevisCamera(completed, 'drone_dive', 3, '35mm', 16 / 9, 'medium_shot')!;
    const last = keys.at(-1)!;
    const bird = samplePrevisObject(sparrow, 1).position;
    // Above the bird at the end of the dive, close enough that it is not a speck.
    expect(last.position[1]).toBeGreaterThan(bird.y);
    expect(new Vector3(...last.position).distanceTo(bird)).toBeLessThan(4);
    expect(Math.hypot(last.target[0] - bird.x, last.target[2] - bird.z)).toBeLessThan(1);
  });

  test('stands a bird and a crumb on the road surface instead of inside it', () => {
    const layout = normalizeGeneratedPrevis({
      objects: [
        { name: 'Avenue road', kind: 'road', shape: 'box', color: '#333333', position: [0, 0.05, 0], size: [10, 0.1, 100] },
        { name: 'Parent Sparrow', kind: 'bird', shape: 'sphere', color: '#8a6a4a', position: [1, 0.1, 2], size: [0.23, 0.08, 0.15],
          motion: [{ at: 0, position: [1, 2, 0] }, { at: 1, position: [1, 0.1, 2] }] },
        { name: 'Bread crumb', kind: 'prop', shape: 'box', color: '#d9b36b', position: [1.1, 0.1, 2], size: [0.03, 0.02, 0.03] },
      ],
    });
    const [, bird, crumb] = layout.objects;
    expect(bird.position[1]).toBeCloseTo(0.1 + 0.08 * 0.72, 5);
    expect(bird.motion![0].position[1]).toBe(2);
    expect(bird.motion![1].position[1]).toBeCloseTo(0.1 + 0.08 * 0.72, 5);
    expect(crumb.position[1]).toBeCloseTo(0.11, 5);
  });

  test('a dark overhead shadow is not an overhead shot', () => {
    const completed = completePrevisCamera({
      camera: { subjects: ['Parent Sparrow'], angle: 'eye', side: 'front' },
      objects: [sparrow],
    }, 'Eye-level push-in as a dark overhead shadow sweeps across the sparrow', 'push_in', 'The parent sparrow freezes');
    expect(completed.camera?.angle).toBe('eye');
  });

  test('the named mover that travels wears a POV camera, not a chick bobbing in the nest', () => {
    const chick: PrevisObject = { name: 'chick_1', kind: 'bird', shape: 'sphere', color: '#8b735b', position: [0, 0.03, 0], size: [0.08, 0.06, 0.08],
      motion: [{ at: 0, position: [0, 0.03, 0] }, { at: 1, position: [0, 0.05, 0] }] };
    const parent: PrevisObject = { ...sparrow, name: 'parent_sparrow', position: [2, 0.06, 0],
      motion: [{ at: 0, position: [2, 0.06, 0] }, { at: 1, position: [0.2, 0.06, 0] }] };
    const completed = completePrevisCamera({ camera: { subjects: ['chick_1', 'parent_sparrow'], angle: 'eye', side: 'front' }, objects: [chick, parent] },
      'Head-mounted sparrow POV cam', 'handheld', 'The parent hops to the nest');
    expect(completed.camera?.mount).toBe('pov');
    expect(completed.camera?.subjects[0]).toBe('parent_sparrow');
  });

  test('a POV sparrow glances back at a hawk closing from behind', () => {
    const flee: PrevisObject = { ...sparrow, motion: [{ at: 0, position: [0, 30, 0] }, { at: 1, position: [0, 30, 20] }] };
    const hawk: PrevisObject = { name: 'Hawk', kind: 'bird', shape: 'sphere', color: '#5a4a3a', position: [0, 31, -6], size: [1.1, 0.25, 0.5],
      motion: [{ at: 0, position: [0, 31, -6] }, { at: 1, position: [0, 30.6, 17] }] };
    const keys = planPrevisCamera({ camera: { subjects: ['Parent Sparrow', 'Hawk'], angle: 'eye', side: 'front', mount: 'pov' }, objects: [flee, hawk] },
      'chase', 2.5, '18mm', 16 / 9)!;
    const near = keys.reduce((best, key) => Math.abs(key.timeSec - 2.25) < Math.abs(best.timeSec - 2.25) ? key : best);
    const look = new Vector3(...near.target).sub(new Vector3(...near.position)).normalize();
    const toHawk = samplePrevisObject(hawk, near.timeSec / 2.5).position.sub(new Vector3(...near.position)).normalize();
    // Flying +Z with the hawk behind: the head turns to it (a forward-only gaze would leave it ~180 degrees away).
    expect(look.dot(toHawk)).toBeGreaterThan(0.6);
  });

  test('an anchored pull-out frames where the sparrow lands, not where it entered', () => {
    const landing: PrevisObject = { ...sparrow, motion: [{ at: 0, position: [0, 10, 0] }, { at: 0.5, position: [4, 9, -2] }, { at: 1, position: [4.4, 9, -2.2] }] };
    const keys = planPrevisCamera({ camera: { subjects: ['Parent Sparrow'], angle: 'eye', side: 'right', anchor: 'head', follow: false }, objects: [landing] },
      'pull_out', 2.8, '35mm', 16 / 9, 'medium_shot')!;
    const target = new Vector3(...keys.at(-1)!.target);
    expect(target.distanceTo(new Vector3(4.4, 9, -2.2))).toBeLessThan(0.2);
  });
  test('a POV head flying past a vent stays outside it and asks for a near plane that fits', () => {
    const glide: PrevisObject = { ...sparrow, motion: [{ at: 0, position: [-1, 0.3, 0] }, { at: 1, position: [1, 0.3, 0] }] };
    const vent: PrevisObject = { name: 'Vent', kind: 'prop', shape: 'box', color: '#777777', position: [0, 0.3, 0], size: [0.4, 0.4, 0.4] };
    const keys = planPrevisCamera({ camera: { subjects: ['Parent Sparrow'], angle: 'eye', side: 'front', mount: 'pov', shake: 0.3 }, objects: [glide, vent] },
      'static', 2, '24mm', 16 / 9)!;
    for (const key of keys) {
      const [x, y, z] = key.position;
      const inside = Math.abs(x) < 0.2 && Math.abs(y - 0.3) < 0.2 && Math.abs(z) < 0.2;
      expect(inside).toBe(false);
      expect(key.near).toBeGreaterThan(0);
      expect(key.near).toBeLessThan(0.05);
    }
  });

  test('settles a bird on a nest rim onto it, leaves chicks inside the cup where they sit', () => {
    const layout = normalizeGeneratedPrevis({
      objects: [
        { name: 'Ledge', kind: 'prop', shape: 'box', color: '#aaaaaa', position: [0, 0.1, 0], size: [4, 0.2, 1] },
        { name: 'Nest', kind: 'prop', shape: 'cylinder', color: '#6b5032', position: [0, 0.25, 0], size: [0.22, 0.1, 0.22] },
        { name: 'Chick', kind: 'bird', shape: 'sphere', color: '#8b735b', position: [0.02, 0.27, 0], size: [0.08, 0.06, 0.08] },
        { name: 'Parent Sparrow', kind: 'bird', shape: 'sphere', color: '#8a6a4a', position: [0.14, 0.25, 0], size: [0.23, 0.08, 0.15] },
      ],
    });
    const [, , chick, parent] = layout.objects;
    expect(chick.position[1]).toBeCloseTo(0.27, 5);
    // Rim top is 0.30; a perched bird stands 0.72 of its height above what it stands on.
    expect(parent.position[1]).toBeGreaterThan(0.3);
    expect(parent.position[1]).toBeLessThan(0.3 + 0.08);
  });
  test('a pull-out composes a two-shot when the hawk leaves behind the planned camera', () => {
    const brick: PrevisObject = { name: 'Brick mid-rise', kind: 'building', shape: 'box', color: '#6b3a2e', position: [21, 28, -10], size: [20, 56, 32] };
    const landing: PrevisObject = { name: 'Fire escape landing', kind: 'barrier', shape: 'box', color: '#333333', position: [10.4, 44.5, -9.5], size: [1.2, 0.9, 6] };
    const refuge: PrevisObject = { ...sparrow, position: [6.2, 46.8, -7.2], motion: [
      { at: 0, position: [6.2, 46.8, -7.2] }, { at: 0.38, position: [10.1, 45.15, -9.4] }, { at: 1, position: [10.65, 45.01, -9.8] }] };
    const hawk: PrevisObject = { name: 'Hawk', kind: 'bird', shape: 'sphere', color: '#5a4a3a', position: [2.5, 46.5, -13], size: [1.1, 0.25, 0.5],
      motion: [{ at: 0, position: [2.5, 46.5, -13] }, { at: 0.5, position: [-4.8, 55.5, -29.5] }, { at: 1, position: [-8.5, 67, -52] }] };
    // 20 mm on the default Super 35 gate gives the ~38° view this canyon needs (the old 24 mm-high gate at 35 mm).
    const keys = planPrevisCamera({ camera: { subjects: ['Parent Sparrow', 'Hawk'], angle: 'eye', side: 'right', anchor: 'head', follow: false },
      objects: [brick, landing, refuge, hawk] }, 'pull_out', 2.8, '20mm', 16 / 9, 'medium_shot')!;
    const camera = new PerspectiveCamera(40, 16 / 9, 0.01, 500);
    for (const t of [0.5, 0.78, 1]) {
      const key = keys.reduce((best, frame) => Math.abs(frame.timeSec - t * 2.8) < Math.abs(best.timeSec - t * 2.8) ? frame : best);
      camera.fov = key.fov;
      camera.position.set(...key.position);
      camera.lookAt(...key.target);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      for (const subject of [refuge, hawk]) {
        const point = samplePrevisObject(subject, t).position.project(camera);
        expect(Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1 && point.z < 1).toBe(true);
      }
      // The lens stays in the canyon, not inside the brick.
      expect(key.position[0]).toBeLessThan(11);
    }
  });
  test('a POV bird arriving at its nest holds the whole cup in frame, not the nest wall', () => {
    const nest: PrevisObject = { name: 'Nest', kind: 'prop', shape: 'cylinder', color: '#6b5032', position: [0, 0.05, 0], size: [0.22, 0.1, 0.22] };
    const parent: PrevisObject = { ...sparrow, name: 'Parent', position: [2, 0.04, 0],
      motion: [{ at: 0, position: [2, 0.04, 0] }, { at: 1, position: [0.12, 0.14, 0] }] };
    const keys = planPrevisCamera({ camera: { subjects: ['Parent', 'Nest'], angle: 'eye', side: 'front', mount: 'pov', shake: 0.3 }, objects: [parent, nest] },
      'static', 2.5, '24mm', 16 / 9)!;
    const last = keys.at(-1)!;
    const lens = new Vector3(...last.position);
    expect(lens.distanceTo(new Vector3(0, 0.05, 0))).toBeGreaterThan(0.28);
    // Still looking at the nest.
    const gaze = new Vector3(...last.target).sub(lens).normalize();
    expect(gaze.dot(new Vector3(0, 0.05, 0).sub(lens).normalize())).toBeGreaterThan(0.9);
  });
  test('a wide drone dive opens on both birds, then lifts above the hawk closing on the sparrow', () => {
    const cruise: PrevisObject = { ...sparrow, position: [0, 57, 12], motion: [
      { at: 0, position: [-0.5, 57, 12] }, { at: 0.5, position: [1, 55.6, 0.9] }, { at: 0.75, position: [8.4, 47.7, -5.4] }, { at: 1, position: [9.8, 45.5, -10.5] }] };
    const hawk: PrevisObject = { name: 'Hawk', kind: 'bird', shape: 'sphere', color: '#5a4a3a', position: [-11.5, 72.2, 4], size: [1.1, 0.25, 0.5],
      motion: [{ at: 0, position: [-11.5, 72.2, 4] }, { at: 0.5, position: [-2, 58.3, -1.3] }, { at: 0.625, position: [1.9, 52.4, -2.5] },
        { at: 0.75, position: [3.9, 52.6, -6.9] }, { at: 1, position: [1.5, 62, -14] }] };
    const keys = planPrevisCamera({ camera: { subjects: ['Parent Sparrow', 'Hawk'], angle: 'overhead', side: 'rear', follow: true }, objects: [cruise, hawk] },
      'drone_dive', 2.4, '24mm', 16 / 9, 'wide_establishing')!;
    const camera = new PerspectiveCamera(40, 16 / 9, 0.01, 500);
    // The dive opens tilted on both birds (the hawk still on its facade, 15 m up), then rides down over the strike.
    for (const t of [0, 0.125, 0.25, 0.5, 0.625, 0.75]) {
      const key = keys.reduce((best, frame) => Math.abs(frame.timeSec - t * 2.4) < Math.abs(best.timeSec - t * 2.4) ? frame : best);
      camera.fov = key.fov;
      camera.position.set(...key.position);
      camera.lookAt(...key.target);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      if (t >= 0.5) expect(key.position[1]).toBeGreaterThan(samplePrevisObject(hawk, t).position.y + 1);
      for (const subject of [cruise, hawk]) {
        const point = samplePrevisObject(subject, t).position.project(camera);
        expect(Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1 && point.z < 1).toBe(true);
      }
    }
  });
  test('the POV note names the wearer: a sparrow cam stays on the sparrow when the hawk travels further', () => {
    const flee: PrevisObject = { ...sparrow, name: 'Parent House Sparrow', motion: [{ at: 0, position: [0, 52, 10] }, { at: 1, position: [9, 43, -7] }] };
    const hawk: PrevisObject = { name: 'Patrolling Hawk', kind: 'bird', shape: 'sphere', color: '#5a4a3a', position: [-11, 72, -2], size: [1.1, 0.25, 0.5],
      motion: [{ at: 0, position: [-11, 72, -2] }, { at: 1, position: [3.5, 50.5, -11] }] };
    const completed = completePrevisCamera({ camera: { subjects: ['Patrolling Hawk', 'Parent House Sparrow'], angle: 'eye', side: 'front', mount: 'pov' }, objects: [hawk, flee] },
      'Head-mounted sparrow POV cam at 15 cm creature scale', 'chase', 'The hawk lunges; the sparrow twists clear');
    expect(completed.camera?.subjects[0]).toBe('Parent House Sparrow');
  });
});
