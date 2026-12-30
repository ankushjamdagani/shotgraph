import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import type { PlacePlan, PlacePlanObject } from '../../domain/placePlan.js';
import { isFeetInsideSolid, isStandingOn, pointInTurnedBox, segmentIntersectsTurnedBox, type TurnedBox } from '../../domain/placeGeometry.js';
import { resolvePrevisCameraSubjects } from '../../domain/previs/camera.js';
import { previsHeadDrop, samplePrevisObject, samplePrevisStance } from '../../domain/previs/motion.js';
import type { CameraSplineTrajectory } from '../../domain/previs/trajectory.js';
import type { ShotPlan } from '../../domain/storyboard.js';
import { shotSpecFromPanel } from '../../domain/shotSpec.js';
import { previsSubjectKey, type PrevisLayout, type PrevisObject } from '../previsLayout.js';
import { isDoor, setThingName } from './ownership.js';

export type CameraProblemCode = 'camera.in_solid' | 'feet.in_air' | 'path.through_wall' | 'camera.outside' | 'camera.turned' | 'lead.hidden' | 'lead.out_of_frame' | 'lead.tiny' | 'person.unplaced';
export interface CameraProblem { severity: 'block' | 'warn'; code: CameraProblemCode; who?: string; what?: string; atSec?: number }

type Point = [number, number, number];
const SAMPLES = 24;
const UP = new Vector3(0, 1, 0);
/** How far feet may be from what they stand on, in metres. */
const FEET = 0.05;
/** The ground every set stands on. A camera lower than this films through it. */
const GROUND = 0.03;
/** How far past the edge of the set a camera may stand. */
const EDGE = 1;
/** A picture this many times as high as the person in it shows a speck. */
const SPECK = 14;

const asBox = (object: PrevisObject): TurnedBox => ({ center: object.position, size: object.size, turn: object.facingDeg ?? 0 });

/** The moments at which a move is looked at: evenly spread, and all its keys. */
export function cameraMoments(trajectory: CameraSplineTrajectory, durationSec: number): { even: number[]; all: number[] } {
  const even = Array.from({ length: SAMPLES }, (_, index) => index / (SAMPLES - 1) * durationSec);
  return { even, all: [...new Set([...even, ...trajectory.keyframes.map(({ timeSec }) => Math.min(durationSec, Math.max(0, timeSec)))])].sort((a, b) => a - b) };
}

/** The people who stand or walk on their own. Whoever rides in a vehicle is carried by it. */
export function walkers(layout: PrevisLayout): PrevisObject[] {
  const vehicles = layout.objects.filter(({ kind }) => kind === 'vehicle');
  return layout.objects.filter(({ kind }) => kind === 'actor').filter((person) => !vehicles.some((vehicle) => person.attachedTo === vehicle.name
    || pointInTurnedBox(person.motion?.[0].position ?? person.position, { ...asBox(vehicle), center: vehicle.motion?.[0].position ?? vehicle.position })));
}

/** Where somebody is at a moment, and whether on their feet. */
export function personAt(person: PrevisObject, time: number, durationSec: number): { position: Point; feet: Point; upright: boolean } {
  const progress = durationSec > 0 ? time / durationSec : 0;
  const position = samplePrevisObject(person, progress).position.toArray() as Point;
  const { sit, lie } = samplePrevisStance(person, progress, durationSec);
  return { position, feet: [position[0], position[1] - person.size[1] / 2, position[2]], upright: sit + lie < 0.5 };
}

