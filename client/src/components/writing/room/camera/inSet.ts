import { checkShotCamera, cameraProblemWords, type CameraProblem } from '../../../../../../server/src/services/shotCamera/check';
import { createRehearsalTrajectory } from '../../../../../../server/src/domain/previs/trajectory';
import type { CameraPath } from '../../../../../../server/src/domain/previs/camera';
import type { PlacePlan } from '../../../../../../server/src/domain/placePlan';

export { cameraProblemWords, type CameraProblem };
type Trajectory = ReturnType<typeof createRehearsalTrajectory>;
type Held = Omit<Parameters<typeof checkShotCamera>[0], 'trajectory' | 'set'> & { set: PlacePlan };
/** A camera below the floor is lifted to about where one can lie on it. */
const LOWEST = 0.15;
const inTheWay = (problems: CameraProblem[]) => problems.filter(({ code }) => code === 'camera.in_solid');

/**
 * The same move lifted off the ground and pulled towards what it films, just far enough to be clear of the set. Nothing when no such move is
 * found, or when the camera is not what is in the way.
 */
export function moveOut(held: Held, trajectory: Trajectory, along: (path: CameraPath) => Trajectory, easing: CameraPath['easing'] = 'linear'): CameraPath | undefined {
  if (!inTheWay(checkShotCamera({ ...held, trajectory })).length) return undefined;
  for (let pull = 0; pull < 0.9; pull += 0.05) {
    const path: CameraPath = {
      easing,
      keys: trajectory.keyframes.map(({ timeSec, position, target, ...pose }) => ({
        ...pose, target, at: Math.min(1, timeSec / held.durationSec),
        position: position.map((value, axis) => {
          const from = axis === 1 ? Math.max(value, LOWEST) : value;
          return from + (target[axis] - from) * pull;
        }) as typeof position,
      })),
    };
    if (!inTheWay(checkShotCamera({ ...held, trajectory: along(path) })).length) return path;
  }
  return undefined;
}
