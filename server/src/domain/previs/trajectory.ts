// Pure previs math shared by the client viewport and the server motion seed.
import * as THREE from 'three';
import type { RehearsalMove } from '../rehearsalIntent.js';
import type { PrevisLayout } from '../../services/previsLayout.js';
import { pathFrames, type CameraPath, effectiveOptics, verticalFov, planPrevisCamera, type CameraKeyframe } from './camera.js';

export class CameraSplineTrajectory {
  keyframes: CameraKeyframe[];
  durationSec: number;

  constructor(keyframes: CameraKeyframe[], durationSec = 3.0, private linear = false) {
    this.keyframes = keyframes.sort((a, b) => a.timeSec - b.timeSec);
    this.durationSec = durationSec;
  }

  /** Near plane the last evaluated keyframes ask for (a head-mounted POV), else undefined. */
  near: number | undefined;

  evaluate(timeSec: number, camera: THREE.PerspectiveCamera): number {
    this.near = undefined;
    const clampedTime = Math.max(0, Math.min(this.durationSec, timeSec));

    if (this.keyframes.length === 0) {
      camera.position.set(0, 1.4, 3);
      camera.lookAt(0, 1.2, 0);
      return Math.hypot(0.2, 3);
    }

    if (this.keyframes.length === 1) {
      const kf = this.keyframes[0];
      camera.position.set(...kf.position);
      camera.lookAt(...kf.target);
      if (kf.roll) camera.rotateZ(-THREE.MathUtils.degToRad(kf.roll));
      camera.fov = kf.fov;
      camera.updateProjectionMatrix();
      return Math.hypot(...kf.target.map((value, index) => value - kf.position[index]));
    }

    // Find bounding keyframes
    let prev = this.keyframes[0];
    let next = this.keyframes[this.keyframes.length - 1];

    for (let i = 0; i < this.keyframes.length - 1; i++) {
      if (clampedTime >= this.keyframes[i].timeSec && clampedTime <= this.keyframes[i + 1].timeSec) {
        prev = this.keyframes[i];
        next = this.keyframes[i + 1];
        break;
      }
    }

    const span = Math.max(0.0001, next.timeSec - prev.timeSec);
    const alpha = (clampedTime - prev.timeSec) / span;
    // Smooth cubic ease-in-out
    const t = this.linear ? alpha : alpha * alpha * (3 - 2 * alpha);

    const x = prev.position[0] + (next.position[0] - prev.position[0]) * t;
    const y = prev.position[1] + (next.position[1] - prev.position[1]) * t;
    const z = prev.position[2] + (next.position[2] - prev.position[2]) * t;

    const tx = prev.target[0] + (next.target[0] - prev.target[0]) * t;
    const ty = prev.target[1] + (next.target[1] - prev.target[1]) * t;
    const tz = prev.target[2] + (next.target[2] - prev.target[2]) * t;

    const fov = prev.fov + (next.fov - prev.fov) * t;
    const roll = (prev.roll ?? 0) + ((next.roll ?? 0) - (prev.roll ?? 0)) * t;

    camera.position.set(x, y, z);
    camera.lookAt(tx, ty, tz);
    if (roll) camera.rotateZ(-THREE.MathUtils.degToRad(roll));
    camera.fov = fov;
    if (prev.near !== undefined || next.near !== undefined) {
      this.near = Math.min(prev.near ?? Infinity, next.near ?? Infinity);
      camera.near = this.near;
    }
    camera.updateProjectionMatrix();
    return Math.hypot(tx - x, ty - y, tz - z);
  }
}

/**
 * Creates standard camera move trajectories based on cinematic directives.
 */
