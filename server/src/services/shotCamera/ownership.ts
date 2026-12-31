import { z } from 'zod';
import type { PlacePlan, PlacePlanObject } from '../../domain/placePlan.js';
import { isStandingOn } from '../../domain/placeGeometry.js';
import { isPerformer } from '../../domain/shotSet.js';
import { samplePrevisObject } from '../../domain/previs/motion.js';
import { previsSubjectKey, type CameraTarget, type PrevisLayout, type PrevisObject } from '../previsLayout.js';

export interface MissingThing { name: string; kind?: PrevisObject['kind'] }
/** What the model answered: the shot's own people and things, and what it needs from the set. */
export interface ShotAnswer { layout: PrevisLayout; needsFromSet: string[] }

export const needsFromSetSchema = z.array(z.string().trim().min(1).max(80)).max(12).default([]);

const COLOURS = 'red|orange|yellow|green|blue|purple|pink|brown|black|white|grey|gray|beige|cream|golden|silver|dark|light|pale';
const FILLER = new Set(`a an the this that some his her their its our my ${COLOURS.replaceAll('|', ' ')}`.split(' '));
/** Where a description stops naming the thing and starts telling about it: "door *to* the yard". */
const DETAIL = /[,;:(]|\b(?:with|of|by|in|on|at|near|beside|behind|under|over|to|from|for|along|against|between|that|which|where)\b/;
/** Where a description turns to what stands around the thing. */
const AROUND = /[;(]|\b(?:by|in|on|at|near|beside|behind|under|over|to|from|for|along|against|between)\b/;
/** Words for the same fixed thing. */
const SAME_WORDS = [
  ['street', 'road', 'lane', 'avenue', 'alley', 'roadway'], ['house', 'building', 'cottage', 'facade'],
  ['wall', 'partition'], ['door', 'doorway'], ['pier', 'jetty', 'dock', 'quay'], ['fence', 'railing', 'barrier'],
];

function singular(word: string): string {
  if (word.length < 4 || /(ss|us|is)$/.test(word)) return word;
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (/(x|ch|sh|ss|zz)es$/.test(word)) return word.slice(0, -2);
  if (word === 'shelves') return 'shelf';
  return word.endsWith('s') ? word.slice(0, -1) : word;
}

const words = (text: string) => previsSubjectKey(text).split(' ')
  .filter((word) => word && !FILLER.has(word) && !/^\d+$/.test(word)).map(singular);
/** The word that says what it is: "old kitchen chair by the window" is a chair. */
const head = (text: string) => words(text.toLowerCase().split(DETAIL)[0]).at(-1) ?? words(text).at(-1);
const synonyms = (word: string) => SAME_WORDS.find((group) => group.includes(word)) ?? [word];

export const isDoor = (object: PlacePlanObject) => synonyms('door').includes(head(object.what) ?? '') || synonyms('door').includes(head(object.id) ?? '');

/** Strict: both are called the same kind of thing. A table lamp is not a table. */
function sameThing(name: string, object: PlacePlanObject): boolean {
  const own = head(name);
  return Boolean(own) && (head(object.what) === own || head(object.id) === own);
}

/** Loose, for fixed things: the set has it under another word, or as a part of something it describes. */
export function setHas(name: string, set: PlacePlan): boolean {
  const own = head(name);
  if (!own) return false;
  const wanted = synonyms(own);
  return set.objects.some((object) => {
    const said = [...words(object.id), ...words(object.what.toLowerCase().split(AROUND)[0])];
    return wanted.some((word) => said.includes(word));
  });
}

/** A thing of the set in the user's words. */
export const setThingName = (object: PlacePlanObject) => object.id.replace(/[.-]+/g, ' ').trim();

/**
 * The set's things as a camera sees them. A thing's front is its broad side towards the middle of the set: a door
 * is filmed from the room, not along its wall.
 */
export function setTargets(set: PlacePlan): CameraTarget[] {
  const middle = [(set.area.min[0] + set.area.max[0]) / 2, (set.area.min[1] + set.area.max[1]) / 2];
  return set.objects.map((object) => {
    const [width, height, depth] = object.size;
    const thinAcross = width < depth * 0.35;
    const size: CameraTarget['size'] = thinAcross ? [depth, height, width] : [width, height, depth];
    let facingDeg = object.turn + (thinAcross ? 90 : 0);
    const yaw = facingDeg * Math.PI / 180;
    if (Math.sin(yaw) * (middle[0] - object.center[0]) + Math.cos(yaw) * (middle[1] - object.center[2]) < 0) facingDeg += 180;
    return {
      name: setThingName(object), position: [...object.center], facingDeg: ((facingDeg % 360) + 360) % 360,
      size: size.map((value) => Math.max(0.01, value)) as CameraTarget['size'],
    };
  });
}

const distance = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** The set's thing a camera subject means: by its id, else the nearest one of that kind. */
function targetFor(name: string, set: PlacePlan, targets: CameraTarget[], near?: readonly number[]): CameraTarget | undefined {
  const key = previsSubjectKey(name);
  const named = targets.find((target) => previsSubjectKey(target.name) === key);
  if (named) return named;
  const alike = targets.filter((_, index) => sameThing(name, set.objects[index]));
  return near ? alike.sort((a, b) => distance(a.position, near) - distance(b.position, near))[0] : alike[0];
}

/** What belongs to something that moves goes with it: the seats with the car, the bag with the person. */
function carriedBy(object: PrevisObject, carrier: PrevisObject): PrevisObject {
  if (object.motion || object.endPosition || !(carrier.motion || carrier.endPosition)) return object;
  const start = samplePrevisObject(carrier, 0);
  const at = (progress: number) => {
    const now = samplePrevisObject(carrier, progress), turn = now.yaw - start.yaw;
    const [x, y, z] = object.position.map((value, axis) => value - start.position.getComponent(axis));
    return {
      position: [now.position.x + x * Math.cos(turn) + z * Math.sin(turn), now.position.y + y,
        now.position.z - x * Math.sin(turn) + z * Math.cos(turn)] as [number, number, number],
      turnDeg: Math.atan2(Math.sin(turn), Math.cos(turn)) * 180 / Math.PI,
    };
  };
  const facing = samplePrevisObject(object, 0).yaw * 180 / Math.PI;
  if (!carrier.motion) return { ...object, facingDeg: object.facingDeg ?? facing, endPosition: at(1).position };
  return {
    ...object,
    motion: carrier.motion.map((mark) => {
      const { position, turnDeg } = at(mark.at);
      return {
        at: mark.at, position, ...(mark.easing ? { easing: mark.easing } : {}),
        // Who looks at someone keeps doing so on the way.
        ...(object.lookAt ? {} : { facingDeg: (facing + turnDeg) % 360 }),
      };
    }),
  };
}

/** Who looks at a part of the set is turned to it: only things of the shot can be looked at by name. */
export function turnToSet(objects: unknown, set: PlacePlan): unknown {
  if (!Array.isArray(objects)) return objects;
  const targets = setTargets(set), names = new Set(objects.map((object) => object?.name));
  return objects.map((object) => {
    if (typeof object?.lookAt !== 'string' || names.has(object.lookAt)) return object;
    const from = object.motion?.[0]?.position ?? object.position;
    const target = Array.isArray(from) ? targetFor(object.lookAt, set, targets, from) : undefined;
    if (!target) return object;
    const { lookAt: _set, ...rest } = object;
    return { ...rest, facingDeg: object.facingDeg ?? Math.atan2(target.position[0] - from[0], target.position[2] - from[2]) * 180 / Math.PI };
  });
}

/**
 * Takes the set's things out of a shot's answer, and says which of the fixed things it needs the set does not have.
 * A camera that films one of the set's things gets it as a target.
 */
export function shotThings({ layout, needsFromSet }: ShotAnswer, set: PlacePlan): { layout: PrevisLayout; missing: MissingThing[] } {
  const owner = (object: PrevisObject) => object.attachedTo
    && layout.objects.find((other) => other !== object && previsSubjectKey(other.name) === previsSubjectKey(object.attachedTo!));
  const feet = layout.objects.filter((object) => object.kind === 'actor' && (object.stance ?? 'stand') === 'stand')
    .map((object): [number, number, number] => [object.position[0], object.position[1] - object.size[1] / 2, object.position[2]]);

  const fixed = (object: PrevisObject): boolean => {
    if (object.kind === 'building' || object.kind === 'road' || object.kind === 'bridge' || object.kind === 'barrier') return true;
    const carrier = owner(object);
    if (carrier && carrier.kind === 'vehicle') return false;
    if (object.kind === 'wall' || object.kind === 'door') return true;
    if (carrier && isPerformer(carrier)) return false;
    return object.size.filter((side) => side > 3).length >= 2
      || feet.some((point) => isStandingOn(point, { center: object.position, size: object.size, turn: object.facingDeg ?? 0 }, 0.05));
  };
  // A thing that moves in the shot is acted with, so it stays even beside the set's own.
  const standsInSet = (object: PrevisObject) => !object.motion && !object.endPosition && !owner(object)
    && set.objects.some((other) => sameThing(object.name, other) && distance(object.position, other.center) <= 1);

  const kept: PrevisObject[] = [];
  const missing = new Map<string, MissingThing>();
  const need = (thing: MissingThing) => {
    const key = head(thing.name) ?? previsSubjectKey(thing.name);
    if (!setHas(thing.name, set) && !missing.has(key)) missing.set(key, thing);
  };
  const dropped: PrevisObject[] = [];
  for (const object of layout.objects) {
    if (isPerformer(object)) kept.push(object);
    else if (fixed(object)) {
      dropped.push(object);
      need({ name: object.name, ...(object.kind ? { kind: object.kind } : {}) });
    } else if (standsInSet(object)) dropped.push(object);
    else kept.push(object);
  }
  for (const name of needsFromSet) need({ name });

  const names = new Set(kept.map(({ name }) => name));
  const objects = kept.map((object) => {
    const next = { ...object };
    // The parsed layout has already turned everyone to what they look at, so the direction stays.
    if (next.lookAt && !names.has(next.lookAt)) delete next.lookAt;
    if (next.motion?.some(({ lookAt }) => lookAt && !names.has(lookAt))) {
      next.motion = next.motion.map((mark) => { const { lookAt, ...rest } = mark; return lookAt && !names.has(lookAt) ? rest : mark; });
    }
    const carrier = owner(next);
    if (next.attachedTo && !carrier) delete next.attachedTo;
    return carrier ? carriedBy(next, carrier) : next;
  });
  const result: PrevisLayout = { objects };
  if (layout.axis && names.has(layout.axis.a) && names.has(layout.axis.b)) result.axis = layout.axis;
  if (!layout.camera) return { layout: result, missing: [...missing.values()] };

  const own = new Set(objects.flatMap(({ name, subjectId }) => [name, subjectId]).filter((name) => name !== undefined).map(previsSubjectKey));
  const all = setTargets(set);
  const targets = new Map<string, CameraTarget>();
  const resolve = (name: string): string | undefined => {
    if (own.has(previsSubjectKey(name))) return name;
    const was = dropped.find((object) => previsSubjectKey(object.name) === previsSubjectKey(name));
    const target = targetFor(name, set, all, was?.position);
    if (target) targets.set(target.name, target);
    return target?.name;
  };
  const subjects = [...new Set(layout.camera.subjects.flatMap((name) => resolve(name) ?? []))];
  const { targets: _old, reveal, ...camera } = layout.camera;
  const revealed = reveal && resolve(reveal.subject);
  result.camera = {
    ...camera,
    // Nothing it names is there: the solver picks the shot's own people.
    subjects: subjects.length ? subjects : layout.camera.subjects,
    ...(reveal && revealed ? { reveal: { ...reveal, subject: revealed } } : {}),
    ...(targets.size ? { targets: [...targets.values()].slice(0, 4) } : {}),
  };
  return { layout: result, missing: [...missing.values()] };
}
