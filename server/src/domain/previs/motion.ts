// Pure previs math shared by the client viewport and the server motion seed.
import { MathUtils, Vector3 } from 'three';
import { PREVIS_STANCES, type PrevisObject, type PrevisStance } from '../../services/previsLayout.js';

export type PrevisStanceWeights = Record<PrevisStance, number> & { air: number };

const radians = MathUtils.degToRad;

const easeFraction = (fraction: number, easing: NonNullable<PrevisObject['motion']>[number]['easing']) => {
  switch (easing) {
    case 'ease_in': return fraction * fraction;
    case 'ease_out': return 1 - (1 - fraction) ** 2;
    case 'ease_in_out': return fraction * fraction * (3 - 2 * fraction);
    case 'hold': return fraction < 1 ? 0 : 1;
    default: return fraction;
  }
};

/** Centripetal Catmull-Rom between p1 and p2 (no overshoot on uneven spacing, no cusps). */
function centripetal(p0: Vector3, p1: Vector3, p2: Vector3, p3: Vector3, t: number) {
  const knot = (a: Vector3, b: Vector3) => Math.max(1e-4, Math.sqrt(a.distanceTo(b)));
  const t1 = knot(p0, p1);
  const t2 = t1 + knot(p1, p2);
  const t3 = t2 + knot(p2, p3);
  const u = t1 + (t2 - t1) * t;
  const mix = (a: Vector3, b: Vector3, ta: number, tb: number) =>
    a.clone().multiplyScalar((tb - u) / (tb - ta)).addScaledVector(b, (u - ta) / (tb - ta));
  const a1 = mix(p0, p1, 0, t1);
  const a2 = mix(p1, p2, t1, t2);
  const a3 = mix(p2, p3, t2, t3);
  const b1 = mix(a1, a2, 0, t2);
  const b2 = mix(a2, a3, t1, t3);
  return mix(b1, b2, t1, t2);
}

/** Birds fly curves, not polylines: a spline through their marks, still passing every mark at its time. */
function birdPosition(object: PrevisObject, progress: number) {
  const marks = object.motion!;
  const p = MathUtils.clamp(progress, 0, 1);
  const found = marks.findIndex(mark => mark.at > p);
  const next = found > 0 ? found : marks.length - 1;
  const start = marks[next - 1];
  const end = marks[next];
  const t = easeFraction(MathUtils.clamp((p - start.at) / (end.at - start.at), 0, 1), end.easing);
  const p1 = new Vector3(...start.position);
  const p2 = new Vector3(...end.position);
  // Perched or hovering in place: no curve to fly.
  if (p1.distanceTo(p2) < 0.01) return p1;
  // A perch on either side stops the curve from swinging through it.
  const before = marks[next - 2] && new Vector3(...marks[next - 2].position);
  const after = marks[next + 1] && new Vector3(...marks[next + 1].position);
  const p0 = before && before.distanceTo(p1) >= 0.01 ? before : p1.clone().multiplyScalar(2).sub(p2);
  const p3 = after && after.distanceTo(p2) >= 0.01 ? after : p2.clone().multiplyScalar(2).sub(p1);
  return centripetal(p0, p1, p2, p3, t);
}

function birdRestYaw(object: PrevisObject, progress: number) {
  const marks = object.motion!;
  const current = [...marks].reverse().find(mark => mark.at <= progress) ?? marks[0];
  if (current.facingDeg !== undefined) return radians(current.facingDeg);
  // Face where it is about to fly, else where it came from.
  const ordered = [...marks.filter(mark => mark.at > current.at), ...[...marks].reverse().filter(mark => mark.at <= current.at)];
  const from = new Vector3(...current.position);
  for (const mark of ordered) {
    const dx = mark.position[0] - from.x;
    const dz = mark.position[2] - from.z;
    if (Math.hypot(dx, dz) > 0.05) return mark.at > current.at ? Math.atan2(dx, dz) : Math.atan2(-dx, -dz);
  }
  return radians(object.facingDeg ?? 0);
}

const wrapAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

/**
 * Full flight pose for a bird: heading and pitch from its path, bank from how hard it turns at its real speed.
 * speed is metres per second for the given shot duration. Pure in progress, so renders repeat exactly.
 */
