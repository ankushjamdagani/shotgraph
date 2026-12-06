import { z } from 'zod';

const coordinate = z.number().finite().min(-100).max(100);
const vector = z.tuple([coordinate, coordinate, coordinate]);
const dimension = z.number().finite().min(0.01).max(100);
const time = z.number().finite().min(0).max(1);
const name = z.string().trim().min(1).max(80);
const motionSchema = z.array(z.object({
  at: time,
  position: vector,
  facingDeg: z.number().finite().min(-360).max(360).optional(),
  easing: z.enum(['linear', 'ease_in', 'ease_out', 'ease_in_out', 'hold']).optional(),
}).strict()).min(2).max(12).refine(
  marks => marks[0].at === 0 && marks.every((mark, index) => index === 0 || mark.at > marks[index - 1].at),
  'Motion must begin at 0 and use strictly increasing timestamps.',
);
const cameraSchema = z.object({
  subjects: z.array(name).min(1).max(4),
  angle: z.enum(['overhead', 'high', 'eye', 'low']),
  side: z.enum(['front', 'rear', 'left', 'right', 'front_three_quarter', 'rear_three_quarter']),
  anchor: z.enum(['center', 'head', 'front', 'rear', 'tail_light']).optional(),
  follow: z.boolean().optional(),
  reveal: z.object({ subject: name, at: time }).strict().optional(),
}).strict();

export const previsLayoutSchema = z.object({
  camera: cameraSchema.optional(),
  objects: z.array(z.object({
    name,
    subjectId: name.optional(),
    shape: z.enum(['box', 'sphere', 'cylinder']),
    kind: z.enum(['actor', 'vehicle', 'table', 'chair', 'door', 'wall', 'prop']).optional(),
    facingDeg: z.number().finite().min(-360).max(360).optional(),
    material: z.enum(['matte', 'wood', 'metal', 'fabric', 'glass']).optional(),
    color: z.string().regex(/^#[a-f0-9]{6}$/i),
    position: vector,
    endPosition: vector.optional(),
    motion: motionSchema.optional(),
    size: z.tuple([dimension, dimension, dimension]),
  }).strict()).max(40),
}).strict();

export type PrevisLayout = z.infer<typeof previsLayoutSchema>;
export type PrevisObject = PrevisLayout['objects'][number];

export function previsSubjectKey(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

const vehicleName = /\b(car|coupe|sedan|truck|van|suv|hatchback|vehicle|wagon|pickup)\b/;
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
  const layout = previsLayoutSchema.parse({
    ...raw,
    objects: raw.objects.map(object => {
      if (!object || typeof object !== 'object' || !Array.isArray(object.size)) return object;
      const size = object.size.map((value: unknown) =>
        typeof value === 'number' && value >= 0 && value < 0.01 ? 0.01 : value);
      return { ...object, size };
    }),
  });
  layout.objects = layout.objects.map(object => {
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
  return previsLayoutSchema.parse(layout);
}

export function completePrevisCamera(layout: PrevisLayout, notes: string, move: unknown, action = ''): PrevisLayout {
  if (!layout.objects.length) return layout;
  const note = notes.toLowerCase();
  const overhead = /\b(overhead|top[- ]down|bird.s.eye)\b/.test(note);
  const tailLight = layout.camera?.anchor === 'tail_light' || /\btail[- ]?lights?\b/.test(note);
  const low = /\b(wheel[- ]height|low angle|ground[- ]level|low beside)\b/.test(note);
  const moving = layout.objects.filter(object => object.motion || object.endPosition);
  const vehicles = layout.objects.filter(object => object.kind === 'vehicle');
  const match = (subject: string, object: PrevisObject) => [object.name, object.subjectId].some(name =>
    name && previsSubjectKey(name) === previsSubjectKey(subject));
  const named = (layout.camera?.subjects ?? []).filter(subject => layout.objects.some(object => match(subject, object)));
  const candidates = vehicles.length ? vehicles : moving;
  const actionKey = previsSubjectKey(action);
  const mentionedVehicle = vehicles.filter(object => {
    const words = previsSubjectKey(object.name).split(' ');
    const className = words.find(word => vehicleName.test(word));
    if (!className) return false;
    const sameClass = vehicles.filter(vehicle => previsSubjectKey(vehicle.name).split(' ').includes(className));
    return actionKey.includes(words.join(' ')) || (sameClass.length === 1 && actionKey.split(' ').includes(className));
  });
  const tailVehicle = tailLight && (mentionedVehicle.length === 1 ? mentionedVehicle[0]
    : vehicles.find(object => named.some(subject => match(subject, object))) || vehicles[0]);
  const fallback = candidates[0] || layout.objects.find(object => object.kind === 'actor') || layout.objects[0];
  const revealMatch = /\b(?:reappears?|emerges?|comes into view)\b/;
  const visibleAfter = moving.find(object => {
    const subject = previsSubjectKey(object.name);
    const start = actionKey.indexOf(subject);
    return start >= 0 && revealMatch.test(actionKey.slice(start + subject.length, start + subject.length + 24));
  });
  const proposedReveal = layout.camera?.reveal;
  const reveal = overhead || tailLight ? undefined
    : proposedReveal && layout.objects.some(object => match(proposedReveal.subject, object))
      ? proposedReveal : visibleAfter ? { subject: visibleAfter.name, at: 0.55 } : undefined;
  const subjects = overhead && candidates.length > 1
    ? candidates.slice(0, 4).map(object => object.name)
    : tailVehicle ? [tailVehicle.name] : named.length ? named : [fallback.name];
  if (reveal && !subjects.some(subject => previsSubjectKey(subject) === previsSubjectKey(reveal.subject))) {
    subjects.splice(3);
    subjects.push(reveal.subject);
  }
  return {
    ...layout,
    camera: {
      subjects,
      angle: overhead ? 'overhead' : low ? 'low' : layout.camera?.angle ?? 'eye',
      side: tailVehicle ? 'rear' : layout.camera?.side ?? 'front_three_quarter',
      anchor: tailVehicle ? 'tail_light' : layout.camera?.anchor ?? 'center',
      follow: overhead || reveal ? false : Boolean(tailVehicle) || (layout.camera?.follow ?? (move === 'tracking' || move === 'pan')),
      ...(reveal ? { reveal } : {}),
    },
  };
}
