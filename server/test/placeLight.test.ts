import { describe, expect, it } from 'vitest';
// @ts-expect-error places-runtime/environment.js is plain JS without a .d.ts file
import { validateEnvironment } from '../places-runtime/environment.js';
import { describeLightRig, kelvinToRgb, previsRenderConfig } from '../src/domain/lightingRig.js';
import {
  DEFAULT_PLACE_ENVIRONMENT,
  placeLightMood,
  relightPlace,
  resolvePlaceLampsVisible,
  type PlaceEnvironment,
} from '../src/domain/placeLight.js';
import { lightRigSchema, type LightRig } from '../src/domain/scene.js';

const SUNNY_PLACE: PlaceEnvironment = {
  sky: [
    [0.0, '#1e4d8c'],
    [0.3, '#5c93d1'],
    [0.5, '#c8dff2'],
    [0.53, '#3b4048'],
    [1.0, '#23262b'],
  ],
  skyLight: 1.15,
  ambient: {
    sky: '#a8c6eb',
    ground: '#5e564a',
    intensity: 1.4,
  },
  sun: {
    color: '#fff1d6',
    intensity: 2.8,
    from: [-20, 35, 15],
    center: [4, 0, -2],
    size: 75,
  },
  fog: {
    color: '#c8dff2',
    near: 50,
    far: 190,
  },
  exposure: 1.2,
};

