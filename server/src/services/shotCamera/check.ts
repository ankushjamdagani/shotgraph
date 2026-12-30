import { PerspectiveCamera } from 'three';
import type { PlacePlan, PlacePlanObject } from '../../domain/placePlan.js';
import { isFeetInsideSolid, isStandingOn, pointInTurnedBox, segmentIntersectsTurnedBox, type TurnedBox } from '../../domain/placeGeometry.js';
import { resolvePrevisCameraSubjects } from '../../domain/previs/camera.js';
import { samplePrevisObject, samplePrevisStance } from '../../domain/previs/motion.js';
import type { CameraSplineTrajectory } from '../../domain/previs/trajectory.js';
import type { ShotPlan } from '../../domain/storyboard.js';
import { shotSpecFromPanel } from '../../domain/shotSpec.js';
import type { PrevisLayout, PrevisObject } from '../previsLayout.js';
import { isDoor, setThingName } from './ownership.js';

export type CameraProblemCode = 'camera.in_solid' | 'feet.in_air' | 'path.through_wall' | 'lead.hidden' | 'person.unplaced';
export interface CameraProblem { severity: 'block' | 'warn'; code: CameraProblemCode; who?: string; what?: string; atSec?: number }

type Point = [number, number, number];
const SAMPLES = 24;
/** How far feet may be from what they stand on, in metres. */
const FEET = 0.05;
/** The ground every set stands on. A camera lower than this films through it. */
const GROUND = 0.03;

const asBox = (object: PrevisObject): TurnedBox => ({ center: object.position, size: object.size, turn: object.facingDeg ?? 0 });

/** Holds a shot against the boxes of its set. It reads the move as it is drawn, easing included. */
export function checkShotCamera({ layout, trajectory, set, plan, durationSec, unplaced = [] }: {
  layout: PrevisLayout; trajectory: CameraSplineTrajectory; set: PlacePlan; plan: ShotPlan; durationSec: number;
  /** People of the plan who stand nowhere yet. */
  unplaced?: string[];
}): CameraProblem[] {
  const problems: CameraProblem[] = [];
  const solids = set.objects.filter(({ solid }) => solid);
  const even = Array.from({ length: SAMPLES }, (_, index) => index / (SAMPLES - 1) * durationSec);
  const lens = new PerspectiveCamera();
  const cameraAt = (time: number): Point => {
    trajectory.evaluate(time, lens);
    return lens.position.toArray();
  };

  const times = [...new Set([...even, ...trajectory.keyframes.map(({ timeSec }) => Math.min(durationSec, Math.max(0, timeSec)))])].sort((a, b) => a - b);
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

  const vehicles = layout.objects.filter(({ kind }) => kind === 'vehicle');
  const at = (object: PrevisObject, time: number) => samplePrevisObject(object, durationSec > 0 ? time / durationSec : 0);
  for (const person of layout.objects.filter(({ kind }) => kind === 'actor')) {
    // Whoever rides in a vehicle is carried by it.
    const rides = vehicles.some((vehicle) => person.attachedTo === vehicle.name
      || pointInTurnedBox(person.motion?.[0].position ?? person.position, { ...asBox(vehicle), center: vehicle.motion?.[0].position ?? vehicle.position }));
    if (rides) continue;
    const surfaces = [...set.objects, ...layout.objects.filter((object) => object !== person && object.kind !== 'actor' && object.kind !== 'bird' && !object.motion && !object.endPosition).map(asBox)];
    const inAir: number[] = [];
    let through: { time: number; solid: PlacePlanObject } | undefined;
    let before: Point | undefined;
    for (const time of even) {
      const position = at(person, time).position.toArray() as Point;
      const feet: Point = [position[0], position[1] - person.size[1] / 2, position[2]];
      const { sit, lie } = samplePrevisStance(person, durationSec > 0 ? time / durationSec : 0, durationSec);
      const upright = sit + lie < 0.5;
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

  const lead = resolvePrevisCameraSubjects(layout).find((subject) => layout.objects.includes(subject));
  if (lead && !layout.camera?.reveal && layout.camera?.mount !== 'pov' && shotSpecFromPanel(plan).viewpoint !== 'pov') {
    const hidden = even.flatMap((time) => {
      const position = cameraAt(time);
      const { position: middle } = at(lead, time);
      const points = [0.25, 0].map((up): Point => [middle.x, middle.y + lead.size[1] * up, middle.z]);
      const cover = points.map((point) => solids.find((solid) => !pointInTurnedBox(point, solid) && segmentIntersectsTurnedBox(position, point, solid)));
      return cover.every(Boolean) ? [{ time, solid: cover[0]! }] : [];
    });
    if (hidden.length > SAMPLES / 2) {
      problems.push({ severity: 'warn', code: 'lead.hidden', who: lead.name, what: setThingName(hidden[0].solid), atSec: hidden[0].time });
    }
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
    case 'person.unplaced': return `${who} has no place yet.`;
  }
}
