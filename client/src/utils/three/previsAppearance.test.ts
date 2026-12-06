import { describe, expect, it } from 'vitest';
import { DirectionalLight, Group, Mesh, MeshStandardMaterial, Scene } from 'three';
import { PREVIS_DETAIL_LEVELS } from '../../../../server/src/domain/previsDetail';
import type { PrevisLayout } from '../../../../server/src/services/previsLayout';
import { applyRehearsalBlocking, disposePrevisScene, setupPrevisScene } from './cameraSpline.js';

const blocking: PrevisLayout = {
  objects: [
    {
      name: 'Mara', kind: 'actor', shape: 'cylinder', color: '#7592b1', facingDeg: 90,
      position: [1, 0.9, 2], endPosition: [3, 0.9, 4], size: [0.6, 1.8, 0.4],
    },
    {
      name: 'Kitchen table', shape: 'box', material: 'metal', color: '#897664',
      position: [-1, 0.4, 0], size: [0.8, 0.8, 1.2],
    },
  ],
};

describe('Previs 3D detail', () => {
  it('uses the same marks and facing in every tier', () => {
    const scene = new Scene();
    for (const level of PREVIS_DETAIL_LEVELS) {
      setupPrevisScene(scene, blocking, level);
      const actor = scene.getObjectByName('Mara')!;
      expect(actor.position.toArray()).toEqual([1, 0.9, 2]);
      expect(actor.rotation.y).toBeCloseTo(Math.PI / 2);
      expect(actor.children[0].scale.toArray()).toEqual([0.6, 1.8, 0.4]);
      applyRehearsalBlocking(scene, 2, 4);
      expect(actor.position.toArray()).toEqual([2, 0.9, 3]);
      applyRehearsalBlocking(scene, 4, 4);
      expect(actor.position.toArray()).toEqual([3, 0.9, 4]);
    }
    disposePrevisScene(scene);
  });

  it('adds recognizable meshes at Staging and surfaces and shadows at Look', () => {
    const scene = new Scene();
    const tableParts = () => scene.getObjectByName('Kitchen table')!.children[0] as Group;
    setupPrevisScene(scene, blocking);
    expect(tableParts().children).toHaveLength(1);

    setupPrevisScene(scene, blocking, 'staging');
    expect(tableParts().children.length).toBeGreaterThan(1);
    expect(scene.children.some(child => child instanceof DirectionalLight && child.castShadow)).toBe(false);

    setupPrevisScene(scene, blocking, 'look');
    const tabletop = tableParts().children[0] as Mesh;
    expect((tabletop.material as MeshStandardMaterial).metalness).toBeGreaterThan(0);
    expect(scene.children.some(child => child instanceof DirectionalLight && child.castShadow)).toBe(true);
    disposePrevisScene(scene);
  });

  it('keeps demo prop marks when no blocking has been set', () => {
    const scene = new Scene();
    for (const level of PREVIS_DETAIL_LEVELS) {
      setupPrevisScene(scene, undefined, level);
      expect(scene.getObjectByName('Demo pedestal')?.position.toArray()).toEqual([0.65, 0.4, 0.3]);
      expect(scene.getObjectByName('Demo prop')?.position.toArray()).toEqual([0.65, 0.92, 0.3]);
    }
    disposePrevisScene(scene);
  });
});
