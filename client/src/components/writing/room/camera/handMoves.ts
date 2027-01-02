import { MathUtils, Vector3 } from 'three';
import type { CameraPath } from '../../../../../../server/src/domain/previs/camera';
import type { PrevisSideName } from '../../../../../../server/src/domain/shotSpec';
import { PREVIS_SIDE_ANGLES } from '../../../../../../server/src/domain/previs/camera';
import { aimed, angles, shiftsTo, type Point } from './exact';
import type { CameraPose, FramingAngle } from './measured';

const UP = new Vector3(0, 1, 0);
const MIN_DISTANCE = 0.2;
const MAX_PITCH_RAD = MathUtils.degToRad(89.5);
const MIN_PITCH_RAD = MathUtils.degToRad(-85);

const HEIGHT_RAD: Record<FramingAngle, number> = {
  low: -0.12,
  eye: 0.12,
  high: 0.55,
  overhead: Math.PI / 2 - 0.008,
};

function spherical(from: Point, centre: Point) {
  const offset = new Vector3(from[0] - centre[0], from[1] - centre[1], from[2] - centre[2]);
  const distance = Math.max(MIN_DISTANCE, offset.length());
  const bearing = Math.atan2(offset.x, offset.z);
  const pitch = Math.asin(MathUtils.clamp(offset.y / distance, -1, 1));
  return { distance, bearing, pitch };
}

function fromSpherical(centre: Point, distance: number, bearing: number, pitch: number): [number, number, number] {
  const horiz = Math.cos(pitch) * distance;
  return [
    centre[0] + Math.sin(bearing) * horiz,
    centre[1] + Math.sin(pitch) * distance,
    centre[2] + Math.cos(bearing) * horiz,
  ];
}

/** Orbit camera around `centre` by `dx` (horizontal radians) and `dy` (vertical radians). */
export function goAround(pose: CameraPose, centre: Point, dx: number, dy: number): CameraPose {
  const { distance, bearing, pitch } = spherical(pose.position, centre);
  const nextBearing = bearing + dx;
  const nextPitch = MathUtils.clamp(pitch + dy, MIN_PITCH_RAD, MAX_PITCH_RAD);
  const position = fromSpherical(centre, distance, nextBearing, nextPitch);
  const targetOffset = new Vector3(pose.target[0] - centre[0], pose.target[1] - centre[1], pose.target[2] - centre[2])
    .applyAxisAngle(UP, dx);
  const target: Point = [centre[0] + targetOffset.x, centre[1] + targetOffset.y, centre[2] + targetOffset.z];
  return { ...pose, position, target };
}

/** Turn camera in place by `dx` (turn degrees) and `dy` (tilt degrees). */
export function lookAround(pose: CameraPose, dxDeg: number, dyDeg: number): CameraPose {
  const { turn, tilt } = angles(pose.position, pose.target);
  const nextTilt = MathUtils.clamp(tilt + dyDeg, -89, 89);
  return { ...pose, target: aimed(pose.position, pose.target, { turn: turn + dxDeg, tilt: nextTilt }) };
}

/** Translate camera and target along camera right (`dx` metres) and camera up (`dy` metres). */
export function slide(pose: CameraPose, dx: number, dy: number): CameraPose {
  const forward = new Vector3(pose.target[0] - pose.position[0], pose.target[1] - pose.position[1], pose.target[2] - pose.position[2]).normalize();
  const right = forward.clone().cross(UP);
  if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
  else right.normalize();
  const camUp = right.clone().cross(forward).normalize();
  const delta = right.multiplyScalar(dx).addScaledVector(camUp, dy);
  return {
    ...pose,
    position: [pose.position[0] + delta.x, pose.position[1] + delta.y, pose.position[2] + delta.z],
    target: [pose.target[0] + delta.x, pose.target[1] + delta.y, pose.target[2] + delta.z],
  };
}

/** Scale distance from `centre` by `factor` (< 1 moves closer, > 1 moves back). */
export function closer(pose: CameraPose, centre: Point, factor: number): CameraPose {
  const offset = new Vector3(pose.position[0] - centre[0], pose.position[1] - centre[1], pose.position[2] - centre[2]);
  const dist = Math.max(MIN_DISTANCE, offset.length() * factor);
  const dir = offset.lengthSq() > 1e-8 ? offset.normalize() : new Vector3(0, 0, 1);
  return {
    ...pose,
    position: [centre[0] + dir.x * dist, centre[1] + dir.y * dist, centre[2] + dir.z * dist],
  };
}

/**
 * Changes one of distance/size, side, or height around `centre` while keeping the other two.
 */
export function withOne(
  pose: CameraPose,
  centre: Point,
  change: {
    distance?: number;
    side?: PrevisSideName | number;
    height?: FramingAngle | number;
    subjectFacingDeg?: number;
  },
): CameraPose {
  const cur = spherical(pose.position, centre);
  const nextDistance = change.distance !== undefined ? Math.max(MIN_DISTANCE, change.distance) : cur.distance;
  const subjectYaw = MathUtils.degToRad(change.subjectFacingDeg ?? 0);
  const nextBearing = change.side !== undefined
    ? (typeof change.side === 'number' ? MathUtils.degToRad(change.side) : subjectYaw + PREVIS_SIDE_ANGLES[change.side])
    : cur.bearing;
  const nextPitch = change.height !== undefined
    ? MathUtils.clamp(typeof change.height === 'number' ? MathUtils.degToRad(change.height) : HEIGHT_RAD[change.height], MIN_PITCH_RAD, MAX_PITCH_RAD)
    : cur.pitch;

  const position = fromSpherical(centre, nextDistance, nextBearing, nextPitch);
  const deltaBearing = nextBearing - cur.bearing;
  const targetOffset = new Vector3(pose.target[0] - centre[0], pose.target[1] - centre[1], pose.target[2] - centre[2]);
  if (Math.abs(deltaBearing) > 1e-6) targetOffset.applyAxisAngle(UP, deltaBearing);
  const target: Point = [centre[0] + targetOffset.x, centre[1] + targetOffset.y, centre[2] + targetOffset.z];
  return { ...pose, position, target };
}

/** Thin wrapper over `shiftsTo`. */
export const toShifts = shiftsTo;

/** Applies the pose delta `(from -> to)` to one key of `path` or all keys. */
export function movePath(path: CameraPath, atKey: number | 'all', from: CameraPose, to: CameraPose): CameraPath {
  const dp: Point = [to.position[0] - from.position[0], to.position[1] - from.position[1], to.position[2] - from.position[2]];
  const dt: Point = [to.target[0] - from.target[0], to.target[1] - from.target[1], to.target[2] - from.target[2]];
  const dfov = to.fov - from.fov;
  const apply = (k: CameraPath['keys'][number]) => ({
    ...k,
    position: [k.position[0] + dp[0], k.position[1] + dp[1], k.position[2] + dp[2]] as [number, number, number],
    target: [k.target[0] + dt[0], k.target[1] + dt[1], k.target[2] + dt[2]] as [number, number, number],
    fov: MathUtils.clamp(k.fov + dfov, 1, 179),
  });
  return {
    ...path,
    keys: path.keys.map((k, i) => (atKey === 'all' || i === atKey ? apply(k) : k)),
  };
}
