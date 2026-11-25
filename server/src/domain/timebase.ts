export const SUPPORTED_PROJECT_FPS = [23.976, 24, 25, 29.97, 30, 59.94, 60] as const;
export type SupportedProjectFps = (typeof SUPPORTED_PROJECT_FPS)[number];

export interface RationalFrameRate {
  fps: number;
  numerator: number;
  denominator: number;
  exactFps: number;
  nominalFps: number;
  ffmpegRate: string;
  fcpxmlFrameDuration: string;
  blenderFps: number;
  blenderFpsBase: number;
  dropFrame: false;
  label: string;
}

/**
 * Normalizes a numeric or string rational frame rate (including 24000/1001, 23.976, 29.97, 59.94)
 * into its canonical SupportedProjectFps value when recognized.
 */
export function normalizeProjectFps(value: number | string | { numerator: number; denominator: number }): SupportedProjectFps | undefined {
  let numeric: number;
  if (typeof value === 'object' && value !== null) {
    if (!Number.isFinite(value.numerator) || !Number.isFinite(value.denominator) || value.denominator <= 0) {
      return undefined;
    }
    numeric = value.numerator / value.denominator;
  } else if (typeof value === 'string') {
    const trimmed = value.trim();
    const slash = trimmed.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
    if (slash) {
      const num = Number(slash[1]);
      const den = Number(slash[2]);
      if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) return undefined;
      numeric = num / den;
    } else {
      numeric = Number(trimmed);
    }
  } else {
    numeric = value;
  }

  if (!Number.isFinite(numeric) || numeric <= 0) return undefined;
  if (Math.abs(numeric - 24000 / 1001) < 0.01 || Math.abs(numeric - 23.98) < 0.005) return 23.976;
  if (Math.abs(numeric - 30000 / 1001) < 0.01) return 29.97;
  if (Math.abs(numeric - 60000 / 1001) < 0.01) return 59.94;
  for (const candidate of [24, 25, 30, 60] as const) {
    if (Math.abs(numeric - candidate) < 0.0001) return candidate;
  }
  return undefined;
}

export function isSupportedProjectFps(fps: unknown): fps is SupportedProjectFps {
  return typeof fps === 'number' && normalizeProjectFps(fps) === fps;
}

/**
 * Resolves exact rational timing metadata for timeline math, FFmpeg, Blender, and FCPXML/EDL.
 * Note: Drop-frame timecode is not implemented; all SMPTE timecodes emitted are explicitly NDF.
 */
export function rationalFrameRate(fps: number): RationalFrameRate {
  const normalized = normalizeProjectFps(fps);
  if (normalized === 23.976) {
    const exactFps = 24000 / 1001;
    return {
      fps: 23.976,
      numerator: 1001,
      denominator: 24000,
      exactFps,
      nominalFps: 24,
      ffmpegRate: '24000/1001',
      fcpxmlFrameDuration: '1001/24000s',
      blenderFps: 24,
      blenderFpsBase: 1.001,
      dropFrame: false,
      label: '23.976 fps (24000/1001)',
    };
  }
  if (normalized === 29.97) {
    const exactFps = 30000 / 1001;
    return {
      fps: 29.97,
      numerator: 1001,
      denominator: 30000,
      exactFps,
      nominalFps: 30,
      ffmpegRate: '30000/1001',
      fcpxmlFrameDuration: '1001/30000s',
      blenderFps: 30,
      blenderFpsBase: 1.001,
      dropFrame: false,
      label: '29.97 fps (30000/1001 NDF)',
    };
  }
  if (normalized === 59.94) {
    const exactFps = 60000 / 1001;
    return {
      fps: 59.94,
      numerator: 1001,
      denominator: 60000,
      exactFps,
      nominalFps: 60,
      ffmpegRate: '60000/1001',
      fcpxmlFrameDuration: '1001/60000s',
      blenderFps: 60,
      blenderFpsBase: 1.001,
      dropFrame: false,
      label: '59.94 fps (60000/1001 NDF)',
    };
  }
  const safe = Number.isFinite(fps) && fps > 0 ? fps : 30;
  const rounded = Math.round(safe);
  const integer = Math.abs(safe - rounded) < 0.0001;
  const denominator = integer ? rounded : Math.round(safe * 1000);
  const numerator = integer ? 1 : 1000;
  return {
    fps: safe,
    numerator,
    denominator,
    exactFps: denominator / numerator,
    nominalFps: Math.max(1, rounded),
    ffmpegRate: integer ? String(rounded) : `${denominator}/${numerator}`,
    fcpxmlFrameDuration: `${numerator}/${denominator}s`,
    blenderFps: Math.max(1, rounded),
    blenderFpsBase: integer ? 1 : rounded / safe,
    dropFrame: false,
    label: `${safe} fps`,
  };
}

export function framesToTimecode(frameCount: number, fps: number): string {
  const rate = rationalFrameRate(fps);
  const nominal = rate.nominalFps;
  const safeFrames = Math.max(0, Math.round(frameCount));
  const ff = safeFrames % nominal;
  const totalSec = Math.floor(safeFrames / nominal);
  const ss = totalSec % 60;
  const mm = Math.floor(totalSec / 60) % 60;
  const hh = Math.floor(totalSec / 3600);
  return [hh, mm, ss, ff].map((v) => String(v).padStart(2, '0')).join(':');
}

export function secondsToTimecode(seconds: number, fps: number): string {
  const rate = rationalFrameRate(fps);
  const frameCount = Math.round(Math.max(0, seconds) * (rate.denominator / rate.numerator));
  return framesToTimecode(frameCount, fps);
}