export function createDefaultTrajectory(
  moveType: RehearsalMove = 'push_in',
  durationSec = 3.0
): CameraSplineTrajectory {
  switch (moveType) {
    case 'push_in':
      return new CameraSplineTrajectory(
        [
          { timeSec: 0, position: [0, 1.4, 3.2], target: [0, 1.2, 0], fov: 42.5 }, // 35mm
          { timeSec: durationSec, position: [0, 1.3, 1.6], target: [0, 1.2, 0], fov: 42.5 },
        ],
        durationSec
      );

    case 'orbit':
      return new CameraSplineTrajectory(
        [
          { timeSec: 0, position: [-2.2, 1.4, 2.0], target: [0, 1.1, 0], fov: 40 },
          { timeSec: durationSec * 0.5, position: [0, 1.4, 2.8], target: [0, 1.1, 0], fov: 40 },
          { timeSec: durationSec, position: [2.2, 1.4, 2.0], target: [0, 1.1, 0], fov: 40 },
        ],
        durationSec
      );

    case 'crane_up': {
      const down = createDefaultTrajectory('crane_down', durationSec);
      return new CameraSplineTrajectory(down.keyframes.map(frame => ({ ...frame, timeSec: durationSec - frame.timeSec })), durationSec);
    }
    case 'crane_down':
      return new CameraSplineTrajectory(
        [
          { timeSec: 0, position: [0, 2.8, 2.5], target: [0, 0.8, 0], fov: 45 },
          { timeSec: durationSec, position: [0, 0.9, 1.8], target: [0, 1.2, 0], fov: 45 },
        ],
        durationSec
      );

    case 'dolly_zoom': // Vertigo effect (camera pulls back while zooming in)
      return new CameraSplineTrajectory(
        [
          { timeSec: 0, position: [0, 1.3, 1.5], target: [0, 1.2, 0], fov: 55 },
          { timeSec: durationSec, position: [0, 1.3, 3.5], target: [0, 1.2, 0], fov: 24 },
        ],
        durationSec
      );

    case 'crash_zoom':
      return new CameraSplineTrajectory(
        [0, 0.36, 0.42, 0.5, 1].map((at, index) => ({
          timeSec: durationSec * at, position: [0, 1.35, 3.2], target: [0, 1.2, 0],
          fov: [42.5, 42.5, 30, 15, 15][index],
        })),
        durationSec, true,
      );

    case 'whip_pan':
      return new CameraSplineTrajectory(
        [0, 0.38, 0.54, 1].map((at, index) => ({
          timeSec: durationSec * at, position: [0, 1.35, 2.8], target: index < 2 ? [-2.8, 1.2, 0.4] : [0, 1.2, 0], fov: 42.5,
        })),
        durationSec, true,
      );

    case 'drone_dive':
      return new CameraSplineTrajectory(
        [
          { timeSec: 0, position: [0, 9, 7], target: [0, 0.6, 0], fov: 50 },
          { timeSec: durationSec * 0.85, position: [0.4, 0.6, 2.6], target: [0, 0.8, 0], fov: 50 },
          { timeSec: durationSec, position: [0.4, 0.55, 2.4], target: [0, 0.8, 0], fov: 50 },
        ],
        durationSec,
      );

    case 'chase':
      return new CameraSplineTrajectory(
        Array.from({ length: 9 }, (_, index): CameraKeyframe => ({
          timeSec: durationSec * index / 8,
          position: [-1.6 + index * 0.2, 0.55 + Math.sin(index * 2.1) * 0.03, 2.2],
          target: [0, 0.7, 0], fov: 50, roll: Math.sin(index * 1.7) * 1.2,
        })),
        durationSec,
      );

    case 'pull_out': {
      const push = createDefaultTrajectory('push_in', durationSec);
      return new CameraSplineTrajectory(push.keyframes.map(frame => ({ ...frame, timeSec: durationSec - frame.timeSec })), durationSec);
    }
    case 'pan_left':
    case 'pan_right':
    case 'tilt_up':
    case 'tilt_down':
    case 'tracking':
    case 'handheld': {
      const position: CameraKeyframe['position'] = [0, 1.35, 2.8];
      const target: CameraKeyframe['target'] = [0, 1.2, 0];
      const start = { timeSec: 0, position, target, fov: 42.5 };
      const end: CameraKeyframe = { ...start, timeSec: durationSec };
      if (moveType === 'pan_left' || moveType === 'pan_right') {
        const dx = moveType === 'pan_left' ? -0.65 : 0.65;
        start.target = [-dx, 1.2, 0];
        end.target = [dx, 1.2, 0];
      }
      if (moveType === 'tilt_up' || moveType === 'tilt_down') {
        const dy = moveType === 'tilt_up' ? 0.55 : -0.55;
        start.target = [0, 1.2 - dy, 0];
        end.target = [0, 1.2 + dy, 0];
      }
      if (moveType === 'tracking') {
        start.position = [-0.75, 1.35, 2.8];
        end.position = [0.75, 1.35, 2.8];
      }
      const keyframes = moveType === 'handheld'
        ? Array.from({ length: 9 }, (_, index): CameraKeyframe => ({
            ...start, timeSec: durationSec * index / 8,
            position: [Math.sin(index * 2.4) * 0.035, 1.35 + Math.sin(index * 1.7) * 0.025, 2.8],
          }))
        : [start, end];
      return new CameraSplineTrajectory(keyframes, durationSec);
    }
    case 'static':
    default:
      return new CameraSplineTrajectory(
        [
          { timeSec: 0, position: [0, 1.35, 2.4], target: [0, 1.2, 0], fov: 42.5 },
          { timeSec: durationSec, position: [0, 1.35, 2.4], target: [0, 1.2, 0], fov: 42.5 },
        ],
        durationSec
      );
  }
}

