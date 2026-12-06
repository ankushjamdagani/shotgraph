// Pure previs math shared by the client viewport and the server motion seed.
import { Box3, MathUtils, PerspectiveCamera, Ray, Vector3 } from 'three';
import type { PrevisLayout, PrevisObject } from '../../services/previsLayout.js';
import type { RehearsalMove } from '../rehearsalIntent.js';
import { samplePrevisObject } from './motion.js';

export interface CameraKeyframe {
  timeSec: number;
  position: [number, number, number]; // [x, y, z] in Three.js coordinates
  target: [number, number, number];   // [tx, ty, tz] look-at target
  fov: number;                       // Vertical Field of View in degrees
}

const up = new Vector3(0, 1, 0);
const sides = {
  front: 0, front_three_quarter: Math.PI / 4, right: Math.PI / 2,
  rear_three_quarter: Math.PI * 0.75, rear: Math.PI, left: -Math.PI / 2,
};
const key = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function resolvePrevisCameraSubjects(layout: PrevisLayout | undefined) {
  return [...new Set((layout?.camera?.subjects ?? []).flatMap(name => {
    const object = layout?.objects.find(candidate => key(candidate.name) === key(name)) ??
      layout?.objects.find(candidate => candidate.subjectId && key(candidate.subjectId) === key(name));
    return object ? [object] : [];
  }))];
}

function subjectBounds(objects: PrevisObject[], progress: number) {
  const bounds = new Box3();
  for (const object of objects) {
    const { position, yaw } = samplePrevisObject(object, progress);
    const half = new Vector3(...object.size).multiplyScalar(0.5);
    for (const x of [-half.x, half.x]) {
      for (const z of [-half.z, half.z]) {
        const corner = new Vector3(x, -half.y, z).applyAxisAngle(up, yaw).add(position);
        bounds.expandByPoint(corner);
        bounds.expandByPoint(corner.clone().addScaledVector(up, object.size[1]));
      }
    }
  }
  return bounds;
}

function subjectAnchor(subject: PrevisObject, progress: number, anchor: NonNullable<PrevisLayout['camera']>['anchor']) {
  const { position, yaw } = samplePrevisObject(subject, progress);
  const [width, height, length] = subject.size;
  const local = new Vector3();
  if (anchor === 'head') local.y = height * 0.4;
  if (anchor === 'front') local.z = length * 0.45;
  if (anchor === 'rear') local.z = length * -0.45;
  if (anchor === 'tail_light') local.set(width * 0.31, height * -0.06, length * -0.51);
  return position.add(local.applyAxisAngle(up, yaw));
}

function findRevealCamera(
  objects: PrevisObject[],
  subject: PrevisObject,
  at: number,
  center: Vector3,
  baseYaw: number,
  distance: number,
  pitch: number,
  fov: number,
  aspect: number,
) {
  const samples = [0, Math.max(0, at - 0.19), Math.min(1, at + 0.12), Math.min(1, at + 0.28)];
  const stages = samples.map(t => ({
    target: samplePrevisObject(subject, t).position,
    blockers: objects.filter(object => object !== subject).map(object => subjectBounds([object], t)),
  }));
  const camera = new PerspectiveCamera(fov, aspect, 0.1, 500);
  const ray = new Ray();
  const direction = new Vector3();
  const hit = new Vector3();
  let best: { score: number; position: Vector3; target: Vector3 } | undefined;

  const cueCenter = samplePrevisObject(subject, at).position;
  for (const radius of [2.4, 3.4, 4.6, 6.5, 9, distance * 0.63, distance]) {
    for (let i = -12; i <= 12; i++) {
      const yaw = baseYaw + i * Math.PI / 12;
      const spot = cueCenter.clone().add(new Vector3(Math.sin(yaw) * radius, 0, Math.cos(yaw) * radius));
      spot.y = Math.max(0.35, center.y + Math.sin(pitch) * 2);
      if (stages.some(stage => stage.blockers.some(box => box.containsPoint(spot)))) continue;
      const target = stages[2].target.clone().lerp(stages[3]?.target ?? stages[2].target, 0.4);
      camera.position.copy(spot);
      camera.lookAt(target);
      camera.updateMatrixWorld();
      const visibility = stages.map(stage => {
        const projected = stage.target.clone().project(camera);
        if (Math.abs(projected.x) >= 0.91 || Math.abs(projected.y) >= 0.86 || Math.abs(projected.z) >= 1) return -1;
        direction.subVectors(stage.target, spot);
        const length = direction.length();
        ray.set(spot, direction.normalize());
        return stage.blockers.some(box => ray.intersectBox(box, hit) && hit.distanceToSquared(spot) < (length - 0.12) ** 2) ? 0 : 1;
      });
      if (visibility[2] !== 1) continue;
      const score = (visibility[0] === 0 ? 5 : 0) + (visibility[1] === 0 ? 4 : 0)
        + (visibility[3] === 1 ? 2 : 0) - Math.abs(i) * 0.11 - Math.abs(radius - 6.5) * 0.08;
      if (!best || score > best.score) best = { score, position: spot, target };
    }
  }
  return best && best.score > 4 ? best : undefined;
}

