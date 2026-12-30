import { createHash } from 'node:crypto';
import { PerspectiveCamera } from 'three';
import type { ViewQuestion } from '../builtPlaces.js';
import type { CameraToCheck } from '../cameraApproval.js';
import { cameraMoments, leadToSee, personAt, walkers } from '../shotCamera/check.js';

/** What to look at for one camera, as points in the set. */
export function viewQuestion({ layout, trajectory, plan, durationSec }: CameraToCheck): Omit<ViewQuestion, 'id'> {
  const { even, all } = cameraMoments(trajectory, durationSec);
  const lens = new PerspectiveCamera();
  const cameraAt = (time: number) => {
    trajectory.evaluate(time, lens);
    return lens.position.toArray() as number[];
  };
  const toSee = leadToSee(layout, plan, even, durationSec);
  return {
    path: all.map(cameraAt),
    sights: toSee?.moments.map((time) => ({ from: cameraAt(time), to: toSee.pointsAt(time) })) ?? [],
    walks: walkers(layout).map((person) => even.map((time) => {
      const { position, feet, upright } = personAt(person, time, durationSec);
      return upright ? { position, feet } : null;
    })),
  };
}

/** Names what was looked at. A camera, path or person that changed since has another key, so its old answer no longer counts. */
export const viewKey = (held: CameraToCheck): string => createHash('sha256')
  .update(JSON.stringify([viewQuestion(held), held.layout.objects.map(({ name, kind }) => [name, kind]), held.layout.camera?.subjects])).digest('hex').slice(0, 24);