/** Whom or what the shot is about, when it has to be seen, and by which points. Nothing for a shot through somebody's eyes. */
export function leadToSee(layout: PrevisLayout, plan: ShotPlan, even: readonly number[], durationSec: number) {
  const subjects = resolvePrevisCameraSubjects(layout), { reveal } = layout.camera ?? {};
  const lead = (reveal && subjects.find(({ name }) => previsSubjectKey(name) === previsSubjectKey(reveal.subject))) ?? subjects[0];
  const spec = shotSpecFromPanel(plan);
  if (!lead || layout.camera?.mount === 'pov' || spec.viewpoint === 'pov') return undefined;
  const person = lead.kind === 'actor';
  return {
    lead, person, spec,
    // Somebody who is revealed is to be seen from then on, not before.
    moments: reveal ? even.filter((time) => time >= Math.min(reveal.at, 0.95) * durationSec) : [...even],
    /** The head and the chest of a person, wherever sitting or lying puts them; the middle of a thing. */
    pointsAt: (time: number): Point[] => {
      const progress = durationSec > 0 ? time / durationSec : 0;
      const { x, y, z } = samplePrevisObject(lead, progress).position;
      if (!person) return [[x, y, z]];
      const drop = previsHeadDrop(lead, progress, durationSec);
      return [[x, y + lead.size[1] * 0.4 - drop, z], [x, y + lead.size[1] * 0.1 - drop * 0.7, z]];
    },
  };
}

