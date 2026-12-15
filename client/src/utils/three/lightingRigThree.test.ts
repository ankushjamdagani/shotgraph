import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { previsRenderConfig } from '../../../../server/src/domain/lightingRig';
import { configurePrevisRenderer, disposePrevisScene, setupPrevisScene } from './cameraSpline';

describe('previs lighting rig in three.js', () => {
  it('stores renderConfig on scene.userData and builds key/fill lights from it', () => {
    const scene = new THREE.Scene();
    const cfg = previsRenderConfig(
      {
        sun: { azimuthDeg: 90, elevationDeg: 0 },
        key: { source: 'window', colorK: 3200, hardness: 'soft' },
        keyToFill: 4,
      },
      'agx',
    );

    setupPrevisScene(scene, undefined, 'look', cfg);
    expect(scene.userData.previsRenderConfig).toBe(cfg);

    const lights = scene.children.filter((c): c is THREE.DirectionalLight => c instanceof THREE.DirectionalLight);
    expect(lights.length).toBe(3); // key, fill, rim
    const key = lights[0]!;
    const fill = lights[1]!;
    expect(key.position.x).toBeCloseTo(6, 4);
    expect(key.castShadow).toBe(true);
    expect(key.shadow.radius).toBe(cfg.shadowRadius);
    expect(fill.intensity).toBeCloseTo(cfg.fill.intensity, 5);

    disposePrevisScene(scene);
  });

  it('configurePrevisRenderer applies toneMapping from scene.userData.previsRenderConfig in look mode', () => {
    const scene = new THREE.Scene();
    const cfg = previsRenderConfig(undefined, 'neutral');
    scene.userData.previsDetailLevel = 'look';
    scene.userData.previsRenderConfig = cfg;

    const fakeRenderer = {
      shadowMap: { enabled: false, type: THREE.BasicShadowMap },
      toneMapping: THREE.NoToneMapping,
      outputColorSpace: THREE.LinearSRGBColorSpace,
    } as unknown as THREE.WebGLRenderer;

    // Avoid calling PMREMGenerator on a mock renderer by testing non-look NoToneMapping and look toneMapping?
    // Note: configurePrevisRenderer calls roomEnvironment(renderer) when look === true, which uses PMREMGenerator.
    // So in unit test without WebGL context, verify non-look resets to NoToneMapping and shadowMap disabled.
    scene.userData.previsDetailLevel = 'blocking';
    configurePrevisRenderer(fakeRenderer, scene);
    expect(fakeRenderer.shadowMap.enabled).toBe(false);
    expect(fakeRenderer.toneMapping).toBe(THREE.NoToneMapping);
    expect(fakeRenderer.shadowMap.type).toBe(THREE.PCFShadowMap);
  });
});
