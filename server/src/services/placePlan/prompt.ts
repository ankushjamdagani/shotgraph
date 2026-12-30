import type { PlacePlanInput, PlacePlanProblem } from '../../domain/placePlan.js';

const BASE_PROMPT = `You are the production designer and the camera operator of a film. input.json holds what the script and shot list say about one place: scenes, action, dialogue, planned shots, performers and the film's look. Design the real place where all of these scenes can be filmed, and set up a camera for every shot.

Return only valid JSON in the format below. No code, no other text, no markdown fences.

{
  "name": "short name of the place",
  "period": "year or era, country or region, season, time of day",
  "summary": "two or three sentences: what it is, who lives or works here, what makes it this place and no other",
  "area": { "min": [x, z], "max": [x, z] },
  "objects": [
    { "id": "wall.low", "what": "what it is, shape, material, colour, age, details, exact lettering of signs", "center": [x, y, z], "size": [w, h, d], "turn": 0, "solid": true, "part": "area it belongs to" }
  ],
  "small": ["small things that sell the place, each specific"],
  "light": "sun direction and height, colour, sky, shade, what glows; must fit the scenes",
  "performers": [ { "name": "as in input.json", "height": 1.4, "body": "person" } ],
  "shots": [
    { "id": "shot id from input.json", "why": "one sentence: how this camera tells the action",
      "camera": [ { "t": 0, "position": [x, y, z], "target": [x, y, z], "mm": 24 } ],
      "marks": [ { "name": "performer", "main": true, "keys": [ { "t": 0, "position": [x, y, z], "stance": "stand" } ], "visible": [0, 4] } ] }
  ]
}

Rules:
- Metres. +Y up, ground y = 0. \`center\` is the middle of the object's box, so an object on the ground has center y = half its height. \`turn\` is degrees around Y. \`solid\` is false only for ground, for roads and for what a camera sees through or past (tree crown, glass, open frames, thin rails). Walls, ceilings, roofs, bodywork, furniture tops and far hills are solid. One box must not span the empty space inside or between things: give a frame its posts, a car body its roof and pillars, a row of lamps one box each.
- Everything the script or a shot mentions as part of the place must be an object. Then add what such a place would really have. 18 to 40 objects; repeated things (a row of parked cars, houses) can be one object each when a shot depends on where they stand, or one box marked not solid when it does not. Leave out people and animals.
- Leave out everything that moves during a shot, such as a van that drives past or a boat that leaves: it comes with the shot and would stand twice. Keep its way free. Things that only stand there, such as parked cars, belong to the place. When a camera is mounted on something that moves, move the camera along with keys.
- Think of the place as one connected world: scenes in different corners of it share the same street, light and buildings. No view may end at an empty edge. Keep it as small as the shots allow.
- \`position\` of a mark is where the performer's feet are. A performer standing on something has y at its top. Marks and cameras move in eased straight lines between keys; use more keys for turns. Every shot starts at t = 0 and its last camera key is at or before its duration.
- Optional \`body\` on a performer is \`"person"\` (default) or \`"four_legs"\` (for four-legged animals: e.g. a kitten has \`"body": "four_legs"\`). Optional \`stance\` on a mark key is \`"stand"\` (default), \`"crouch"\`, \`"kneel"\`, \`"sit"\`, or \`"lie"\` (e.g. a boy kneels to stroke a kitten). Omit both when standard standing person applies.
- Use the lens, size, movement and screen direction the shot asks for. \`travel\` L->R means the main performer moves from screen left to screen right, as this camera sees it. For pans and tilts keep the camera position fixed and turn the target in the requested direction. For cranes change camera height up or down. Give tracking cameras real distance, near things to pass, and depth behind.
- The camera is a physical thing: above the ground, never inside a solid object, with a clear view of the main performer.
- Exactly one mark in every shot has \`main\` true: the performer the shot is about. Others have false. Leave out a performer this camera does not see, or give the seconds in which it is seen in \`visible\`; it must be inside the frame for all of them. The main performer is visible for at least half the shot.
- Feet are within 5 cm of the ground or of the top of an object that is under them for the whole move. For a jump or a climb, put keys only where the performer stands.
- The main performer has the shot size asked for when the camera stops: frame height at the performer (distance x 36 / (aspect ratio x mm)) divided by body height is at most 0.4 for ECU, 0.15 to 0.8 for CU, 0.4 to 1.1 for MCU, 0.6 to 1.6 for MS, 1 to 2.2 for MWS, 1.2 to 6 for WS, at least 3 for EWS. For performers under half a metre the upper limit is four times higher.
- Keep neighbouring shots of a scene consistent: same marks at the cut, same side of the action, unless the shot says otherwise.
- All names, brands and lettering are invented. Do not use real ones.

If the script leaves something open, decide it, in the spirit of the film.`;

const REPAIR_FORMAT = `Return only what changes, as one JSON object. Everything you leave out stays exactly as it is.

{
  "objects": [ complete new or changed objects ],
  "removeObjects": [ "ids" ],
  "shots": [ complete changed shots ],
  ...any other changed top-level field, complete
}

Do not repeat objects or shots that stay the same. An object you move or resize can block a camera or leave a performer without ground in other shots: check those too.`;

export interface BuildPlanPromptOptions {
  input: PlacePlanInput;
  /** The plan to work on. Without it the model designs a new one. */
  plan?: unknown;
  /** What the user asked to change in it. */
  change?: string;
  problems?: PlacePlanProblem[];
  /** Problems of a repair that made the plan worse and was dropped. */
  droppedProblems?: PlacePlanProblem[];
  invalidJsonError?: string;
  /** The location's picture goes with the prompt. */
  pictured?: boolean;
}

const list = (problems: PlacePlanProblem[]) => problems.map((problem, i) => `${i + 1}. ${problem.message}`).join('\n');

export function buildPlanPrompt(options: BuildPlanPromptOptions): string {
  const parts: string[] = [BASE_PROMPT];
  if (options.plan !== undefined) {
    parts.push(`There is already a plan:\n${JSON.stringify(options.plan)}`);
    if (options.change) parts.push(`Requested change:\n${options.change}`);
    if (options.problems?.length) {
      parts.push(`It was checked. Fix every problem below, and look for the same mistake in other shots. Change the camera, marks or place, whichever serves the shot best.\n${list(options.problems)}`);
    }
    if (options.droppedProblems?.length) {
      parts.push(`Your last repair was not used, because it left more problems than before. Find another way. It had:\n${list(options.droppedProblems)}`);
    }
  }
  if (options.invalidJsonError) {
    parts.push(`Your previous answer was not valid JSON (${options.invalidJsonError}). Return one valid JSON object.`);
  }
  if (options.pictured) {
    parts.push('The attached picture shows this place as the film sees it. Take its materials, colours, period and kind of building from it, and its layout as far as the picture shows it. What the shots need comes first where the two differ. It may show only one side of the place: design the rest to match. Leave out any people in it.');
  }
  parts.push(`input.json:\n${JSON.stringify(options.input, null, 2)}`);
  if (options.plan !== undefined) parts.push(REPAIR_FORMAT);
  return parts.join('\n\n');
}