/** Holds a shot against the boxes of its set. It reads the move as it is drawn, easing included. */
export function checkShotCamera({ layout, trajectory, set, plan, durationSec, aspect = 16 / 9, unplaced = [] }: {
  layout: PrevisLayout; trajectory: CameraSplineTrajectory; set: PlacePlan; plan: ShotPlan; durationSec: number;
  /** Width of the picture by its height. */
  aspect?: number;
  /** People of the plan who stand nowhere yet. */
  unplaced?: string[];
}): CameraProblem[] {
  const problems: CameraProblem[] = [];
  const solids = set.objects.filter(({ solid }) => solid);
  const { even, all: times } = cameraMoments(trajectory, durationSec);
  const lens = new PerspectiveCamera();
  const cameraAt = (time: number): Point => {
    trajectory.evaluate(time, lens);
    return lens.position.toArray();
  };

  let last: Point | undefined;
  const blocked = new Set<string>();
  const block = (what: string, atSec: number) => {
    if (blocked.has(what)) return;
    blocked.add(what);
    problems.push({ severity: 'block', code: 'camera.in_solid', what, atSec });
  };
  for (const time of times) {
    const position = cameraAt(time);
    if (position[1] < GROUND) block('ground', time);
    for (const solid of solids) {
      // The line between two samples counts too, or a fast camera jumps through a thin wall.
      if (pointInTurnedBox(position, solid) || (last && segmentIntersectsTurnedBox(last, position, solid))) block(setThingName(solid), time);
    }
    last = position;
  }
  const outside = times.find((time) => {
    const [x, , z] = cameraAt(time);
    return x < set.area.min[0] - EDGE || x > set.area.max[0] + EDGE || z < set.area.min[1] - EDGE || z > set.area.max[1] + EDGE;
  });
  if (outside !== undefined) problems.push({ severity: 'warn', code: 'camera.outside', atSec: outside });

  for (const person of walkers(layout)) {
    const surfaces = [...set.objects, ...layout.objects.filter((object) => object !== person && object.kind !== 'actor' && object.kind !== 'bird' && !object.motion && !object.endPosition).map(asBox)];
    const inAir: number[] = [];
    let through: { time: number; solid: PlacePlanObject } | undefined;
    let before: Point | undefined;
    for (const time of even) {
      const { position, feet, upright } = personAt(person, time, durationSec);
      // Somebody who sits or lies rests on a seat or bed, at any height between the floor and its top.
      const held = Math.abs(feet[1]) <= FEET || surfaces.some((surface) => upright ? isStandingOn(feet, surface, FEET) : pointInTurnedBox(feet, surface, FEET));
      if (!held && feet[1] > FEET) inAir.push(time);
      const moved = before && Math.hypot(...position.map((value, axis) => value - before![axis])) > 0.01;
      const solid = !upright || through ? undefined : solids.find((object) => !isDoor(object)
        && (isFeetInsideSolid(feet, object, FEET) || (moved && segmentIntersectsTurnedBox(before!, position, object))));
      if (solid) through = { time, solid };
      before = position;
    }
    // Somebody who jumps is in the air for a moment only.
    if (inAir.length > SAMPLES / 4) problems.push({ severity: 'warn', code: 'feet.in_air', who: person.name, atSec: inAir[0] });
    if (through) problems.push({ severity: 'warn', code: 'path.through_wall', who: person.name, what: setThingName(through.solid), atSec: through.time });
  }

  const toSee = leadToSee(layout, plan, even, durationSec);
  if (toSee) {
    const { lead, person, spec, moments, pointsAt } = toSee;
    // A thing of the set that is filmed cannot hide itself.
    const others = person ? solids : solids.filter((solid) => setThingName(solid) !== lead.name);
    const hidden = moments.flatMap((time) => {
      const position = cameraAt(time);
      const cover = pointsAt(time).map((point) => others.find((solid) => !pointInTurnedBox(point, solid) && segmentIntersectsTurnedBox(position, point, solid)));
      return cover.every(Boolean) ? [{ time, solid: cover[0]! }] : [];
    });
    if (hidden.length > moments.length / 2) {
      problems.push({ severity: 'warn', code: 'lead.hidden', who: lead.name, what: setThingName(hidden[0].solid), atSec: hidden[0].time });
    }
    // A detail may be of a hand, and a thing may be larger than the picture: then any part in the frame will do.
    const headCounts = person && spec.shotSize !== 'ECU' && spec.shotSize !== 'Insert';
    let small = 0;
    const out = moments.filter((time) => {
      cameraAt(time);
      lens.aspect = aspect;
      lens.updateProjectionMatrix();
      lens.updateMatrixWorld();
      const points = pointsAt(time).map((point) => new Vector3(...point));
      const depth = -points[0].clone().applyMatrix4(lens.matrixWorldInverse).z;
      if (depth * 2 * Math.tan(MathUtils.degToRad(lens.fov) / 2) > lead.size[1] * SPECK) small += 1;
      const inFrame = points.map((point) => point.project(lens)).map(({ x, y, z }) => Math.abs(x) <= 1 && Math.abs(y) <= 1 && Math.abs(z) <= 1);
      if (headCounts) return !inFrame[0];
      if (person) return !inFrame.some(Boolean);
      const { position, yaw } = samplePrevisObject(lead, durationSec > 0 ? time / durationSec : 0);
      const steps = [-0.5, -0.25, 0, 0.25, 0.5];
      return !steps.some((i) => steps.some((j) => steps.some((k) => {
        const { x, y, z } = new Vector3(i * lead.size[0], j * lead.size[1], k * lead.size[2]).applyAxisAngle(UP, yaw).add(position).project(lens);
        return Math.abs(x) <= 1 && Math.abs(y) <= 1 && Math.abs(z) <= 1;
      })));
    });
    if (out.length > moments.length / 2) problems.push({ severity: 'warn', code: 'lead.out_of_frame', who: lead.name, atSec: out[0] });
    else if (person && spec.shotSize !== 'EWS' && small > moments.length / 2) problems.push({ severity: 'warn', code: 'lead.tiny', who: lead.name });
  }
  for (const who of unplaced) problems.push({ severity: 'warn', code: 'person.unplaced', who });
  return problems;
}

const seconds = (value: number | undefined) => value ? ` at ${value.toFixed(1)} s` : '';

/** A sentence for the user; the model that plans the camera gets the same ones to correct. */
export function cameraProblemWords({ code, who, what, atSec }: CameraProblem): string {
  switch (code) {
    case 'camera.in_solid': return what === 'ground' ? `The camera is under the ground${seconds(atSec)}.` : `The camera is inside or goes through the ${what}${seconds(atSec)}.`;
    case 'feet.in_air': return `${who} stands in the air${seconds(atSec)}.`;
    case 'path.through_wall': return `${who} is inside or goes through the ${what}${seconds(atSec)}.`;
    case 'lead.hidden': return `${who} is behind the ${what} for most of the shot.`;
    case 'camera.outside': return `The camera stands outside the 3D set${seconds(atSec)}.`;
    case 'camera.turned': return `The camera on ${who} looks the wrong way: this 3D set was made to be filmed in the other direction.`;
    case 'lead.out_of_frame': return `${who} is out of the picture for most of the shot.`;
    case 'lead.tiny': return `${who} is very small in the picture.`;
    case 'person.unplaced': return `${who} has no place yet.`;
  }
}
