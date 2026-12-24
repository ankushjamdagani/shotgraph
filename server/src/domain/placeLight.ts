import { kelvinToRgb, previsRenderConfig } from './lightingRig.js';
import type { LightRig } from './scene.js';

export type PlaceMood = 'day' | 'golden' | 'dusk' | 'night' | 'overcast';

export interface PlaceEnvironment {
  sky: Array<[number, string]>;
  skyLight: number;
  ambient: {
    sky: string;
    ground: string;
    intensity: number;
  };
  sun: {
    color: string;
    intensity: number;
    from: [number, number, number];
    center: [number, number, number];
    size: number;
  };
  fog: {
    color: string;
    near: number;
    far: number;
  };
  exposure: number;
}

export const DEFAULT_PLACE_ENVIRONMENT: PlaceEnvironment = {
  sky: [
    [0.0, '#26344f'],
    [0.3, '#56617a'],
    [0.5, '#b0846f'],
    [0.53, '#2b2d33'],
    [1.0, '#2b2d33'],
  ],
  skyLight: 1.0,
  ambient: {
    sky: '#9aa8cc',
    ground: '#5a4c44',
    intensity: 1.7,
  },
  sun: {
    color: '#9fb0d8',
    intensity: 0.35,
    from: [-27.5, 30, 17.5],
    center: [7.5, 0, -2.5],
    size: 90,
  },
  fog: {
    color: '#6d6a74',
    near: 60,
    far: 220,
  },
  exposure: 1.35,
};

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const SKY_GRID = [0.0, 0.25, 0.45, 0.5, 0.53, 1.0] as const;

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

function normalizeHex(hex: string, fallback: string): string {
  return HEX_RE.test(hex) ? hex.toLowerCase() : fallback;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = normalizeHex(hex, '#000000').slice(1);
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ];
}

