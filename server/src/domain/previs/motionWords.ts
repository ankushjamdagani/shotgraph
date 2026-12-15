// Words, not coordinates: a video model cannot use "moves from (0, 1, 0) to (1.5, 1, 0)" but it can use
// "moves screen-right, toward the camera". Derived from the previs blocking and the camera that will frame it.
import { Vector3 } from 'three';
import type { PrevisLayout, PrevisObject } from '../../services/previsLayout.js';
import { PREVIS_SIDE_ANGLES, resolvePrevisCameraSubjects } from './camera.js';
import { samplePrevisObject } from './motion.js';

export interface StandInMotion {
  name: string;
  /** e.g. "screen-left, toward the camera". Never contains numbers. */
  words: string;
}

function path(object: PrevisObject): [Vector3, Vector3] | undefined {
  const marks = object.motion;
  if (marks?.length) return [new Vector3(...marks[0]!.position), new Vector3(...marks[marks.length - 1]!.position)];
  if (object.endPosition) return [new Vector3(...object.position), new Vector3(...object.endPosition)];
  return undefined;
}

/** Direction of travel of every moving stand-in as seen through the layout's camera. */
export function describeStandInMotion(layout: PrevisLayout | undefined): StandInMotion[] {
  if (!layout) return [];
  const lead = resolvePrevisCameraSubjects(layout)[0];
  const side = layout.camera?.side;
  // Camera sits at the lead's yaw plus the side angle, looking back at it (see planPrevisCamera).
  const theta = lead && side ? samplePrevisObject(lead, 0).yaw + PREVIS_SIDE_ANGLES[side] : undefined;
  const right = theta === undefined ? undefined : new Vector3(Math.cos(theta), 0, -Math.sin(theta));
  const towardCamera = theta === undefined ? undefined : new Vector3(Math.sin(theta), 0, Math.cos(theta));
  const movers = layout.objects.flatMap(object => {
    const ends = path(object);
    return ends ? [{ object, ends }] : [];
  });
  // Something that starts and ends beside an earlier mover travels with it (a carried prop): one line for both.
  const carried = (index: number) => movers.slice(0, index).some(({ ends }) =>
    ends[0].distanceTo(movers[index]!.ends[0]) < 0.6 && ends[1].distanceTo(movers[index]!.ends[1]) < 0.6);
  return movers.flatMap(({ object, ends }, index) => {
    if (carried(index)) return [];
    const travel = ends[1].clone().sub(ends[0]);
    const flat = Math.hypot(travel.x, travel.z);
    if (travel.length() < 1e-6) return [];
    const parts: string[] = [];
    if (right && towardCamera && flat > 1e-6) {
      const lateral = travel.dot(right) / flat;
      const depth = travel.dot(towardCamera) / flat;
      if (Math.abs(lateral) > 0.38) parts.push(lateral > 0 ? 'screen-right' : 'screen-left');
      if (Math.abs(depth) > 0.38) parts.push(depth > 0 ? 'toward the camera' : 'away from the camera');
    }
    if (Math.abs(travel.y) > flat * 0.6) parts.push(travel.y > 0 ? 'upward' : 'downward');
    return [{ name: object.name, words: parts.length ? parts.join(', ') : 'through the shot' }];
  });
}