export function samplePrevisPose(object: PrevisObject, progress: number, durationSec = 4) {
  const { position, yaw } = samplePrevisObject(object, progress);
  if (object.kind !== 'bird' || !object.motion) return { position, yaw, pitch: 0, bank: 0, speed: 0 };
  const h = 0.004;
  const a = birdPosition(object, progress - h);
  const b = birdPosition(object, progress + h);
  const span = Math.min(1, progress + h) - Math.max(0, progress - h);
  const velocity = b.sub(a).divideScalar(Math.max(1e-6, span * durationSec));
  const speed = velocity.length();
  const flying = MathUtils.smoothstep(speed, 0.15, 1.2);
  const horizontal = Math.hypot(velocity.x, velocity.z);
  const pitch = flying * MathUtils.clamp(Math.atan2(velocity.y, Math.max(1e-6, horizontal)), -1.2, 1.2);
  const yawBefore = samplePrevisObject(object, Math.max(0, progress - h)).yaw;
  const yawAfter = samplePrevisObject(object, Math.min(1, progress + h)).yaw;
  const turnRate = wrapAngle(yawAfter - yawBefore) / Math.max(1e-6, span * durationSec);
  const bank = flying * MathUtils.clamp(Math.atan2(horizontal * turnRate, 9.81), -0.95, 0.95);
  return { position, yaw, pitch, bank, speed };
}

export function samplePrevisObject(object: PrevisObject, progress: number) {
  const position = new Vector3(...object.position);
  const marks = object.motion;
  if (marks && object.kind === 'bird') {
    position.copy(birdPosition(object, progress));
    const h = 0.004;
    const ahead = birdPosition(object, progress + h);
    const behind = birdPosition(object, progress - h);
    const dx = ahead.x - behind.x;
    const dz = ahead.z - behind.z;
    const rest = birdRestYaw(object, progress);
    // Speed in metres per unit of shot progress; below a slow hop the bird keeps its perched heading.
    const travel = Math.hypot(dx, dz) / (2 * h);
    const weight = MathUtils.smoothstep(travel, 0.4, 3);
    const heading = travel > 1e-4 ? Math.atan2(dx, dz) : rest;
    return { position, yaw: rest + wrapAngle(heading - rest) * weight };
  }
  if (!marks) {
    const end = object.endPosition && new Vector3(...object.endPosition);
    const t = MathUtils.clamp(progress, 0, 1);
    if (end) position.lerp(end, t * t * (3 - 2 * t));
    const delta = end?.sub(new Vector3(...object.position));
    const alignsToMotion = object.kind === 'actor' || object.kind === 'vehicle' || object.kind === 'bird'
      || /\b(actor|character|person|stand-in|mannequin)\b/i.test(object.name);
    const yaw = object.facingDeg !== undefined ? radians(object.facingDeg)
      : alignsToMotion && delta ? Math.atan2(delta.x, delta.z) : 0;
    return { position, yaw };
  }

  const index = marks.findIndex(mark => mark.at > progress);
  const end = marks[index > 0 ? index : marks.length - 1];
  const start = marks[index > 0 ? index - 1 : marks.length - 2];
  const fraction = MathUtils.clamp((progress - start.at) / (end.at - start.at), 0, 1);
  let t = fraction;
  switch (end.easing) {
    case 'ease_in': t *= t; break;
    case 'ease_out': t = 1 - (1 - t) ** 2; break;
    case 'ease_in_out': t = t * t * (3 - 2 * t); break;
    case 'hold': t = t < 1 ? 0 : 1; break;
  }
  position.set(...start.position).lerp(new Vector3(...end.position), t);
  const dx = end.position[0] - start.position[0];
  const dz = end.position[2] - start.position[2];
  const orientationMark = [...marks].reverse().find(mark => mark.at <= start.at && mark.facingDeg !== undefined);
  const direction = Math.atan2(dx, dz);
  const yawStart = start.facingDeg !== undefined ? radians(start.facingDeg)
    : orientationMark?.facingDeg !== undefined ? radians(orientationMark.facingDeg)
      : object.kind === 'vehicle' && (dx || dz) ? direction : radians(object.facingDeg ?? 0);
  const yawEnd = end.facingDeg === undefined ? yawStart : radians(end.facingDeg);
  const turn = Math.atan2(Math.sin(yawEnd - yawStart), Math.cos(yawEnd - yawStart));
  return { position, yaw: yawStart + turn * t };
}

export function previsDistanceTravelled(object: PrevisObject, progress: number, position: Vector3) {
  const marks = object.motion;
  const start = new Vector3(...(marks?.[0].position ?? object.position));
  let distance = 0;
  for (const mark of marks?.slice(1) ?? []) {
    if (mark.at > progress) break;
    const end = new Vector3(...mark.position);
    distance += Math.hypot(end.x - start.x, end.z - start.z);
    start.copy(end);
  }
  return distance + Math.hypot(position.x - start.x, position.z - start.z);
}

/** A rise or fall slower than this is a climb, such as walking over a hill. */
const MAX_JUMP_HALF_SEC = 1;

const zeroStanceWeights = (): PrevisStanceWeights => ({
  stand: 0,
  crouch: 0,
  kneel: 0,
  sit: 0,
  lie: 0,
  air: 0,
});

