import { describe, expect, it } from 'vitest';
import { Box3, BufferGeometry, DirectionalLight, Group, InstancedMesh, Material, Mesh, MeshStandardMaterial, Scene } from 'three';
import { PREVIS_DETAIL_LEVELS } from '../../../../server/src/domain/previsDetail';
import { PREVIS_STANCES, type PrevisActorBody, type PrevisLayout } from '../../../../server/src/services/previsLayout';
import { PREVIS_STANCE_HEIGHT } from '../../../../server/src/domain/previs/motion';
import { applyRehearsalBlocking, disposePrevisScene, setupPrevisScene } from './cameraSpline.js';
import { isSharedPrevisGeometry, previsBirdNestled, previsRoofInhabited, type PrevisActorRig, type PrevisBirdRig } from './previsAppearance.js';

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
      // A bare shape fills the box; a jointed figure is scaled evenly and takes its proportions from its parts.
      expect(actor.children[0].scale.toArray()).toEqual(level === 'blocking' ? [0.6, 1.8, 0.4] : [1.8, 1.8, 1.8]);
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

  it('builds road, bridge, and barrier groups with bounded meshes and disposes InstancedMesh cleanly', () => {
    const chase: PrevisLayout = {
      objects: [
        {
          name: 'Highway', kind: 'road', shape: 'box', color: '#1f2226',
          position: [0, -0.1, 300], size: [14.4, 0.2, 600],
        },
        {
          name: 'Overpass', kind: 'bridge', shape: 'box', color: '#1f2226',
          position: [0, 8, 250], size: [10.8, 0.8, 120],
        },
        {
          name: 'Jersey barrier', kind: 'barrier', shape: 'box', color: '#b8bcc2',
          position: [-7.5, 0.5, 300], size: [0.6, 1, 50],
        },
      ],
    };

    const scene = new Scene();
    for (const level of PREVIS_DETAIL_LEVELS) {
      setupPrevisScene(scene, chase, level);
      for (const name of ['Highway', 'Overpass', 'Jersey barrier']) {
        const group = scene.getObjectByName(name)!;
        let meshCount = 0;
        group.traverse(object => { if (object instanceof Mesh) meshCount++; });
        expect(meshCount).toBeGreaterThan(0);
        if (name === 'Highway') expect(meshCount).toBeLessThan(12);
      }
    }

    setupPrevisScene(scene, chase, 'staging');
    const highway = scene.getObjectByName('Highway')!;
    const instancedMeshes: InstancedMesh[] = [];
    const lineMaterials = new Set<Material>();
    const allMaterials = new Set<Material>();
    highway.traverse(object => {
      if (object instanceof InstancedMesh) {
        instancedMeshes.push(object);
        lineMaterials.add(object.material as Material);
      }
      if (object instanceof Mesh) {
        expect(isSharedPrevisGeometry(object.geometry)).toBe(true);
        allMaterials.add(object.material as Material);
      }
    });
    expect(instancedMeshes).toHaveLength(1);
    expect(instancedMeshes[0].count).toBeGreaterThan(100);
    expect(lineMaterials.size).toBe(1);
    expect(allMaterials.size).toBe(2);

    let instancedDisposed = 0;
    instancedMeshes[0].addEventListener('dispose', () => instancedDisposed++);
    let materialsDisposed = 0;
    for (const material of allMaterials) material.addEventListener('dispose', () => materialsDisposed++);

    disposePrevisScene(scene);
    expect(instancedDisposed).toBe(1);
    expect(materialsDisposed).toBe(2);
  });

  it('stands a perched bird on its legs nose-up and tucks the legs in flight', () => {
    const layout: PrevisLayout = {
      objects: [{
        name: 'Parent Sparrow', kind: 'bird', shape: 'sphere', color: '#8a6a4a', position: [0, 0.16, 0], size: [0.23, 0.08, 0.15],
        motion: [{ at: 0, position: [0, 0.16, 0] }, { at: 0.3, position: [0, 0.16, 0], easing: 'hold' }, { at: 1, position: [0, 3, 12] }],
      }],
    };
    const scene = new Scene();
    setupPrevisScene(scene, layout, 'staging');
    const rig = scene.getObjectByName('Parent Sparrow')?.userData.previsBirdRig as PrevisBirdRig | undefined
      ?? (() => { let found: PrevisBirdRig | undefined; scene.traverse(object => { found ??= object.userData.previsBirdRig; }); return found; })();
    expect(rig).toBeDefined();
    applyRehearsalBlocking(scene, 0.2, 4);
    expect(rig!.posture.rotation.x).toBeLessThan(-0.3);
    expect(rig!.legs.every(leg => leg.scale.y > 0.9)).toBe(true);
    applyRehearsalBlocking(scene, 2.8, 4);
    expect(rig!.posture.rotation.x).toBeGreaterThan(-0.05);
    expect(rig!.legs.every(leg => leg.scale.y < 0.05)).toBe(true);
    disposePrevisScene(scene);
  });

  it('leaves the invented parapet off a roof the layout already dresses', () => {
    const building = { name: 'Rooftop building', kind: 'building' as const, shape: 'box' as const, color: '#6e6a64', position: [0, 16, 8] as [number, number, number], size: [20, 32, 16] as [number, number, number] };
    const nest = { name: 'Nest', kind: 'prop' as const, shape: 'cylinder' as const, color: '#7a5c3e', position: [-2, 32.25, 0.5] as [number, number, number], size: [0.22, 0.1, 0.22] as [number, number, number] };
    const street = { name: 'Street', kind: 'road' as const, shape: 'box' as const, color: '#333333', position: [0, 0.05, -10] as [number, number, number], size: [10, 0.1, 80] as [number, number, number] };
    expect(previsRoofInhabited(building, [building, nest, street])).toBe(true);
    expect(previsRoofInhabited(building, [building, street])).toBe(false);
  });
  it('draws a nest as an open bowl and tucks the birds sitting in it', () => {
    const layout: PrevisLayout = {
      objects: [
        { name: 'woven_nest', kind: 'prop', shape: 'cylinder', color: '#7a5c3e', position: [0, 0.05, 0], size: [0.22, 0.1, 0.22] },
        { name: 'chick_1', kind: 'bird', shape: 'sphere', color: '#9a8a6a', position: [0.02, 0.07, 0], size: [0.08, 0.06, 0.08] },
        { name: 'parent', kind: 'bird', shape: 'sphere', color: '#8a6a4a', position: [1, 0.06, 0], size: [0.23, 0.08, 0.15] },
      ],
    };
    expect(previsBirdNestled(layout.objects[1]!, layout.objects)).toBe(true);
    expect(previsBirdNestled(layout.objects[2]!, layout.objects)).toBe(false);
    const scene = new Scene();
    setupPrevisScene(scene, layout, 'staging');
    const lathes: string[] = [];
    scene.getObjectByName('woven_nest')?.traverse(object => { if ((object as Mesh).geometry?.type === 'LatheGeometry') lathes.push(object.name); });
    expect(lathes.length).toBe(1);
    const rigs = new Map<string, PrevisBirdRig>();
    scene.traverse(object => { if (object.userData.previsBirdRig) rigs.set(object.name, object.userData.previsBirdRig); });
    const chick = rigs.get('chick_1') ?? [...rigs.values()].find(rig => rig.nestled);
    expect(chick?.nestled).toBe(true);
    applyRehearsalBlocking(scene, 1, 4);
    expect(chick!.legs.every(leg => leg.scale.y < 0.05)).toBe(true);
    expect(chick!.posture.rotation.x).toBeGreaterThan(-0.05);
    disposePrevisScene(scene);
  });

  it('poses person and four-legged figures within 3% of feet height, each clearly different', () => {
    const measure = (body: PrevisActorBody, stance: (typeof PREVIS_STANCES)[number]) => {
      const height = body === 'four_legs' ? 0.14 : 1.7;
      const size: [number, number, number] = body === 'four_legs'
        ? [height * 0.6, height, height * 1.4]
        : [0.5, height, 0.35];
      const scene = new Scene();
      setupPrevisScene(scene, {
        objects: [{
          name: body === 'four_legs' ? 'Kitten' : 'Mara',
          kind: 'actor',
          body,
          stance,
          shape: 'cylinder',
          color: '#75869b',
          position: [0, height / 2, 0],
          size,
        }],
      }, 'staging');
      applyRehearsalBlocking(scene, 0, 4);
      const actor = scene.getObjectByName(body === 'four_legs' ? 'Kitten' : 'Mara')!;
      actor.updateMatrixWorld(true);
      const box = new Box3().setFromObject(actor, true);
      disposePrevisScene(scene);
      return {
        minY: box.min.y,
        maxY: box.max.y,
        height: box.max.y - box.min.y,
        length: box.max.z - box.min.z,
        expectedHeight: height,
      };
    };

    for (const body of ['person', 'four_legs'] as const) {
      const results = Object.fromEntries(PREVIS_STANCES.map(s => [s, measure(body, s)])) as Record<(typeof PREVIS_STANCES)[number], ReturnType<typeof measure>>;
      for (const stance of PREVIS_STANCES) {
        const r = results[stance];
        const tol = r.expectedHeight * 0.03;
        expect(Math.abs(r.minY), `${body} ${stance} minY=${r.minY}`).toBeLessThanOrEqual(tol + 1e-4);
        expect(r.minY, `${body} ${stance} minY=${r.minY}`).toBeGreaterThanOrEqual(-tol - 1e-4);
      }
      expect(results.stand.height).toBeGreaterThan(results.lie.height);
      if (body === 'person') {
        // Cameras that aim at a head use these heights.
        for (const stance of PREVIS_STANCES) expect(results[stance].maxY / results[stance].expectedHeight, stance).toBeCloseTo(PREVIS_STANCE_HEIGHT[stance], 1);
        // Poses have to differ clearly on screen, not just by a few centimetres.
        expect(results.kneel.height).toBeLessThan(results.stand.height * 0.9);
        expect(results.sit.height).toBeLessThan(results.kneel.height * 0.9);
        expect(results.lie.height).toBeLessThan(results.sit.height * 0.5);
        // Bent legs keep their length instead of being squashed flat.
        expect(results.kneel.length).toBeGreaterThan(results.stand.length * 1.5);
      } else {
        expect(results.stand.length).toBeGreaterThan(results.stand.height);
      }
    }
  });

  it('keeps bare shapes at Blocking detail outside a 3D place and fades walk swing when stand < 1', () => {
    const scene = new Scene();
    setupPrevisScene(scene, {
      objects: [{
        name: 'Kitten', kind: 'actor', body: 'four_legs', stance: 'sit', shape: 'cylinder',
        color: '#75869b', position: [0, 0.2, 0], size: [0.14, 0.4, 0.56],
      }],
    }, 'blocking');
    const kitten = scene.getObjectByName('Kitten')!;
    expect(kitten.userData.previsActorRig).toBeUndefined();
    expect(kitten.children[0].children).toHaveLength(1);
    disposePrevisScene(scene);

    const crouchWalkScene = new Scene();
    setupPrevisScene(crouchWalkScene, {
      objects: [{
        name: 'Mara', kind: 'actor', shape: 'cylinder', color: '#75869b',
        position: [0, 0.85, 0], size: [0.5, 1.7, 0.35],
        motion: [
          { at: 0, position: [0, 0.85, 0], stance: 'crouch' },
          { at: 1, position: [0, 0.85, 4], stance: 'crouch' },
        ],
      }],
    }, 'staging');
    applyRehearsalBlocking(crouchWalkScene, 2, 4);
    const rig = crouchWalkScene.getObjectByName('Mara')!.userData.previsActorRig as PrevisActorRig;
    expect(rig.walk.getEffectiveWeight()).toBe(0);
    disposePrevisScene(crouchWalkScene);
  });
});
