import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PrevisLayout } from '../../../../server/src/services/previsLayout';
import {
  applyPrevisCutaways,
  configurePrevisRenderer,
  createRehearsalTrajectory,
  disposePrevisScene,
  setupPrevisScene,
  stagePlaceWithLight,
  updatePrevisPlaceLight,
} from './cameraSpline';
import { createPlaceCache } from './placeCache';

describe('staged place in previs scene', () => {
  it('adds the place root and what the shot brings, skips grid/floor/lights, and leaves place geometry alive on dispose', () => {
    const scene = new THREE.Scene();
    const placeRoot = new THREE.Group();
    const placeGeo = new THREE.BoxGeometry(4, 3, 4);
    const placeMat = new THREE.MeshStandardMaterial({ color: 0x888888 });
    const geoDispose = vi.spyOn(placeGeo, 'dispose');
    const matDispose = vi.spyOn(placeMat, 'dispose');
    const placeLight = new THREE.DirectionalLight(0xffffff, 2);
    placeRoot.add(new THREE.Mesh(placeGeo, placeMat), placeLight);

    const blocking: PrevisLayout = {
      objects: [
        { id: 'a1', name: 'Alice', kind: 'actor', shape: 'cylinder', color: '#75869b', position: [0, 0.85, 0], size: [0.5, 1.7, 0.35] },
        { id: 'l1', name: 'Lamp', kind: 'prop', shape: 'box', color: '#333333', position: [1, 0.2, 2], size: [0.2, 0.4, 0.2] },
      ],
    };

    setupPrevisScene(scene, blocking, 'blocking', undefined, { place: { root: placeRoot } });

    expect(scene.background).toBeNull();
    expect(scene.children.some((c) => c instanceof THREE.GridHelper)).toBe(false);
    // Only the place's own light exists (inside placeRoot), no previs ambient/key/fill/rim lights on scene
    expect(scene.children.filter((c) => c instanceof THREE.Light)).toHaveLength(0);
    expect(scene.children).toContain(placeRoot);

    expect(scene.children.find((c) => c.name === 'Lamp')).toBeDefined();

    // Performers cast and receive shadows
    const aliceObj = scene.children.find((c) => c.name === 'Alice');
    expect(aliceObj).toBeDefined();
    let hasMesh = false;
    aliceObj?.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        hasMesh = true;
        expect(child.castShadow).toBe(true);
        expect(child.receiveShadow).toBe(true);
      }
    });
    expect(hasMesh).toBe(true);

    // A camera outside the walls never cuts the set open.
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 2000);
    camera.position.set(0, 1.6, 5);
    applyPrevisCutaways(scene, camera, 0, 4);
    expect(placeRoot.visible).toBe(true);

    // Disposing the scene removes placeRoot without disposing place geometry or materials
    disposePrevisScene(scene);
    expect(placeRoot.parent).toBeNull();
    expect(geoDispose).not.toHaveBeenCalled();
    expect(matDispose).not.toHaveBeenCalled();
  });

  it('leaves out the car a camera sits in, and keeps its seats', () => {
    const scene = new THREE.Scene();
    setupPrevisScene(scene, {
      objects: [
        { name: 'Car', kind: 'vehicle', shape: 'box', color: '#224466', position: [0, 0.7, 0], size: [1.8, 1.4, 4.4] },
        { name: 'Seat', kind: 'chair', shape: 'box', color: '#222222', position: [0, 0.5, 0.5], size: [0.5, 0.9, 0.5], attachedTo: 'Car' },
      ],
      camera: { subjects: ['Car'], angle: 'eye', side: 'front', mount: 'interior' },
    } as PrevisLayout, 'look', undefined, { place: { root: new THREE.Group() } });
    expect(scene.getObjectByName('Seat')).toBeDefined();
    expect(scene.children.find((c) => c.name === 'Car' && c.visible)).toBeUndefined();
    disposePrevisScene(scene);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('draws people as figures in a 3D place, even at Blocking detail', () => {
    const scene = new THREE.Scene();
    setupPrevisScene(scene, {
      objects: [{ name: 'Alice', kind: 'actor', shape: 'cylinder', color: '#75869b', size: [0.5, 1.7, 0.36], position: [0, 0.85, 0] }],
    }, 'blocking', undefined, { place: { root: new THREE.Group() } });
    expect(scene.getObjectByName('Alice')?.userData.previsActorRig).toBeDefined();
    disposePrevisScene(scene);
  });

  it('restores ordinary renderer settings after a staged shot', () => {
    vi.stubGlobal('OffscreenCanvas', class {
      width = 4;
      height = 256;
      getContext() {
        return {
          createLinearGradient: () => ({ addColorStop: () => {} }),
          fillRect: () => {},
          fillStyle: '',
        };
      }
    });
    const envTex = new THREE.Texture();
    vi.spyOn(THREE.PMREMGenerator.prototype, 'fromScene').mockReturnValue({ texture: envTex, dispose: () => {} } as unknown as ReturnType<THREE.PMREMGenerator['fromScene']>);
    vi.spyOn(THREE.PMREMGenerator.prototype, 'dispose').mockImplementation(() => {});
    const renderer = {
      shadowMap: { enabled: false, type: THREE.BasicShadowMap },
      toneMapping: THREE.NoToneMapping,
      toneMappingExposure: 1,
      outputColorSpace: THREE.LinearSRGBColorSpace,
    } as unknown as THREE.WebGLRenderer;

    const stagedScene = new THREE.Scene();
    const placeRoot = new THREE.Group();
    setupPrevisScene(stagedScene, undefined, 'blocking', undefined, {
      place: { root: placeRoot, environment: { exposure: 1.4 } },
    });
    configurePrevisRenderer(renderer, stagedScene);

    expect(renderer.toneMapping).toBe(THREE.AgXToneMapping);
    expect(renderer.toneMappingExposure).toBe(1.4);
    expect(renderer.shadowMap.enabled).toBe(true);
    expect(renderer.shadowMap.type).toBe(THREE.PCFShadowMap);

    disposePrevisScene(stagedScene);
    expect(renderer.toneMappingExposure).toBe(1);

    const ordinaryScene = new THREE.Scene();
    setupPrevisScene(ordinaryScene, undefined, 'blocking');
    configurePrevisRenderer(renderer, ordinaryScene);

    expect(renderer.toneMapping).toBe(THREE.NoToneMapping);
    expect(renderer.toneMappingExposure).toBe(1);
    expect(renderer.shadowMap.enabled).toBe(false);
    expect(renderer.shadowMap.type).toBe(THREE.PCFShadowMap);
    expect(ordinaryScene.environment).toBeNull();

    disposePrevisScene(ordinaryScene);
  });

  it('keeps two scenes from one cached place independent when relit, updated, or disposed', async () => {
    vi.stubGlobal('OffscreenCanvas', class {
      width = 4;
      height = 256;
      getContext() {
        return {
          createLinearGradient: () => ({ addColorStop: () => {} }),
          fillRect: () => {},
          fillStyle: '',
        };
      }
    });
    const envTargetDisposes: Array<ReturnType<typeof vi.fn>> = [];
    vi.spyOn(THREE.PMREMGenerator.prototype, 'fromScene').mockImplementation(() => {
      const tex = new THREE.Texture();
      const dispose = vi.fn();
      envTargetDisposes.push(dispose);
      return { texture: tex, dispose } as unknown as ReturnType<THREE.PMREMGenerator['fromScene']>;
    });
    vi.spyOn(THREE.PMREMGenerator.prototype, 'dispose').mockImplementation(() => {});

    const renderer = {
      shadowMap: { enabled: false, type: THREE.BasicShadowMap },
      toneMapping: THREE.NoToneMapping,
      toneMappingExposure: 1,
      outputColorSpace: THREE.LinearSRGBColorSpace,
    } as unknown as THREE.WebGLRenderer;

    const baseRoot = new THREE.Group();
    const sharedGeo = new THREE.BoxGeometry(2, 2, 2);
    const sharedMat = new THREE.MeshStandardMaterial({ color: 0x888888 });
    const geoDispose = vi.spyOn(sharedGeo, 'dispose');
    const matDispose = vi.spyOn(sharedMat, 'dispose');
    baseRoot.add(new THREE.Mesh(sharedGeo, sharedMat));
    const lightsGroup = new THREE.Group();
    lightsGroup.name = '__place_lights__';
    lightsGroup.add(new THREE.PointLight(0xffcc88, 2));
    baseRoot.add(lightsGroup);

    const baseEnv = {
      sky: [[0, '#1e4d8c'], [0.5, '#c8dff2'], [1, '#23262b']],
      skyLight: 1.1,
      ambient: { sky: '#a8c6eb', ground: '#5e564a', intensity: 1.4 },
      sun: { color: '#fff1d6', intensity: 2.8, from: [-20, 35, 15], center: [0, 0, 0], size: 70 },
      fog: { color: '#c8dff2', near: 50, far: 180 },
      exposure: 1.2,
    };

    const cache = createPlaceCache({
      load: async () => ({ root: baseRoot, environment: baseEnv, dispose: () => {} }),
      disposeDelayMs: 60_000,
    });

    const acquireA = await cache.acquire({ projectId: 'p', placeId: 'pl', versionId: 'v1' });
    const acquireB = await cache.acquire({ projectId: 'p', placeId: 'pl', versionId: 'v1' });

    const dayRig = { sun: { azimuthDeg: 45, elevationDeg: 45 }, key: { source: 'sun', hardness: 'hard' as const }, keyToFill: 4, lamps: 'off' as const };
    const nightRig = { sun: { azimuthDeg: 110, elevationDeg: 30 }, key: { source: 'moon', colorK: 8500, hardness: 'hard' as const }, keyToFill: 12, lamps: 'on' as const };

    const sceneA = new THREE.Scene();
    const sceneB = new THREE.Scene();
    setupPrevisScene(sceneA, undefined, 'blocking', undefined, { place: stagePlaceWithLight(acquireA, dayRig) });
    configurePrevisRenderer(renderer, sceneA);
    setupPrevisScene(sceneB, undefined, 'blocking', undefined, { place: stagePlaceWithLight(acquireB, nightRig) });
    configurePrevisRenderer(renderer, sceneB);

    // Lamps switched on clones only
    expect(acquireA.root.getObjectByName('__place_lights__')?.visible).toBe(false);
    expect(acquireB.root.getObjectByName('__place_lights__')?.visible).toBe(true);
    expect(lightsGroup.visible).toBe(true);

    const skyB = sceneB.getObjectByName('__sky__');
    const dirB = sceneB.children.find((c) => c instanceof THREE.DirectionalLight) as THREE.DirectionalLight;
    const skyBIntensity = dirB.intensity;
    expect(skyB).toBeDefined();

    // Update sceneA's light without reloading or touching sceneB
    const firstEnvDisposeA = envTargetDisposes[0];
    updatePrevisPlaceLight(sceneA, renderer, acquireA, {
      sun: { azimuthDeg: 260, elevationDeg: 9 },
      key: { source: 'sun', colorK: 3400, hardness: 'hard' },
      keyToFill: 6,
      lamps: 'on',
    });
    expect(firstEnvDisposeA).toHaveBeenCalled();
    expect(acquireA.root.getObjectByName('__place_lights__')?.visible).toBe(true);
    expect(sceneB.getObjectByName('__sky__')).toBe(skyB);
    expect(dirB.intensity).toBe(skyBIntensity);

    // Disposing sceneA leaves sceneB's lights, sky, and shared geometry intact
    disposePrevisScene(sceneA);
    expect(sceneB.getObjectByName('__sky__')).toBe(skyB);
    expect(sceneB.children).toContain(dirB);
    expect(sceneB.children).toContain(acquireB.root);
    expect(geoDispose).not.toHaveBeenCalled();
    expect(matDispose).not.toHaveBeenCalled();

    disposePrevisScene(sceneB);
    acquireA.release();
    acquireB.release();
    cache.clear();
  });

  it('keeps stored camera path unchanged and hides nothing with applyPrevisCutaways when a wall sits between camera and person at mid-path', () => {
    const scene = new THREE.Scene();
    const placeRoot = new THREE.Group();
    const wall = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 0.3), new THREE.MeshStandardMaterial());
    wall.position.set(0, 1.5, 2.5);
    placeRoot.add(wall);

    const blocking: PrevisLayout = {
      objects: [
        { id: 'a1', name: 'Alice', kind: 'actor', shape: 'cylinder', color: '#75869b', position: [0, 0.85, 0], size: [0.5, 1.7, 0.35] },
        { id: 'w1', name: 'Wall', kind: 'wall', shape: 'box', color: '#333333', position: [0, 1.5, 2.5], size: [4, 3, 0.3] },
      ],
    };

    const storedPath = {
      easing: 'linear' as const,
      keys: [
        { at: 0, position: [-2, 1.6, 5] as [number, number, number], target: [0, 1, 0] as [number, number, number], fov: 40 },
        { at: 0.5, position: [0, 1.6, 5] as [number, number, number], target: [0, 1, 0] as [number, number, number], fov: 45 },
        { at: 1, position: [2, 1.6, 5] as [number, number, number], target: [0, 1, 0] as [number, number, number], fov: 50 },
      ],
    };

    const trajectory = createRehearsalTrajectory('static', 4, '35mm', undefined, undefined, 'medium_shot', blocking, 16 / 9, undefined, storedPath);
    expect(trajectory.keyframes.map((k) => ({ position: k.position, target: k.target, fov: k.fov }))).toEqual(
      storedPath.keys.map((k) => ({ position: k.position, target: k.target, fov: k.fov })),
    );

    setupPrevisScene(scene, blocking, 'staging', undefined, { place: { root: placeRoot } });
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 2000);
    trajectory.evaluate(2, camera);
    applyPrevisCutaways(scene, camera, 2, 4);
    expect(placeRoot.visible).toBe(true);
    expect(wall.visible).toBe(true);
    disposePrevisScene(scene);
  });
});
