import { ATTR, recordEvent, withSpan } from '../../observability/trace.js';
import { runModelJson } from '../../runners/modelRunner.js';
import { PLACE_NOTE_MAX } from '../../domain/builtPlace.js';
import type { PlacePlan, PlacePlanInput, PlacePlanProblem } from '../../domain/placePlan.js';
import type { FilmProject } from '../projectService.js';
import { saveBuiltPlace, type ExpectedSet, type SaveBuiltPlaceOptions, type SaveBuiltPlaceResult } from '../builtPlaces.js';
import { planBoxes } from './boxes.js';
import { checkPlan, NEW_PLAN_LIMITS } from './check.js';
import { camerasFilming, extension } from './extend.js';
import { extractPlaceInput } from './input.js';
import { buildPlanPrompt } from './prompt.js';
import { applyRepair, withoutOldShots } from './repair.js';
import { buildSiteArtifacts } from './site.js';

/** One design and up to five repairs. A repair holds only what changes, so it is much shorter than the design. */
export const PLACE_PLAN_MAX_ATTEMPTS = 6;
export const PLACE_PLAN_ATTEMPT_TIMEOUT_MS = 10 * 60 * 1000;

export type PlanModelCall = (
  prompt: string,
  options: {
    engine?: string;
    model?: string;
    signal?: AbortSignal;
    timeoutMs: number;
    cwd?: string;
  },
) => Promise<unknown>;

export interface PlanBuiltPlaceOptions {
  assetIds: string[];
  placeId?: string;
  change?: string;
  engine?: string;
  model?: string;
  input?: PlacePlanInput;
  previousPlan?: PlacePlan;
  /** Things the set lacks. They are added to `previousPlan`, and nothing that is there changes. */
  needs?: string[];
  signal?: AbortSignal;
  onPhase?: (phase: string) => void;
  expected?: ExpectedSet;
  callModel?: PlanModelCall;
  savePlace?: (project: FilmProject, opts: SaveBuiltPlaceOptions) => Promise<SaveBuiltPlaceResult>;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  if (signal.reason instanceof Error) throw signal.reason;
  const err = new Error('Place plan cancelled');
  err.name = 'AbortError';
  throw err;
}

/** The runners report an answer they could not parse in these words; see `runCodexJsonDetailed`. */
function isInvalidJson(err: unknown): err is Error {
  return err instanceof SyntaxError || (err instanceof Error && /returned invalid JSON/i.test(err.message));
}

function defaultCallModel(
  prompt: string,
  options: { engine?: string; model?: string; signal?: AbortSignal; timeoutMs: number; cwd?: string },
): Promise<unknown> {
  return runModelJson<unknown>(prompt, options.engine, {
    cwd: options.cwd,
    model: options.model,
    signal: options.signal,
    timeoutMs: options.timeoutMs,
  });
}

/** What a version of a set was made for, in the user's words. */
export const setNote = ({ change, needs }: Pick<PlanBuiltPlaceOptions, 'change' | 'needs'>): string | undefined =>
  (needs ? `Added: ${needs.join(', ')}` : change?.trim())?.slice(0, PLACE_NOTE_MAX) || undefined;

