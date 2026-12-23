import type { FilmProject } from '../../types';
import type { PipelineFlowModel } from './pipelineFlowModel';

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
  scene: { short: 'Needs a written scene', todo: 'Write one scene first, with a location and a line.' },
  previs: { short: 'Needs a described shot', todo: 'Plan a shot first and describe what it shows.' },
  takes: { short: 'Needs an approved camera', todo: 'Approve a camera in Previs first.' },
  edit: { short: 'Needs a shot', todo: 'Plan a shot first.' },
};

export interface StepFacts {
  hasStory: boolean;
  hasTreatment: boolean;
  hasScript: boolean;
  sceneCount: number;
  shotCount: number;
  hasDescribedShot: boolean;
  hasPrevis: boolean;
  hasApprovedCamera: boolean;
  hasShoot: boolean;
  hasCut: boolean;
}

/**
 * Which steps are open: those that hold work. Shortening a premise never hides a story.
 */
export function openSteps(facts: StepFacts): Record<LockableStep, boolean> {
  return {
    // Optional, so nothing waits for it.
    treatment: facts.hasTreatment,
    story: facts.hasStory,
    script: facts.hasScript,
    scene: facts.hasScript && facts.sceneCount > 0,
    previs: facts.hasDescribedShot || facts.hasPrevis,
    takes: facts.hasApprovedCamera || facts.hasShoot,
    edit: facts.shotCount > 0 || facts.hasCut,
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
  return path[step].find((before) => !open[before]) ?? step;
}

/** The facts about shots and the cut, read from the page's model of the film. */
export function filmFacts(project: FilmProject, model: PipelineFlowModel) {
  const shots = model.scenes.flatMap((scene) => scene.shots);
  const cut = project.activeWorkingCutId ? project.timelines?.[project.activeWorkingCutId] : undefined;
  return {
    sceneCount: model.scenes.length,
    shotCount: shots.length,
    hasDescribedShot: shots.some((shot) => Boolean(shot.plan?.action?.trim())),
    // Every scene comes with an empty previs, so only a camera someone worked on counts.
    hasPrevis: shots.some((shot) => shot.rehearsalState !== 'none'),
    hasApprovedCamera: shots.some((shot) => shot.rehearsalState === 'approved' || shot.rehearsalState === 'stale'),
    hasShoot: shots.some((shot) => Boolean(shot.shotNode || shot.layers.take)),
    hasCut: Boolean(cut && (cut.sequence.length || cut.layers.length)),
  };
}
