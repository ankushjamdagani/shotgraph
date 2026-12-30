import { needsNoCamera } from '../../../../server/src/domain/shotSpec';
import type { SceneFlowEntry, SceneShotEntry } from './pipelineFlowModel';

/** The kinds of work a scene can still need. */
export type SceneStep = 'shots' | 'previs' | 'takes';

/** Its camera is approved, or it was decided that it needs none. */
export const cameraSettled = (shot: SceneShotEntry) => shot.rehearsalState === 'approved' || Boolean(shot.plan && needsNoCamera(shot.plan));

/** Nobody has set its camera up yet. */
export const cameraToSetUp = (shot: SceneShotEntry) => shot.rehearsalState === 'none' || Boolean(shot.emptyCamera);
/** There is a camera to look at and approve. */
export const cameraToApprove = (shot: SceneShotEntry) => shot.rehearsalState === 'draft' && !shot.emptyCamera && !shot.withoutSet;

export const needsTake = (shot: SceneShotEntry) => shot.bestLayer !== 'take';
/** A shot that already plays a take, such as an imported one, needs no camera any more. */
export const needsCamera = (shot: SceneShotEntry) => needsTake(shot) && !cameraSettled(shot);

/** It was approved, and something it was made from has changed since. Or its location got a 3D set, which it is not in. */
export const outdatedCamera = (shot: SceneShotEntry) => needsCamera(shot) && (shot.rehearsalState === 'stale' || (Boolean(shot.withoutSet) && !shot.emptyCamera));

const described = (shot: SceneShotEntry) => Boolean(shot.plan?.action?.trim());

export function shotNow(shot: SceneShotEntry): SceneStep {
  if (!described(shot)) return 'shots';
  if (!needsCamera(shot)) return 'takes';
  if (cameraToSetUp(shot) && (shot.hasFrames || shot.dots.keyframe || shot.dots.take)) return 'takes';
  return 'previs';
}

export function shotMarks(shot: SceneShotEntry) {
  const take = !needsTake(shot);
  return { described: take || described(shot), camera: !needsCamera(shot), take };
}

export const hasShots = (scene: SceneFlowEntry) => scene.shots.length > 0 || scene.planning?.state === 'working';

/** The first thing a scene still needs in a step, and the shot to do it on. Nothing once the step is finished. */
export interface SceneGap {
  planId?: string;
  todo: string;
}

/** One kind of gap to look for, when a step has several. */
export type GapTarget = 'cover' | 'check-cameras' | 'pick-takes';

export function sceneGap(scene: SceneFlowEntry, step: SceneStep, target?: GapTarget): SceneGap | undefined {
  const { shots, uncoveredBeats } = scene;
  const name = `Scene ${scene.index + 1}`;
  if (shots.length === 0) return { todo: `${name} has no shots yet.` };
  const first = (test: (shot: (typeof shots)[number]) => boolean, todo: (shot: string) => string): SceneGap | undefined => {
    const at = shots.findIndex(test);
    return at < 0 ? undefined : { planId: shots[at].plan?.id, todo: todo(`shot ${at + 1} of scene ${scene.index + 1}`) };
  };
  if (step === 'shots') {
    const lines = uncoveredBeats.length;
    return (
      first((shot) => target !== 'cover' && !described(shot), (shot) => `Describe ${shot}.`) ??
      (lines > 0 ? { todo: `${name}: ${lines} script ${lines === 1 ? 'line has' : 'lines have'} no shot.` } : undefined)
    );
  }
  if (target === 'check-cameras') return first(outdatedCamera, (shot) => `Check the camera of ${shot}. Something it was made from has changed.`);
  if (step === 'previs') return first(needsCamera, (shot) => `Approve the camera of ${shot}.`);
  const missing = (shot: (typeof shots)[number]) =>
    shot.dots.take ? 'Pick a take for' : shot.dots.keyframe ? 'Make a take for' : shot.hasFrames ? 'Approve the frame of' : 'Make a frame for';
  const at = shots.findIndex((shot) => needsTake(shot) && (target !== 'pick-takes' || shot.dots.take));
  return at < 0 ? undefined : first((shot) => shot === shots[at], (shot) => `${missing(shots[at])} ${shot}.`);
}
