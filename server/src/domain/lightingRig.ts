import type { LightRig } from './scene.js';

export const SHOW_TRANSFORMS = ['aces_filmic', 'agx', 'neutral'] as const;
export type ShowTransform = (typeof SHOW_TRANSFORMS)[number];

export interface PrevisRenderLight {
  readonly direction: readonly [number, number, number];
  readonly color: readonly [number, number, number];
  readonly intensity: number;
}

export interface PrevisRenderConfig {
  readonly key: PrevisRenderLight;
  readonly fill: PrevisRenderLight;
  readonly toneMapping: ShowTransform;
  readonly shadowRadius: number;
}

const DEG_TO_RAD = Math.PI / 180;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeVec3(x: number, y: number, z: number): readonly [number, number, number] {
  const len = Math.hypot(x, y, z);
  if (!Number.isFinite(len) || len < 1e-8) return Object.freeze([0, 1, 0]);
  return Object.freeze([x / len, y / len, z / len]);
}

/**
 * Converts a correlated color temperature in Kelvin to linear-ish sRGB [0..1]
 * using Tanner Helland's approximation.
 */
export function kelvinToRgb(k: number): [number, number, number] {
  const safeK = Number.isFinite(k) ? clamp(k, 1000, 40000) : 5600;
  const temp = safeK / 100;

  let r: number;
  let g: number;
  let b: number;

  if (temp <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(temp) - 161.1195681661;
    b = temp <= 19 ? 0 : 138.5177312231 * Math.log(temp - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(temp - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(temp - 60, -0.0755148492);
    b = 255;
  }

  return [
    clamp(r, 0, 255) / 255,
    clamp(g, 0, 255) / 255,
    clamp(b, 0, 255) / 255,
  ];
}

function warmthLabel(colorK: number): string {
  if (colorK <= 3800) return 'warm';
  if (colorK <= 5200) return 'neutral';
  if (colorK <= 6500) return 'daylight';
  return 'cool';
}

function elevationLabel(elevationDeg: number): string {
  if (elevationDeg < 20) return 'low';
  if (elevationDeg < 35) return 'mid-height';
  return 'high';
}

const COMPASS_SECTORS = [
  'north',
  'north-east',
  'east',
  'south-east',
  'south',
  'south-west',
  'west',
  'north-west',
] as const;

function compassBearing(azimuthDeg: number): string {
  const normalized = ((azimuthDeg % 360) + 360) % 360;
  const idx = Math.round(normalized / 45) % 8;
  return COMPASS_SECTORS[idx]!;
}

/**
 * Formats a world-space LightRig as a prompt-ready lighting description.
 *
 * Yaw & azimuth convention (matches previs camera in `previs/camera.ts`):
 * - `0° = +Z`, `90° = +X`, `180° = -Z`, `270° = -X` in Three.js world space (`+Y` is up).
 * - `cameraYawDeg` is the bearing the camera looks along (`forward = (sin(yaw), 0, cos(yaw))`).
 * - Camera-right in right-handed Three.js coordinates (`forward × up`) is `(-cos(yaw), 0, sin(yaw))`.
 * - A reverse angle (`cameraYawDeg + 180`) negates both `forward` and `right`, flipping
 *   camera-left/camera-right and front/back wording symmetrically.
 */
export function describeLightRig(rig: LightRig, cameraYawDeg?: number): string {
  const parts: string[] = [];

  const colorPart =
    rig.key.colorK !== undefined && Number.isFinite(rig.key.colorK)
      ? `${warmthLabel(rig.key.colorK)} key (${Math.round(rig.key.colorK)} K)`
      : 'key';

  const trimmedSource = rig.key.source.trim();
  const hasArticle = /^(the|a|an)\s+/i.test(trimmedSource);
  const sourceClause = `from ${hasArticle ? trimmedSource : `the ${trimmedSource}`}`;

  let directionClause = '';
  if (rig.sun) {
    const elev = elevationLabel(rig.sun.elevationDeg);
    if (cameraYawDeg !== undefined && Number.isFinite(cameraYawDeg)) {
      const azRad = rig.sun.azimuthDeg * DEG_TO_RAD;
      const yawRad = cameraYawDeg * DEG_TO_RAD;
      const lx = Math.sin(azRad);
      const lz = Math.cos(azRad);
      const fwdX = Math.sin(yawRad);
      const fwdZ = Math.cos(yawRad);
      const rightX = -Math.cos(yawRad);
      const rightZ = Math.sin(yawRad);

      // Positive frontDot means the light sits in front of the camera (behind the subject -> back light).
      // Negative frontDot means the light sits behind the camera (illuminating the subject's front -> front light).
      const frontDot = lx * fwdX + lz * fwdZ;
      const rightDot = lx * rightX + lz * rightZ;

      const horizontal: string[] = [];
      if (Math.abs(rightDot) >= 0.25) {
        horizontal.push(rightDot > 0 ? 'camera-right' : 'camera-left');
      }
      if (Math.abs(frontDot) >= 0.25) {
        horizontal.push(frontDot > 0 ? 'back' : 'front');
      }
      directionClause =
        horizontal.length > 0 ? `, ${horizontal.join(', ')} and ${elev}` : `, ${elev}`;
    } else {
      directionClause = `, from the ${compassBearing(rig.sun.azimuthDeg)}, ${elev}`;
    }
  }

  const keySentence = `${rig.key.hardness} ${colorPart} ${sourceClause}${directionClause}`;

  parts.push(keySentence);

  const ratio = Number(clamp(rig.keyToFill, 1, 32).toFixed(1));
  parts.push(`${ratio}:1 key-to-fill`);

  if (rig.practicals && rig.practicals.length > 0) {
    const cleanPracticals = rig.practicals.map((p) => p.trim()).filter(Boolean);
    if (cleanPracticals.length > 0) {
      parts.push(`practicals: ${cleanPracticals.join(', ')}`);
    }
  }

  return parts.join('; ');
}

const DEFAULT_KEY_DIR = normalizeVec3(3, 4, 3);
const DEFAULT_FILL_DIR = normalizeVec3(-3, 2, 2);
const DEFAULT_KEY_COLOR: readonly [number, number, number] = Object.freeze([
  1,
  0xe1 / 255,
  0xb7 / 255,
]);
const DEFAULT_FILL_COLOR: readonly [number, number, number] = Object.freeze([
  0x93 / 255,
  0xc5 / 255,
  0xfd / 255,
]);
const DEFAULT_KEY_INTENSITY = 2.1;
const DEFAULT_FILL_INTENSITY = 0.65;

/**
 * Builds an immutable PrevisRenderConfig from an optional LightRig and ShowTransform.
 * When `rig` is absent, reproduces the default look-tier lighting closely.
 */
export function previsRenderConfig(
  rig?: LightRig,
  transform: ShowTransform = 'aces_filmic',
): PrevisRenderConfig {
  const toneMapping: ShowTransform = SHOW_TRANSFORMS.includes(transform)
    ? transform
    : 'aces_filmic';

  if (!rig) {
    return Object.freeze({
      key: Object.freeze({
        direction: DEFAULT_KEY_DIR,
        color: DEFAULT_KEY_COLOR,
        intensity: DEFAULT_KEY_INTENSITY,
      }),
      fill: Object.freeze({
        direction: DEFAULT_FILL_DIR,
        color: DEFAULT_FILL_COLOR,
        intensity: DEFAULT_FILL_INTENSITY,
      }),
      toneMapping,
      shadowRadius: 2,
    });
  }

  const keyDirection = rig.sun
    ? (() => {
        const az = clamp(rig.sun.azimuthDeg, -180, 360) * DEG_TO_RAD;
        const el = clamp(rig.sun.elevationDeg, -10, 90) * DEG_TO_RAD;
        const cosEl = Math.cos(el);
        return normalizeVec3(Math.sin(az) * cosEl, Math.sin(el), Math.cos(az) * cosEl);
      })()
    : DEFAULT_KEY_DIR;

  const keyColor: readonly [number, number, number] =
    rig.key.colorK !== undefined && Number.isFinite(rig.key.colorK)
      ? Object.freeze(kelvinToRgb(rig.key.colorK))
      : DEFAULT_KEY_COLOR;

  const fillDirection = rig.sun
    ? normalizeVec3(
        -keyDirection[0],
        Math.max(0.25, Math.abs(keyDirection[1]) * 0.5),
        -keyDirection[2],
      )
    : DEFAULT_FILL_DIR;

  const keyToFill = clamp(Number.isFinite(rig.keyToFill) ? rig.keyToFill : 4, 1, 32);
  const fillIntensity = DEFAULT_KEY_INTENSITY / keyToFill;
  const shadowRadius = rig.key.hardness === 'soft' ? 4 : 1;

  return Object.freeze({
    key: Object.freeze({
      direction: keyDirection,
      color: keyColor,
      intensity: DEFAULT_KEY_INTENSITY,
    }),
    fill: Object.freeze({
      direction: fillDirection,
      color: DEFAULT_FILL_COLOR,
      intensity: fillIntensity,
    }),
    toneMapping,
    shadowRadius,
  });
}
