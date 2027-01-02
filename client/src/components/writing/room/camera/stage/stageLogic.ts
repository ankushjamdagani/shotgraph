import * as THREE from 'three';
import type { PlacePlanObject } from '../../../../../../../server/src/domain/placePlan';

export type StageSelectionId =
  | 'camera'
  | 'target'
  | 'mood'
  | 'sun'
  | `object:${string}`
  | `part:${string}`;

export type StageDrawReason = 'init' | 'viewer' | 'camera' | 'scene' | 'time' | 'resize';

export type StageViewPreset = 'corner' | 'above' | 'side';

export type StageHandleMode = 'move' | 'turn';

export interface StageDragChange {
  /** Selected item id (`'camera'`, `'target'`, or `'object:<id or name>'`). */
  id: StageSelectionId;
  /** Whether this drag moved or turned the item. */
  mode: StageHandleMode;
  /** Sum of translation in metres `[dx, dy, dz]` (zeros when `mode === 'turn'`). */
  move: [number, number, number];
  /** Sum of rotation in degrees `[dTurn, dTilt]` (zeros when `mode === 'move'`; for people/things `dTilt` is `0`). */
  turn: [number, number];
}

export interface StagePictureDrag {
  /** Horizontal pointer delta in CSS pixels since the last event (0 on start/end/cancel). */
  dx: number;
  /** Vertical pointer delta in CSS pixels since the last event (0 on start/end/cancel). */
  dy: number;
  /** Lifecycle phase of the pointer gesture. */
  phase: 'start' | 'move' | 'end' | 'cancel';
}

export interface StagePictureWheel {
  /** Vertical wheel delta. */
  deltaY: number;
  /** Horizontal wheel delta. */
  deltaX: number;
}

export function selectionIdForObject(obj: { id?: string; name: string }): `object:${string}` {
  return `object:${obj.id ?? obj.name}`;
}

export function parseSelectionId(
  id: StageSelectionId | undefined,
):
  | { kind: 'none' }
  | { kind: 'camera' | 'target' | 'mood' | 'sun' }
  | { kind: 'object' | 'part'; key: string } {
  if (!id) return { kind: 'none' };
  if (id === 'camera' || id === 'target' || id === 'mood' || id === 'sun') return { kind: id };
  if (id.startsWith('object:')) return { kind: 'object', key: id.slice('object:'.length) };
  return { kind: 'part', key: id.slice('part:'.length) };
}

/**
 * Decides which of `small` and `main` must be redrawn for a given change.
 * `swapped === false` means the set is in `main` and the camera's picture is in `small`.
 * `swapped === true` means the camera's picture is in `main` and the set is in `small`.
 * When the viewer only looked around and the set is in `main`, `small` is untouched.
 * When the set is in `small`, drawing `small` into the lower-left corner of the renderer canvas
 * overwrites part of `main`, so `main` must also be redrawn.
 */
export function whatToDraw({
  reason,
  swapped,
  hasSmall,
}: {
  reason: StageDrawReason;
  swapped: boolean;
  hasSmall: boolean;
}): { drawSmall: boolean; drawMain: boolean } {
  if (reason === 'viewer') {
    if (!swapped) return { drawSmall: false, drawMain: true };
    return hasSmall ? { drawSmall: true, drawMain: true } : { drawSmall: false, drawMain: false };
  }
  return { drawSmall: hasSmall, drawMain: true };
}

/** Shadow maps only need an update when people, things, light, scene, or time changed. */
export function shadowNeedsUpdate(reason: StageDrawReason): boolean {
  return reason === 'init' || reason === 'scene' || reason === 'time';
}

/** Pixel ratio is 1 while dragging or playing, and sharp (capped at 2, or 1.5 on a phone) once settled. */
export function targetPixelRatio({
  interactive,
  isPhone,
  devicePixelRatio,
}: {
  interactive: boolean;
  isPhone: boolean;
  devicePixelRatio: number;
}): number {
  if (interactive) return 1;
  if (isPhone) return 1.5;
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.min(dpr, 2);
}

/** Fits a `viewAspect` rectangle inside `boxW × boxH` (in CSS pixels) while preserving its aspect ratio. */
export function computePictureViewport(
  boxW: number,
  boxH: number,
  viewAspect: number,
): { x: number; y: number; width: number; height: number } {
  const w = Math.max(1, boxW);
  const h = Math.max(1, boxH);
  const aspect = Number.isFinite(viewAspect) && viewAspect > 0 ? viewAspect : 16 / 9;
  if (w / h > aspect) {
    const width = Math.max(1, Math.round(h * aspect));
    return { x: Math.floor((w - width) / 2), y: 0, width, height: h };
  }
  const height = Math.max(1, Math.round(w / aspect));
  return { x: 0, y: Math.floor((h - height) / 2), width: w, height };
}