function chooseVisibleCamera(
  objects: PrevisObject[],
  subjects: PrevisObject[],
  poses: (time: number, turn: number, scale: number, lift: number) => CameraKeyframe,
  aspect: number,
) {
  const sampleTimes = [0, 0.22, 0.5, 0.78, 1];
  const stages = sampleTimes.map(t => ({
    targets: subjects.map(object => samplePrevisObject(object, t).position),
    blockers: objects.filter(object => !subjects.includes(object)).map(object => subjectBounds([object], t)),
  }));
  const camera = new PerspectiveCamera(45, aspect, 0.1, 500);
  const ray = new Ray();
  const direction = new Vector3();
  const hit = new Vector3();
  let best = { turn: 0, scale: 1, lift: 0, score: -Infinity };

  for (const [turn, scale, lift] of [
    [0, 1, 0], [0, 0.74, 0], [0, 0.58, 0], [0, 1.3, 0],
    ...[-1, 1].flatMap(side => [0.46, 0.91, 1.32, 1.9].flatMap(angle =>
      [[side * angle, 0.75, 0], [side * angle, 1, 0], [side * angle, 0.8, 1.1]])),
    [0, 1, 1.1], [0, 1, 3.4],
  ]) {
    let score = -Math.abs(turn) * 0.8 - Math.abs(scale - 1) * 2 - lift * 1.2;
    for (const [index, stage] of stages.entries()) {
      const frame = poses(sampleTimes[index], turn, scale, lift);
      camera.position.set(...frame.position);
      camera.lookAt(...frame.target);
      camera.fov = frame.fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      if (stage.blockers.some(box => box.containsPoint(camera.position))) {
        score -= 20;
        continue;
      }
      const visible = stage.targets.filter(target => {
        const point = target.clone().project(camera);
        if (Math.abs(point.x) > 0.93 || Math.abs(point.y) > 0.9 || Math.abs(point.z) >= 1) return false;
        direction.subVectors(target, camera.position);
        const length = direction.length();
        ray.set(camera.position, direction.normalize());
        return !stage.blockers.some(box => ray.intersectBox(box, hit) &&
          hit.distanceToSquared(camera.position) < Math.max(0, length - 0.15) ** 2);
      }).length;
      score += visible ? 8 + visible * 2 : -5;
    }
    if (score > best.score) best = { turn, scale, lift, score };
  }
  return best;
}

