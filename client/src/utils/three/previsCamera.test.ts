import { describe, expect, it } from 'vitest';
import { Box3, PerspectiveCamera, Ray, Scene, Vector3 } from 'three';
import type { PrevisLayout, PrevisObject } from '../../../../server/src/services/previsLayout';
import { applyRehearsalBlocking, createRehearsalTrajectory, disposePrevisScene, setupPrevisScene } from './cameraSpline.js';
import { samplePrevisObject } from './previsMotion.js';

const coupe: PrevisObject = {
  name: 'Coupe', kind: 'vehicle', shape: 'box', color: '#ad3030',
  position: [-2, 0.75, -4], size: [1.8, 1.5, 4.4],
  motion: [
    { at: 0, position: [-2, 0.75, -4] },
    { at: 0.5, position: [-2, 0.75, 2] },
    { at: 0.75, position: [-2, 0.75, 3], easing: 'ease_out' },
  ],
};
const sedan: PrevisObject = {
  name: 'Sedan', kind: 'vehicle', shape: 'box', color: '#28333e',
  position: [2, 0.75, -6], size: [1.8, 1.5, 4.4], endPosition: [2, 0.75, 4],
};

describe('storyboard-driven Previs', () => {
  it('keeps both vehicles inside a true overhead shot throughout the action', () => {
    const layout: PrevisLayout = { objects: [coupe, sedan], camera: { subjects: ['Coupe', 'Sedan'], angle: 'overhead', side: 'front' } };
    const camera = new PerspectiveCamera(45, 16 / 9, 0.1, 500);
    const trajectory = createRehearsalTrajectory('static', 4, '18mm', undefined, undefined, 'extreme_wide', layout);
    for (const time of [0, 1, 2, 3, 4]) {
      trajectory.evaluate(time, camera);
      const direction = camera.getWorldDirection(new Vector3());
      expect(direction.y).toBeLessThan(-0.98);
      for (const object of layout.objects) {
        const point = samplePrevisObject(object, time / 4).position.project(camera);
        expect(Math.abs(point.x)).toBeLessThan(0.8);
        expect(Math.abs(point.y)).toBeLessThan(0.8);
      }
    }
  });

  it('tracks the rear light of a moving vehicle in an insert', () => {
    const layout: PrevisLayout = {
      objects: [coupe],
      camera: { subjects: ['Coupe'], angle: 'low', side: 'rear', anchor: 'tail_light', follow: true },
    };
    const trajectory = createRehearsalTrajectory('push_in', 4, '85mm', undefined, undefined, 'macro_detail', layout);
    const camera = new PerspectiveCamera(45, 16 / 9, 0.1, 500);
    const scene = new Scene();
    setupPrevisScene(scene, layout, 'staging');
    for (const time of [0, 1, 2.5, 4]) {
      applyRehearsalBlocking(scene, time, 4);
      trajectory.evaluate(time, camera);
      camera.updateMatrixWorld();
      const car = scene.getObjectByName('Coupe')!;
      const point = car.localToWorld(new Vector3(1.8 * 0.31, 1.5 * -0.06, 4.4 * -0.49)).project(camera);
      expect(Math.abs(point.x)).toBeLessThan(0.25);
      expect(Math.abs(point.y)).toBeLessThan(0.25);
    }
    expect(scene.getObjectByName('Coupe')?.children[0].children).toHaveLength(11);
    disposePrevisScene(scene);
  });

  it('finds a fixed angle that hides the moving subject before the reveal', () => {
    const car: PrevisObject = {
      ...coupe, position: [-3, 0.75, 0], motion: [
        { at: 0, position: [-3, 0.75, 0] },
        { at: 0.35, position: [-2.7, 0.75, 0] },
        { at: 0.7, position: [1.5, 0.75, 0] },
        { at: 1, position: [3, 0.75, 0] },
      ],
    };
    const wall: PrevisObject = {
      name: 'Foreground wall', kind: 'wall', shape: 'box', color: '#333333',
      position: [-2, 1.3, 1.5], size: [2.4, 2.6, 1],
    };
    const layout: PrevisLayout = {
      objects: [car, wall],
      camera: { subjects: [car.name], angle: 'eye', side: 'front', follow: false, reveal: { subject: car.name, at: 0.55 } },
    };
    const trajectory = createRehearsalTrajectory('pan_right', 4, '35mm', undefined, undefined, 'wide_establishing', layout);
    const camera = new PerspectiveCamera(45, 16 / 9, 0.1, 500);
    const occluder = new Box3().setFromCenterAndSize(new Vector3(...wall.position), new Vector3(...wall.size));
    const blocked = (time: number) => {
      trajectory.evaluate(time * 4, camera);
      const position = samplePrevisObject(car, time).position;
      const offset = position.clone().sub(camera.position);
      const hit = new Ray(camera.position, offset.clone().normalize()).intersectBox(occluder, new Vector3());
      return Boolean(hit && hit.distanceTo(camera.position) < offset.length());
    };
    expect(blocked(0)).toBe(true);
    expect(blocked(0.67)).toBe(false);
  });

  it('holds a fixed camera and supports timed motion and a final hold', () => {
    const layout: PrevisLayout = {
      objects: [coupe],
      camera: { subjects: ['Coupe'], angle: 'eye', side: 'right', follow: false },
    };
    const trajectory = createRehearsalTrajectory('pan_left', 4, '35mm', undefined, undefined, 'wide_establishing', layout);
    expect(trajectory.keyframes.at(-1)?.position).toEqual(trajectory.keyframes[0].position);
    expect(samplePrevisObject(coupe, 0.25).position.z).toBe(-1);
    expect(samplePrevisObject(coupe, 0.625).position.z).toBeCloseTo(2.75);
    expect(samplePrevisObject(coupe, 1).position.z).toBe(3);
  });
});
