export const FPS: number;
export const DURATION: number;
export const FRAMES: number;
export const WIDTH: number;
export const HEIGHT: number;

export function fovFor(mm: number): number;
export function smoothstep(p: number): number;

export function interpolateVec3Keys(
  keys: ReadonlyArray<{ t: number; position: readonly [number, number, number] }>,
  t: number,
): [number, number, number];

export interface ShotCamera {
  position: [number, number, number];
  target: [number, number, number];
  mm: number;
}

export interface ShotStandInPose {
  name: string;
  height: number;
  position: [number, number, number];
}

export interface ShotStandInTrack {
  name: string;
  height: number;
  keys: Array<{ t: number; position: [number, number, number] }>;
}

export interface ShotSiteInput {
  ids: string[];
  scouts: Record<string, ShotCamera>;
  track: Array<ShotCamera & { t: number }>;
  trackTimes: number[];
  standIns?: {
    scouts: Record<string, ShotStandInPose[]>;
    track: ShotStandInTrack[];
  };
}

export interface ShotSiteHandle {
  ids: string[];
  scouts: Record<string, ShotCamera>;
  trackTimes: number[];
  trackCamera: (t: number) => ShotCamera;
  standIns: {
    scouts: Record<string, ShotStandInPose[]>;
    track: ShotStandInTrack[];
  } | null;
  trackStandIns: (t: number) => ShotStandInPose[];
}

export function makeShot(site: ShotSiteInput): ShotSiteHandle;
