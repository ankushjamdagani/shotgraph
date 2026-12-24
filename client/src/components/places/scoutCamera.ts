import { MathUtils, Spherical, Vector3 } from 'three';
import type { CameraKeyframe, CameraPath, CameraPathKey } from '../../../../server/src/domain/previs/camera';

export type Vec3 = [number, number, number];

export interface ScoutPose {
  position: Vec3;
  target: Vec3;
  /** Vertical field of view of the frame, in degrees. */
  fov: number;
}

const UP = new Vector3(0, 1, 0);
const MIN_PHI = MathUtils.degToRad(5);
const MAX_PHI = MathUtils.degToRad(175);
const MAX_COORD = 600;
const LOOK_RAD_PER_PX = 0.004;
const WALK_SPEED = 1.6;
const FLY_SPEED = 4;
const SHIFT_MULTIPLIER = 3;
const MAX_DT_SEC = 0.1;

function clampCoord(v: number): number {
  return Math.max(-MAX_COORD, Math.min(MAX_COORD, v));
}

function hasKey(held: ReadonlySet<string>, key: string): boolean {
  return held.has(key) || held.has(key.toLowerCase()) || held.has(key.toUpperCase());
}

/**
 * Turns the view about its own position, keeping the distance to the target.
 * Pitch is limited to ±85°. Dragging right turns the view as `VirtualCamera.move` does.
 */
export function lookBy(pose: ScoutPose, dxPx: number, dyPx: number): ScoutPose {
  const position = new Vector3(...pose.position);
  const aim = new Vector3(...pose.target).sub(position);
  const distance = aim.length();
  if (distance < 1e-6) {
    aim.set(0, 0, -1);
  }
  const spherical = new Spherical().setFromVector3(aim);
  spherical.theta -= dxPx * LOOK_RAD_PER_PX;
  spherical.phi = MathUtils.clamp(spherical.phi + dyPx * LOOK_RAD_PER_PX, MIN_PHI, MAX_PHI);
  aim.setFromSpherical(spherical);
  if (distance >= 1e-6) {
    aim.setLength(distance);
  }
  const target = position.add(aim);
  return {
    position: [...pose.position],
    target: [target.x, target.y, target.z],
    fov: pose.fov,
  };
}

/**
 * Steps the camera along W/S/A/D and (in fly mode) E/Q.
 * Position and target move together; positions stay within ±600 m.
 */
export function stepBy(
  pose: ScoutPose,
  held: ReadonlySet<string>,
  dtSec: number,
  mode: 'walk' | 'fly',
): ScoutPose {
  const dt = Math.max(0, Math.min(MAX_DT_SEC, dtSec));
  if (dt === 0) return pose;

  const fb = Number(hasKey(held, 'w')) - Number(hasKey(held, 's'));
  const lr = Number(hasKey(held, 'd')) - Number(hasKey(held, 'a'));
  const ud = mode === 'fly' ? Number(hasKey(held, 'e')) - Number(hasKey(held, 'q')) : 0;

  if (fb === 0 && lr === 0 && ud === 0) return pose;

  const position = new Vector3(...pose.position);
  const aim = new Vector3(...pose.target).sub(position);
  const forward = aim.clone();
  if (mode === 'walk') {
    forward.y = 0;
  }
  if (forward.lengthSq() < 1e-8) {
    forward.set(0, 0, -1);
  } else {
    forward.normalize();
  }

  const right = new Vector3().crossVectors(forward, UP);
  if (right.lengthSq() < 1e-8) {
    right.set(1, 0, 0);
  } else {
    right.normalize();
  }

  const moveDir = new Vector3()
    .addScaledVector(forward, fb)
    .addScaledVector(right, lr)
    .addScaledVector(UP, ud);

  if (moveDir.lengthSq() < 1e-8) return pose;
  moveDir.normalize();

  const baseSpeed = mode === 'walk' ? WALK_SPEED : FLY_SPEED;
  const speed = hasKey(held, 'Shift') ? baseSpeed * SHIFT_MULTIPLIER : baseSpeed;
  const step = moveDir.multiplyScalar(speed * dt);

  const nextPos: Vec3 = [
    clampCoord(pose.position[0] + step.x),
    clampCoord(pose.position[1] + step.y),
    clampCoord(pose.position[2] + step.z),
  ];
  const actualDelta: Vec3 = [
    nextPos[0] - pose.position[0],
    nextPos[1] - pose.position[1],
    nextPos[2] - pose.position[2],
  ];

  return {
    position: nextPos,
    target: [
      pose.target[0] + actualDelta[0],
      pose.target[1] + actualDelta[1],
      pose.target[2] + actualDelta[2],
    ],
    fov: pose.fov,
  };
}

