import { describe, expect, it } from 'vitest';
import { Mesh, PerspectiveCamera, Scene, Vector3 } from 'three';
import type { PrevisLayout } from '../../../../server/src/services/previsLayout';
import { applyRehearsalBlocking, disposePrevisScene, setupPrevisScene, updatePrevisSubjectMarkers } from './cameraSpline.js';
import { isSharedPrevisGeometry } from './previsAppearance.js';

const layout: PrevisLayout = {
  camera: { subjects: ['Sparrow', 'Hawk', 'Street'], angle: 'overhead', side: 'front' },
  objects: [
    { name: 'Sparrow', kind: 'bird', shape: 'sphere', color: '#8a6a4a', position: [0, 1, 0], size: [0.23, 0.08, 0.15] },
    { name: 'Hawk', kind: 'bird', shape: 'sphere', color: '#5a4a3a', position: [2, 3, 0], size: [1.1, 0.25, 0.5] },
    { name: 'Street', kind: 'road', shape: 'box', color: '#333333', position: [0, 0.05, 0], size: [10, 0.1, 80] },
  ],
};

function look(camera: PerspectiveCamera, from: Vector3, at: Vector3) {
  camera.position.copy(from);
  camera.lookAt(at);
  camera.updateMatrixWorld();
}

describe('previs subject callouts', () => {
  it('rings small moving subjects, fades out up close and leaves set pieces alone', () => {
    const scene = new Scene();
    setupPrevisScene(scene, layout, 'staging');
    const markers = scene.children.filter(object => object.name.endsWith(' callout')) as Mesh[];
    expect(markers.map(marker => marker.name)).toEqual(['Sparrow callout', 'Hawk callout']);
    expect(markers.every(marker => !marker.visible)).toBe(true);
    expect(isSharedPrevisGeometry(markers[0]!.geometry)).toBe(true);

    const camera = new PerspectiveCamera(40, 16 / 9, 0.01, 500);
    applyRehearsalBlocking(scene, 0, 2);
    // From 20 m up the sparrow is ~1.6% of frame height: marked, and the ring is bigger than the bird.
    look(camera, new Vector3(0, 21, 0.01), new Vector3(0, 1, 0));
    updatePrevisSubjectMarkers(scene, camera);
    expect(markers[0]!.visible).toBe(true);
    expect(markers[0]!.scale.x).toBeGreaterThan(0.23);
    expect(markers[0]!.position.distanceTo(new Vector3(0, 1, 0))).toBeLessThan(1e-6);
    // From 1 m the sparrow fills a third of the frame: no ring.
    look(camera, new Vector3(0, 2, 0.01), new Vector3(0, 1, 0));
    updatePrevisSubjectMarkers(scene, camera);
    expect(markers[0]!.visible).toBe(false);
    // Behind the camera: no ring.
    look(camera, new Vector3(0, 21, 0.01), new Vector3(0, 40, 0));
    updatePrevisSubjectMarkers(scene, camera);
    expect(markers[0]!.visible).toBe(false);
    disposePrevisScene(scene);
  });

  it('never marks the POV wearer', () => {
    const scene = new Scene();
    setupPrevisScene(scene, { ...layout, camera: { ...layout.camera!, angle: 'eye', mount: 'pov' } }, 'staging');
    expect(scene.children.filter(object => object.name.endsWith(' callout')).map(object => object.name)).toEqual(['Hawk callout']);
    disposePrevisScene(scene);
  });
  it('marks a nest with chicks in it once, not each chick', () => {
    const scene = new Scene();
    setupPrevisScene(scene, {
      camera: { subjects: ['Parent', 'Nest', 'Chick'], angle: 'overhead', side: 'front' },
      objects: [
        { name: 'Parent', kind: 'bird', shape: 'sphere', color: '#8a6a4a', position: [1, 0.06, 0], size: [0.23, 0.08, 0.15] },
        { name: 'Nest', kind: 'prop', shape: 'cylinder', color: '#7a5c3e', position: [0, 0.05, 0], size: [0.22, 0.1, 0.22] },
        { name: 'Chick', kind: 'bird', shape: 'sphere', color: '#9a8a6a', position: [0.02, 0.07, 0], size: [0.08, 0.06, 0.08] },
      ],
    }, 'staging');
    expect(scene.children.filter(object => object.name.endsWith(' callout')).map(object => object.name)).toEqual(['Parent callout', 'Nest callout']);
    disposePrevisScene(scene);
  });
});