/** The stance at a mark: its own, or the last one named before it. Without an index, the one somebody ends in. */
export function previsStanceAtMark(object: PrevisObject, index = (object.motion?.length ?? 0) - 1): PrevisStance {
  const named = object.motion?.slice(0, index + 1).reverse().find(({ stance }) => stance)?.stance ?? object.stance;
  return named && PREVIS_STANCES.includes(named) ? named : 'stand';
}

/**
 * Pure stance and jump-air weights at shot progress `progress` in [0, 1].
 * Stance weights sum to 1; a mark without a stance keeps the last one; each mark's stance is reached at that mark with an eased transition
 * starting at most 0.5 s before it. `air` is in [0, 1] only when feet rise above a level/linear
 * path between surrounding support marks.
 */
export function samplePrevisStance(
  object: PrevisObject,
  progress: number,
  durationSec = 4,
): PrevisStanceWeights {
  const weights = zeroStanceWeights();
  const marks = object.motion;
  if (!marks || marks.length === 0) {
    weights[previsStanceAtMark(object)] = 1;
    return weights;
  }

  const dur = Math.max(1e-4, durationSec);
  const p = MathUtils.clamp(progress, 0, 1);
  const found = marks.findIndex((mark) => mark.at > p);
  const nextIdx = found > 0 ? found : marks.length - 1;
  const prevIdx = Math.max(0, nextIdx - 1);
  const prevMark = marks[prevIdx];
  const nextMark = marks[nextIdx];

  // A mark that names no stance keeps the one before it: somebody who sits and turns stays seated.
  const prevStance = previsStanceAtMark(object, prevIdx);
  const nextStance = nextMark.stance ?? prevStance;

  const segSec = Math.max(0, (nextMark.at - prevMark.at) * dur);
  const transSec = Math.min(0.5, segSec);
  const tSec = p * dur;
  const endSec = nextMark.at * dur;
  const startSec = endSec - transSec;

  if (transSec <= 1e-6 || tSec >= endSec) {
    weights[nextStance] = 1;
  } else if (tSec <= startSec) {
    weights[prevStance] = 1;
  } else {
    const alpha = MathUtils.clamp((tSec - startSec) / transSec, 0, 1);
    const w = alpha * alpha * (3 - 2 * alpha);
    weights[prevStance] += 1 - w;
    weights[nextStance] += w;
  }

  // Compute `air` by comparing height against the straight line between surrounding support/rest marks.
  // A mark is a support mark unless it is the top of a jump: above both neighbours, and reached and left quickly.
  const supportIndices: number[] = [];
  for (let i = 0; i < marks.length; i += 1) {
    if (i === 0 || i === marks.length - 1) {
      supportIndices.push(i);
      continue;
    }
    const yPrev = marks[i - 1].position[1];
    const yCurr = marks[i].position[1];
    const yNext = marks[i + 1].position[1];
    const quick = (marks[i].at - marks[i - 1].at) * dur <= MAX_JUMP_HALF_SEC && (marks[i + 1].at - marks[i].at) * dur <= MAX_JUMP_HALF_SEC;
    const isJump = quick && yCurr > yPrev + 1e-4 && yCurr > yNext + 1e-4;
    if (!isJump) supportIndices.push(i);
  }

  let leftIdx = 0;
  let rightIdx = marks.length - 1;
  for (const idx of supportIndices) {
    if (marks[idx].at <= p) leftIdx = idx;
    if (marks[idx].at >= p) {
      rightIdx = idx;
      break;
    }
  }
  const leftMark = marks[leftIdx];
  const rightMark = marks[rightIdx];
  const spanAt = rightMark.at - leftMark.at;
  const lineFrac = spanAt > 1e-6 ? MathUtils.clamp((p - leftMark.at) / spanAt, 0, 1) : 0;
  const lineY = leftMark.position[1] + (rightMark.position[1] - leftMark.position[1]) * lineFrac;
  const currentY = samplePrevisObject(object, p).position.y;
  const clearance = currentY - lineY;
  const height = Math.max(0.05, object.size[1]);
  weights.air = MathUtils.smoothstep(clearance, 0.08 * height, 0.22 * height);

  return weights;
}

/** How high the top of a person is drawn in each stance, as a part of their standing height. */
export const PREVIS_STANCE_HEIGHT: Record<PrevisStance, number> = { stand: 1, crouch: 0.76, kneel: 0.85, sit: 0.7, lie: 0.17 };

/** How far somebody's head is below where it is when they stand. Their box keeps its standing size in every stance. */
export function previsHeadDrop(object: PrevisObject, progress: number, durationSec?: number) {
  if (object.kind !== 'actor' || object.body === 'four_legs') return 0;
  const weights = samplePrevisStance(object, progress, durationSec);
  return PREVIS_STANCES.reduce((drop, stance) => drop + weights[stance] * (1 - PREVIS_STANCE_HEIGHT[stance]), 0) * object.size[1];
}
