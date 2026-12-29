import { MathUtils, Vector3 } from 'three';
import type { CameraKeyframe } from './camera.js';

type Vec3 = CameraKeyframe['position'];
type Lead = { start: Vec3; end: Vec3 };
type Motion = { words: string; amount: number; unit: number; orbit?: boolean };

const gaze = (frame: CameraKeyframe) => new Vector3(...frame.target).sub(new Vector3(...frame.position)).normalize();
const pitch = (direction: Vector3) => MathUtils.radToDeg(Math.asin(direction.y));

export function cameraHeightWords(frames: CameraKeyframe[]) {
  const angle = frames.length ? pitch(gaze(frames[0])) : 0;
  return angle > 4 ? 'Low Angle' : angle < -60 ? 'Overhead' : angle < -20 ? 'High Angle' : 'Eye Level';
}

function motion(a: CameraKeyframe, b: CameraKeyframe, leadAt?: (frame: CameraKeyframe) => Vector3): Motion | undefined {
  const from = gaze(a), to = gaze(b);
  const delta = new Vector3(...b.position).sub(new Vector3(...a.position));
  const forward = delta.dot(from);
  const side = delta.dot(new Vector3(-from.z, 0, from.x).normalize());
  const tilt = pitch(to) - pitch(from);
  const pan = MathUtils.radToDeg(Math.atan2(from.clone().cross(to).y, from.x * to.x + from.z * to.z));
  const zoom = a.fov - b.fov;
  const candidates = [
    { words: forward > 0 ? 'pushes in' : 'pulls back', amount: Math.abs(forward), unit: 0.15 },
    { words: side > 0 ? 'drifts right' : 'drifts left', amount: Math.abs(side), unit: 0.15 },
    { words: delta.y > 0 ? 'rises' : 'sinks', amount: Math.abs(delta.y), unit: 0.15 },
    { words: pan > 0 ? 'turns left' : 'turns right', amount: Math.abs(pan), unit: 3 },
    { words: tilt > 0 ? 'looks up' : 'looks down', amount: Math.abs(tilt), unit: 3 },
    { words: zoom > 0 ? 'zooms in' : 'zooms out', amount: Math.abs(zoom), unit: 3 },
  ];
  // Compare metres and degrees in multiples of the smallest visible change.
  const best = candidates.reduce((x, y) => x.amount / x.unit >= y.amount / y.unit ? x : y);
  if (best.amount < best.unit) return;
  if (leadAt && Math.abs(pan) >= 3 && Math.abs(side) >= 0.15) {
    const start = leadAt(a).sub(new Vector3(...a.position)).setY(0);
    const end = leadAt(b).sub(new Vector3(...b.position)).setY(0);
    const arc = MathUtils.radToDeg(Math.atan2(start.clone().cross(end).y, start.dot(end)));
    if (Math.abs(arc - pan) < 3 && Math.abs(start.length() - end.length()) < 0.1 * start.length()) {
      return { words: 'orbits the subject', amount: Math.abs(arc), unit: 3, orbit: true };
    }
  }
  if (forward * zoom < 0 && Math.abs(forward) >= 0.15 && Math.abs(zoom) >= 3 && Math.abs(forward) > Math.abs(side)) {
    return { ...best, words: forward > 0 ? 'pushes in while zooming out' : 'pulls back while zooming in' };
  }
  return best;
}

export function cameraMoveWords(frames: CameraKeyframe[], lead?: Lead): string {
  if (frames.length < 2) return 'Holds still';
  const first = frames[0];
  const duration = frames.at(-1)!.timeSec - first.timeSec;
  const leadAt = lead && ((frame: CameraKeyframe) => new Vector3(...lead.start)
    .lerp(new Vector3(...lead.end), (frame.timeSec - first.timeSec) / duration));
  const parts: { start: CameraKeyframe; end: CameraKeyframe; move: Motion }[] = [];
  // Accumulate tiny recorded steps before classifying them, so jitter cancels out.
  let start = first;
  for (const end of frames.slice(1)) {
    const seconds = end.timeSec - start.timeSec;
    if (seconds <= 0) continue;
    const move = motion(start, end, leadAt);
    if (!move) {
      if (seconds >= duration * 0.1 && end.fov === start.fov && end.position.every((v, i) => v === start.position[i])
        && end.target.every((v, i) => v === start.target[i])) start = end;
      continue;
    }
    const last = parts.at(-1);
    if (last?.move.words === move.words && last.end === start) {
      last.move.amount += move.amount;
      last.end = end;
    } else parts.push({ start, end, move });
    start = end;
  }
  // A dolly zoom or orbit may only clear both thresholds over the whole part.
  const words = parts.flatMap(({ start, end, move }) => {
    const seconds = end.timeSec - start.timeSec;
    if (seconds < duration * 0.1) return [];
    // Keep accumulated rotation when the camera comes back around to the start.
    const { words, amount, unit } = move.orbit ? move : motion(start, end, leadAt) ?? move;
    const speed = amount / seconds;
    const [slow, fast] = unit === 3 ? [8, 45] : [0.4, 2];
    return words + (speed < slow ? ' slowly' : speed > fast ? ' fast' : '');
  }).slice(0, 3).join(', then ');
  return words ? words[0].toUpperCase() + words.slice(1) : 'Holds still';
}
