import { describe, expect, it } from 'vitest';
import { BufferGeometry, DirectionalLight, Group, Mesh, MeshStandardMaterial, Scene } from 'three';
import { PREVIS_DETAIL_LEVELS } from '../../../../server/src/domain/previsDetail';
import type { PrevisLayout } from '../../../../server/src/services/previsLayout';
import { applyRehearsalBlocking, disposePrevisScene, setupPrevisScene } from './cameraSpline.js';
import { isSharedPrevisGeometry, type PrevisActorRig } from './previsAppearance.js';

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

  it('samples the same actor pose when seeking back to the same time', () => {
    const scene = new Scene();
    setupPrevisScene(scene, blocking, 'staging');
    const actor = scene.getObjectByName('Mara')!;
    const pose = () => {
      const rotations: number[][] = [];
      actor.traverse(object => rotations.push(object.quaternion.toArray()));
      return rotations;
    };
    applyRehearsalBlocking(scene, 1.1, 4);
    const first = pose();
    applyRehearsalBlocking(scene, 3.9, 4);
    applyRehearsalBlocking(scene, 1.1, 4);
    expect(pose()).toEqual(first);
    disposePrevisScene(scene);
  });

  it('sets stationary actors to zero walk weight', () => {
    const scene = new Scene();
    setupPrevisScene(scene, undefined, 'look');
    const actor = scene.getObjectByName('Stand-in')!;
    applyRehearsalBlocking(scene, 1, 4);
    const rig = actor.userData.previsActorRig as PrevisActorRig;
    expect(rig.walk.getEffectiveWeight()).toBe(0);
    disposePrevisScene(scene);
  });

  it('changes a moving actor’s leg pose as it travels', () => {
    const scene = new Scene();
    const actor = blocking.objects[0];
    setupPrevisScene(scene, {
      objects: [{
        ...actor,
        endPosition: undefined,
        motion: [
          { at: 0, position: actor.position },
          { at: 0.5, position: actor.endPosition! },
          { at: 1, position: actor.position },
        ],
      }],
    }, 'staging');
    const leg = scene.getObjectByName('leftUpperLeg')!;
    applyRehearsalBlocking(scene, 1.1, 4);
    const first = leg.quaternion.clone();
    applyRehearsalBlocking(scene, 1.5, 4);
    expect(leg.quaternion.angleTo(first)).toBeGreaterThan(0.1);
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

  it('shares unit geometries across proxy parts and keeps them through disposal', () => {
    const scene = new Scene();
    setupPrevisScene(scene, blocking, 'staging');
    const geometries = new Set<BufferGeometry>();
    scene.traverse(object => {
      if (object instanceof Mesh && isSharedPrevisGeometry(object.geometry)) geometries.add(object.geometry);
    });
    // Box, sphere and cylinder at most, however many parts the actor and table have.
    expect(geometries.size).toBeGreaterThan(0);
    expect(geometries.size).toBeLessThanOrEqual(3);

    let disposed = 0;
    for (const geometry of geometries) geometry.addEventListener('dispose', () => disposed++);
    disposePrevisScene(scene);
    expect(disposed).toBe(0);

    setupPrevisScene(scene, blocking, 'staging');
    let reused = false;
    scene.traverse(object => { if (object instanceof Mesh && geometries.has(object.geometry)) reused = true; });
    expect(reused).toBe(true);
    disposePrevisScene(scene);
  });
});