/** Has the model design or change a plan until it passes every check. Saves nothing. */
export async function designPlan(project: FilmProject, options: PlanBuiltPlaceOptions): Promise<{ input: PlacePlanInput; plan: PlacePlan }> {
  throwIfAborted(options.signal);
  const input = options.input ?? extractPlaceInput(project, options.assetIds);
  const callModel = options.callModel ?? defaultCallModel;

  return withSpan(
    'place.plan',
    'stage',
    {
      [ATTR.projectId]: project.id,
      [ATTR.projectRoot]: project.projectRoot,
      [ATTR.action]: 'place.plan',
    },
    async () => {
      const shotIds = new Set((input.scenes ?? []).flatMap((scene) => (scene.shots ?? []).map((shot) => shot.id)));
      /** The plan with the fewest problems so far; every repair starts from it. */
      let best: unknown = options.previousPlan && withoutOldShots(options.previousPlan, shotIds);
      if (options.needs && best === undefined) throw new Error('This 3D set has no plan to extend.');
      const extend = options.needs && extension(best as PlacePlan, input, options.needs, options.placeId ? camerasFilming(project, options.placeId) : []);
      const limits = { ...NEW_PLAN_LIMITS, max: Math.max(NEW_PLAN_LIMITS.max, options.previousPlan?.objects.length ?? 0) };
      const check = extend?.check ?? ((plan: unknown) => ({ plan, problems: checkPlan(input, plan, limits) }));
      let problems: PlacePlanProblem[] = best === undefined ? [] : check(best).problems;
      let droppedProblems: PlacePlanProblem[] | undefined;
      let invalidJsonError: string | undefined;
      let changePending = best !== undefined && Boolean(extend || options.change?.trim());
      let validPlan: PlacePlan | null = null;

      for (let attempt = 1; attempt <= PLACE_PLAN_MAX_ATTEMPTS; attempt += 1) {
        throwIfAborted(options.signal);
        options.onPhase?.(attempt === 1 ? 'Planning' : `Fixing the plan (${attempt} of ${PLACE_PLAN_MAX_ATTEMPTS})`);

        const prompt = buildPlanPrompt({
          input,
          plan: best,
          change: best === undefined ? undefined
            : extend ? extend.ask
            : changePending ? options.change?.trim()
              : attempt === 1 ? 'Update the plan to match the latest script and shots.' : undefined,
          problems,
          droppedProblems,
          invalidJsonError,
        });

        let answer: unknown;
        try {
          answer = await callModel(prompt, {
            engine: options.engine,
            model: options.model,
            signal: options.signal,
            timeoutMs: PLACE_PLAN_ATTEMPT_TIMEOUT_MS,
            cwd: project.projectRoot,
          });
        } catch (err: unknown) {
          // Only an unreadable answer is worth another try. A usage limit, a missing sign-in or a timeout is not.
          if (!isInvalidJson(err)) throw err;
          invalidJsonError = err.message;
          recordEvent('place.plan.attempt', { 'studio.place.attempt': attempt, 'studio.place.invalid_json': true });
          continue;
        }

        throwIfAborted(options.signal);
        invalidJsonError = undefined;
        const { plan: candidate, problems: found } = check(best === undefined ? answer : applyRepair(best, answer));
        recordEvent('place.plan.attempt', { 'studio.place.attempt': attempt, 'studio.place.problems': found.length });
        if (found.length === 0) {
          validPlan = candidate as PlacePlan;
          break;
        }
        // The first answer to a change is kept even with more problems than before: the change is what was asked for.
        if (best === undefined || changePending || found.length <= problems.length) {
          best = candidate;
          problems = found;
          droppedProblems = undefined;
          changePending = false;
        } else {
          droppedProblems = found;
        }
      }

      if (!validPlan && problems.length === 0) {
        recordEvent('place.plan.unreadable', { 'studio.place.reason': invalidJsonError ?? '' });
        throw new Error('The model’s answer could not be read. Try again, or choose another model.');
      }
      if (!validPlan) {
        // What was wrong is for whoever reads the trace. It names fields nobody sees on screen.
        recordEvent('place.plan.unfinished', { 'studio.place.problems': problems.length, 'studio.place.reason': problems.slice(0, 3).map((p) => p.message).join('; ') });
        throw new Error('The model did not finish the 3D set. Try again, or choose another model.');
      }

      return { input, plan: validPlan };
    },
  );
}

export async function planBuiltPlace(
  project: FilmProject,
  options: PlanBuiltPlaceOptions,
): Promise<SaveBuiltPlaceResult> {
  const { input, plan } = await designPlan(project, options);
  const existingName = options.placeId ? project.builtPlaces?.[options.placeId]?.name : undefined;
  return (options.savePlace ?? saveBuiltPlace)(project, {
    name: existingName || plan.name,
    placeId: options.placeId,
    note: setNote(options),
    assetIds: options.assetIds,
    source: planBoxes(plan),
    views: buildSiteArtifacts(input, plan).site,
    kind: 'plan',
    planData: { input, plan },
    signal: options.signal,
    onPhase: options.onPhase,
    expected: options.expected,
  });
}
