import type { PlacePlan } from '../../domain/placePlan.js';
import { lookMeaning, specAperture, travelMeaning, type ShotSpec } from '../../domain/shotSpec.js';

/** What every planned layout has to follow, in a set or on a stage of its own. */
export const LAYOUT_RULES = {
  birds: "Use bird for every bird (including chicks in a nest). Its size is [wingspan, body height, body length]: a house sparrow is about [0.23, 0.08, 0.15], a pigeon [0.65, 0.18, 0.32], a hawk [1.1, 0.25, 0.5], a chick [0.08, 0.06, 0.08]. The renderer supplies body, head, beak, tail and wings, flaps or glides them, and turns, pitches and banks the bird along its path, so its position is its body centre. Birds fly at real speed (a sparrow 8 to 12 m/s, a stooping hawk 25 to 40 m/s) along curved 3D paths: give flights 4 to 12 marks that change height and weave around obstacles, never through them. A perched bird sits on its perch (body centre about half its height above the surface). Stage a strike, snatch or near miss at true distance: at the moment of the strike the attacker passes within one or two of its own body lengths of its target (a hawk's talons within about 1 m of the sparrow), not metres away.",
  motion: 'Give each moving object motion with 2 to 12 ordered marks {at, position, facingDeg?, easing?, stance?}. at is a fraction from 0 through 1. Start at 0; time each reveal, turn, stop or hold deliberately. Easing into each mark is linear, ease_in, ease_out, ease_in_out or hold. For people, name the stance on the first mark and on every mark where it changes; it is kept until a mark names another. Somebody who walks in and sits down starts with stand and has sit on the mark where they sit; somebody seated who only turns stays on sit. Avoid starting and stopping every subject together. Static objects omit motion and endPosition.',
  camera: 'Camera: subjects (1 to 4 exact object names), angle (overhead, high, eye or low), side (front, rear, left, right, front_three_quarter, rear_three_quarter, front_three_quarter_left or rear_three_quarter_left), optional anchor (center, head, front, rear or tail_light), follow (boolean). Use shot notes to choose the side, height and precise subject or part. For reveals keep the object that hides the subject, choose a stationary camera and include reveal {subject, at} with the exact revealed object name and the normalized time it should come into view.',
  action_camera: "Optional action camera: mount (front_bumper, hood, roof, rear_bumper, side, wheel, under or interior) rigs the camera to the first subject, which must be a moving vehicle; a second subject becomes what the rig aims at (for example the car being chased). mount pov is a head-mounted camera on the first subject (any moving bird, person or vehicle): it looks where the subject travels, pitches into climbs and dives and banks with it; a second subject ahead of it becomes what it looks at. Use pov for POV, head-mounted, helmet or creature-cam notes, and make the first subject's path carry the shot (its curve is the camera move). roll is a dutch angle in degrees (-60 to 60). shake (0 to 1) adds operator or engine vibration. Use these when the notes ask for car rigs, dutch angles, impacts or handheld energy.",
  spec: 'The panelSpec in the input is binding, not a suggestion. shotSize sets how much of the frame the subject fills (an Insert or ECU frames exactly one subject, the single object or body part the beat is about; do not list several). lensMm and gate set the field of view. Stage viewpointSubject by name as the POV wearer or the foreground shoulder for ots, alongside the lead. travel describes movement independently of look and lookTarget (while running screen-right she looks back screen-left). Use motion marks for travel and facingDeg for gaze toward lookTarget. look is in screen terms: R->L means the subject looks toward screen-left, L->R toward screen-right, to_camera into the lens; stage the subject facing so the camera can honour it. Do not choose a camera that contradicts the panelSpec; the camera is corrected to it afterwards.',
};

/** Binding: the camera is worked out from these, and approval is blocked when the layout disagrees. */
export const panelSpecInput = (spec: ShotSpec, projection?: string) => ({
  shotSize: spec.shotSize, viewpoint: spec.viewpoint, viewpointSubject: spec.viewpointSubject, projection,
  lensMm: spec.lensMm,
  aperture: specAperture(spec),
  movement: spec.movement,
  look: spec.look,
  lookTarget: spec.lookTarget,
  travel: spec.travel,
  travelMeaning: spec.travel ? travelMeaning(spec.travel) : undefined,
  lookMeaning: spec.look ? lookMeaning(spec.look) : undefined,
  durationSec: spec.durationSec,
  transition: spec.transition,
});

type Point = readonly number[];
const round = (values: Point) => values.map((value) => Number(value.toFixed(2)));

export interface ShotCameraInput {
  panelSpec: ReturnType<typeof panelSpecInput>;
  shot: { action?: string; composition?: string; movement?: string; durationSec?: number };
  scene: { title?: string; objective?: string; continuity?: unknown };
  direction?: unknown;
  filmCameraApproach?: unknown;
  /** Everyone and everything of the cast the shot shows. */
  cast: Array<{ name: string; description?: string; look?: string; heightM?: number }>;
  /** Where people stood when the shot before ended. */
  endedAt: Array<{ name: string; kind?: string; position: number[]; facingDeg?: number; stance?: string }>;
  /** Things earlier shots here had with them: for their size and colour, not to be drawn because of this. */
  earlierThings: Array<{ name: string; kind?: string; size: number[]; color: string; moved?: { from: number[]; to: number[] } }>;
  set: { area: PlacePlan['area']; objects: Array<{ id: string; what: string; center: number[]; size: number[]; turn: number; solid: boolean }> };
  /** What the lens sees, for a camera that is set up after a sketch. */
  lensSees?: { horizontalDeg: number; verticalDeg: number };
  suggestion?: { camera: Array<{ position: number[]; target: number[] }>; people: Array<{ name: string; feet: number[]; stance?: string }> };
}

