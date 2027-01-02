import { CAMERA_PRESETS, lensProjection, type CameraBody, type CameraPackage } from '../cameraPackage.js';
// Pure previs math shared by the client viewport and the server motion seed.
import { Box3, MathUtils, PerspectiveCamera, Quaternion, Ray, Vector3 } from 'three';
import { filmable, type PrevisLayout, type PrevisObject } from '../../services/previsLayout.js';
import type { RehearsalMove } from '../rehearsalIntent.js';
import { previsHeadDrop, samplePrevisObject, samplePrevisPose } from './motion.js';

export function effectiveOptics(camera: CameraPackage = CAMERA_PRESETS.super35, body: CameraBody | undefined,
  ratio: number | string, lens?: string) {
  const sensor = body ? CAMERA_PRESETS[body] : camera;
  const [w, h] = String(ratio).split(':').map(Number);
  const aspect = typeof ratio === 'number' ? ratio : w / h;
  const widthMm = Math.min(sensor.sensorWidthMm, sensor.sensorHeightMm * aspect);
  return {
    gate: { body: sensor.body, widthMm, heightMm: widthMm / aspect },
    projection: lensProjection(lens),
  };
}

export type CameraOptics = ReturnType<typeof effectiveOptics>;

export function verticalFov(focalMm: number, optics: CameraOptics) {
  const widen = optics.projection === 'fisheye' ? 1.6 : 1;
  return MathUtils.radToDeg(2 * Math.atan(optics.gate.heightMm * widen / (2 * focalMm)));
}

export function verticalFovToFocalLengthMm(fovDeg: number, heightMm: number, projection: CameraOptics['projection'] = 'rectilinear') {
  const widen = projection === 'fisheye' ? 1.6 : 1;
  return Number((heightMm * widen / (2 * Math.tan(MathUtils.degToRad(fovDeg) / 2))).toFixed(2));
}

export interface CameraKeyframe {
  timeSec: number;
  position: [number, number, number]; // [x, y, z] in Three.js coordinates
  target: [number, number, number];   // [tx, ty, tz] look-at target
  fov: number;                       // Vertical Field of View in degrees
  roll?: number;                     // Dutch angle in degrees about the view axis (positive = clockwise)
  near?: number;                     // Near clip plane in metres, when the lens rides centimetres from things (POV)
}

type CameraPlan = NonNullable<PrevisLayout['camera']>;
type CameraMount = NonNullable<CameraPlan['mount']>;

