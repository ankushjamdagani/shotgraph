import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PrevisLayout } from '../../../../server/src/services/previsLayout';
import {
  applyPrevisCutaways,
  configurePrevisRenderer,
  disposePrevisScene,
  setupPrevisScene,
} from './cameraSpline';

describe('staged place in previs scene', () => {
  it('adds only the place root and performers, skips grid/floor/lights, and leaves place geometry alive on dispose', () => {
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
        { id: 'w1', name: 'Wall', kind: 'wall', shape: 'box', color: '#333333', position: [0, 1, 2], size: [4, 2, 0.2] },
      ],
    };

    setupPrevisScene(scene, blocking, 'blocking', undefined, { place: { root: placeRoot } });

    expect(scene.background).toBeNull();
    expect(scene.children.some((c) => c instanceof THREE.GridHelper)).toBe(false);
    // Only the place's own light exists (inside placeRoot), no previs ambient/key/fill/rim lights on scene
    expect(scene.children.filter((c) => c instanceof THREE.Light)).toHaveLength(0);
    expect(scene.children).toContain(placeRoot);

    // Non-performers are not drawn when staged in a place
    const wallObj = scene.children.find((c) => c.name === 'Wall');
    expect(wallObj).toBeUndefined();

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

    // applyPrevisCutaways does nothing for staged shots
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
});