export function setInput(set: PlacePlan): ShotCameraInput['set'] {
  return {
    area: set.area,
    objects: set.objects.map(({ id, what, center, size, turn, solid }) => ({ id, what, center: round(center), size: round(size), turn, solid })),
  };
}

/** The camera the set was tested with. The shot may have changed since, so it is offered and never copied. */
export function suggestionInput(set: PlacePlan, planId: string): ShotCameraInput['suggestion'] {
  const planned = set.shots.find(({ id }) => id === planId);
  if (!planned?.camera.length) return undefined;
  const ends = <T>(keys: T[]) => keys.length > 1 ? [keys[0], keys[keys.length - 1]] : keys;
  return {
    camera: ends(planned.camera).map(({ position, target }) => ({ position: round(position), target: round(target) })),
    people: planned.marks.flatMap(({ name, keys }) => ends(keys).map(({ position, stance }) => ({ name, feet: round(position), ...(stance ? { stance } : {}) }))),
  };
}

export function buildShotCameraPrompt(input: ShotCameraInput, problems: string[] = []): string {
  return [
    'Stage one shot of a film inside a finished 3D set. Return only JSON: {objects, axis?, camera, needsFromSet}.',
    'The set in the input is already built and never changes. `set.objects` lists its boxes: `center` is the middle of the box, `size` is [width, height, depth] in metres before it turns by `turn` degrees about Y. The ground is y = 0. Use the set\'s coordinates for everything.',
    'objects holds only what the shot brings with it: people, animals, vehicles, and things that are held, used or moved. Never return anything the set has, unless it moves in this shot, and never return scenery: no building, wall, door, road, bridge, barrier, floor, ground, tree or fixed furniture. The one exception is the inside of a vehicle of this shot, such as the walls and seats of a train carriage: give those attachedTo with the exact name of the vehicle.',
    'needsFromSet: names of fixed things that the action needs and that set.objects does not have, such as "pier" or "staircase". Leave it empty when nothing is missing. Do not draw them.',
    'Object fields: name, optional subjectId, kind (actor, vehicle, bird, table, chair or prop; actor is any person or walking animal; bird is only a flying creature), shape (box, sphere or cylinder), color (#RRGGBB), position [x,y,z] of its middle, size [width,height,length] in metres before rotation, optional facingDeg, lookAt (exact name of another object), stance (stand, crouch, kneel, sit or lie), body (person or four_legs) and attachedTo (exact name of the person who holds it or the vehicle it is part of).',
    'Y is up. facingDeg turns about Y: 0 faces +Z and 90 faces +X. Position is the middle, so a person of 1.7 m who stands on the ground has y = 0.85, and one who stands on something has its top plus 0.85. Use the heights given in cast.',
    'Return every person in cast who is in the action, also one who is only partly in the frame. Keep people out of solid boxes and let their paths go around them. Start people where endedAt says they stood, unless the action says otherwise.',
    LAYOUT_RULES.birds, LAYOUT_RULES.motion, LAYOUT_RULES.camera,
    'The camera may also film a part of the set: name its id from set.objects as a subject. Do that for an empty place, a door or a sign, not for something that is only in the background. Choose the side and angle that leave room for the camera inside the set, clear of solid boxes.',
    LAYOUT_RULES.action_camera, LAYOUT_RULES.spec,
    'suggestion is a camera and standing places this set was tested with. `feet` is where the feet are. Stage people at those places, in those stances, unless the action says otherwise: the tested camera is used when it still sees them. For somebody who sits, the body is over the seat, just behind the feet.',
    'Everything that moves in the action comes with the shot, also a vehicle that drives past or that the camera rides on: return it with motion. earlierThings.moved is the way something went in the shot before: it goes the same way along the same line here, unless the action turns it round, and an action that shows the same moment again starts where that moment does, not where the last shot ended. A camera on or in a moving vehicle uses mount, with that vehicle as the first subject; suggestion.camera then shows where the vehicle is and which way the camera on it looks.',
    ...(input.lensSees ? ['The attached sketch shows the framing the user wants for this shot. Set the camera up so that its picture has the same composition: who or what is where in the frame, how large, from which side and height, and what lies behind them. Return it as sketchedCamera: an array of 1 to 4 keys {at, position, target}, at from 0 through 1, position and target in the coordinates of the set. One key is a camera that stands still; follow the movement of the shot with more, starting from the sketch. The lens is fixed: lensSees gives the angles it covers, so work the distance out from them. Keep the camera inside the set and clear of solid boxes, and people in view. Stage people where the sketch has them, as long as the action and the set allow it. The set is as it is: take no buildings, furniture, faces or light from the sketch. panelSpec still counts.'] : []),
    'The input:',
    JSON.stringify(input, (_, value) => typeof value === 'string' ? value.slice(0, 600) : value),
    ...(problems.length ? ['Your last answer had these problems. Answer again in full and correct them:', ...problems.map((problem) => `- ${problem}`)] : []),
  ].join('\n');
}