export interface ChainNode {
  userData?: { id?: unknown };
  parent?: ChainNode | null;
}

/** Finds the nearest non-empty `userData.id` walking up from a mesh through its ancestors. */
export function objectIdFromChain(node: ChainNode | null | undefined): string | undefined {
  let cur: ChainNode | null | undefined = node;
  while (cur) {
    const id = cur.userData?.id;
    if (typeof id === 'string') {
      const trimmed = id.trim();
      if (trimmed !== '') return trimmed;
    }
    cur = cur.parent;
  }
  return undefined;
}

const _ray = new THREE.Ray();
const _hit = new THREE.Vector3();
const _localFrom = new THREE.Vector3();
const _localTo = new THREE.Vector3();
const _box = new THREE.Box3();
const _yAxis = new THREE.Vector3(0, 1, 0);

function isRoofOrTall(obj: Pick<PlacePlanObject, 'id' | 'what' | 'size'>): boolean {
  return obj.size[1] > 1.2 || /roof|ceiling/i.test(obj.id) || /roof|ceiling/i.test(obj.what);
}

/**
 * Returns the ids of set objects (taller than 1.2 m or a roof) whose oriented box is crossed by
 * any segment from `viewerPos` to `targets`.
 */
export function fadedSetObjectIds(
  objects: readonly PlacePlanObject[],
  viewerPos: readonly [number, number, number],
  targets: readonly (readonly [number, number, number])[],
): Set<string> {
  const faded = new Set<string>();
  if (!objects.length || !targets.length) return faded;

  const from = new THREE.Vector3(...viewerPos);
  for (const obj of objects) {
    if (!isRoofOrTall(obj)) continue;
    const [cx, cy, cz] = obj.center;
    const [sx, sy, sz] = obj.size;
    _box.set(
      new THREE.Vector3(-sx / 2, -sy / 2, -sz / 2),
      new THREE.Vector3(sx / 2, sy / 2, sz / 2),
    );
    const invAngle = -THREE.MathUtils.degToRad(obj.turn);
    _localFrom.set(from.x - cx, from.y - cy, from.z - cz).applyAxisAngle(_yAxis, invAngle);
    if (_box.containsPoint(_localFrom)) continue;

    for (const target of targets) {
      _localTo.set(target[0] - cx, target[1] - cy, target[2] - cz).applyAxisAngle(_yAxis, invAngle);
      const dir = _localTo.clone().sub(_localFrom);
      const dist = dir.length();
      if (dist < 1e-5) continue;
      _ray.origin.copy(_localFrom);
      _ray.direction.copy(dir).divideScalar(dist);
      const hit = _ray.intersectBox(_box, _hit);
      if (hit && hit.distanceTo(_localFrom) < dist) {
        faded.add(obj.id);
        break;
      }
    }
  }
  return faded;
}

export function viewPresetPose(
  preset: StageViewPreset,
  center: readonly [number, number, number],
  radius: number,
): { position: [number, number, number]; target: [number, number, number] } {
  const [cx, cy, cz] = center;
  const r = Math.max(3.5, radius);
  if (preset === 'above') {
    return { position: [cx, cy + r * 1.35, cz + 0.01], target: [cx, cy, cz] };
  }
  if (preset === 'side') {
    return { position: [cx - r * 1.15, cy + r * 0.22, cz], target: [cx, cy, cz] };
  }
  return { position: [cx + r * 0.72, cy + r * 0.62, cz + r * 0.72], target: [cx, cy, cz] };
}

export function buildSnapKey(parts: {
  shotKey: string;
  variantKey: string;
  timeSec: number;
  width: number;
  height: number;
  sceneKey: string;
}): string {
  return `${parts.shotKey}|${parts.sceneKey}|${parts.timeSec.toFixed(4)}|${parts.width}x${parts.height}|${parts.variantKey}`;
}

/** LRU cache for `snap` data URLs, bounded to at most `maxEntries` (default 60). */
export class SnapCache {
  private readonly map = new Map<string, string>();
  constructor(private readonly maxEntries = 60) {}

  get size(): number {
    return this.map.size;
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  get(key: string): string | undefined {
    const value = this.map.get(key);
    if (value === undefined) return undefined;
    // Refresh LRU recency.
    this.map.delete(key);
    this.map.set(key, value);
    return value;
  }

  set(key: string, dataUrl: string): void {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, dataUrl);
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }

  clear(): void {
    this.map.clear();
  }
}
