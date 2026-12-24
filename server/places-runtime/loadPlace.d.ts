import type * as THREE from 'three';

export interface PlaceZoneManifest {
  id: string;
  file: string;
  sha256: string;
  bytes?: number;
  draws?: number;
  triangles?: number;
  meshes?: number;
  instances?: number;
  cost?: {
    draws: number;
    triangles: number;
    bytes: number;
    lights: number;
  };
}

export interface PlaceManifest {
  version: number;
  seed?: number;
  environment?: unknown;
  zones: PlaceZoneManifest[];
  lights?: Array<Record<string, unknown>>;
  materials?: Record<string, Record<string, unknown>>;
  views: PlaceViews;
}

export interface PlaceCamera {
  position: [number, number, number];
  target: [number, number, number];
  /** Focal length for a 36 mm wide sensor at 16:9. */
  mm: number;
}

export interface PlaceStandInPose {
  name: string;
  height: number;
  position: [number, number, number];
  body?: 'person' | 'four_legs';
  stance?: 'stand' | 'crouch' | 'kneel' | 'sit' | 'lie';
  facingDeg?: number;
}

export interface PlaceStandInTrack {
  name: string;
  height: number;
  keys: Array<{ t: number; position: [number, number, number] }>;
}

export interface PlaceStandIns {
  scouts: Record<string, PlaceStandInPose[]>;
  track: PlaceStandInTrack[];
}

export interface PlaceViewAbout {
  label: string;
  why?: string;
}

export interface PlaceViews {
  scouts: Record<string, PlaceCamera>;
  track: Array<PlaceCamera & { t: number }>;
  standIns?: PlaceStandIns;
  about?: Record<string, PlaceViewAbout>;
}

export interface LoadedPlace {
  root: THREE.Group;
  dispose: () => void;
}

export function loadPlace(options: {
  manifest: PlaceManifest;
  fetchZone: (zone: PlaceZoneManifest) => Promise<ArrayBuffer>;
  signal?: AbortSignal;
}): Promise<LoadedPlace>;

export function applyPlaceEnvironment(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer | null | undefined,
  environment?: unknown,
): () => void;

export function configurePlaceRenderer(renderer: THREE.WebGLRenderer): void;
