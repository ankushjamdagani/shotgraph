import { leadMoves } from '../domain/previs/camera.js';
import { z } from 'zod';
import {
  SPEC_LOOKS, SPEC_TRAVELS, LOOK_SIDES, lookMeaning, expectedFill, parseLensMm, sideForLook, singleSubjectSize, specAperture,
  type ShotSpec,
} from '../domain/shotSpec.js';

const coordinate = z.number().finite().min(-600).max(600);
const vector = z.tuple([coordinate, coordinate, coordinate]);
const dimension = z.number().finite().min(0.01).max(600);
const time = z.number().finite().min(0).max(1);
const name = z.string().trim().min(1).max(80);
export const PREVIS_ACTOR_BODIES = ['person', 'four_legs'] as const;
export const PREVIS_STANCES = ['stand', 'crouch', 'kneel', 'sit', 'lie'] as const;
export type PrevisActorBody = (typeof PREVIS_ACTOR_BODIES)[number];
export type PrevisStance = (typeof PREVIS_STANCES)[number];

/** Width, height and length of a new stand-in of this height. */
export function standInSize(body: PrevisActorBody | undefined, height: number): [number, number, number] {
  const round = (value: number) => Number(value.toFixed(4));
  return body === 'four_legs'
    ? [round(height * 0.6), height, round(height * 1.4)]
    : [Math.min(0.52, round(height * 0.3)), height, Math.min(0.36, round(height * 0.3))];
}

const motionSchema = z.array(z.object({
  at: time,
  position: vector,
  facingDeg: z.number().finite().min(-360).max(360).optional(),
  /** Whom somebody looks at from this moment on. `facingDeg` always follows from it. */
  lookAt: name.optional(),
  stance: z.enum(PREVIS_STANCES).optional(),
  easing: z.enum(['linear', 'ease_in', 'ease_out', 'ease_in_out', 'hold']).optional(),
}).strict()).min(2).max(12).refine(
  marks => marks[0].at === 0 && marks.every((mark, index) => index === 0 || mark.at > marks[index - 1].at),
  'Motion must begin at 0 and use strictly increasing timestamps.',
);
export const PREVIS_CAMERA_MOUNTS = ['front_bumper', 'hood', 'roof', 'rear_bumper', 'side', 'wheel', 'under', 'interior', 'pov'] as const;
export const PREVIS_OBJECT_KINDS = ['actor', 'vehicle', 'bird', 'building', 'table', 'chair', 'door', 'wall', 'road', 'bridge', 'barrier', 'prop'] as const;

/** What only a 3D set has. */
const FIXED_KINDS = new Set<string | undefined>(['building', 'door', 'wall', 'road', 'bridge', 'barrier'] satisfies (typeof PREVIS_OBJECT_KINDS)[number][]);

/** Something of the 3D set that the camera films. The shot does not own it, so it is never drawn, listed or passed on. */
const cameraTargetSchema = z.object({
  name, position: vector, size: z.tuple([dimension, dimension, dimension]),
  facingDeg: z.number().finite().min(-360).max(360).optional(),
}).strict();
export type CameraTarget = z.infer<typeof cameraTargetSchema>;

const cameraSchema = z.object({
  /** The parts of the set among `subjects`, saved here because the shot's own objects do not hold them. */
  targets: z.array(cameraTargetSchema).max(4).optional(),
  look: z.enum(SPEC_LOOKS).optional(),
  travel: z.enum(SPEC_TRAVELS).optional(),
  subjects: z.array(name).min(1).max(4),
  angle: z.enum(['overhead', 'high', 'eye', 'low']),
  side: z.enum(['front', 'rear', 'left', 'right', 'front_three_quarter', 'rear_three_quarter', 'front_three_quarter_left', 'rear_three_quarter_left']),
  /** Where the framed subject sits horizontally in the picture (absent is the middle). */
  inFrame: z.enum(['left', 'right']).optional(),
  /** Frame all groupSubjects instead of only the first. */
  everyone: z.literal(true).optional(),
  anchor: z.enum(['center', 'head', 'front', 'rear', 'tail_light']).optional(),
  follow: z.boolean().optional(),
  /** How far its move goes. Left out, it is in between. */
  amount: z.enum(['little', 'lot']).optional(),
  reveal: z.object({ subject: name, at: time }).strict().optional(),
  shoulder: z.boolean().optional(),
  mount: z.enum(PREVIS_CAMERA_MOUNTS).optional(),
  roll: z.number().finite().min(-60).max(60).optional(),
  shake: z.number().finite().min(0).max(1).optional(),
  /** Fraction of the frame height the framed subject spans (above 1 crops it). Set from the panel's shot size. */
  fill: z.number().finite().min(0.02).max(20).optional(),
  /** Focal length from the panel spec; drives the field of view. */
  lensMm: z.number().finite().min(8).max(600).optional(),
  /** f-stop from the panel spec or the lens-appropriate default, e.g. "f/2.8". */
  aperture: z.string().regex(/^f\/\d+(\.\d+)?$/).optional(),
}).strict();

