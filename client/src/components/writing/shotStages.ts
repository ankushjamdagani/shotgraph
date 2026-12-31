import { needsLook } from './shotStatus';
import type { SceneFlowEntry, SceneShotEntry } from './pipelineFlowModel';
import { cameraSettled, needsTake } from './sceneSteps';

/** What a shot is made through, each from the one before it. The room's tabs, the board and the row of shots share these names. */
export const STAGES = ['camera', 'frame', 'take'] as const;
export type ShotStage = (typeof STAGES)[number];
export const STAGE_NAME: Record<ShotStage, string> = { camera: 'Camera', frame: 'Frame', take: 'Take' };

/** `next` is what the shot waits for; `review` was made, and something under it has changed since. */
export type StageState = 'done' | 'next' | 'review' | 'later';

export function shotStages(shot: SceneShotEntry): Record<ShotStage, StageState> {
  const made = {
    camera: cameraSettled(shot) || !needsTake(shot),
    // A take that was imported or drawn in code has no frame under it, and needs none.
    frame: shot.dots.keyframe || shot.dots.take,
    take: !needsTake(shot),
  };
  const old: ShotStage | undefined = shot.rehearsalState === 'stale' ? 'camera'
    : shot.behind ?? (needsLook(shot) ? (shot.dots.take ? 'take' : made.camera ? 'frame' : undefined) : undefined);
  const next = old ? undefined : STAGES.find((stage) => !made[stage]);
  const state = (stage: ShotStage): StageState => stage === old ? 'review' : made[stage] ? 'done' : stage === next ? 'next' : 'later';
  return { camera: state('camera'), frame: state('frame'), take: state('take') };
}

/** The one stage a shot asks for now. Nothing once it is done. */
export const stageInHand = (shot: SceneShotEntry): ShotStage | undefined => {
  const stages = shotStages(shot);
  return STAGES.find((stage) => stages[stage] === 'review' || stages[stage] === 'next');
};

export interface NextShot { sceneIndex: number; planId: string; number: number; shot: SceneShotEntry; stage: ShotStage; review: boolean }

/** The next shot of the film that asks for something, after the given one and then from the start. With `only`, among those it holds for. */
export function nextShotInLine(scenes: readonly SceneFlowEntry[], sceneIndex: number, planId: string | null, only: (shot: SceneShotEntry) => boolean = () => true): NextShot | undefined {
  const all = scenes.flatMap((scene) => scene.shots.flatMap((shot, i) => (shot.plan ? [{ sceneIndex: scene.index, planId: shot.plan.id, number: i + 1, shot }] : [])));
  const at = all.findIndex((entry) => entry.sceneIndex === sceneIndex && entry.planId === planId);
  for (const entry of [...all.slice(at + 1), ...all.slice(0, Math.max(0, at))]) {
    const stage = stageInHand(entry.shot);
    if (stage && only(entry.shot)) return { ...entry, stage, review: shotStages(entry.shot)[stage] === 'review' };
  }
  return undefined;
}
