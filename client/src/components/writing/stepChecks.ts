import type { FilmProject } from '../../types';
import type { PipelineFlowModel, SceneFlowEntry } from './pipelineFlowModel';
import { cameraSettled, sceneGap, sceneOpens, type SceneStep } from './sceneSteps';

/** The steps of the Linear page after the Idea, in the order they open. */
export type LockableStep = 'treatment' | 'story' | 'script' | 'scene' | 'previs' | 'takes' | 'edit';

export const PREMISE_WORDS = 8;
export const SYNOPSIS_WORDS = 25;

/** Counts words in any script, including those that put no spaces between them. */
export function countWords(text: string | undefined): number {
  if (!text?.trim()) return 0;
  let words = 0;
  for (const part of new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text)) {
    if (part.isWordLike) words += 1;
  }
  return words;
}

export const premiseReady = (premise: string | undefined) => countWords(premise) >= PREMISE_WORDS;

export interface StoryParts {
  opening: string;
  middle: string;
  ending: string;
}

/** The first thing a story still needs before a script can be made from it, and the field to write it in. */
export function storyGap({ opening, middle, ending }: StoryParts): { field: string; todo: string } | undefined {
  if (!countWords(opening)) return { field: 'write-story-opening', todo: 'Write how the story starts.' };
  if (!countWords(middle)) return { field: 'write-story-middle', todo: 'Write what gets harder in the middle.' };
  if (!countWords(ending)) return { field: 'write-story-payoff', todo: 'Write how the story ends.' };
  const words = storyWords({ opening, middle, ending });
  if (words >= SYNOPSIS_WORDS) return undefined;
  return { field: 'write-story-middle', todo: `Write a little more: ${words} of ${SYNOPSIS_WORDS} words so far.` };
}

export const storyWords = (parts: StoryParts) => countWords([parts.opening, parts.middle, parts.ending].join('\n'));

/** What a closed step waits for: short for the navigation, and as a sentence that says what to do. */
export const STEP_NEEDS: Record<LockableStep, { short: string; todo: string }> = {
  story: { short: 'Needs a premise', todo: 'Write a full sentence first: who it is about and what happens.' },
  treatment: { short: 'Needs a premise', todo: 'Write a full sentence first: who it is about and what happens.' },
  script: { short: 'Needs a story', todo: 'Write the story first: how it starts, what gets harder and how it ends.' },
  scene: { short: 'Needs a written script', todo: 'Write one scene first, with a location and a line.' },
  previs: { short: 'Needs a planned scene', todo: 'Describe every shot of a scene first.' },
  takes: { short: 'Needs a planned scene', todo: 'Describe every shot of a scene first.' },
  edit: { short: 'Needs a planned scene', todo: 'Describe every shot of a scene first.' },
};

export interface StepFacts {
  hasStory: boolean;
  hasTreatment: boolean;
  hasScript: boolean;
  /** The furthest step each scene is open in. */
  reach: ReadonlyArray<SceneStep | null>;
  /** At least one scene has every shot described and every line covered. */
  hasPlannedScene: boolean;
  hasCut: boolean;
}

/**
 * Which steps are open: those that hold work, and with a planned scene all that follow it. Shortening a premise never hides a story.
 */
export function openSteps(facts: StepFacts): Record<LockableStep, boolean> {
  return {
    // Skipping it makes a blank one, so nothing waits for it.
    treatment: facts.hasTreatment,
    story: facts.hasStory,
    script: facts.hasScript,
    scene: facts.hasScript && facts.reach.some(Boolean),
    previs: facts.reach.some((step) => step === 'previs' || step === 'takes'),
    takes: facts.reach.includes('takes'),
    edit: facts.hasPlannedScene || facts.hasCut,
  };
}

/** The step to work on now when `step` is asked for too early: the first closed one on the way to it. */
export function firstClosed(step: LockableStep, open: Record<LockableStep, boolean>): LockableStep {
  const path: Record<LockableStep, LockableStep[]> = {
    story: [],
    treatment: [],
    script: ['story'],
    scene: ['story', 'script'],
    previs: ['story', 'script', 'scene'],
    takes: ['story', 'script', 'scene', 'previs'],
    edit: ['story', 'script', 'scene'],
  };
  // A step that was never needed, such as the story of an imported script, does not hold up what follows it.
  const reached = path[step].map((before) => open[before]).lastIndexOf(true);
  return path[step][reached + 1] ?? step;
}

/** The facts about scenes and the cut, read from the page's model of the film. */
export function filmFacts(project: FilmProject, model: PipelineFlowModel) {
  const cut = project.activeWorkingCutId ? project.timelines?.[project.activeWorkingCutId] : undefined;
  return {
    reach: model.scenes.map(sceneOpens),
    hasPlannedScene: model.scenes.some((scene) => !sceneGap(scene, 'shots')),
    hasCut: Boolean(cut && (cut.sequence.length || cut.layers.length)),
  };
}

export interface UpNext {
  step: LockableStep;
  label: string;
  scene?: SceneFlowEntry;
  planId?: string;
}

/** Everything the film still needs on the way from its idea to its edit, in order. */
export function toMakeItems(open: Record<LockableStep, boolean>, model: PipelineFlowModel): UpNext[] {
  const writing = firstClosed('scene', open);
  if (!open[writing]) {
    if (writing === 'story' && !open.treatment) return [{ step: 'treatment', label: 'Choose the look' }];
    return [{ step: writing, label: { story: 'Start the story', script: 'Start the script' }[writing as string] ?? 'Plan the shots' }];
  }
  const items: UpNext[] = [];
  const unplanned = model.scenes.filter((scene) => sceneGap(scene, 'shots'));
  const several = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  if (unplanned.length) {
    items.push({ step: 'scene', label: `Plan ${several(unplanned.length, 'scene', 'scenes')}`, scene: unplanned[0] });
  }
  const left = (step: 'previs' | 'takes', done: (shot: SceneFlowEntry['shots'][number]) => boolean) => {
    const count = model.scenes.reduce((sum, scene) => sum + scene.shots.filter((shot) => !done(shot)).length, 0);
    const scene = model.scenes.find((entry) => entry.shots.some((shot) => !done(shot)));
    return scene && { step, count, scene, planId: sceneGap(scene, step)?.planId };
  };
  const cameras = left('previs', cameraSettled);
  if (cameras) {
    items.push({ step: cameras.step, scene: cameras.scene, planId: cameras.planId, label: `Approve ${several(cameras.count, 'camera', 'cameras')}` });
  }
  const takes = left('takes', (shot) => shot.bestLayer === 'take');
  if (takes) {
    items.push({ step: takes.step, scene: takes.scene, planId: takes.planId, label: `${several(takes.count, 'take', 'takes')} to make` });
  }
  return items;
}

/** The first thing the film still needs, on the way from its idea to its edit. Nothing once every shot has a take. */
export function nextUp(open: Record<LockableStep, boolean>, model: PipelineFlowModel): UpNext | undefined {
  return toMakeItems(open, model)[0];
}