const smooth = (edge0: number, edge1: number, x: number) => {
  const t = MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

// Deterministic camera-operator noise: a function of time only, so renders and captures repeat exactly.
const shakeNoise = (sec: number, seed: number) =>
  Math.sin(sec * 23.7 + seed * 1.9) * 0.55 + Math.sin(sec * 61.3 + seed * 4.1) * 0.3 + Math.sin(sec * 7.9 + seed) * 0.15;

/**
 * A camera rigidly attached to a moving subject (car rigs in chase work). Offsets are in the subject's frame:
 * x to its right, y up from its centre, z forward. With a second subject the rig aims at it (bumper cam on the
 * hero looking at the truck); otherwise each mount has its conventional framing.
 */
type RigAdjust = { flip: boolean; shift: [number, number, number] };
const NO_ADJUST: RigAdjust = { flip: false, shift: [0, 0, 0] };

/**
 * Head-mounted POV: the camera rides the wearer's head and looks where it travels, pitching into climbs and dives
 * and banking with a bird's turns. A second subject ahead of the wearer becomes what it looks at.
 */
function povCamera(subjects: PrevisObject[], t: number, duration: number, obstacles: PrevisObject[] = []) {
  const wearer = subjects[0];
  const pose = samplePrevisPose(wearer, t, duration);
  const [width, height, length] = wearer.size;
  const flat = new Vector3(Math.sin(pose.yaw), 0, Math.cos(pose.yaw));
  const look = new Vector3(Math.sin(pose.yaw) * Math.cos(pose.pitch), Math.sin(pose.pitch), Math.cos(pose.yaw) * Math.cos(pose.pitch));
  const head = pose.position.clone();
  if (wearer.kind === 'bird') head.addScaledVector(look, length * 0.45).addScaledVector(up, height * 0.3);
  else if (wearer.kind === 'vehicle') head.addScaledVector(up, height * 0.22).addScaledVector(flat, length * 0.02)
    .addScaledVector(new Vector3(-Math.cos(pose.yaw), 0, Math.sin(pose.yaw)), -width * 0.18);
  else head.addScaledVector(up, height * 0.43 - previsHeadDrop(wearer, t, duration)).addScaledVector(flat, Math.max(0.08, length * 0.3));
  // A head dipping into a nest would put the lens inside a chick: hold it a few centimetres off anything solid
  // nearby. The push grows with the overlap, so it stays continuous in t. Crumbs and crusts (carried) are skipped.
  const clearance = Math.max(0.03, Math.max(width, height, length) * 0.2);
  // A few passes: backing out of a chick must not push the lens back into the nest around it.
  const keepClear = () => { for (let pass = 0; pass < 4; pass += 1) for (const object of obstacles) {
    if (object === wearer || Math.max(...object.size) < 0.06 || Math.max(...object.size) > 2) continue;
    const center = samplePrevisObject(object, t).position;
    const reachXZ = Math.max(object.size[0], object.size[2]) / 2;
    const closest = new Vector3(
      MathUtils.clamp(head.x, center.x - reachXZ, center.x + reachXZ),
      MathUtils.clamp(head.y, center.y - object.size[1] / 2, center.y + object.size[1] / 2),
      MathUtils.clamp(head.z, center.z - reachXZ, center.z + reachXZ),
    );
    const away = head.clone().sub(closest);
    const gap = away.length();
    if (gap >= clearance) continue;
    if (gap > 1e-6) {
      head.addScaledVector(away.divideScalar(gap), clearance - gap);
      continue;
    }
    // Inside the box (a path flown through a vent): leave through the nearest face, plus the clearance.
    const half = [reachXZ, object.size[1] / 2, reachXZ];
    const offset = head.clone().sub(center).toArray();
    let axis = 0;
    for (let i = 1; i < 3; i += 1) if (half[i]! - Math.abs(offset[i]!) < half[axis]! - Math.abs(offset[axis]!)) axis = i;
    const side = offset[axis]! < 0 ? -1 : 1;
    head.setComponent(axis, center.getComponent(axis) + side * (half[axis]! + clearance));
  } };
  keepClear();
  // Turn toward a second subject (the hawk, the crust on the table) while it is in front of the wearer and not
  // already in its beak or hands; once carried, the head looks where it flies. A bigger pursuer closing in from
  // behind pulls the head round over the shoulder (up to ~150 degrees), so a talon dodge shows the talons.
  // Every weight is continuous in t, so the head never snaps.
  let gaze = look;
  const aim = subjects[1];
  if (aim) {
    const toAim = samplePrevisObject(aim, t).position.sub(head);
    const reach = toAim.length();
    toAim.normalize();
    const front = MathUtils.smoothstep(toAim.dot(look), -0.1, 0.45);
    const pursuer = Math.max(...aim.size) > Math.max(...wearer.size) * 2 && Boolean(aim.motion || aim.endPosition);
    const threat = pursuer ? 1 - MathUtils.smoothstep(reach, 4, 9) : 0;
    // Only something that travels with the wearer (a crust in the beak) fades out up close; a nest it lowers its
    // head into stays the point of attention.
    const carried = Boolean(aim.motion || aim.endPosition);
    const weight = Math.max(front, threat) * (carried ? MathUtils.smoothstep(reach, 0.6, 2) : 1);
    const angle = Math.acos(MathUtils.clamp(look.dot(toAim), -1, 1));
    const axis = new Vector3().crossVectors(look, toAim);
    if (axis.lengthSq() > 1e-8) gaze = look.clone().applyAxisAngle(axis.normalize(), Math.min(angle, 2.6) * weight);
    // Looking into something it has reached (a bird over its nest), a 24 mm lens a few centimetres away sees only
    // the nest wall. Like a rig on the bird's back, ease the lens back along the gaze to a viewing distance that
    // holds the whole thing, then keep it clear of solids again.
    if (!carried && wearer.kind === 'bird') {
      const standoff = Math.max(0.3, Math.max(...aim.size) * 1.4);
      const pull = Math.max(0, standoff - reach) * weight;
      if (pull > 0) {
        head.addScaledVector(gaze, -pull);
        keepClear();
      }
    }
  }
  const target = head.clone().addScaledVector(gaze, 25);
  return { position: head, target, roll: -MathUtils.radToDeg(pose.bank) * 0.6, near: Math.max(0.005, clearance * 0.4) };
}

function mountedCamera(subjects: PrevisObject[], mount: CameraMount, plan: CameraPlan, t: number, adjust: RigAdjust = NO_ADJUST, duration = 4, obstacles: PrevisObject[] = []) {
  if (mount === 'pov') return povCamera(subjects, t, duration, obstacles);
  const rig = subjects[0];
  const { position, yaw } = samplePrevisObject(rig, t);
  const [width, height, length] = rig.size;
  const forward = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const right = new Vector3(-Math.cos(yaw), 0, Math.sin(yaw));
  const lateral = (plan.side === 'left' ? -1 : 1) * (adjust.flip ? -1 : 1);
  const local: Record<Exclude<CameraMount, 'pov'>, [number, number, number, 'back' | 'forward' | 'backward']> = {
    front_bumper: [0, -height * 0.18, length * 0.5 + 0.15, 'back'],
    hood: [0, height * 0.32, length * 0.32, 'back'],
    roof: [0, height * 0.5 + 0.28, -length * 0.08, 'forward'],
    rear_bumper: [0, -height * 0.12, -length * 0.5 - 0.15, 'backward'],
    side: [lateral * (width * 0.5 + 0.18), height * 0.05, length * 0.05, 'forward'],
    wheel: [lateral * (width * 0.5 + 0.14), -height * 0.32, length * 0.22, 'forward'],
    under: [0, -height * 0.5 + 0.1, length * 0.15, 'backward'],
    interior: [-width * 0.18, height * 0.18, -length * 0.06, 'forward'],
  };
  const occupant = subjects[1];
  if (mount === 'interior' && occupant?.kind === 'actor') {
    // Dash-mounted camera facing the driver: sit just ahead of their face, offset toward the cabin centre.
    const seat = samplePrevisObject(occupant, t).position;
    const face = seat.clone().addScaledVector(up, occupant.size[1] * 0.42 - previsHeadDrop(occupant, t, duration));
    const camera = face.clone().addScaledVector(forward, 0.75).addScaledVector(right, 0.22).addScaledVector(up, -0.05);
    return { position: camera, target: face };
  }
  const [x, y, z, look] = local[mount];
  const camera = position.clone().addScaledVector(right, x + adjust.shift[0]).addScaledVector(up, y + adjust.shift[1])
    .addScaledVector(forward, z + adjust.shift[2]);
  const aimed = subjects[1] && samplePrevisObject(subjects[1], t).position;
  const target = aimed ?? (look === 'back'
    ? position.clone().addScaledVector(up, height * 0.18)
    : camera.clone().addScaledVector(forward, look === 'forward' ? 30 : -30)
      .addScaledVector(up, mount === 'under' ? 0.1 : -0.4)
      .addScaledVector(right, mount === 'side' || mount === 'wheel' ? -lateral * 1.2 : 0));
  return { position: camera, target };
}

const up = new Vector3(0, 1, 0);
export const PREVIS_SIDE_ANGLES = {
  front: 0, front_three_quarter: Math.PI / 4, right: Math.PI / 2,
  rear_three_quarter: Math.PI * 0.75, rear: Math.PI,
  rear_three_quarter_left: -Math.PI * 0.75, left: -Math.PI / 2, front_three_quarter_left: -Math.PI / 4,
};
const sides = PREVIS_SIDE_ANGLES;
const key = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function resolvePrevisCameraSubjects(layout: PrevisLayout | undefined) {
  const all = layout ? filmable(layout) : [];
  return [...new Set((layout?.camera?.subjects ?? []).flatMap(name => {
    const object = all.find(candidate => key(candidate.name) === key(name)) ??
      all.find(candidate => candidate.subjectId && key(candidate.subjectId) === key(name));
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

function subjectAnchor(subject: PrevisObject, progress: number, anchor: NonNullable<PrevisLayout['camera']>['anchor'], duration?: number) {
  const { position, yaw } = samplePrevisObject(subject, progress);
  const [width, height, length] = subject.size;
  const local = new Vector3();
  if (anchor === 'head') local.y = height * 0.4 - previsHeadDrop(subject, progress, duration);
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
        return stage.blockers.some(box => !box.containsPoint(stage.target) && ray.intersectBox(box, hit) &&
          hit.distanceToSquared(spot) < (length - 0.12) ** 2) ? 0 : 1;
      });
      if (visibility[2] !== 1) continue;
      const score = (visibility[0] === 0 ? 5 : 0) + (visibility[1] === 0 ? 4 : 0)
        + (visibility[3] === 1 ? 2 : 0) - Math.abs(i) * 0.11 - Math.abs(radius - 6.5) * 0.08;
      if (!best || score > best.score) best = { score, position: spot, target };
    }
  }
  return best && best.score > 4 ? best : undefined;
}

/**
 * Car rigs aimed at another subject can be blocked by traffic passing between them. Try the other side, a raised
 * arm and small lateral shifts, and keep the clearest (ties keep the requested rig).
 */
function chooseRigAdjust(objects: PrevisObject[], subjects: PrevisObject[], mount: CameraMount, plan: CameraPlan): RigAdjust {
  const aimed = subjects[1];
  if (!aimed || mount === 'interior' || mount === 'pov') return NO_ADJUST;
  const ray = new Ray();
  const direction = new Vector3();
  const hit = new Vector3();
  const times = Array.from({ length: 11 }, (_, index) => index / 10);
  const others = objects.filter(object => object !== aimed && object.kind !== 'road' && object.kind !== 'bridge');
  const blocked = (adjust: RigAdjust) => times.filter(t => {
    const { position, target } = mountedCamera(subjects, mount, plan, t, adjust);
    direction.subVectors(target, position);
    const length = direction.length();
    ray.set(position, direction.normalize());
    return others.some(object => {
      const box = subjectBounds([object], t);
      // A camera mounted inside its own vehicle's proxy box (hood, interior) cannot be blocked by it, and a subject
      // inside another object (a core inside a truck) is framed through its container.
      if (box.containsPoint(position) || box.containsPoint(target)) return false;
      return ray.intersectBox(box, hit) !== null && hit.distanceTo(position) < length - 0.3;
    });
  }).length;
  const lateral = mount === 'side' || mount === 'wheel';
  const candidates: RigAdjust[] = [
    NO_ADJUST,
    ...(lateral ? [{ flip: true, shift: [0, 0, 0] as [number, number, number] }] : []),
    { flip: false, shift: [0, 0.6, 0] }, { flip: false, shift: [0.7, 0, 0] }, { flip: false, shift: [-0.7, 0, 0] },
    { flip: false, shift: [0, 1.2, 0] },
  ];
  let best = { adjust: NO_ADJUST, score: -Infinity };
  for (const [index, adjust] of candidates.entries()) {
    const score = -blocked(adjust) - index * 0.01;
    if (score > best.score) best = { adjust, score };
    if (index === 0 && score > -2) return NO_ADJUST;
  }
  return best.adjust;
}

/**
 * Sample points inside a subject's box (a 3x3x3 grid out to 40% either side of the centre), in world space. Visibility is
 * judged on these, not on the box centre: a cat standing on a stair is hidden by the tread under it from a lens
 * below the step even though the centre ray grazes past, and a column can hide half a figure.
 */
const SUBJECT_SAMPLES: [number, number, number][] = [-0.4, 0, 0.4].flatMap(x => [-0.4, 0, 0.4].flatMap(y => [-0.4, 0, 0.4].map(z => [x, y, z] as [number, number, number])));
function subjectSamplePoints(object: PrevisObject, progress: number) {
  const { position, yaw } = samplePrevisObject(object, progress);
  return SUBJECT_SAMPLES.map(([x, y, z]) => new Vector3(x * object.size[0], y * object.size[1], z * object.size[2]).applyAxisAngle(up, yaw).add(position));
}

/**
 * Fraction of a subject's sample points with no blocker box between them and the lens (framing is scored separately,
 * so a deliberate crop is not mistaken for occlusion). A
 * container around the subject (a glowing core inside a truck) is what the shot frames, not an occluder.
 */
function visibleFraction(camera: PerspectiveCamera, points: Vector3[], blockers: Box3[]) {
  const ray = new Ray();
  const direction = new Vector3();
  const hit = new Vector3();
  let seen = 0;
  for (const point of points) {
    direction.subVectors(point, camera.position);
    const length = direction.length();
    ray.set(camera.position, direction.normalize());
    const reach = Math.max(0, length - 0.15) ** 2;
    if (!blockers.some(box => !box.containsPoint(point) && ray.intersectBox(box, hit) && hit.distanceToSquared(camera.position) < reach)) seen += 1;
  }
  return seen / points.length;
}

/**
 * Walls are a set's wild walls: when one stands between the lens and a framed subject (a stair inside a walled tower,
 * a room shot from outside) the camera sees through it, because a real set pulls that wall out. The planner counts
 * walls as see-through and renderers hide the same walls, via this one function, so plan and picture agree. Anything
 * else (a column, a landing, a car) stays solid. Not applied when the shot hides a subject behind a wall on purpose
 * (a reveal) or rides a rig.
 */
/** A box thin in two dimensions: a baluster, a pole, a cable. */
export const isRod = (object: PrevisObject) => [...object.size].sort((a, b) => a - b)[1]! < 0.1;

export const isCutawayWall = (object: PrevisObject) => object.kind === 'wall';

export function previsCutawayWalls(layout: PrevisLayout | undefined, cameraPosition: Vector3, progress: number): PrevisObject[] {
  const plan = layout?.camera;
  if (!layout || !plan || plan.reveal || plan.mount) return [];
  const subjects = resolvePrevisCameraSubjects(layout);
  const walls = layout.objects.filter(object => isCutawayWall(object) && !subjects.includes(object));
  if (!subjects.length || !walls.length) return [];
  // Cut what blocks the subjects anywhere in the shot, not just now: a static camera must keep one set of walls,
  // or a wall pops in or out mid-shot. `progress` only places the walls (they could move); the subjects use every time.
  const points = Array.from({ length: 9 }, (_, index) => index / 8)
    .flatMap(time => subjects.flatMap(object => subjectSamplePoints(object, time)));
  const ray = new Ray();
  const direction = new Vector3();
  const hit = new Vector3();
  return walls.filter(wall => {
    const box = subjectBounds([wall], progress);
    if (box.containsPoint(cameraPosition)) return true;
    return points.some(point => {
      if (box.containsPoint(point)) return false;
      direction.subVectors(point, cameraPosition);
      const length = direction.length();
      ray.set(cameraPosition, direction.normalize());
      return ray.intersectBox(box, hit) !== null && hit.distanceToSquared(cameraPosition) < Math.max(0, length - 0.15) ** 2;
    });
  });
}

function chooseVisibleCamera(
  objects: PrevisObject[],
  subjects: PrevisObject[],
  poses: (time: number, turn: number, scale: number, lift: number, share: number) => CameraKeyframe,
  aspect: number,
  extras: PrevisObject[] = [],
  anchor?: CameraPlan['anchor'],
  plan?: CameraPlan,
) {
  const sampleTimes = [0, 0.22, 0.5, 0.78, 1];
  const stages = sampleTimes.map(t => ({
    // A framed head (or front, or rear) is what must stay in view, not the body centre a close crop leaves below the frame.
    targets: subjects.map((object, index) => index === 0 && anchor && anchor !== 'center'
      ? subjectAnchor(object, t, anchor) : samplePrevisObject(object, t).position),
    // Other named subjects (the hawk pulling away behind the sparrow) are worth keeping in frame, below the lead.
    extras: extras.map(object => samplePrevisObject(object, t).position),
    blockers: objects.filter(object => !isCutawayWall(object) && !subjects.includes(object) && !extras.includes(object)).map(object => subjectBounds([object], t)),
  }));
  // Occlusion is judged on a denser set of times: a column hides a climber for a fraction of a second between keys.
  const volumeTimes = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1];
  const volumeStages = volumeTimes.map(t => ({
    volumes: subjects.map(object => subjectSamplePoints(object, t)),
    // A rod (a baluster, a cable) crosses a sliver of a figure: not an occluder worth steering the lens for.
    blockers: objects.filter(object => !isRod(object) && !isCutawayWall(object) && !subjects.includes(object) && !extras.includes(object)).map(object => subjectBounds([object], t)),
    walls: objects.filter(object => isCutawayWall(object) && !subjects.includes(object) && !extras.includes(object)).map(object => subjectBounds([object], t)),
  }));
  const camera = new PerspectiveCamera(45, aspect, 0.1, 500);
  const ray = new Ray();
  const direction = new Vector3();
  const hit = new Vector3();
  let best = { turn: 0, scale: 1, lift: 0, share: 0, score: -Infinity };
  const rigs = [
    [0, 1, 0], [0, 0.74, 0], [0, 0.58, 0], [0, 1.3, 0],
    ...[-1, 1].flatMap(side => [0.46, 0.91, 1.32, 1.9].flatMap(angle =>
      [[side * angle, 0.75, 0], [side * angle, 1, 0], [side * angle, 0.8, 1.1]])),
    [0, 1, 1.1], [0, 1, 3.4],
    // A two-shot may only exist from round the far side (the hawk leaving behind the planned camera).
    ...(extras.length ? [-1, 1].flatMap(side => [[side * 2.5, 0.75, 0], [side * 2.5, 1, 0]]).concat([[Math.PI, 0.75, 0], [Math.PI, 1, 0], [Math.PI, 0.8, 1.1]]) : []),
    // Set pieces can wall a subject in from every low angle (a stair inside a tower, steps under a landing), so
    // also try the whole circle from higher up (not for a two-shot, which needs its own side-on rigs), where a lens looks down over treads and ledges.
    ...(extras.length ? [] : [0, -1, 1]).flatMap(side => [0, 0.3, 0.6, 0.8, 1, 1.2, 1.4, 1.6, 1.8, 2, 2.3, 2.7, Math.PI].flatMap(angle =>
      (side === 0 ? angle === 0 : angle > 0 && angle < Math.PI)
        ? [0.9, 1.8, 3].flatMap(rise => [1, 1.35, 1.7].map(scale => [side * angle, scale, rise])) : [])),
  ];
  // With a second subject, also try a two-shot: the gaze turned part of the way toward it, so the lead sits to one
  // side and the other (a hawk pulling away) fills the open side of the frame.
  const shares = extras.length ? [0, 0.3, 0.45, 0.6] : [0];
  // Visibility swamps the mild preference for the requested side: a subject nobody can see is not framed. Scaled so
  // the total weight does not depend on how many times are sampled.
  const volumeWeight = 5 / volumeTimes.length;
  // Score movement in world space. A backwards runner's facing points against travel.
  const lead = subjects[0];
  const motion = leadTravel(lead);
  const moving = leadMoves(lead);
  const screenVector = moving ? motion.normalize() : leadFacing(lead, 0.5);
  const request = moving ? plan?.travel : plan?.look;
  const axial = request === 'toward_camera' || request === 'away_from_camera' || request === 'to_camera';
  const direction0 = (turn: number, scale: number, lift: number, share: number) => {
    const frame = poses(0.5, turn, scale, lift, share);
    camera.position.set(...frame.position);
    camera.lookAt(...frame.target);
    camera.updateMatrixWorld();
    return screenVector.dot(new Vector3().setFromMatrixColumn(camera.matrixWorld, axial ? 2 : 0));
  };
  // A front/rear view can have a tiny floating-point lateral component (sin π).
  const initial = direction0(0, 1, 0, 0);
  const wanted = request === 'L->R' || request === 'toward_camera' || request === 'to_camera' ? 1
    : request === 'R->L' || request === 'away_from_camera' ? -1
      : !extras.length && Math.abs(initial) > 0.02 ? Math.sign(initial) : 0;

  const scoreRig = (turn: number, scale: number, lift: number, share: number) => {
    let score = -Math.abs(turn) * 0.8 - Math.abs(scale - 1) * 2 - lift * 1.2 - share;
    if (wanted) {
      // Lateral travel reads as screen direction; travel along the lens axis barely moves across the frame.
      const alignment = direction0(turn, scale, lift, share) * wanted;
      const across = screenVector.dot(new Vector3().setFromMatrixColumn(camera.matrixWorld, 0));
      const matches = alignment > 0.02 && (!axial || Math.abs(across) <= 0.02);
      score += matches ? (request ? 5 * alignment : 0) : -10_000;
    }
    for (const [index, stage] of stages.entries()) {
      const frame = poses(sampleTimes[index], turn, scale, lift, share);
      camera.position.set(...frame.position);
      camera.lookAt(...frame.target);
      camera.fov = frame.fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      if (stage.blockers.some(box => box.containsPoint(camera.position))) {
        score -= 20;
        continue;
      }
      const seen = (target: Vector3, margin = 1) => {
        const point = target.clone().project(camera);
        if (Math.abs(point.x) > 0.93 * margin || Math.abs(point.y) > 0.9 * margin || Math.abs(point.z) >= 1) return false;
        direction.subVectors(target, camera.position);
        const length = direction.length();
        ray.set(camera.position, direction.normalize());
        return !stage.blockers.some(box => !box.containsPoint(target) && ray.intersectBox(box, hit) &&
          hit.distanceToSquared(camera.position) < Math.max(0, length - 0.15) ** 2);
      };
      const visible = stage.targets.filter(target => seen(target)).length;
      // A second subject counts, and counts again when it sits clear of the frame edge (a hawk in the top corner
      // reads as cut off).
      score += (visible ? 8 + visible * 2 : -5)
        + stage.extras.filter(target => seen(target)).length * 2 + stage.extras.filter(target => seen(target, 0.8)).length;
    }
    for (const [index, stage] of volumeStages.entries()) {
      const frame = poses(volumeTimes[index], turn, scale, lift, share);
      camera.position.set(...frame.position);
      camera.lookAt(...frame.target);
      camera.fov = frame.fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      const fractions = stage.volumes.map(points => visibleFraction(camera, points, stage.blockers));
      // Cutting a wall away works, but a shot that needs none is cleaner.
      const uncut = stage.walls.length
        ? stage.volumes.reduce((sum, points) => sum + visibleFraction(camera, points, [...stage.blockers, ...stage.walls]), 0) / Math.max(1, stage.volumes.length)
        : 1;
      const mean = fractions.reduce((sum, fraction) => sum + fraction, 0) / Math.max(1, fractions.length);
      // The worst-seen subject counts again: nobody should be sacrificed for the lead.
      score -= volumeWeight * (60 * (1 - mean) + 120 * (1 - Math.min(...fractions, 1)) + 1 * (1 - uncut));
    }
    return score;
  };
  for (const [turn, scale, lift, share] of shares.flatMap(share => rigs.map(([turn, scale, lift]) => [turn, scale, lift, share]))) {
    const score = scoreRig(turn, scale, lift, share);
    if (score > best.score) best = { turn, scale, lift, share, score };
  }
  // The grid is coarse and occlusion is sensitive to where exactly the lens sits (a column's shadow is a few
  // centimetres wide on a climber), so polish the winner: deterministic coordinate descent with shrinking steps.
  for (const step of [1, 0.5, 0.25]) {
    for (let pass = 0; pass < 3; pass += 1) {
      let improved = false;
      for (const [dTurn, dScale, dLift] of [[0.1, 0, 0], [-0.1, 0, 0], [0, 0.1, 0], [0, -0.1, 0], [0, 0, 0.4], [0, 0, -0.4]]) {
        const turn = best.turn + dTurn * step, scale = Math.max(0.3, best.scale + dScale * step), lift = Math.max(0, best.lift + dLift * step);
        const score = scoreRig(turn, scale, lift, best.share);
        if (score > best.score + 1e-9) { best = { turn, scale, lift, share: best.share, score }; improved = true; }
      }
      if (!improved) break;
    }
  }
  return best;
}

const setPiece = (object: PrevisObject) => ['building', 'wall', 'road', 'bridge', 'barrier'].includes(object.kind ?? '');

function framingContext(
  layout: PrevisLayout,
  move: RehearsalMove,
  duration: number,
  shotType?: string,
) {
  const plan = layout.camera;
  if (!plan) return undefined;
  const subjects = resolvePrevisCameraSubjects(layout);
  if (!subjects.length) return undefined;
  const subject = subjects[0];
  const marks = subjects.flatMap(object => object.motion?.map(mark => mark.at) ?? []);
  const samples = [...new Set([...marks, ...Array.from({ length: 25 }, (_, i) => i / 24)])].sort((a, b) => a - b);
  const pan = move === 'pan_left' || move === 'pan_right';
  const tilt = move === 'tilt_up' || move === 'tilt_down';
  const follow = !pan && !tilt && (plan.follow ?? (move === 'tracking' || move === 'chase' || move === 'drone_dive'));
  const overhead = plan.angle === 'overhead';
  const anchored = !plan.everyone && plan.anchor && plan.anchor !== 'center';
  const wide = shotType === 'extreme_wide' || shotType === 'wide_establishing';
  const groupSubjects = subjects.some(object => !setPiece(object)) ? subjects.filter(object => !setPiece(object)) : subjects;
  const framedSubjects = overhead ? (follow ? [subject] : groupSubjects)
    : plan.everyone ? groupSubjects
    : wide && move !== 'pull_out' ? subjects : [subject];
  const opening = subjectBounds(framedSubjects, 0);
  const swept = samples.reduce((bounds, s) => bounds.union(subjectBounds(framedSubjects, s)), opening.clone());
  const landing = move === 'pull_out' && !follow && !overhead;
  const framing = pan || tilt ? opening : landing ? subjectBounds(framedSubjects, 1) : overhead || !follow ? swept : opening;
  const bodyScale = Math.max(...framedSubjects.map(object => Math.max(...object.size)));
  const sweptSize = swept.getSize(new Vector3());
  const closeShot = /close/.test(shotType ?? '');
  const trackExtent = bodyScale * (wide ? 20 : closeShot ? 5 : 8);
  const travel = Math.max(sweptSize.x, sweptSize.z, sweptSize.y);
  const trackOverhead = overhead && (follow ? travel > bodyScale * 3 : Math.max(sweptSize.x, sweptSize.z) > trackExtent * 1.5);
  const overheadCenter = (t: number) => {
    const reach = Math.min(1, t / 0.12, (1 - t) / 0.12);
    return [-0.12, -0.08, -0.04, 0, 0.04, 0.08, 0.12]
      .reduce((sum, offset) => sum.add(subjectBounds(framedSubjects, t + offset * reach).getCenter(new Vector3())), new Vector3())
      .divideScalar(7);
  };
  const companions = overhead && follow && wide ? groupSubjects : framedSubjects;
  const span = trackOverhead
    ? new Vector3(Math.max(trackExtent, Math.min(companions === framedSubjects ? Infinity : trackExtent * 2,
      samples.reduce((maximum, s) => {
        const size = subjectBounds(companions, s).getSize(new Vector3());
        return Math.max(maximum, size.x, size.z);
      }, 0))), 0, 0)
    : follow && !overhead
    ? samples.reduce((maximum, s) => maximum.max(subjectBounds(framedSubjects, s).getSize(new Vector3())), new Vector3())
    : framing.getSize(new Vector3());
  const center = framing.getCenter(new Vector3());
  if (landing) center.lerp(opening.getCenter(new Vector3()), 0.25);

  const focusPoint = (t: number) => {
    if (overhead) {
      return trackOverhead
        ? overheadCenter(t).setY(subjectBounds(framedSubjects, t).max.y)
        : center.clone().setY(framing.max.y);
    }
    if (anchored) return subjectAnchor(subject, follow ? t : landing ? 1 : 0, plan.anchor, duration);
    if (follow) return subjectBounds(framedSubjects, t).getCenter(new Vector3());
    return center.clone();
  };

  return {
    plan, subjects, subject, samples, pan, tilt, follow, overhead, anchored, wide,
    framedSubjects, swept, landing, bodyScale, trackOverhead,
    companions, span, center, focusPoint,
  };
}

/**
 * The point, size and direction the camera planner frames on at normalized time `t`.
 */
export function framedOn(
  layout: PrevisLayout,
  t: number,
  duration: number,
  shotType?: string,
  move: RehearsalMove = 'static',
): { point: [number, number, number]; size: [number, number, number]; kind: PrevisObject['kind']; facingDeg: number } | undefined {
  const ctx = framingContext(layout, move, duration, shotType);
  if (!ctx) return undefined;
  const point = ctx.focusPoint(t);
  const size: [number, number, number] = ctx.framedSubjects.length === 1 || ctx.anchored
    ? [...ctx.subject.size]
    : [ctx.span.x, ctx.span.y, ctx.span.z];
  const facingDeg = MathUtils.radToDeg(samplePrevisObject(ctx.subject, ctx.follow ? t : 0).yaw);
  return {
    point: point.toArray(),
    size,
    kind: ctx.subject.kind,
    facingDeg,
  };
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
  optics = effectiveOptics(undefined, undefined, aspect, lensLabel),
): CameraKeyframe[] | undefined {
  const ctx = framingContext(layout, move, duration, shotType);
  if (!ctx) return;
  const {
    plan, subjects, subject, samples, pan, tilt, follow, overhead, anchored, wide,
    framedSubjects, swept, landing, bodyScale, trackOverhead,
    companions, span, center, focusPoint,
  } = ctx;
  const displacement = leadTravel(subject);
  const worldYaw = plan.travel && displacement.lengthSq() ? Math.atan2(displacement.x, displacement.z)
    + sides[plan.travel === 'L->R' ? 'left' : plan.travel === 'R->L' ? 'right'
      : plan.travel === 'toward_camera' ? 'front' : 'rear'] : undefined;
  // How far the move goes. "Some" is a factor of one, so a camera that says nothing moves as it always has.
  const much = plan.amount === 'little' ? 0.5 : plan.amount === 'lot' ? 1.8 : 1;
  // A companion that closes on the lead (the hawk stooping on the sparrow) joins the framing: the lens rises above
  // its top, or a hawk a few metres under the drone sits beside the lens instead of in the frame, and the frame
  // shifts toward the pair. Both blend with horizontal distance, so the camera stays continuous in t.
  const others = companions.filter(object => !framedSubjects.includes(object));
  const withCompanions = (focus: Vector3, t: number) => {
    if (!others.length) return focus;
    const lead = subjectBounds(framedSubjects, t);
    const group = subjectBounds(others, t);
    const leadCenter = lead.getCenter(new Vector3());
    const groupCenter = group.getCenter(new Vector3());
    const apart = Math.hypot(groupCenter.x - leadCenter.x, groupCenter.z - leadCenter.z);
    const join = 1 - MathUtils.smoothstep(apart, bodyScale * 27, bodyScale * 54);
    if (join <= 0) return focus;
    focus.y = Math.max(focus.y, MathUtils.lerp(focus.y, group.max.y, join));
    focus.x += (groupCenter.x - leadCenter.x) * 0.5 * join;
    focus.z += (groupCenter.z - leadCenter.z) * 0.5 * join;
    return focus;
  };
  const tiltedDive = overhead && trackOverhead && move === 'drone_dive' && others.length > 0;
  // While tilted, aim between the lead and the others so both are in the opening frame.
  const opening2Shot = (focus: Vector3, t: number) => tiltedDive
    ? focus.lerp(subjectBounds(others, t).getCenter(new Vector3()), 0.5 * (1 - smooth(0, 0.45, t)))
    : focus;
  const [width, height, length] = subject.size;
  // The panel spec's lens (plan.lensMm) outranks the free-text label.
  const focal = plan.lensMm ?? (Number(lensLabel?.match(/(\d+(?:\.\d+)?)\s*mm/i)?.[1]) || 35);
  const fov = verticalFov(focal, optics);
  const vfov = MathUtils.degToRad(fov);
  const crop = anchored && (shotType === 'macro_detail' || shotType === 'extreme_close_up');
  // A spec-derived fill (plan.fill) replaces the close-shot heuristics.
  const nearSubject = plan.fill !== undefined ? 0 : crop ? Math.max(0.18, width * 0.23) : anchored && shotType === 'close_up' ? height * 0.56 : 0;
  const subjectSpan = overhead ? Math.max(span.z, span.x / aspect) : Math.max(span.y, Math.hypot(span.x, span.z) / aspect);
  const fill = plan.fill ?? (wide ? 0.64 : 0.82);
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

  const mounted = plan.mount && !overhead ? plan.mount : undefined;
  const rigAdjust = mounted ? chooseRigAdjust(layout.objects, subjects, mounted, plan) : NO_ADJUST;
  const secondary = move === 'whip_pan' ? undefined : subjects.find(object => !framedSubjects.includes(object) && !setPiece(object));
  const pose = (t: number, turn = 0, scale = 1, lift = 0, share = 0): CameraKeyframe => {
    if (plan.shoulder && subjects[1]) {
      const shoulder = subjects[1];
      const target = subjectAnchor(subject, t, plan.anchor ?? 'head', duration);
      const position = subjectAnchor(shoulder, t, 'head', duration);
      const back = position.clone().sub(target).setY(0).normalize();
      const side = new Vector3(back.z, 0, -back.x);
      position.addScaledVector(back, shoulder.size[2] * 0.5 + 0.45)
        .addScaledVector(side, shoulder.size[0] * 0.58).add(positionOffset);
      return { timeSec: t * duration, position: position.toArray(), target: target.add(aimOffset).toArray(), fov };
    }
    if (mounted) {
      const rig = mountedCamera(subjects, mounted, plan, t, rigAdjust, duration, layout.objects);
      return {
        timeSec: t * duration,
        position: rig.position.add(positionOffset).toArray(),
        target: rig.target.add(aimOffset).toArray(),
        fov,
        ...('roll' in rig && rig.roll ? { roll: rig.roll } : {}),
        ...('near' in rig && rig.near ? { near: rig.near } : {}),
      };
    }
    if (reveal) return {
      timeSec: t * duration,
      position: reveal.position.clone().add(positionOffset).toArray(),
      target: reveal.target.clone().add(aimOffset).toArray(),
      fov,
    };
    const trackPosition = follow && !overhead;
    const yaw = overhead ? (tiltedDive ? openingYaw + Math.PI : 0) : worldYaw ?? (trackPosition ? samplePrevisObject(subject, t).yaw : openingYaw) + sides[plan.side];
    // Overhead frames the top plane of the action: a sparrow diving off a ledge stays below the lens, never above it.
    const focus = overhead && trackOverhead
      ? opening2Shot(withCompanions(focusPoint(t), t), t)
      : focusPoint(t);
    const origin = focus.clone();
    const orbit = move === 'orbit' && !overhead ? (t - 0.5) * 0.9 * much
      : move === 'chase' && !overhead ? Math.sin(t * Math.PI) * 0.35 : 0;
    // Drone dive: starts high and wide, then drops to a low chase position behind or beside the subject.
    const dive = move === 'drone_dive' ? smooth(0, 0.85, t) : 0;
    const zoom = move === 'push_in' ? 1 + 0.15 * much - 0.3 * much * t
      : move === 'pull_out' ? 1 - 0.15 * much + 0.3 * much * t
      : move === 'dolly_zoom' ? 0.85 + 0.3 * t
        // Over a tracked small subject the dive starts lower, or a sparrow begins the shot as a speck.
        : move === 'drone_dive' ? (trackOverhead ? 1.7 - 1.0 * dive : 2.6 - 1.9 * dive)
          : move === 'chase' ? 0.72 : 1;
    // A drone dive with a second subject far off the lead (the hawk still on its facade) opens on a high tilted
    // angle that holds both, then pitches down to top-down as it dives.
    const elevation = overhead ? (tiltedDive ? MathUtils.lerp(0.55, pitch, smooth(0, 0.45, t)) : pitch)
      : move === 'crane_up' ? Math.min(1.5, pitch + t * 0.55 * much)
        : move === 'crane_down' ? Math.min(1.5, pitch + (1 - t) * 0.55 * much)
          : move === 'drone_dive' ? 1.2 - 1.14 * dive
            : move === 'chase' ? Math.min(pitch, 0.02) - 0.05 : pitch;
    const radius = distance * zoom * scale * (tiltedDive ? 1 + 0.9 * (1 - smooth(0, 0.45, t)) : 1);
    const horizontal = Math.cos(elevation) * radius;
    const position = origin.add(new Vector3(Math.sin(yaw + orbit + turn) * horizontal,
      Math.sin(elevation) * radius + lift, Math.cos(yaw + orbit + turn) * horizontal));
    if (!overhead) position.y = Math.max(0.23, position.y);
    // Crash zoom: hold, then slam the focal length in over a few frames and hold on the detail.
    const crash = move === 'crash_zoom' ? 1 - 0.68 * smooth(0.36, 0.5, t) : 1;
    const zoomedFov = move === 'dolly_zoom' ? MathUtils.radToDeg(2 * Math.atan(Math.tan(vfov / 2) / zoom))
      : move === 'crash_zoom' ? MathUtils.radToDeg(2 * Math.atan(Math.tan(vfov / 2) * crash)) : fov;
    if (share && secondary) {
      // Two-shot: turn the gaze toward the second subject, keeping the focus distance on the lead.
      const toLead = focus.clone().sub(position);
      const reach = toLead.length();
      const toOther = samplePrevisObject(secondary, t).position.sub(position).normalize();
      const turnTo = new Quaternion().setFromUnitVectors(toLead.normalize(), toOther);
      const gaze = toLead.applyQuaternion(new Quaternion().slerp(turnTo, share));
      focus.copy(position).addScaledVector(gaze, reach);
    }
    return {
      timeSec: t * duration, position: position.add(positionOffset).toArray(),
      target: focus.add(aimOffset).toArray(),
      fov: zoomedFov,
    };
  };

  // Whip pan: a locked-off camera that holds away from the action, then whips onto it in a few frames.
  // With two subjects it whips from the second onto the first.
  const whip = (frame: CameraKeyframe, t: number): CameraKeyframe => {
    if (move !== 'whip_pan' || mounted) return frame;
    const settle = smooth(0.38, 0.54, t);
    const position = new Vector3(...frame.position);
    const onSubject = new Vector3(...frame.target);
    const away = subjects[1]
      ? samplePrevisObject(subjects[1], t).position
      : onSubject.clone().sub(position).applyAxisAngle(up, 1.75).add(position);
    const target = away.lerp(onSubject, settle);
    return { ...frame, target: target.toArray() };
  };

  const inFrame = (frame: CameraKeyframe): CameraKeyframe => {
    if (!plan.inFrame || mounted || (plan.shoulder && subjects[1]) || overhead) return frame;
    const position = new Vector3(...frame.position);
    const gaze = new Vector3(...frame.target).sub(position);
    const right = gaze.clone().cross(up);
    if (right.lengthSq() < 1e-8) return frame;
    const camUp = right.normalize().cross(gaze).normalize();
    const hfovHalfTan = Math.tan(MathUtils.degToRad(frame.fov) / 2) * aspect;
    const turn = Math.atan(hfovHalfTan / 3) * (plan.inFrame === 'left' ? -1 : 1);
    return { ...frame, target: position.add(gaze.applyAxisAngle(camUp, turn)).toArray() };
  };

  const roll = MathUtils.clamp(plan.roll ?? 0, -60, 60);
  const shake = MathUtils.clamp(plan.shake ?? (move === 'chase' ? 0.35 : mounted ? 0.25 : move === 'drone_dive' ? 0.12 : 0), 0, 1);
  const finish = (frame: CameraKeyframe, t: number): CameraKeyframe => {
    const framed = inFrame(whip(frame, t));
    if (!shake && !roll) return framed;
    if (!shake) return { ...framed, roll: (framed.roll ?? 0) + roll };
    const sec = t * duration;
    // Jitter is sized to the shot: centimetres on a car rig, millimetres on a sparrow's head or a macro framing.
    const scale = mounted ? MathUtils.clamp(Math.max(width, length) / 2, 0.12, 1) : MathUtils.clamp(distance / 4, 0.1, 1);
    const amplitude = shake * (mounted ? 0.03 : 0.09) * scale;
    const position = framed.position.map((value, axis) =>
      value + shakeNoise(sec, axis + 1) * amplitude * (axis === 1 ? 0.6 : 1)) as CameraKeyframe['position'];
    return { ...framed, position, roll: (framed.roll ?? 0) + roll + shakeNoise(sec, 7) * shake * 2.4 };
  };
  // Fast moves and shake need dense keys: the trajectory interpolates linearly between them.
  const fast = shake > 0 || move === 'whip_pan' || move === 'crash_zoom';
  const keyTimes = fast ? [...new Set([...samples, ...Array.from({ length: 97 }, (_, i) => i / 96)])].sort((a, b) => a - b) : samples;
  const visible = plan.shoulder || mounted || reveal || overhead || plan.anchor === 'tail_light'
    ? undefined : chooseVisibleCamera(layout.objects, framedSubjects, pose, aspect,
      // A whip pan's second subject is where it starts looking, handled by whip() itself.
      move === 'whip_pan' ? [] : subjects.filter(object => !framedSubjects.includes(object)), plan.anchor, plan);
  const framed = (t: number) => visible ? pose(t, visible.turn, visible.scale, visible.lift, visible.share) : pose(t);
  if (!pan && !tilt) return keyTimes.map(t => finish(framed(t), t));

  // Decide once from the opening camera. A passing subject can supply the pan, but never reverse it.
  const first = framed(0);
  const position = new Vector3(...first.position);
  const gaze = new Vector3(...first.target).sub(position);
  const bearing = (t: number) => samplePrevisObject(subject, t).position.sub(position).setY(0).normalize();
  const sign = move === 'pan_left' || move === 'tilt_up' ? 1 : -1;
  const follows = pan && bearing(0).cross(bearing(1)).y * sign > 1e-6;
  const axis = pan ? up : gaze.clone().cross(up).normalize();
  // Not past the subject: a long lens or an upright frame would start and end on nothing. "A lot" goes to its edge.
  const upright = MathUtils.degToRad(first.fov);
  const across = 2 * Math.atan(Math.tan(upright / 2) * aspect);
  const sweep = sign * Math.min(MathUtils.degToRad((pan ? 26 : 16) * much), (plan.amount === 'lot' ? 0.95 : 0.7) * (pan ? across : upright));
  // A tilt that passed straight down would turn the picture over, so an overhead starts or ends there instead.
  const lowest = Math.asin(MathUtils.clamp(gaze.y / gaze.length(), -1, 1)) - Math.abs(sweep) / 2;
  const lift = tilt ? Math.max(0, MathUtils.degToRad(-89.5) - lowest) : 0;
  return keyTimes.map(t => {
    const target = follows
      ? new Vector3(...first.target).add(leadTravel(subject, 0, t))
      : gaze.clone().applyAxisAngle(axis, (t - 0.5) * sweep + lift).add(position);
    return finish({ ...first, timeSec: t * duration, target: target.toArray() }, t);
  });
}

/** A closed path or a vertical move has no net ground displacement but is not a still pose. */
export function leadMoves(lead: PrevisObject, start = 0, end = 1) {
  const origin = samplePrevisObject(lead, start).position;
  const moved = (t: number) => samplePrevisObject(lead, t).position.distanceTo(origin) >= 0.001;
  return moved(end) || Boolean(lead.motion?.some(mark => mark.at > start && mark.at < end && moved(mark.at)));
}

function leadTravel(lead: PrevisObject, start = 0, end = 1): Vector3 {
  const travel = samplePrevisObject(lead, end).position.sub(samplePrevisObject(lead, start).position).setY(0);
  return travel.length() < 0.001 ? travel.setScalar(0) : travel;
}

function leadFacing(lead: PrevisObject, t: number) {
  const { yaw } = samplePrevisObject(lead, t);
  return new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
}

/**
 * Whether `planPrevisCamera` holds the requested screen direction for this layout. It does not for rigs (mounts,
 * overheads, tail-light anchors), reveals, or a close two-shot whose second subject is framed as an extra.
 */
export function previsHoldsScreenDirection(layout: PrevisLayout, move: RehearsalMove, shotType?: string): boolean {
  const plan = layout.camera;
  if (!plan || plan.mount || plan.reveal || plan.angle === 'overhead' || plan.anchor === 'tail_light') return false;
  const subjects = resolvePrevisCameraSubjects(layout);
  if (!subjects.length) return false;
  const wide = shotType === 'extreme_wide' || shotType === 'wide_establishing';
  return subjects.length === 1 || (wide && move !== 'pull_out') || move === 'whip_pan';
}

/** Project local displacement and facing onto camera right and toward the lens. */
export function plannedDirections(
  layout: PrevisLayout, frames: CameraKeyframe[] | undefined, start = 0, end = 1,
  t = (start + end) / 2, lead = resolvePrevisCameraSubjects(layout)[0],
) {
  if (!lead || !frames?.length) return undefined;
  const time = MathUtils.lerp(frames[0].timeSec, frames[frames.length - 1].timeSec, t);
  const frame = frames.reduce((best, candidate) =>
    Math.abs(candidate.timeSec - time) < Math.abs(best.timeSec - time) ? candidate : best);
  const camera = new PerspectiveCamera(frame.fov);
  camera.position.set(...frame.position);
  camera.lookAt(...frame.target);
  camera.rotateZ(-MathUtils.degToRad(frame.roll ?? 0));
  camera.updateMatrixWorld();
  const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const toward = new Vector3().setFromMatrixColumn(camera.matrixWorld, 2);
  const travel = leadTravel(lead, start, end).normalize();
  const look = leadFacing(lead, t);
  return {
    moving: leadMoves(lead, start, end),
    screenTravel: travel.lengthSq() ? travel.dot(right) : undefined,
    travelDepth: travel.dot(toward),
    screenLook: look.dot(right),
    lookDepth: look.dot(toward),
  };
}

export function plannedScreenTravel(layout: PrevisLayout, frames: CameraKeyframe[] | undefined) {
  return plannedDirections(layout, frames)?.screenTravel;
}

export function plannedScreenLook(layout: PrevisLayout, frames: CameraKeyframe[] | undefined) {
  return plannedDirections(layout, frames)?.screenLook;
}

// Normalized time keeps a recorded move aligned when the scene editor retimes a shot.
export type CameraPathKey = Omit<CameraKeyframe, 'timeSec'> & { at: number };
export interface CameraPath {
  keys: CameraPathKey[];
  easing: 'linear' | 'smooth';
}

export function pathFrames(path: CameraPath, duration: number): CameraKeyframe[] {
  const frames = path.keys.map(({ at, ...pose }) => ({ ...pose, timeSec: at * duration }));
  if (frames[0].timeSec > 0) frames.unshift({ ...frames[0], timeSec: 0 });
  if (frames[frames.length - 1].timeSec < duration) frames.push({ ...frames[frames.length - 1], timeSec: duration });
  return frames;
}

/** Whether the camera stands still and looks at one point all the time. */
export function pathStands({ keys }: CameraPath): boolean {
  const near = (a: readonly number[], b: readonly number[]) => Math.hypot(...a.map((value, axis) => value - b[axis])) < 0.01;
  return keys.every((entry) => near(entry.position, keys[0].position) && near(entry.target, keys[0].target)
    && Math.abs(entry.fov - keys[0].fov) < 0.1 && Math.abs((entry.roll ?? 0) - (keys[0].roll ?? 0)) < 0.1);
}
