import { describe, expect, it } from 'vitest';
import { sceneEnvironmentSchema, type LightRig } from '../../src/domain/scene.js';
import { describeLightRig, kelvinToRgb, previsRenderConfig } from '../../src/domain/lightingRig.js';

describe('sceneEnvironmentSchema.lightRig', () => {
  it('accepts valid lightRig and rejects out-of-range or unknown fields', () => {
    const valid = sceneEnvironmentSchema.parse({
      locationLook: 'Stone kitchen',
      timeAndWeather: 'Late afternoon',
      lightingSetup: 'Warm window key',
      lightRig: {
        sun: { azimuthDeg: 45, elevationDeg: 40 },
        key: { source: 'window', colorK: 3200, hardness: 'hard' },
        keyToFill: 4,
        practicals: ['oil lamp'],
      },
    });
    expect(valid.lightRig?.key.source).toBe('window');

    expect(() =>
      sceneEnvironmentSchema.parse({
        lightRig: {
          key: { source: 'sun', colorK: 900, hardness: 'hard' },
          keyToFill: 4,
        },
      }),
    ).toThrow();

    expect(() =>
      sceneEnvironmentSchema.parse({
        lightRig: {
          key: { source: 'sun', hardness: 'hard', extra: true },
          keyToFill: 4,
        },
      }),
    ).toThrow();
  });
});

describe('kelvinToRgb', () => {
  it('returns warm red-dominant RGB at 2700K and cool blue-dominant RGB at 10000K', () => {
    const warm = kelvinToRgb(2700);
    expect(warm[0]).toBeGreaterThan(warm[2]);
    expect(warm.every((c) => c >= 0 && c <= 1)).toBe(true);

    const daylight = kelvinToRgb(6500);
    expect(daylight[0]).toBeCloseTo(1, 1);
    expect(daylight[1]).toBeGreaterThan(0.9);
    expect(daylight[2]).toBeGreaterThan(0.9);

    const cool = kelvinToRgb(10000);
    expect(cool[2]).toBeGreaterThan(cool[0]);
  });
});

describe('describeLightRig', () => {
  const rig: LightRig = {
    sun: { azimuthDeg: 45, elevationDeg: 45 },
    key: { source: 'window', colorK: 3200, hardness: 'hard' },
    keyToFill: 4,
    practicals: ['oil lamp'],
  };

  it('produces scene-relative compass wording when cameraYawDeg is omitted', () => {
    const desc = describeLightRig(rig);
    expect(desc).toContain('hard warm key (3200 K)');
    expect(desc).toContain('from the window');
    expect(desc).toContain('from the north-east, high');
    expect(desc).toContain('4:1 key-to-fill');
    expect(desc).toContain('practicals: oil lamp');
  });

  it('produces camera-relative wording and flips left/right and front/back on reverse angle (yaw + 180)', () => {
    // Sun at azimuth 45° (+X, +Z).
    // Camera looking along yaw 180° (-Z):
    //   forward = (0, 0, -1), right = (+1, 0, 0) -> sun is camera-right and back (frontDot < 0? Wait:
    //   sun = (0.707, 0.707), fwd = (0, -1) -> frontDot = -0.707 (front!), rightDot = +0.707 (camera-right!).
    const angleA = describeLightRig(rig, 180);
    // Reverse angle: yaw 0° (+Z):
    //   forward = (0, 0, +1), right = (-1, 0, 0) -> frontDot = +0.707 (back!), rightDot = -0.707 (camera-left!).
    const angleB = describeLightRig(rig, 0);

    expect(angleA).toContain('camera-right');
    expect(angleA).toContain('front');
    expect(angleB).toContain('camera-left');
    expect(angleB).toContain('back');
  });
});

describe('previsRenderConfig', () => {
  it('returns immutable defaults when rig is absent', () => {
    const cfg = previsRenderConfig();
    expect(Object.isFrozen(cfg)).toBe(true);
    expect(Object.isFrozen(cfg.key)).toBe(true);
    expect(cfg.toneMapping).toBe('aces_filmic');
    expect(cfg.key.intensity).toBeCloseTo(2.1, 4);
    expect(cfg.fill.intensity).toBeCloseTo(0.65, 4);
  });

  it('maps sun azimuth/elevation to unit vector, computes fill = key/keyToFill, and scales shadowRadius by hardness', () => {
    const softCfg = previsRenderConfig(
      {
        sun: { azimuthDeg: 90, elevationDeg: 0 },
        key: { source: 'sun', colorK: 5600, hardness: 'soft' },
        keyToFill: 4,
      },
      'agx',
    );
    expect(softCfg.key.direction[0]).toBeCloseTo(1, 5);
    expect(softCfg.key.direction[1]).toBeCloseTo(0, 5);
    expect(softCfg.key.direction[2]).toBeCloseTo(0, 5);
    expect(softCfg.fill.intensity).toBeCloseTo(softCfg.key.intensity / 4, 5);
    expect(softCfg.toneMapping).toBe('agx');

    const hardCfg = previsRenderConfig(
      {
        sun: { azimuthDeg: 0, elevationDeg: 0 },
        key: { source: 'sun', hardness: 'hard' },
        keyToFill: 8,
      },
      'neutral',
    );
    expect(hardCfg.key.direction[2]).toBeCloseTo(1, 5);
    expect(softCfg.shadowRadius).toBeGreaterThan(hardCfg.shadowRadius);
    expect(hardCfg.toneMapping).toBe('neutral');
  });
});