export function createRehearsalTrajectory(
  move: Parameters<typeof createDefaultTrajectory>[0],
  durationSec: number,
  lensLabel?: string,
  cameraOffset?: [number, number, number],
  targetOffset?: [number, number, number],
  shotType?: string,
  blocking?: PrevisLayout,
  aspect = 16 / 9,
  optics = effectiveOptics(undefined, undefined, aspect, lensLabel),
  path?: CameraPath,
) {
  if (path?.keys.length) return new CameraSplineTrajectory(pathFrames(path, durationSec), durationSec, path.easing === "linear");
  const planned = blocking && planPrevisCamera(blocking, move ?? 'push_in', durationSec, lensLabel, aspect, shotType, cameraOffset, targetOffset, optics);
  if (planned) return new CameraSplineTrajectory(planned, durationSec, true);
  const trajectory = createDefaultTrajectory(move, durationSec);
  const focalLength = Number(lensLabel?.match(/(\d+(?:\.\d+)?)\s*mm/i)?.[1]);
  const opening = Math.tan(THREE.MathUtils.degToRad(trajectory.keyframes[0].fov) / 2);
  for (const keyframe of trajectory.keyframes) {
    const zoom = opening / Math.tan(THREE.MathUtils.degToRad(keyframe.fov) / 2);
    keyframe.fov = verticalFov((focalLength || 35) * zoom, optics);
  }
  const framing: Record<string, number> = {
    extreme_wide: 2.45, wide_establishing: 1.6, medium_close_up: 0.8,
    close_up: 0.62, extreme_close_up: 0.4, macro_detail: 0.43,
  };
  const distanceScale = framing[shotType ?? ''] ?? 1;
  for (const keyframe of trajectory.keyframes) {
    const [x, y, z] = keyframe.position;
    keyframe.position = [x * distanceScale, y, z * distanceScale];
    if (cameraOffset) keyframe.position = [keyframe.position[0] + cameraOffset[0], keyframe.position[1] + cameraOffset[1], keyframe.position[2] + cameraOffset[2]];
    if (targetOffset) keyframe.target = [keyframe.target[0] + targetOffset[0], keyframe.target[1] + targetOffset[1], keyframe.target[2] + targetOffset[2]];
  }
  return trajectory;
}
