import type { PlacePlanObject } from './placePlan.js';

type Vec3 = [number, number, number];
/** A box of a 3D set: `center` is its middle and `turn` its rotation about Y, in degrees. */
export type TurnedBox = Pick<PlacePlanObject, 'center' | 'size' | 'turn'>;

export function toLocalBox(p: Vec3, obj: TurnedBox): Vec3 {
  const dx = p[0] - obj.center[0];
  const dy = p[1] - obj.center[1];
  const dz = p[2] - obj.center[2];
  const rad = (obj.turn * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [
    dx * c - dz * s,
    dy,
    dx * s + dz * c,
  ];
}

export function pointInTurnedBox(p: Vec3, obj: TurnedBox, pad = 0): boolean {
  const [lx, ly, lz] = toLocalBox(p, obj);
  const hx = obj.size[0] / 2 + pad;
  const hy = obj.size[1] / 2 + pad;
  const hz = obj.size[2] / 2 + pad;
  return Math.abs(lx) <= hx && Math.abs(ly) <= hy && Math.abs(lz) <= hz;
}

export function segmentIntersectsTurnedBox(a: Vec3, b: Vec3, obj: TurnedBox): boolean {
  const la = toLocalBox(a, obj);
  const lb = toLocalBox(b, obj);
  const half = [obj.size[0] / 2, obj.size[1] / 2, obj.size[2] / 2];
  let tMin = 0;
  let tMax = 1;
  for (let i = 0; i < 3; i += 1) {
    const dir = lb[i] - la[i];
    if (Math.abs(dir) < 1e-12) {
      if (la[i] < -half[i] || la[i] > half[i]) return false;
    } else {
      let t1 = (-half[i] - la[i]) / dir;
      let t2 = (half[i] - la[i]) / dir;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return false;
    }
  }
  return tMax >= tMin;
}

export function isStandingOn(p: Vec3, obj: TurnedBox, tolerance = 0.03): boolean {
  const [lx, ly, lz] = toLocalBox(p, obj);
  const hx = obj.size[0] / 2;
  const hy = obj.size[1] / 2;
  const hz = obj.size[2] / 2;
  return Math.abs(lx) <= hx && Math.abs(lz) <= hz && Math.abs(ly - hy) <= tolerance;
}

export function isFeetInsideSolid(p: Vec3, obj: TurnedBox & { solid: boolean }, tolerance = 0.03): boolean {
  if (!obj.solid) return false;
  if (isStandingOn(p, obj, tolerance)) return false;
  const [lx, ly, lz] = toLocalBox(p, obj);
  const hx = obj.size[0] / 2;
  const hy = obj.size[1] / 2;
  const hz = obj.size[2] / 2;
  return Math.abs(lx) < hx && Math.abs(lz) < hz && ly > -hy - tolerance && ly < hy - tolerance;
}
