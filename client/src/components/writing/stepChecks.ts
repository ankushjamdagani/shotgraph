import { cardJobs, jobLabel } from './sceneJobs';
import type { FilmProject } from '../../types';
import type { PipelineFlowModel, SceneFlowEntry } from './pipelineFlowModel';
import { hasShots, needsCamera, needsTake, sceneGap, type SceneStep } from './sceneSteps';

/** The steps of the Linear page after the Idea, in the order they open. */
export type LockableStep = 'treatment' | 'story' | 'script' | 'scene' | 'edit';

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
  edit: { short: 'Needs a planned scene', todo: 'Describe every shot of a scene first.' },
};

export interface StepFacts {
  hasStory: boolean;
  hasTreatment: boolean;
  hasScript: boolean;
  hasShots: boolean;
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
    scene: facts.hasScript && facts.hasShots,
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
    hasShots: model.scenes.some(hasShots),
    hasPlannedScene: model.scenes.some((scene) => !sceneGap(scene, 'shots')),
    hasCut: Boolean(cut && (cut.sequence.length || cut.layers.length)),
  };
}

export interface UpNext {
  step: LockableStep;
  label: string;
  scene?: SceneFlowEntry;
  work?: SceneStep;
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
  const several = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  // Worded like the buttons of the scenes. The scene that comes first in the film goes first.
  const planning: UpNext[] = [];
  const plan = (count: (scene: SceneFlowEntry) => number, label: (count: number) => string) => {
    const scene = model.scenes.find((entry) => count(entry) > 0);
    if (!scene) return;
    const total = model.scenes.reduce((sum, entry) => sum + count(entry), 0);
    planning.push({ step: 'scene', label: label(total), scene, planId: sceneGap(scene, 'shots')?.planId });
  };
  plan((scene) => (scene.shots.length ? 0 : 1), (count) => `Plan ${several(count, 'scene', 'scenes')}`);
  plan((scene) => scene.shots.filter((shot) => !shot.plan?.action?.trim()).length, (count) => `Describe ${several(count, 'shot', 'shots')}`);
  plan((scene) => (scene.shots.length ? scene.uncoveredBeats.length : 0), (count) => `Cover ${several(count, 'script line', 'script lines')}`);
  items.push(...planning.sort((a, b) => a.scene!.index - b.scene!.index));
  const left = (step: 'previs' | 'takes', needs: (shot: SceneFlowEntry['shots'][number]) => boolean) => {
    const count = model.scenes.reduce((sum, scene) => sum + scene.shots.filter(needs).length, 0);
    const scene = model.scenes.find((entry) => entry.shots.some(needs));
    return scene && { count, scene, planId: sceneGap(scene, step)?.planId };
  };
  const cameras = left('previs', needsCamera);
  if (cameras) {
    items.push({ step: 'scene', work: 'previs', scene: cameras.scene, planId: cameras.planId, label: `${several(cameras.count, 'camera', 'cameras')} to finish` });
  }
  const takes = left('takes', needsTake);
  if (takes) {
    items.push({ step: 'scene', work: 'takes', scene: takes.scene, planId: takes.planId, label: `${several(takes.count, 'take', 'takes')} to make` });
  }
  return items;
}

/**
 * The first thing the film still needs, on the way from its idea to its edit. Nothing once every shot has a take.
 * In Shots it says what the button of the scene it leads to says.
 */
export function nextUp(open: Record<LockableStep, boolean>, model: PipelineFlowModel): UpNext | undefined {
  const next = toMakeItems(open, model)[0];
  const job = next?.scene && cardJobs(next.scene)[0];
  return job ? { ...next, label: jobLabel(job, next.scene!).label } : next;
}
