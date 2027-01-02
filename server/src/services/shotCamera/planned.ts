import { MathUtils, Vector3 } from 'three';
import type { CameraPackage } from '../../domain/cameraPackage.js';
import type { PlacePlan, PlacePlanInput } from '../../domain/placePlan.js';
import { PLACE_SENSOR_WIDTH_MM } from '../../domain/builtPlace.js';
import { PREVIS_SIDE_ANGLES, resolvePrevisCameraSubjects, type CameraPath } from '../../domain/previs/camera.js';
import { previsHeadDrop, samplePrevisObject } from '../../domain/previs/motion.js';
import { parseRehearsalMove } from '../../domain/rehearsalIntent.js';
import type { ShotPlan } from '../../domain/storyboard.js';
import type { PrevisLayout } from '../previsLayout.js';
import { placeShotInput } from '../placePlan/input.js';

/** Closer than this the aim point is no use as a distance to focus on. */
const NEAREST_FOCUS = 0.2;

/** The camera the set was tested with, as long as the shot still asks for the same picture. */
export function plannedCamera({ set, input, plan, film, aspectRatio }: {
  set: PlacePlan; input: PlacePlanInput | undefined; plan: ShotPlan; film: { camera?: CameraPackage; aspectRatio?: string }; aspectRatio: string;
}): CameraPath | undefined {
  const planned = set.shots.find(({ id }) => id === plan.id);
  const told = input?.scenes.flatMap(({ shots }) => shots ?? []).find(({ id }) => id === plan.id);
  if (!planned?.camera.length || !told || (input?.aspectRatio ?? '16:9') !== aspectRatio) return undefined;
  const now = placeShotInput(plan, film.camera, film.aspectRatio ?? '16:9');
  const words = (value: string | undefined) => value?.trim() ?? '';
  // The words count, not only the kind of move: an orbit has a direction.
  const move = (value: string | undefined) => (parseRehearsalMove(value) ?? 'static') === 'static' ? 'static' : words(value).toLowerCase();
  const mm = (value: string | undefined) => value?.match(/\d+(?:\.\d+)?/)?.[0];
  if ((['action', 'shotType', 'seenFrom', 'travel', 'look', 'lookTarget', 'notes'] as const).some((field) => words(told[field]) !== words(now[field]))
    || move(told.movement) !== move(now.movement) || mm(told.lens) !== mm(now.lens)) return undefined;

  const [width, height] = aspectRatio.split(':').map(Number);
  const length = told.duration ?? planned.camera.at(-1)!.t;
  const keys = planned.camera.map(({ t, position, target, mm: focal }) => ({
    at: length > 0 ? Math.min(1, t / length) : 0, position, target,
    fov: MathUtils.radToDeg(2 * Math.atan(PLACE_SENSOR_WIDTH_MM * height / width / 2 / focal)),
  })).filter((entry, index, all) => !index || entry.at > all[index - 1].at);
  return { easing: 'smooth', keys };
}

/**
 * The layout and path of a tested camera: focused on whoever leads, and with the side and height it really films from.
 * `aim` turns it to them, for people who do not sit or stand quite where the set was tested.
 */
export function fitPlanned(layout: PrevisLayout, path: CameraPath, aim = false): { layout: PrevisLayout; path: CameraPath } {
  const lead = resolvePrevisCameraSubjects(layout)[0];
  if (!lead || !layout.camera) return { layout, path };
  const keys = path.keys.map((entry) => {
    const eye = new Vector3(...entry.position);
    if (aim) {
      const { position } = samplePrevisObject(lead, entry.at);
      if (lead.kind === 'actor') position.y += lead.size[1] * 0.4 - previsHeadDrop(lead, entry.at);
      return { ...entry, target: position.toArray() };
    }
    const gaze = new Vector3(...entry.target).sub(eye).normalize();
    const reach = samplePrevisObject(lead, entry.at).position.sub(eye).dot(gaze);
    return reach < NEAREST_FOCUS ? entry : { ...entry, target: eye.addScaledVector(gaze, reach).toArray() };
  });
  if (layout.camera.shoulder) return { layout, path: { ...path, keys } };
  const { position, yaw } = samplePrevisObject(lead, keys[0].at);
  const from = new Vector3(...keys[0].position).sub(position);
  const bearing = Math.atan2(from.x, from.z) - yaw;
  const off = (angle: number) => Math.abs(Math.atan2(Math.sin(bearing - angle), Math.cos(bearing - angle)));
  const [side] = (Object.entries(PREVIS_SIDE_ANGLES) as Array<[NonNullable<PrevisLayout['camera']>['side'], number]>)
    .reduce((best, entry) => off(entry[1]) < off(best[1]) ? entry : best);
  const pitch = Math.asin(MathUtils.clamp(from.y / Math.max(from.length(), 0.01), -1, 1));
  const angle = pitch > 1.2 ? 'overhead' : pitch > 0.34 ? 'high' : pitch < -0.05 ? 'low' : 'eye';
  return { layout: { ...layout, camera: { ...layout.camera, side, angle } }, path: { ...path, keys } };
}