export function planPrevisCamera(
  layout: PrevisLayout,
  move: RehearsalMove,
  duration: number,
  lensLabel: string | undefined,
  aspect: number,
  shotType?: string,
  cameraOffset?: [number, number, number],
  targetOffset?: [number, number, number],
): CameraKeyframe[] | undefined {
  const plan = layout.camera;
  if (!plan) return;
  const subjects = resolvePrevisCameraSubjects(layout);
  if (!subjects.length) return;
  const subject = subjects[0];
  const marks = subjects.flatMap(object => object.motion?.map(mark => mark.at) ?? []);
  const samples = [...new Set([...marks, ...Array.from({ length: 25 }, (_, i) => i / 24)])].sort((a, b) => a - b);
  const follow = plan.follow ?? (move === 'tracking' || move === 'pan');
  const overhead = plan.angle === 'overhead';
  const anchored = plan.anchor && plan.anchor !== 'center';
  const wide = shotType === 'extreme_wide' || shotType === 'wide_establishing';
  const framedSubjects = overhead || (wide && move !== 'pull_out') ? subjects : [subject];
  const opening = subjectBounds(framedSubjects, 0);
  const swept = samples.reduce((bounds, t) => bounds.union(subjectBounds(framedSubjects, t)), opening.clone());
  const landing = move === 'pull_out' && !follow && !overhead;
  const framing = landing ? subjectBounds(framedSubjects, 1) : overhead || !follow ? swept : opening;
  const span = follow && !overhead
    ? samples.reduce((maximum, t) => maximum.max(subjectBounds(framedSubjects, t).getSize(new Vector3())), new Vector3())
    : framing.getSize(new Vector3());
  const center = framing.getCenter(new Vector3());
  if (landing) center.lerp(opening.getCenter(new Vector3()), 0.25);
  const [width, height, length] = subject.size;
  const focal = Number(lensLabel?.match(/(\d+(?:\.\d+)?)\s*mm/i)?.[1]) || 35;
  const vfov = 2 * Math.atan(12 / focal);
  const fov = MathUtils.radToDeg(vfov);
  const crop = anchored && (shotType === 'macro_detail' || shotType === 'extreme_close_up');
  const nearSubject = crop ? Math.max(0.18, width * 0.23) : anchored && shotType === 'close_up' ? height * 0.56 : 0;
  const subjectSpan = overhead ? Math.max(span.z, span.x / aspect) : Math.max(span.y, Math.hypot(span.x, span.z) / aspect);
  const fill = wide ? 0.64 : 0.82;
  const faceDistance = nearSubject ? nearSubject / (2 * Math.tan(vfov / 2) * fill)
    : subjectSpan / (2 * Math.tan(vfov / 2) * fill);
  const approach = landing ? Math.min(swept.getSize(new Vector3()).length() * 0.26, 6) : 0;
  const distance = Math.max(0.4, faceDistance + approach + (crop ? 0.1 : Math.min(Math.max(width, length), 7) / 2));
  const pitch = overhead ? Math.PI / 2 - 0.008 : plan.angle === 'high' ? 0.55 : plan.angle === 'low' ? -0.12 : 0.12;
  const openingYaw = samplePrevisObject(subject, 0).yaw;
  const revealSubject = plan.reveal && subjects.find(object =>
    [object.name, object.subjectId].some(name => name && key(name) === key(plan.reveal!.subject)));
  const reveal = revealSubject && plan.reveal && findRevealCamera(
    layout.objects, revealSubject, plan.reveal.at, center, openingYaw + sides[plan.side],
    distance, pitch, fov, aspect,
  );
  const positionOffset = new Vector3(...(cameraOffset ?? [0, 0, 0]));
  const aimOffset = new Vector3(...(targetOffset ?? [0, 0, 0]));

  const pose = (t: number, turn = 0, scale = 1, lift = 0): CameraKeyframe => {
    if (reveal) return {
      timeSec: t * duration,
      position: reveal.position.clone().add(positionOffset).toArray(),
      target: reveal.target.clone().add(aimOffset).toArray(),
      fov,
    };
    const trackPosition = follow && move !== 'pan' && !overhead;
    const yaw = overhead ? 0 : (trackPosition ? samplePrevisObject(subject, t).yaw : openingYaw) + sides[plan.side];
    const subjectCenter = subjectBounds(framedSubjects, t).getCenter(new Vector3());
    const focus = overhead ? center.clone()
      : anchored ? subjectAnchor(subject, follow ? t : 0, plan.anchor)
        : follow ? subjectCenter : center.clone();
    const origin = move === 'pan' && follow && !overhead
      ? anchored ? subjectAnchor(subject, 0, plan.anchor) : opening.getCenter(new Vector3())
      : focus.clone();
    const orbit = move === 'orbit' && !overhead ? (t - 0.5) * 0.9 : 0;
    const zoom = move === 'push_in' ? 1.15 - 0.3 * t
      : move === 'pull_out' || move === 'dolly_zoom' ? 0.85 + 0.3 * t : 1;
    const elevation = move === 'crane' && !overhead ? pitch + (1 - t) * 0.55
      : move === 'tilt' && !overhead ? pitch + (t - 0.5) * 0.32 : pitch;
    const radius = distance * zoom * scale;
    const horizontal = Math.cos(elevation) * radius;
    const position = origin.add(new Vector3(Math.sin(yaw + orbit + turn) * horizontal,
      Math.sin(elevation) * radius + lift, Math.cos(yaw + orbit + turn) * horizontal));
    if (!overhead) position.y = Math.max(0.23, position.y);
    if (move === 'handheld') position.x += Math.sin(t * 34) * 0.027;
    return {
      timeSec: t * duration, position: position.add(positionOffset).toArray(),
      target: focus.add(aimOffset).toArray(),
      fov: move === 'dolly_zoom' ? MathUtils.radToDeg(2 * Math.atan(Math.tan(vfov / 2) / zoom)) : fov,
    };
  };
  if (reveal || overhead || plan.anchor === 'tail_light') return samples.map(t => pose(t));
  const visible = chooseVisibleCamera(layout.objects, framedSubjects, pose, aspect);
  return samples.map(t => pose(t, visible.turn, visible.scale, visible.lift));
}