function rgbToHex(rgb: readonly [number, number, number]): string {
  const toByte = (v: number) =>
    Math.round(clamp(v, 0, 1) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toByte(rgb[0])}${toByte(rgb[1])}${toByte(rgb[2])}`;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpGeo(a: number, b: number, t: number): number {
  if (a > 0 && b > 0) {
    return a * Math.pow(b / a, t);
  }
  return lerp(a, b, t);
}

function lerpHex(a: string, b: string, t: number): string {
  const ra = hexToRgb(a);
  const rb = hexToRgb(b);
  return rgbToHex([
    lerp(ra[0], rb[0], t),
    lerp(ra[1], rb[1], t),
    lerp(ra[2], rb[2], t),
  ]);
}

function sampleSky(stops: ReadonlyArray<readonly [number, string]>, pos: number): string {
  if (stops.length === 0) return '#000000';
  if (pos <= stops[0][0]) return normalizeHex(stops[0][1], '#000000');
  for (let i = 1; i < stops.length; i += 1) {
    const [p1, c1] = stops[i];
    if (pos <= p1) {
      const [p0, c0] = stops[i - 1];
      const span = p1 - p0;
      const t = span > 0 ? (pos - p0) / span : 0;
      return lerpHex(c0, c1, clamp(t, 0, 1));
    }
  }
  return normalizeHex(stops[stops.length - 1][1], '#000000');
}

function blendSkies(
  a: ReadonlyArray<readonly [number, string]>,
  b: ReadonlyArray<readonly [number, string]>,
  t: number,
): Array<[number, string]> {
  return SKY_GRID.map((stop) => [stop, lerpHex(sampleSky(a, stop), sampleSky(b, stop), t)]);
}

function cloneAndNormalizeEnvironment(env: Partial<PlaceEnvironment> | undefined): PlaceEnvironment {
  const d = DEFAULT_PLACE_ENVIRONMENT;
  const skySrc = Array.isArray(env?.sky) && env.sky.length >= 2 ? env.sky : d.sky;
  const sky: Array<[number, string]> = skySrc.map(([pos, col]) => [
    clamp(round6(pos), 0, 1),
    normalizeHex(col, '#000000'),
  ]);
  const near = clamp(round6(env?.fog?.near ?? d.fog.near), 0, 1e6);
  const far = Math.max(near + 1, clamp(round6(env?.fog?.far ?? d.fog.far), 0, 1e6));

  return {
    sky,
    skyLight: clamp(round6(env?.skyLight ?? d.skyLight), 0, 3),
    ambient: {
      sky: normalizeHex(env?.ambient?.sky ?? d.ambient.sky, d.ambient.sky),
      ground: normalizeHex(env?.ambient?.ground ?? d.ambient.ground, d.ambient.ground),
      intensity: clamp(round6(env?.ambient?.intensity ?? d.ambient.intensity), 0, 5),
    },
    sun: {
      color: normalizeHex(env?.sun?.color ?? d.sun.color, d.sun.color),
      intensity: clamp(round6(env?.sun?.intensity ?? d.sun.intensity), 0, 12),
      from: [
        round6(env?.sun?.from?.[0] ?? d.sun.from[0]),
        round6(env?.sun?.from?.[1] ?? d.sun.from[1]),
        round6(env?.sun?.from?.[2] ?? d.sun.from[2]),
      ],
      center: [
        round6(env?.sun?.center?.[0] ?? d.sun.center[0]),
        round6(env?.sun?.center?.[1] ?? d.sun.center[1]),
        round6(env?.sun?.center?.[2] ?? d.sun.center[2]),
      ],
      size: clamp(round6(env?.sun?.size ?? d.sun.size), 5, 200),
    },
    fog: {
      color: normalizeHex(env?.fog?.color ?? d.fog.color, d.fog.color),
      near,
      far,
    },
    exposure: clamp(round6(env?.exposure ?? d.exposure), 0.2, 4),
  };
}

export function placeLightMood(rig: LightRig): PlaceMood {
  if (/moon|night/i.test(rig.key.source)) return 'night';
  if (rig.sun && rig.sun.elevationDeg < -4) return 'night';
  if (!rig.sun) return 'overcast';
  if (rig.sun.elevationDeg >= 25) return 'day';
  if (rig.sun.elevationDeg >= 6) return 'golden';
  return 'dusk';
}

export function resolvePlaceLampsVisible(
  environment: PlaceEnvironment | undefined,
  rig: LightRig | undefined,
): boolean | undefined {
  if (!rig) return undefined;
  if (rig.lamps === 'on') return true;
  if (rig.lamps === 'off') return false;
  const mood = placeLightMood(rig);
  if (mood === 'night' || mood === 'dusk' || mood === 'overcast') return true;
  const baseSunIntensity = environment?.sun?.intensity ?? DEFAULT_PLACE_ENVIRONMENT.sun.intensity;
  if (baseSunIntensity < 1) return true;
  return undefined;
}

interface MoodPalette {
  sky: Array<[number, string]>;
  skyLight: number;
  ambientSky: string;
  ambientGround: string;
  ambientIntensity: number;
  sunColor: string;
  sunIntensity: number;
  exposure: number;
}

const GOLDEN_SKY: Array<[number, string]> = [
  [0.0, '#1f365c'],
  [0.25, '#4b6185'],
  [0.45, '#c97b53'],
  [0.5, '#e89d65'],
  [0.53, '#3b2e2a'],
  [1.0, '#241e1c'],
];

const DUSK_MID_SKY: Array<[number, string]> = [
  [0.0, '#13203d'],
  [0.25, '#2b3b60'],
  [0.45, '#6d4b62'],
  [0.5, '#8e5c6b'],
  [0.53, '#221f26'],
  [1.0, '#16141a'],
];

const NIGHT_SKY: Array<[number, string]> = [
  [0.0, '#070b14'],
  [0.25, '#101b30'],
  [0.45, '#1b2b45'],
  [0.5, '#243550'],
  [0.53, '#101319'],
  [1.0, '#0b0d12'],
];

const OVERCAST_SKY: Array<[number, string]> = [
  [0.0, '#b8c4d4'],
  [0.25, '#c2ccd9'],
  [0.45, '#ccd4de'],
  [0.5, '#d6dde6'],
  [0.53, '#6e737b'],
  [1.0, '#4a4e54'],
];

function blendPalettes(a: MoodPalette, b: MoodPalette, t: number): MoodPalette {
  return {
    sky: blendSkies(a.sky, b.sky, t),
    skyLight: lerpGeo(a.skyLight, b.skyLight, t),
    ambientSky: lerpHex(a.ambientSky, b.ambientSky, t),
    ambientGround: lerpHex(a.ambientGround, b.ambientGround, t),
    ambientIntensity: lerpGeo(a.ambientIntensity, b.ambientIntensity, t),
    sunColor: lerpHex(a.sunColor, b.sunColor, t),
    sunIntensity: lerpGeo(a.sunIntensity, b.sunIntensity, t),
    exposure: lerpGeo(a.exposure, b.exposure, t),
  };
}

export function relightPlace(
  environment: PlaceEnvironment,
  rig: LightRig | undefined,
): PlaceEnvironment {
  const base = cloneAndNormalizeEnvironment(environment);
  if (!rig) {
    return base;
  }

  const mood = placeLightMood(rig);
  const fillFactor = clamp(4 / (Number.isFinite(rig.keyToFill) ? rig.keyToFill : 4), 0.25, 2);

  const dayPalette: MoodPalette = {
    sky: base.sky.map(([p, c]) => [p, c]),
    skyLight: Math.max(0.05, base.skyLight),
    ambientSky: base.ambient.sky,
    ambientGround: base.ambient.ground,
    ambientIntensity: Math.max(0.05, base.ambient.intensity),
    sunColor: base.sun.color,
    sunIntensity: Math.max(0.05, base.sun.intensity),
    exposure: base.exposure,
  };

  const goldenPalette: MoodPalette = {
    sky: GOLDEN_SKY,
    skyLight: 1.3,
    ambientSky: '#e6c3a8',
    ambientGround: '#6b4f3d',
    ambientIntensity: 2.4,
    sunColor: '#ffb067',
    sunIntensity: clamp(base.sun.intensity * 0.95, 0.25, 4),
    exposure: clamp(base.exposure * 1.2, 0.9, 1.7),
  };

  const duskMidPalette: MoodPalette = {
    sky: DUSK_MID_SKY,
    skyLight: 1,
    ambientSky: '#7f8dba',
    ambientGround: '#443d4c',
    ambientIntensity: 1.9,
    sunColor: '#c78c8a',
    sunIntensity: 1.3,
    exposure: 1.25,
  };

  // Brighter than a real night: people, ground and the shapes behind them have to be judged. The Night preset's
  // contrast of 12 to 1 cuts the fill to a third.
  const nightPalette: MoodPalette = {
    sky: NIGHT_SKY,
    skyLight: 1.2,
    ambientSky: '#6f8cc4',
    ambientGround: '#3d4a62',
    ambientIntensity: 3,
    sunColor: '#9bb8e8',
    sunIntensity: 1.5,
    exposure: 1.35,
  };

  const overcastPalette: MoodPalette = {
    sky: OVERCAST_SKY,
    skyLight: 1.1,
    ambientSky: '#d4dce6',
    ambientGround: '#6d727a',
    ambientIntensity: 1.5,
    sunColor: '#d8e0ea',
    sunIntensity: Math.min(base.sun.intensity, 0.35),
    exposure: 1.15,
  };

  let chosen: MoodPalette;
  if (mood === 'night') {
    chosen = nightPalette;
  } else if (mood === 'overcast') {
    chosen = overcastPalette;
  } else if (mood === 'day') {
    chosen = dayPalette;
  } else if (mood === 'golden') {
    const t = clamp((25 - rig.sun!.elevationDeg) / (25 - 6), 0, 1);
    chosen = blendPalettes(dayPalette, goldenPalette, t);
  } else {
    const el = rig.sun!.elevationDeg;
    if (el >= 0) {
      const t = clamp((6 - el) / 6, 0, 1);
      chosen = blendPalettes(goldenPalette, duskMidPalette, t);
    } else {
      const t = clamp((0 - el) / 4, 0, 1);
      chosen = blendPalettes(duskMidPalette, nightPalette, t);
    }
  }

  const fromLen = Math.hypot(base.sun.from[0], base.sun.from[1], base.sun.from[2]) || 1;
  let from: [number, number, number] = [...base.sun.from];
  if (rig.sun || mood === 'night') {
    const sunInput = rig.sun ?? { azimuthDeg: 110, elevationDeg: 30 };
    const dirRig: LightRig = mood === 'night'
      ? {
          ...rig,
          sun: {
            azimuthDeg: sunInput.azimuthDeg,
            elevationDeg: Math.max(20, sunInput.elevationDeg),
          },
        }
      : rig;
    const dir = previsRenderConfig(dirRig).key.direction;
    from = [round6(dir[0] * fromLen), round6(dir[1] * fromLen), round6(dir[2] * fromLen)];
  }

  const sunColor =
    rig.key.colorK !== undefined && Number.isFinite(rig.key.colorK)
      ? rgbToHex(kelvinToRgb(rig.key.colorK))
      : chosen.sunColor;

  const sky: Array<[number, string]> = chosen.sky.map(([p, c]) => [round6(p), c]);
  const sunIntensity =
    mood === 'day' && base.sun.intensity === 0
      ? 0
      : clamp(round6(chosen.sunIntensity), 0, 12);

  return {
    sky,
    skyLight: clamp(round6(chosen.skyLight * fillFactor), 0, 3),
    ambient: {
      sky: chosen.ambientSky,
      ground: chosen.ambientGround,
      intensity: clamp(round6(chosen.ambientIntensity * fillFactor), 0, 5),
    },
    sun: {
      color: sunColor,
      intensity: sunIntensity,
      from,
      center: [...base.sun.center],
      size: base.sun.size,
    },
    fog: {
      color: sampleSky(sky, 0.5),
      near: base.fog.near,
      far: base.fog.far,
    },
    exposure: clamp(round6(chosen.exposure), 0.2, 4),
  };
}