function hexToChannels(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function collectColors(env: PlaceEnvironment): string[] {
  return [
    ...env.sky.map(([, c]) => c),
    env.ambient.sky,
    env.ambient.ground,
    env.sun.color,
    env.fog.color,
  ];
}

describe('relightPlace', () => {
  it('returns a valid copy of the place environment when rig is undefined and does not mutate input', () => {
    const input = structuredClone(SUNNY_PLACE);
    const snapshot = structuredClone(input);

    const out = relightPlace(input, undefined);

    expect(out).toEqual(input);
    expect(out).not.toBe(input);
    expect(out.sky).not.toBe(input.sky);
    expect(input).toEqual(snapshot);
    expect(() => validateEnvironment(out)).not.toThrow();
  });

  it('keeps midday close to the place as built while obeying sun direction and keyToFill', () => {
    const rig: LightRig = {
      sun: { azimuthDeg: 90, elevationDeg: 45 },
      key: { source: 'sun', hardness: 'hard' },
      keyToFill: 4,
    };
    const out = relightPlace(SUNNY_PLACE, rig);
    expect(() => validateEnvironment(out)).not.toThrow();

    expect(out.sky).toEqual(SUNNY_PLACE.sky);
    expect(out.skyLight).toBeCloseTo(SUNNY_PLACE.skyLight, 5);
    expect(out.ambient).toEqual(SUNNY_PLACE.ambient);
    expect(out.sun.intensity).toBeCloseTo(SUNNY_PLACE.sun.intensity, 5);
    expect(out.sun.color).toBe(SUNNY_PLACE.sun.color);
    expect(out.exposure).toBeCloseTo(SUNNY_PLACE.exposure, 5);
    expect(out.fog.near).toBe(SUNNY_PLACE.fog.near);
    expect(out.fog.far).toBe(SUNNY_PLACE.fog.far);
    expect(out.fog.color).toBe('#c8dff2');

    // Sun direction matches previsRenderConfig and preserves from length, center, size
    const expectedDir = previsRenderConfig(rig).key.direction;
    const expectedLen = Math.hypot(...SUNNY_PLACE.sun.from);
    const actualLen = Math.hypot(...out.sun.from);
    expect(actualLen).toBeCloseTo(expectedLen, 4);
    expect(out.sun.from[0] / actualLen).toBeCloseTo(expectedDir[0], 4);
    expect(out.sun.from[1] / actualLen).toBeCloseTo(expectedDir[1], 4);
    expect(out.sun.from[2] / actualLen).toBeCloseTo(expectedDir[2], 4);
    expect(out.sun.center).toEqual(SUNNY_PLACE.sun.center);
    expect(out.sun.size).toBe(SUNNY_PLACE.sun.size);
  });

  it('uses kelvinToRgb(key.colorK) for sun color when provided', () => {
    const rig: LightRig = {
      sun: { azimuthDeg: 45, elevationDeg: 35 },
      key: { source: 'sun', colorK: 3400, hardness: 'hard' },
      keyToFill: 4,
    };
    const out = relightPlace(SUNNY_PLACE, rig);
    const [r, g, b] = kelvinToRgb(3400);
    const [ar, ag, ab] = hexToChannels(out.sun.color);
    expect(ar).toBeCloseTo(r, 2);
    expect(ag).toBeCloseTo(g, 2);
    expect(ab).toBeCloseTo(b, 2);
  });

  it('scales ambient and skyLight by 4/keyToFill clamped to [0.25, 2]', () => {
    const baseRig: LightRig = {
      sun: { azimuthDeg: 45, elevationDeg: 35 },
      key: { source: 'sun', hardness: 'hard' },
      keyToFill: 4,
    };
    const neutral = relightPlace(SUNNY_PLACE, baseRig);
    const darker = relightPlace(SUNNY_PLACE, { ...baseRig, keyToFill: 16 });
    const clampedDark = relightPlace(SUNNY_PLACE, { ...baseRig, keyToFill: 32 });
    const brighter = relightPlace(SUNNY_PLACE, { ...baseRig, keyToFill: 1 });

    expect(darker.skyLight).toBeCloseTo(neutral.skyLight * 0.25, 5);
    expect(darker.ambient.intensity).toBeCloseTo(neutral.ambient.intensity * 0.25, 5);
    expect(clampedDark.skyLight).toBeCloseTo(darker.skyLight, 5);
    expect(clampedDark.ambient.intensity).toBeCloseTo(darker.ambient.intensity, 5);
    expect(brighter.skyLight).toBeCloseTo(neutral.skyLight * 2, 5);
    expect(brighter.ambient.intensity).toBeCloseTo(neutral.ambient.intensity * 2, 5);
  });

  it('transitions continuously from 90 to -10 degrees in 0.5 degree steps without jumps', () => {
    let prev: PlaceEnvironment | undefined;
    for (let el = 90; el >= -10; el -= 0.5) {
      const rig: LightRig = {
        sun: { azimuthDeg: 135, elevationDeg: el },
        key: { source: 'sun', hardness: 'hard' },
        keyToFill: 4,
      };
      const cur = relightPlace(SUNNY_PLACE, rig);
      expect(() => validateEnvironment(cur)).not.toThrow();

      if (prev) {
        const prevColors = collectColors(prev);
        const curColors = collectColors(cur);
        if (prevColors.length === curColors.length) {
          for (let i = 0; i < curColors.length; i += 1) {
            const pc = hexToChannels(prevColors[i]);
            const cc = hexToChannels(curColors[i]);
            for (let ch = 0; ch < 3; ch += 1) {
              expect(Math.abs(cc[ch] - pc[ch])).toBeLessThanOrEqual(0.08);
            }
          }
        }
        const checkIntensity = (a: number, b: number) => {
          const base = Math.max(a, b, 0.01);
          expect(Math.abs(a - b) / base).toBeLessThanOrEqual(0.1);
        };
        checkIntensity(prev.skyLight, cur.skyLight);
        checkIntensity(prev.ambient.intensity, cur.ambient.intensity);
        checkIntensity(prev.sun.intensity, cur.sun.intensity);
        checkIntensity(prev.exposure, cur.exposure);
      }
      prev = cur;
    }
  });

  it('validates all LightRigEditor presets and keeps night readable and overcast shadowless', () => {
    const presets: Record<string, LightRig> = {
      Daylight: { sun: { azimuthDeg: 45, elevationDeg: 35 }, key: { source: 'window', colorK: 5600, hardness: 'soft' }, keyToFill: 4 },
      'Golden hour': { sun: { azimuthDeg: 260, elevationDeg: 9 }, key: { source: 'sun', colorK: 3400, hardness: 'hard' }, keyToFill: 6 },
      Overcast: { key: { source: 'sky', colorK: 6700, hardness: 'soft' }, keyToFill: 1.5 },
      Night: { sun: { azimuthDeg: 110, elevationDeg: 30 }, key: { source: 'moon', colorK: 8500, hardness: 'hard' }, keyToFill: 12 },
      Studio: { key: { source: 'softbox', colorK: 5100, hardness: 'soft' }, keyToFill: 3 },
    };

    for (const [name, rig] of Object.entries(presets)) {
      const env = relightPlace(SUNNY_PLACE, rig);
      expect(() => validateEnvironment(env), name).not.toThrow();
    }

    const overcast = relightPlace(SUNNY_PLACE, presets.Overcast);
    expect(overcast.sun.intensity).toBeLessThanOrEqual(0.4);
    expect(overcast.ambient.intensity).toBeGreaterThanOrEqual(1);

    const nightLow: LightRig = {
      sun: { azimuthDeg: 110, elevationDeg: -8 },
      key: { source: 'moon', colorK: 8500, hardness: 'hard' },
      keyToFill: 8,
    };
    const night = relightPlace(SUNNY_PLACE, nightLow);
    const fromLen = Math.hypot(...night.sun.from);
    const elevationDeg = Math.asin(night.sun.from[1] / fromLen) * (180 / Math.PI);
    expect(elevationDeg).toBeGreaterThanOrEqual(20 - 1e-3);
    expect(night.sun.intensity).toBeGreaterThanOrEqual(0.25);
    expect(night.ambient.intensity).toBeGreaterThanOrEqual(0.25);
    expect(night.exposure).toBeGreaterThanOrEqual(0.9);
  });

  it('selects mood in the specified order and resolves lamp rules', () => {
    expect(placeLightMood({ key: { source: 'moon', hardness: 'hard' }, keyToFill: 4 })).toBe('night');
    expect(placeLightMood({ sun: { azimuthDeg: 0, elevationDeg: -5 }, key: { source: 'sun', hardness: 'hard' }, keyToFill: 4 })).toBe('night');
    expect(placeLightMood({ key: { source: 'sky', hardness: 'soft' }, keyToFill: 4 })).toBe('overcast');
    expect(placeLightMood({ sun: { azimuthDeg: 0, elevationDeg: 30 }, key: { source: 'sun', hardness: 'hard' }, keyToFill: 4 })).toBe('day');
    expect(placeLightMood({ sun: { azimuthDeg: 0, elevationDeg: 15 }, key: { source: 'sun', hardness: 'hard' }, keyToFill: 4 })).toBe('golden');
    expect(placeLightMood({ sun: { azimuthDeg: 0, elevationDeg: 2 }, key: { source: 'sun', hardness: 'hard' }, keyToFill: 4 })).toBe('dusk');

    // Lamps rules
    expect(resolvePlaceLampsVisible(SUNNY_PLACE, undefined)).toBeUndefined();
    expect(resolvePlaceLampsVisible(SUNNY_PLACE, { sun: { azimuthDeg: 0, elevationDeg: 45 }, key: { source: 'sun', hardness: 'hard' }, keyToFill: 4 })).toBeUndefined();
    expect(resolvePlaceLampsVisible(DEFAULT_PLACE_ENVIRONMENT, { sun: { azimuthDeg: 0, elevationDeg: 45 }, key: { source: 'sun', hardness: 'hard' }, keyToFill: 4 })).toBe(true);
    expect(resolvePlaceLampsVisible(SUNNY_PLACE, { key: { source: 'sky', hardness: 'soft' }, keyToFill: 4 })).toBe(true);
    expect(resolvePlaceLampsVisible(SUNNY_PLACE, { sun: { azimuthDeg: 0, elevationDeg: 2 }, key: { source: 'sun', hardness: 'hard' }, keyToFill: 4 })).toBe(true);
    expect(resolvePlaceLampsVisible(SUNNY_PLACE, { sun: { azimuthDeg: 0, elevationDeg: 30 }, key: { source: 'moon', hardness: 'hard' }, keyToFill: 4 })).toBe(true);
    expect(resolvePlaceLampsVisible(SUNNY_PLACE, { sun: { azimuthDeg: 0, elevationDeg: 30 }, key: { source: 'moon', hardness: 'hard' }, keyToFill: 4, lamps: 'off' })).toBe(false);
    expect(resolvePlaceLampsVisible(SUNNY_PLACE, { sun: { azimuthDeg: 0, elevationDeg: 45 }, key: { source: 'sun', hardness: 'hard' }, keyToFill: 4, lamps: 'on' })).toBe(true);

    const parsed = lightRigSchema.parse({ key: { source: 'sun', hardness: 'hard' }, keyToFill: 4, lamps: 'off' });
    expect(describeLightRig(parsed)).toContain('lamps off');
  });
});