const layoutFields = z.object({
  axis: z.object({ a: name, b: name }).strict().optional(),
  camera: cameraSchema.optional(),
  objects: z.array(z.object({
    id: z.string().min(1).optional(),
    name,
    subjectId: name.optional(),
    marks: z.array(z.object({ label: name, position: vector }).strict()).max(40).optional(),
    lookAt: name.optional(),
    /** The vehicle or person this belongs to: a carriage's wall, a bag on a shoulder. */
    attachedTo: name.optional(),
    shape: z.enum(['box', 'sphere', 'cylinder']),
    kind: z.enum(PREVIS_OBJECT_KINDS).optional(),
    body: z.enum(PREVIS_ACTOR_BODIES).optional(),
    stance: z.enum(PREVIS_STANCES).optional(),
    facingDeg: z.number().finite().min(-360).max(360).optional(),
    material: z.enum(['matte', 'wood', 'metal', 'fabric', 'glass']).optional(),
    color: z.string().regex(/^#[a-f0-9]{6}$/i),
    position: vector,
    endPosition: vector.optional(),
    motion: motionSchema.optional(),
    size: z.tuple([dimension, dimension, dimension]),
  }).strict()).max(40),
}).strict();

export type PrevisLayout = z.infer<typeof layoutFields>;

type Vector = z.infer<typeof vector>;
const bearing = ([x, , z]: Vector, [toX, , toZ]: Vector) => Math.atan2(toX - x, toZ - z) * 180 / Math.PI;
/** Where something stands at a moment of the shot, on the straight way between its marks. */
function placeAt({ position, endPosition, motion }: PrevisLayout['objects'][number], at: number): Vector {
  const marks = motion ?? (endPosition ? [{ at: 0, position }, { at: 1, position: endPosition }] : [{ at: 0, position }]);
  const next = marks.findIndex(mark => mark.at >= at);
  if (next <= 0) return marks[next < 0 ? marks.length - 1 : 0].position;
  const from = marks[next - 1], to = marks[next], part = (at - from.at) / (to.at - from.at);
  return from.position.map((value, i) => value + (to.position[i] - value) * part) as Vector;
}

export function resolveLookAt(layout: PrevisLayout): PrevisLayout {
  const find = (wanted: string) => layout.objects.find(item => item.name === wanted);
  return { ...layout, objects: layout.objects.map(object => {
    const motion = object.motion?.some(mark => mark.lookAt) ? object.motion.map(mark => {
      const target = mark.lookAt && find(mark.lookAt);
      return target ? { ...mark, facingDeg: bearing(mark.position, placeAt(target, mark.at)) } : mark;
    }) : object.motion;
    const item = motion === object.motion ? object : { ...object, motion };
    if (!object.lookAt || object.facingDeg !== undefined) return item;
    const target = find(object.lookAt);
    return target ? { ...item, facingDeg: bearing(placeAt(object, 0), placeAt(target, 0)) } : item;
  }) };
}

/** Somebody without the directions that only follow from whom they look at. */
export const withoutGaze = (object: PrevisLayout['objects'][number]): PrevisLayout['objects'][number] => ({
  ...object, ...(object.lookAt ? { facingDeg: undefined } : {}),
  ...(object.motion ? { motion: object.motion.map(mark => mark.lookAt ? { ...mark, facingDeg: undefined } : mark) } : {}),
});

export const previsLayoutSchema = layoutFields.superRefine(({ objects, axis }, ctx) => {
  const ids = objects.flatMap(o=>o.id ? [o.id] : []);
  if (new Set(ids).size !== ids.length) ctx.addIssue({code:'custom',path:['objects'],message:'Each item needs a unique id.'});
  const subject = (value: string) => {
    const matches = objects.filter(item => item.name === value);
    return matches.length === 1 ? matches[0] : undefined;
  };
  objects.forEach((object, index) => {
    if (object.lookAt && (!subject(object.lookAt) || object.lookAt === object.name)) {
      ctx.addIssue({ code: 'custom', path: ['objects', index, 'lookAt'], message: 'Choose another uniquely named subject.' });
    }
    object.motion?.forEach((mark, m) => {
      if (mark.lookAt && (!subject(mark.lookAt) || mark.lookAt === object.name)) {
        ctx.addIssue({ code: 'custom', path: ['objects', index, 'motion', m, 'lookAt'], message: 'Choose another uniquely named subject.' });
      }
    });
  });
  if (!axis) return;
  const a = subject(axis.a)?.position, b = subject(axis.b)?.position;
  if (!a || !b || Math.hypot(a[0] - b[0], a[2] - b[2]) < 0.5) {
    ctx.addIssue({ code: 'custom', path: ['axis'], message: 'Choose two uniquely named subjects at least 0.5 m apart on the ground.' });
  }
}).transform(resolveLookAt);

export const sceneStageSchema = previsLayoutSchema.refine(
  layout => !layout.camera && !layout.objects.some(item => item.endPosition || item.motion),
  'Movement and cameras belong to a shot, not to every shot here.',
).refine(
  layout => !layout.objects.some(item => FIXED_KINDS.has(item.kind)),
  'Walls, buildings and roads belong to the 3D set of the place.',
);
export type PrevisObject = PrevisLayout['objects'][number];

/** Everything a camera can film: the shot's own people and things, then the parts of the set it aims at. */
export function filmable(layout: Pick<PrevisLayout, 'objects' | 'camera'>): PrevisObject[] {
  const targets = layout.camera?.targets;
  if (!targets?.length) return layout.objects;
  return [...layout.objects, ...targets.map((target): PrevisObject => ({ ...target, kind: 'prop', shape: 'box', color: '#8a8f98' }))];
}

export function previsSubjectKey(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

const vehicleName = /\b(car|coupe|sedan|truck|van|suv|hatchback|vehicle|wagon|pickup)\b/;
const birdName = /\b(birds?|sparrows?|hawks?|pigeons?|doves?|crows?|ravens?|gulls?|seagulls?|falcons?|eagles?|finch(es)?|robins?|starlings?|swallows?|swifts?|owls?|parrots?|chicks?|fledglings?|nestlings?|hatchlings?|kestrels?|magpies?|blackbirds?|wrens?|sparrowhawks?)\b/;
const birdPart = /\b(nest|feeder|perch|cage|house|bath|shadow|silhouette|feathers?|egg|eggs|crumbs?|seed|seeds)\b/;
const buildingName = /\b(building|tower|high[- ]?rise|skyscraper|apartment|tenement|office block|city block|block|facade|warehouse|church|hotel|storefront)\b/;

/** Typical [wingspan, body height, body length], used when a model gives a bird human or toy dimensions. */
const BIRD_SIZES: [RegExp, PrevisObject['size']][] = [
  [/\b(chicks?|fledglings?|nestlings?|hatchlings?)\b/, [0.08, 0.06, 0.08]],
  [/\b(hawks?|sparrowhawks?|falcons?|kestrels?|owls?|ravens?)\b/, [1.1, 0.25, 0.5]],
  [/\b(eagles?)\b/, [2, 0.4, 0.85]],
  [/\b(pigeons?|doves?|crows?|magpies?|parrots?)\b/, [0.65, 0.18, 0.32]],
  [/\b(gulls?|seagulls?)\b/, [1.2, 0.25, 0.5]],
];
const birdSize = (subject: string): PrevisObject['size'] =>
  BIRD_SIZES.find(([pattern]) => pattern.test(subject))?.[1] ?? [0.23, 0.08, 0.15];
const componentName = /\b(cabin|driver|passenger|body|wheel|tire|dash|dashboard|seat|mirror|door|window|glass|windshield|roof|hood|floor|lamp|headlight|taillight|tail light)\b/;

function vehicleKey(object: Pick<PrevisObject, 'name' | 'subjectId' | 'kind'>) {
  const key = previsSubjectKey(object.subjectId ?? object.name);
  return object.kind === 'vehicle' || (vehicleName.test(key) && !componentName.test(key)) ? key : undefined;
}

export function previsContinuityObjects(layouts: (PrevisLayout | undefined)[]) {
  const objects = new Map<string, PrevisObject>();
  for (const layout of layouts) {
    for (const object of layout?.objects ?? []) {
      const key = vehicleKey(object) ?? previsSubjectKey(object.name);
      if (!objects.has(key)) objects.set(key, object);
    }
  }
  return [...objects.values()];
}

export function normalizeGeneratedPrevis(raw: unknown, continuity: PrevisObject[] = []): PrevisLayout {
  if (!raw || typeof raw !== 'object' || !('objects' in raw) || !Array.isArray(raw.objects)) {
    return previsLayoutSchema.parse(raw);
  }
  const established = new Map(continuity.flatMap(object => {
    const key = vehicleKey(object);
    return key && object.kind === 'vehicle' ? [[key, object] as const] : [];
  }));
  const layout = layoutFields.parse({
    ...raw,
    objects: raw.objects.map(object => {
      if (!object || typeof object !== 'object' || !Array.isArray(object.size)) return object;
      const size = object.size.map((value: unknown) =>
        typeof value === 'number' && value >= 0 && value < 0.01 ? 0.01 : value);
      return { ...object, size };
    }),
  });
  layout.objects = layout.objects.map(object => {
    const subject = previsSubjectKey(`${object.name} ${object.subjectId ?? ''}`);
    if (object.kind !== 'vehicle' && (object.kind === 'bird' || (birdName.test(subject) && !birdPart.test(subject)))) {
      // Birds render with their own body and wings, sized [wingspan, body height, body length].
      const [span, height, length] = object.size;
      // Wings outspan the body and a bird is longer than it is tall; a person-shaped or building-sized box is not a bird.
      const plausible = Math.max(span, height, length) <= 3 && Math.min(span, length) >= 0.03
        && height <= span && height <= length * 1.2;
      return { ...object, kind: 'bird' as const, size: plausible ? object.size : birdSize(subject) };
    }
    if ((object.kind === 'wall' || object.kind === 'prop' || !object.kind) && object.shape === 'box' && buildingName.test(subject) && object.size[1] >= 6) {
      return { ...object, kind: 'building' as const };
    }
    // Roads, bridges and barriers render along their local length (+Z). Models often give the long side
    // as width instead; turn those a quarter so lane lines and rails run the way traffic drives.
    if ((object.kind === 'road' || object.kind === 'bridge' || object.kind === 'barrier') && object.size[0] > object.size[2]) {
      const [width, height, length] = object.size;
      return { ...object, size: [length, height, width], facingDeg: ((object.facingDeg ?? 0) + 90) % 360 };
    }
    const key = vehicleKey(object);
    if (!key) {
      const part = vehicleName.test(previsSubjectKey(object.name)) && componentName.test(previsSubjectKey(object.name));
      if (part && object.kind === 'actor' && !/\b(driver|passenger)\b/.test(previsSubjectKey(object.name))) {
        return { ...object, kind: 'prop' };
      }
      return object;
    }
    const previous = established.get(key) ?? established.get(previsSubjectKey(object.name));
    const [width, height, length] = object.size;
    const size: PrevisObject['size'] = previous?.size ?? (Math.max(width, length) < 2
      ? [1.8, 1.45, 4.4]
      : [Math.min(width, length), height, Math.max(width, length)]);
    const snapToGround = (position: PrevisObject['position']): PrevisObject['position'] => [
      position[0], position[1] + (size[1] - height) / 2, position[2],
    ];
    return {
      ...object, subjectId: previous?.subjectId ?? object.subjectId ?? key, kind: 'vehicle', size,
      color: previous?.color ?? object.color,
      position: snapToGround(object.position),
      endPosition: object.endPosition && snapToGround(object.endPosition),
      motion: object.motion?.map(mark => ({ ...mark, position: snapToGround(mark.position) })),
    };
  });
  layout.objects = settleResting(layout.objects);
  return previsLayoutSchema.parse(layout);
}

// A bird stands on its legs (feet 0.72 body heights below its centre); a prop rests on its base.
const BIRD_STANCE = 0.72;
const SURFACE_KINDS = new Set(['road', 'bridge', 'building', 'wall', 'table', 'chair', 'barrier', 'prop']);

/**
 * Lifts a bird or small prop that sinks into the surface under it (a sparrow on the road, a crust in a tabletop)
 * so it stands on top. Only penetration is corrected: a bird above a surface may be flying.
 */
function settleResting(objects: PrevisObject[]): PrevisObject[] {
  const surfaces = objects.filter(object => SURFACE_KINDS.has(object.kind ?? 'prop') && !object.motion && !object.endPosition
    && Math.max(object.size[0], object.size[2]) >= 0.3);
  // Small containers (a nest, a planter): a bird on the rim stands on top; one well inside (a chick) stays nestled.
  const containers = objects.filter(object => (object.kind ?? 'prop') === 'prop' && !object.motion && !object.endPosition
    && Math.max(object.size[0], object.size[2]) >= 0.12 && Math.max(object.size[0], object.size[2]) < 0.3);
  const topUnder = (self: PrevisObject, [x, y, z]: PrevisObject['position'], stance: number) => {
    let best: number | undefined;
    const rimReach = self.kind === 'bird' ? self.size[2] * 0.4 : 0;
    for (const surface of [...surfaces, ...(self.kind === 'bird' ? containers : [])]) {
      if (surface === self) continue;
      const yaw = ((surface.facingDeg ?? 0) * Math.PI) / 180;
      const dx = x - surface.position[0];
      const dz = z - surface.position[2];
      const localX = Math.cos(yaw) * dx - Math.sin(yaw) * dz;
      const localZ = Math.sin(yaw) * dx + Math.cos(yaw) * dz;
      const container = containers.includes(surface);
      const [halfX, halfZ] = [surface.size[0] / 2, surface.size[2] / 2];
      if (container) {
        const onRim = Math.abs(localX) <= halfX + rimReach && Math.abs(localZ) <= halfZ + rimReach;
        const inside = Math.abs(localX) <= halfX && Math.abs(localZ) <= halfZ;
        if (!onRim || inside) continue;
      } else if (Math.abs(localX) > halfX || Math.abs(localZ) > halfZ) continue;
      const top = surface.position[1] + surface.size[1] / 2;
      if (top > y - stance + 0.005 && top <= y + 0.1 && (best === undefined || top > best)) best = top;
    }
    return best;
  };
  return objects.map(object => {
    const small = object.kind !== 'bird' && object.kind !== 'vehicle' && object.kind !== 'actor'
      && (object.kind ?? 'prop') === 'prop' && Math.max(...object.size) <= 0.6;
    if (object.kind !== 'bird' && !small) return object;
    const stance = object.kind === 'bird' ? object.size[1] * BIRD_STANCE : object.size[1] / 2;
    const settle = (position: PrevisObject['position']): PrevisObject['position'] => {
      const top = topUnder(object, position, stance);
      return top === undefined ? position : [position[0], top + stance, position[2]];
    };
    return {
      ...object,
      position: settle(object.position),
      ...(object.endPosition ? { endPosition: settle(object.endPosition) } : {}),
      ...(object.motion ? { motion: object.motion.map(mark => ({ ...mark, position: settle(mark.position) })) } : {}),
    };
  });
}

const mountPatterns: [RegExp, typeof PREVIS_CAMERA_MOUNTS[number]][] = [
  [/\b(under[- ]?(car|carriage|body|chassis)|undercarriage|belly cam)\b/, 'under'],
  [/\b(front )?bumper (cam|mount)\b|\bgrille (cam|mount)\b/, 'front_bumper'],
  [/\brear bumper\b|\btrunk (cam|mount)\b/, 'rear_bumper'],
  [/\bhood (cam|mount)\b|\bbonnet (cam|mount)\b/, 'hood'],
  [/\broof (cam|mount)\b/, 'roof'],
  [/\bwheel (cam|mount)\b|\bhub (cam|mount)\b|\btire[- ]level\b/, 'wheel'],
  [/\b(door|side|mirror) (cam|mount)\b|\bcar[- ]?mount\b/, 'side'],
  [/\b(interior|in[- ]car|cockpit|dashboard|dash cam|driver pov)\b/, 'interior'],
  [/\b(pov|point[- ]of[- ]view|first[- ]person|head[- ]?(mounted|mount|cam)|helmet[- ]?cam|body[- ]?cam|gopro|(sparrow|bird|hawk|pigeon|creature|animal|dog|cat|rider)[- ]?cam)\b/, 'pov'],
];

// Camera language only: "a dark overhead shadow" or "looking down into the canyon" is not an overhead shot.
const overheadNote = /\b(overhead(?! (shadows?|lights?|lamps?|wires?|cables?|power|lines?|signs?|bins?|branch(es)?|canop(y|ies)|awnings?|beams?|fans?|rails?|threat|danger|hawk|predator))|top[- ]down|bird.s[- ]eye|looking straight down)\b/;

function inferredMount(note: string) {
  return mountPatterns.find(([pattern]) => pattern.test(note))?.[1];
}

export function completePrevisCamera(layout: PrevisLayout, notes: string, move: unknown, action = ''): PrevisLayout {
  const all = filmable(layout);
  if (!all.length) return layout;
  const note = notes.toLowerCase();
  const proposedMount = layout.camera?.mount ?? inferredMount(note);
  // A head-mounted POV names its own viewpoint; "bird's-eye" in the same note describes what the bird sees.
  const overhead = proposedMount !== 'pov' && overheadNote.test(note);
  const tailLight = layout.camera?.anchor === 'tail_light' || /\btail[- ]?lights?\b/.test(note);
  const low = /\b(wheel[- ]height|low angle|ground[- ]level|low beside)\b/.test(note);
  const moverNames = new Set(layout.objects.filter(object => object.motion || object.endPosition).map(object => object.name));
  // Car rigs need a moving vehicle; a POV needs any moving subject.
  // A car rig rides the first framed subject, so that subject must be a moving vehicle: an "interior" mount on a
  // person in a room otherwise exempted the shot from the spec's camera side.
  const firstFramed = layout.objects.find(object => [object.name, object.subjectId].some(name =>
    name && layout.camera?.subjects?.[0] && previsSubjectKey(name) === previsSubjectKey(layout.camera.subjects[0])));
  const movingVehicle = (object: PrevisObject | undefined) => object?.kind === 'vehicle' && moverNames.has(object.name);
  const mount = proposedMount === 'pov'
    ? (layout.objects.some(object => moverNames.has(object.name)) ? proposedMount : undefined)
    : proposedMount && (layout.camera?.subjects?.length
      ? movingVehicle(firstFramed)
      : layout.objects.some(movingVehicle)) ? proposedMount : undefined;
  const dutch = /\b(dutch|canted|tilted horizon)\b/.test(note);
  const roll = layout.camera?.roll ?? (dutch ? 18 : undefined);
  const shake = layout.camera?.shake
    ?? (/\b(shaky|shake|rattling|vibrat\w*|impact)\b/.test(note) ? 0.5
      : /\b(handheld|hand[ _-]?held)\b/.test(note) || (typeof move === 'string' && /\b(handheld|shaky|hand[ _-]?held)\b/i.test(move)) ? 0.3
      : undefined);
  const moving = layout.objects.filter(object => object.motion || object.endPosition);
  const vehicles = layout.objects.filter(object => object.kind === 'vehicle');
  const match = (subject: string, object: PrevisObject) => [object.name, object.subjectId].some(name =>
    name && previsSubjectKey(name) === previsSubjectKey(subject));
  const named = (layout.camera?.subjects ?? []).filter(subject => all.some(object => match(subject, object)));
  const actionKey = previsSubjectKey(action);
  // The creature or person the action is about outranks background traffic.
  const actionWords = new Set(actionKey.split(' '));
  const featured = moving.filter(object => (object.kind === 'bird' || (object.kind === 'actor' && !/\b(driver|passenger)\b/.test(previsSubjectKey(object.name))))
    && actionWords.has(previsSubjectKey(object.name).split(' ').at(-1) ?? ''));
  const candidates = featured.length ? featured : vehicles.length ? vehicles : moving;
  const mentionedVehicle = vehicles.filter(object => {
    const words = previsSubjectKey(object.name).split(' ');
    const className = words.find(word => vehicleName.test(word));
    if (!className) return false;
    const sameClass = vehicles.filter(vehicle => previsSubjectKey(vehicle.name).split(' ').includes(className));
    return actionKey.includes(words.join(' ')) || (sameClass.length === 1 && actionKey.split(' ').includes(className));
  });
  const tailVehicle = tailLight && (mentionedVehicle.length === 1 ? mentionedVehicle[0]
    : vehicles.find(object => named.some(subject => match(subject, object))) || vehicles[0]);
  const fallback = candidates[0] || layout.objects.find(object => object.kind === 'actor') || all[0];
  const revealMatch = /\b(?:reappears?|emerges?|comes into view)\b/;
  const visibleAfter = moving.find(object => {
    const subject = previsSubjectKey(object.name);
    const start = actionKey.indexOf(subject);
    return start >= 0 && revealMatch.test(actionKey.slice(start + subject.length, start + subject.length + 24));
  });
  const proposedReveal = layout.camera?.reveal;
  const reveal = overhead || tailLight || mount ? undefined
    : proposedReveal && all.some(object => match(proposedReveal.subject, object))
      ? proposedReveal : visibleAfter ? { subject: visibleAfter.name, at: 0.55 } : undefined;
  // The POV wearer is the first subject: the named mover, else the mover the action names, else any mover.
  // Of several named movers, the one that travels wears the camera: a parent hopping to the nest, not a chick bobbing in it.
  const travel = (object: PrevisObject) => [object.position, ...(object.motion ?? []).map(mark => mark.position), ...(object.endPosition ? [object.endPosition] : [])]
    .reduce((sum, point, index, points) => index ? sum + Math.hypot(...point.map((value, axis) => value - points[index - 1][axis])) : 0, 0);
  // A note that names the wearer ("head-mounted sparrow POV cam") outranks travel: the hawk covers more ground in a
  // talon dodge, but the film is shot from the sparrow.
  const noteWords = new Set(note.split(/[^a-z]+/));
  const namedInNote = (object: PrevisObject) => object.name.toLowerCase().split(/[^a-z]+/).some(word => word.length >= 4 && noteWords.has(word));
  const povWearer = mount === 'pov' ? (
    moving.filter(object => named.some(subject => match(subject, object)))
      .sort((a, b) => Number(namedInNote(b)) - Number(namedInNote(a)) || travel(b) - travel(a))[0]
    ?? moving.find(object => actionKey.includes(previsSubjectKey(object.name)))
    ?? moving.find(object => object.kind === 'bird' || object.kind === 'actor') ?? moving[0]
  ) : undefined;
  const subjects = povWearer
    ? [povWearer.name, ...named.filter(subject => !match(subject, povWearer))].slice(0, 4)
    : overhead && (named.length || candidates.length > 1)
      ? (named.length ? [...featured.map(object => object.name).filter(name => !named.some(subject => previsSubjectKey(subject) === previsSubjectKey(name))), ...named]
        : candidates.map(object => object.name)).slice(0, 4)
      : tailVehicle ? [tailVehicle.name]
        : named.length ? (featured.length && !featured.some(object => named.some(subject => match(subject, object)))
          ? [featured[0].name, ...named].slice(0, 4) : named)
          : [fallback.name];
  if (reveal && !subjects.some(subject => previsSubjectKey(subject) === previsSubjectKey(reveal.subject))) {
    subjects.splice(3);
    subjects.push(reveal.subject);
  }
  return {
    ...layout,
    camera: {
      ...(layout.camera?.targets?.length ? { targets: layout.camera.targets } : {}),
      subjects,
      angle: overhead ? 'overhead' : low ? 'low'
        : mount === 'pov' && layout.camera?.angle === 'overhead' ? 'high' : layout.camera?.angle ?? 'eye',
      side: tailVehicle ? 'rear' : layout.camera?.side ?? 'front_three_quarter',
      anchor: tailVehicle ? 'tail_light' : layout.camera?.anchor ?? 'center',
      // A top-down drone can ride a mover (a dive, a chase down the street); a static or panning overhead holds the group.
      follow: reveal ? false
        : overhead ? (move === 'tracking' || move === 'chase' || move === 'drone_dive') 
            && moving.some(object => match(subjects[0], object))
          : Boolean(tailVehicle || mount) ||
            (layout.camera?.follow ?? (move === 'tracking' || move === 'chase' || move === 'drone_dive')),
      ...(reveal ? { reveal } : {}),
      ...(mount && !overhead && !tailVehicle ? { mount } : {}),
      ...(roll ? { roll } : {}),
      ...(shake !== undefined ? { shake } : {}),
      ...(layout.camera?.fill !== undefined ? { fill: layout.camera.fill } : {}),
      ...(layout.camera?.lensMm !== undefined ? { lensMm: layout.camera.lensMm } : {}),
      ...(layout.camera?.aperture !== undefined ? { aperture: layout.camera.aperture } : {}),
    },
  };
}

// ---- Panel spec constraints -----------------------------------------------------------------------------------
//
// The panel spec is the source of truth for shot size, lens, aperture and look. After the LLM proposes a layout,
// `constrainPrevisToSpec` deterministically pulls the camera onto the spec, and `validatePrevisAgainstSpec` reports
// every place a layout (possibly hand-edited since) still disagrees, so approval can be blocked with reasons
// instead of the previs silently overriding the spec.

export interface PrevisSpecIssue {
  severity: 'block' | 'warn';
  code: 'look_direction' | 'subject_count' | 'look_side' | 'screen_direction' | 'lens' | 'aperture' | 'fill' | 'camera_missing' | 'subject_missing';
  field: 'shotSize' | 'look' | 'travel' | 'lens' | 'aperture';
  message: string;
}


/**
 * The key subject of an Insert or ECU: the first layout object the panel text names (earliest mention wins). An Insert
 * is about a detail, so props outrank the people holding them ("Mara slides the brass key" inserts on the key);
 * an ECU takes whichever named object comes first. Falls back to the camera's own first subject, then the first object.
 */
export function pickKeySubject(layout: PrevisLayout, text: string, size?: ShotSpec['shotSize']): PrevisObject | undefined {
  const haystack = ` ${previsSubjectKey(text)} `;
  const all = filmable(layout);
  const mentions = all.flatMap(object => {
    const keys = [object.name, object.subjectId].filter((value): value is string => Boolean(value)).map(previsSubjectKey);
    const hits = keys.flatMap(key => {
      const full = haystack.indexOf(` ${key} `);
      if (full >= 0) return [full];
      // "the brass key" for an object named "Brass key": fall back to its last significant word.
      const last = key.split(' ').filter(word => word.length >= 3).at(-1);
      const partial = last ? haystack.indexOf(` ${last} `) : -1;
      return partial >= 0 ? [partial + 100_000] : [];
    });
    return hits.length ? [{ object, index: Math.min(...hits) }] : [];
  });
  const people = (object: PrevisObject) => object.kind === 'actor' || object.kind === 'bird';
  const props = size === 'Insert' ? mentions.filter(mention => !people(mention.object)) : [];
  const ranked = (props.length ? props : mentions).sort((a, b) => a.index - b.index);
  if (ranked.length) return ranked[0]!.object;
  const named = layout.camera?.subjects.map(name => all.find(object =>
    previsSubjectKey(object.name) === previsSubjectKey(name) || (object.subjectId && previsSubjectKey(object.subjectId) === previsSubjectKey(name)))).find(Boolean);
  return named ?? all[0];
}

function cameraSubjectObjects(layout: PrevisLayout) {
  const all = filmable(layout);
  return (layout.camera?.subjects ?? []).flatMap(name => {
    const object = all.find(candidate => previsSubjectKey(candidate.name) === previsSubjectKey(name)
      || (candidate.subjectId && previsSubjectKey(candidate.subjectId) === previsSubjectKey(name)));
    return object ? [object] : [];
  });
}

/** Beyond this many metres from the lead subject, a still object is scenery rather than a framed subject. */
const FAR_SCENERY_M = 12;

export function constrainPrevisToSpec(layout: PrevisLayout, spec: ShotSpec): PrevisLayout {
  const camera = layout.camera;
  if (!camera || !filmable(layout).length) return layout;
  const next = { ...camera };
  delete next.shoulder;
  const special = spec.viewpoint === 'pov' || spec.viewpoint === 'ots';
  if (special) {
    const owner = layout.objects.find(object => [object.name, object.subjectId].some(value =>
      value && spec.viewpointSubject && previsSubjectKey(value) === previsSubjectKey(spec.viewpointSubject)));
    const others = cameraSubjectObjects(layout).filter(object => object !== owner);
    const lead = others[0] ?? layout.objects.find(object => object !== owner && object.kind === 'actor');
    next.angle = 'eye';
    delete next.reveal;
    delete next.mount;
    if (spec.viewpoint === 'pov') {
      next.mount = 'pov';
      if (owner) next.subjects = [owner.name, ...others.slice(0, 3).map(object => object.name)];
    } else if (owner && lead) {
      next.shoulder = true;
      next.subjects = [lead.name, owner.name];
    }
  }
  const rigged = special || Boolean(camera.mount) || camera.angle === 'overhead';

  if (!special && singleSubjectSize(spec.shotSize)) {
    const key = pickKeySubject(layout, `${spec.action} ${spec.notes}`, spec.shotSize);
    if (key) {
      next.subjects = [key.name];
      // A reveal of some other object cannot coexist with a one-subject frame.
      if (next.reveal && previsSubjectKey(next.reveal.subject) !== previsSubjectKey(key.name)) delete next.reveal;
    }
  }

  // A still landmark far beyond the action (a ship past the lantern-room glass, a skyline behind a rooftop) is
  // scenery: framing it with the people pulled a room-sized WS back 40 m. Only an extreme wide frames the far horizon.
  if (!rigged && spec.shotSize !== 'EWS' && (next.subjects?.length ?? 0) > 1) {
    const [lead, ...rest] = cameraSubjectObjects({ ...layout, camera: next });
    const still = (object: PrevisObject) => !object.motion?.length && !object.endPosition;
    const reach = (object: PrevisObject) => {
      // Distance from the lead's centre to the nearest point of the object's footprint (rotation ignored: an upper bound).
      const gap = (axis: 0 | 2) => Math.max(0, Math.abs(object.position[axis] - lead.position[axis]) - Math.max(object.size[0], object.size[2]) / 2);
      return Math.hypot(gap(0), gap(2));
    };
    const far = lead ? rest.filter(object => still(object) && reach(object) > FAR_SCENERY_M) : [];
    if (far.length) {
      next.subjects = next.subjects!.filter(name => !far.some(object => previsSubjectKey(object.name) === previsSubjectKey(name)
        || (object.subjectId && previsSubjectKey(object.subjectId) === previsSubjectKey(name))));
      if (next.reveal && far.some(object => previsSubjectKey(object.name) === previsSubjectKey(next.reveal!.subject))) delete next.reveal;
    }
  }

  // Gaze and travel are judged on the lead; a pedestal or a table has neither. Lead with the
  // first framed person, animal, bird or vehicle instead.
  if (!rigged && (spec.look || spec.travel) && (next.subjects?.length ?? 0) > 1) {
    const framedObjects = cameraSubjectObjects({ ...layout, camera: next });
    const looks = (object: PrevisObject) => object.kind === 'actor' || object.kind === 'bird' || object.kind === 'vehicle';
    const looker = framedObjects.find(looks);
    if (framedObjects[0] && !looks(framedObjects[0]) && looker) {
      const index = framedObjects.indexOf(looker);
      next.subjects = [next.subjects![index], ...next.subjects!.filter((_, at) => at !== index)];
    }
  }

  const framed = cameraSubjectObjects({ ...layout, camera: next })[0];
  if (spec.shotSize && !next.mount) {
    const fill = expectedFill(spec.shotSize, framed?.kind);
    if (fill !== undefined) next.fill = fill;
    if (framed && (framed.kind === 'actor' || framed.kind === 'bird') && (spec.shotSize === 'MCU' || spec.shotSize === 'CU' || spec.shotSize === 'ECU')
      && (!next.anchor || next.anchor === 'center')) next.anchor = 'head';
  }
  if (spec.lensMm !== undefined) next.lensMm = spec.lensMm;
  next.aperture = specAperture(spec);
  delete next.look;
  delete next.travel;
  const moving = framed && leadMoves(framed);
  if (!rigged && moving && spec.travel) next.travel = spec.travel;
  if (!rigged && !moving && spec.look) next.look = spec.look;
  if (next.look) next.side = sideForLook(spec.look, next.side);
  return { ...layout, camera: next };
}

const parseStop = (aperture: string | undefined) => Number(aperture?.match(/^f\/(\d+(?:\.\d+)?)$/)?.[1]);

/**
 * Reasons a layout (and the Previs card's camera) cannot honour the spec. `camera` carries the card's own lens and
 * aperture overrides, which are checked against the spec as well.
 */
export function validatePrevisAgainstSpec(
  layout: PrevisLayout | undefined,
  spec: ShotSpec,
  camera: { lensFocalLength?: string; aperture?: string } = {},
  /**
   * The planned camera, which `camera.side` alone does not pin down (wild-wall cutaways can move it). `screenTravel` is
   * `plannedScreenTravel`, how the lead's travel reads (above 0 left-to-right). Only judged where the planner holds direction.
   */
  planned?: { moving?: boolean; screenTravel?: number; travelDepth?: number; screenLook?: number; lookDepth?: number; holdsDirection: boolean },
): PrevisSpecIssue[] {
  const issues: PrevisSpecIssue[] = [];
  const fail = (code: PrevisSpecIssue['code'], field: PrevisSpecIssue['field'], message: string) =>
    issues.push({ severity: 'block', code, field, message: `spec cannot be satisfied: ${message}` });

  const cardLens = parseLensMm(camera.lensFocalLength);
  if (spec.lensMm !== undefined) {
    if (cardLens !== undefined && Math.abs(cardLens - spec.lensMm) > 0.5) {
      fail('lens', 'lens', `the panel asks for a ${spec.lensMm}mm lens but the Previs camera is set to ${cardLens}mm.`);
    }
    const layoutLens = layout?.camera?.lensMm;
    if (layoutLens !== undefined && Math.abs(layoutLens - spec.lensMm) > 0.5) {
      fail('lens', 'lens', `the panel asks for a ${spec.lensMm}mm lens but the layout camera uses ${layoutLens}mm.`);
    }
  }
  const wantedStop = specAperture(spec);
  for (const stop of [camera.aperture, layout?.camera?.aperture]) {
    if (!stop || !spec.aperture) continue;
    if (Math.abs(parseStop(stop.replace(/^f\s*\/?/i, 'f/')) - parseStop(wantedStop)) > 0.05) {
      fail('aperture', 'aperture', `the panel asks for ${wantedStop} but the camera is set to ${stop}.`);
    }
  }

  const plan = layout?.camera;
  const special = spec.viewpoint === 'pov' || spec.viewpoint === 'ots';
  if (special) {
    const pov = spec.viewpoint === 'pov';
    const owner = layout && cameraSubjectObjects(layout)[pov ? 0 : 1];
    if (!spec.viewpointSubject || !(pov ? plan?.mount === 'pov' : plan?.shoulder) ||
        ![owner?.name, owner?.subjectId].some(value => value && previsSubjectKey(value) === previsSubjectKey(spec.viewpointSubject!))) {
      fail('subject_missing', 'shotSize', `name and stage the ${pov ? 'POV wearer' : 'foreground shoulder'} (${spec.viewpointSubject || 'viewpoint subject missing'}).`);
    }
  }
  if (!layout || !plan) return issues;
  const subjects = cameraSubjectObjects(layout);
  if (plan.subjects.length && subjects.length < plan.subjects.length) {
    fail('subject_missing', 'shotSize', `the camera frames ${plan.subjects.filter(name => !subjects.some(object => object.name === name)).join(', ')}, which is not in the layout.`);
  }
  if (!special && singleSubjectSize(spec.shotSize) && plan.subjects.length !== 1) {
    fail('subject_count', 'shotSize', `a ${spec.shotSize} frames exactly one subject but the camera frames ${plan.subjects.length}.`);
  }
  const rigged = special || Boolean(plan.mount) || plan.angle === 'overhead';
  const moving = planned?.moving ?? (planned?.screenTravel !== undefined || Boolean(subjects[0] && leadMoves(subjects[0])));
  if (!moving && spec.look && (spec.look === 'L->R' || spec.look === 'R->L' || spec.look === 'to_camera') && !rigged
    && !LOOK_SIDES[spec.look].includes(plan.side)) {
    fail('look_side', 'look', `look ${spec.look} (${lookMeaning(spec.look)}) needs the camera on ${LOOK_SIDES[spec.look].join(' or ')}, not ${plan.side}.`);
  }
  if (spec.travel && !rigged && planned?.holdsDirection && planned.screenTravel !== undefined) {
    const lateral = planned.screenTravel;
    const wrong = spec.travel === 'L->R' ? lateral <= 0.02 : spec.travel === 'R->L' ? lateral >= -0.02
      // Toward/away: within 60° of the lens axis; a diagonal approach still reads as coming at the camera.
      : (planned.travelDepth ?? 0) * (spec.travel === 'toward_camera' ? 1 : -1) < 0.5;
    if (wrong) fail('screen_direction', 'travel', `the lead's movement through the planned camera contradicts travel ${spec.travel}.`);
  }
  if (moving && spec.look && planned?.screenLook !== undefined) {
    const wrong = spec.look === 'L->R' ? planned.screenLook <= 0.02 : spec.look === 'R->L' ? planned.screenLook >= -0.02
      : spec.look === 'to_camera' && (planned.lookDepth ?? 0) < 0.5;
    if (wrong) issues.push({ severity: 'warn', code: 'look_direction', field: 'look',
      message: `At mid-shot the moving lead faces a different direction than requested (${lookMeaning(spec.look)}).` });
  }
  if (plan.fill !== undefined && spec.shotSize && !plan.mount) {
    const expected = expectedFill(spec.shotSize, subjects[0]?.kind);
    if (expected !== undefined && (plan.fill < expected * 0.6 || plan.fill > expected * 1.6)) {
      fail('fill', 'shotSize', `a ${spec.shotSize} fills about ${expected} of the frame height but the camera framing fills ${plan.fill}.`);
    }
  }
  return issues;
}

const WALKING_ANIMAL = /\b(?:cat|kitten|tabby|tomcat|dog|puppy|hound|terrier|horse|pony|foal|fox|rabbit|hare|mouse|rat|squirrel|deer|cow|pig|goat|sheep|bear|wolf|lion|tiger|monkey|lizard|frog|toad|turtle|tortoise)s?\b/i;
const FLYING_ANIMAL = /\b(?:bird|gull|seagull|sparrow|hawk|falcon|eagle|pigeon|dove|crow|raven|owl|parrot|duck|goose|swan|robin|finch|bat|butterfly|bee)s?\b/i;

/**
 * Corrects a creature's kind from what the film says it is. Continuity carries each subject's kind from panel to
 * panel, so one model slip (a tabby cat drawn as a `bird`, with flight rigs and a perch stance, or as a `prop` that
 * never faces where it walks) stuck for the whole scene. `descriptions` are lines that name a subject and say what it
 * is: "Barnaby: Unbothered tabby…" from the cast and assets, and action beats ("Barnaby, an unbothered tabby cat…").
 */
export function correctCreatureKinds(layout: PrevisLayout, descriptions: ReadonlyArray<string | undefined>): PrevisLayout {
  const text = descriptions.filter(Boolean).join('\n');
  const about = (name: string) => {
    const key = name.replace(/[_-]+/g, ' ').trim();
    if (key.length < 3) return '';
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // What follows the name in the same clause: "Barnaby: Unbothered tabby", "Barnaby, an unbothered tabby cat".
    return [...text.matchAll(new RegExp(`\\b${escaped}\\b[^.\\n;]{0,60}`, 'gi'))].map(match => match[0].slice(key.length)).join(' ');
  };
  let changed = false;
  const objects = layout.objects.map(object => {
    if (object.kind !== 'bird' && object.kind !== 'prop' && object.kind !== undefined) return object;
    const said = about(object.name);
    const animal = said.match(WALKING_ANIMAL);
    // "the dog's leash" names an owner, not what the object is.
    const possessive = animal && /^['’]s\b/.test(said.slice((animal.index ?? 0) + animal[0].length));
    const walking = animal && !possessive && !FLYING_ANIMAL.test(said);
    // A prop must also move on its own to be a creature; a bird slip needs no such proof.
    if (!walking || (object.kind !== 'bird' && !object.motion && !object.endPosition)) return object;
    changed = true;
    return { ...object, kind: 'actor' as const };
  });
  return changed ? { ...layout, objects } : layout;
}