/** Places the camera `heightM` above `groundY`, moving the target by the same vertical offset. */
export function atHeight(pose: ScoutPose, groundY: number, heightM: number): ScoutPose {
  const nextY = clampCoord(groundY + heightM);
  const dy = nextY - pose.position[1];
  return {
    position: [pose.position[0], nextY, pose.position[2]],
    target: [pose.target[0], pose.target[1] + dy, pose.target[2]],
    fov: pose.fov,
  };
}

/**
 * Vertical field of view (degrees) the canvas needs so that the frame (at `frameFov` and `frameAspect`)
 * fits inside a canvas of `canvasAspect` with the given `margin`.
 */
export function canvasFov(
  frameFov: number,
  frameAspect: number,
  canvasAspect: number,
  margin = 0.9,
): number {
  const halfFrameH = Math.tan(MathUtils.degToRad(frameFov) / 2);
  const scale = Math.max(1, frameAspect / canvasAspect);
  const halfCanvasH = (halfFrameH / margin) * scale;
  return MathUtils.radToDeg(2 * Math.atan(halfCanvasH));
}

/** Pixel rectangle of the frame guide centered inside `(canvasWidth, canvasHeight)` with `margin`. */
export function frameRect(
  frameAspect: number,
  canvasWidth: number,
  canvasHeight: number,
  margin = 0.9,
): { left: number; top: number; width: number; height: number } {
  const canvasAspect = canvasWidth / canvasHeight;
  let width: number;
  let height: number;
  if (canvasAspect >= frameAspect) {
    height = canvasHeight * margin;
    width = height * frameAspect;
  } else {
    width = canvasWidth * margin;
    height = width / frameAspect;
  }
  return {
    left: (canvasWidth - width) / 2,
    top: (canvasHeight - height) / 2,
    width,
    height,
  };
}

/**
 * Applies a scouted pose to a shot's `CameraPath`:
 * - `replace`: single keyframe at `at: 0` with linear easing.
 * - `key`: adds or replaces the keyframe at `playheadSec` (within 0.001 s, matching `VirtualCamera.write`).
 */
export function applyScoutPoseToPath(opts: {
  pose: ScoutPose;
  how: 'replace' | 'key';
  playheadSec: number;
  durationSec: number;
  path?: CameraPath;
  trajectoryKeyframes?: readonly CameraKeyframe[];
}): CameraPath {
  if (opts.how === 'replace') {
    return {
      easing: 'linear',
      keys: [
        {
          at: 0,
          position: [...opts.pose.position],
          target: [...opts.pose.target],
          fov: opts.pose.fov,
        },
      ],
    };
  }

  const duration = Math.max(1e-6, opts.durationSec);
  const at = MathUtils.clamp(opts.playheadSec / duration, 0, 1);
  const baseKeys: CameraPathKey[] =
    opts.path?.keys ??
    (opts.trajectoryKeyframes ?? [])
      .map(({ timeSec, ...frame }) => ({
        ...frame,
        at: MathUtils.clamp(timeSec / duration, 0, 1),
      }))
      .filter((k, i, all) => !i || k.at > all[i - 1].at);

  const kept = baseKeys.filter((k) => Math.abs(k.at - at) * duration >= 0.001);
  const nextKey: CameraPathKey = {
    at,
    position: [...opts.pose.position],
    target: [...opts.pose.target],
    fov: opts.pose.fov,
  };
  return {
    easing: opts.path?.easing ?? 'linear',
    keys: [...kept, nextKey].sort((a, b) => a.at - b.at),
  };
}
