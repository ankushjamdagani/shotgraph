import { approvedCamerasAt } from '../../domain/setCameras.js';
import { notInSet } from '../../domain/shotCameras.js';
import { areaShrank, setChanges, type SetChange } from '../../domain/setChanges.js';
import type { PlacePlan, PlacePlanInput, PlacePlanObject, PlacePlanProblem } from '../../domain/placePlan.js';
import { cameraToCheck, type CameraToCheck } from '../cameraApproval.js';
import type { FilmProject } from '../projectService.js';
import { cameraProblemWords, checkShotCamera } from '../shotCamera/check.js';
import { setHas } from '../shotCamera/ownership.js';
import { checkPlan, type PlanLimits } from './check.js';

/** What a set may grow by at once. */
const MAX_NEW_THINGS = 12;

/** What an extension did to things that were already there. Empty means it only added. */
export const brokenByExtension = (before: PlacePlan, after: PlacePlan): SetChange[] =>
  setChanges(before, after).filter(({ how }) => how !== 'added');

/** An approved camera, by the shot it films. */
export interface FilmingCamera { shot: string; held: CameraToCheck }

/** The approved cameras in a set. One that cannot be filmed as it is saved is left out: its editor says why. */
export function camerasFilming(project: FilmProject, placeId: string): FilmingCamera[] {
  return approvedCamerasAt(project, placeId).flatMap((target) => {
    if (notInSet(project, target.previs, target.plan.id, target.camera)) return [];
    try {
      const held = cameraToCheck(project, target);
      return held ? [{ shot: target.plan.label || target.plan.id, held }] : [];
    } catch {
      return [];
    }
  });
}

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const list = (value: unknown): Array<Record<string, unknown>> => Array.isArray(value) ? value.filter(isObject) : [];
const isVector = (value: unknown, length: number) => Array.isArray(value) && value.length === length && value.every(Number.isFinite);
const isBox = (value: Record<string, unknown>) => [value.id, value.what, value.part].every((text) => typeof text === 'string') && isVector(value.center, 3) && isVector(value.size, 3) && Number.isFinite(value.turn);

export interface Extension {
  limits: PlanLimits;
  /** What to tell the model. */
  ask: string;
  /** The answer with everything that was there before put back as it was, and what is wrong with the answer. */
  check: (answer: unknown) => { plan: unknown; problems: PlacePlanProblem[] };
}

/** Adds things to a set that is filmed in already. Nothing in it moves, and no approved camera gets something in its way. */
export function extension(before: PlacePlan, input: PlacePlanInput, needs: readonly string[], cameras: readonly FilmingCamera[]): Extension {
  const limits = { min: Math.min(18, before.objects.length), max: Math.max(40, before.objects.length + MAX_NEW_THINGS) };
  const wrong = new Set(checkPlan(input, before, limits).map(({ shot }) => shot));
  /** Test cameras that still do for the script as it is. */
  const settled = new Map(before.shots.filter(({ id }) => !wrong.has(id)).map((shot) => [shot.id, shot]));
  const known = new Map(before.objects.map((object) => [object.id, object]));
  const keyOf = ({ code, who, what }: { code: string; who?: string; what?: string }) => [code, who, what].join('|');
  const accepted = cameras.map(({ held }) => new Set(checkShotCamera({ ...held, set: before }).map(keyOf)));

  const putBack = (answer: Record<string, unknown>): Record<string, unknown> => {
    const area = isObject(answer.area) && isVector(answer.area.min, 2) && isVector(answer.area.max, 2) ? answer.area as PlacePlan['area'] : before.area;
    const performers = new Set(before.performers.map(({ name }) => name));
    return {
      ...answer,
      name: before.name, period: before.period, summary: before.summary, light: before.light,
      area: {
        min: before.area.min.map((value, axis) => Math.min(value, area.min[axis])),
        max: before.area.max.map((value, axis) => Math.max(value, area.max[axis])),
      },
      objects: [...before.objects, ...(answer.objects as unknown[]).filter((object) => !isObject(object) || !known.has(object.id as string))],
      small: Array.isArray(answer.small) ? [...new Set([...before.small, ...answer.small])] : answer.small,
      performers: Array.isArray(answer.performers)
        ? [...before.performers, ...answer.performers.filter((entry) => !isObject(entry) || !performers.has(entry.name as string))] : answer.performers,
      shots: Array.isArray(answer.shots) ? answer.shots.map((shot) => (isObject(shot) && settled.get(shot.id as string)) || shot) : answer.shots,
    };
  };

  return {
    limits,
    ask: `Add what this set lacks: ${needs.join(', ')}.
Shots are already filmed here, so everything in it stays exactly as it is. Do not send back, move, resize, turn, describe anew or remove an object that is there, and do not make the area smaller. Give each new object an id of its own, and begin \`what\` with what it is. Put the new things where the shots need them and where they are in nobody's way. Add a test camera for every shot of input.json that has none.`,
    check(answer) {
      if (!isObject(answer) || !Array.isArray(answer.objects)) return { plan: answer, problems: checkPlan(input, answer, limits) };
      const plan = putBack(answer);
      const problems = checkPlan(input, plan, limits);
      const add = (message: string, object: string | null = null) => problems.push({ shot: null, object, rule: 'extend', message });

      // A box the model sent back half finished cannot be compared, so it counts as gone.
      const sent = { ...before, objects: list(answer.objects).filter(isBox) as unknown as PlacePlanObject[] };
      for (const { id, how } of brokenByExtension(before, sent)) {
        add(`"${id}" was ${how.replace('_', ' ')}. It was there before and has been put back as it was. Leave it out of your answer`, id);
      }
      const area = answer.area;
      if (isObject(area) && isVector(area.min, 2) && isVector(area.max, 2) && areaShrank(before, { ...before, area: area as unknown as PlacePlan['area'] })) {
        add('The area became smaller. It may only grow');
      }
      const now = { ...before, objects: list(plan.objects).filter(isBox) as unknown as PlacePlanObject[] };
      for (const need of needs) {
        if (!setHas(need, now)) add(`The set still has no "${need}". Add it as an object whose \`what\` begins with that word`);
      }
      cameras.forEach(({ shot, held }, at) => {
        for (const problem of checkShotCamera({ ...held, set: now })) {
          if (!accepted[at].has(keyOf(problem))) add(`The approved camera of "${shot}" has a new problem: ${cameraProblemWords(problem)} Place the new things elsewhere`);
        }
      });
      return { plan, problems };
    },
  };
}
