import type { SceneFlowEntry, SceneShotEntry } from './pipelineFlowModel';

/** The steps a scene goes through on the film stage, in order. */
export type SceneStep = 'shots' | 'previs' | 'takes';

/** Its camera is approved, or it was decided that it needs none. */
export const cameraSettled = (shot: SceneShotEntry) => shot.rehearsalState === 'approved' || Boolean(shot.plan?.noCamera);

export const needsTake = (shot: SceneShotEntry) => shot.bestLayer !== 'take';
/** A shot that already plays a take, such as an imported one, needs no camera any more. */
export const needsCamera = (shot: SceneShotEntry) => needsTake(shot) && !cameraSettled(shot);

const described = (shot: SceneShotEntry) => Boolean(shot.plan?.action?.trim());

export function shotNow(shot: SceneShotEntry): SceneStep {
  if (!described(shot)) return 'shots';
  if (!needsCamera(shot)) return 'takes';
  if (shot.rehearsalState === 'none' && (shot.hasFrames || shot.dots.keyframe || shot.dots.take)) return 'takes';
  return 'previs';
}

export function shotMarks(shot: SceneShotEntry) {
  const take = !needsTake(shot);
  return { described: take || described(shot), camera: !needsCamera(shot), take };
}

/** The furthest step a scene has work in, or is having it made for. `null` while it has no shots. */
export function sceneReach(scene: SceneFlowEntry): SceneStep | null {
  const { shots } = scene;
  if (shots.some((shot) => shot.hasFrames || shot.frameJob || shot.dots.keyframe || shot.dots.take)) return 'takes';
  if (shots.some((shot) => shot.rehearsalState !== 'none' || shot.plan?.noCamera || shot.cameraJob?.state === 'working')) return 'previs';
  return shots.length > 0 || scene.planning?.state === 'working' ? 'shots' : null;
}

/**
 * The furthest step a scene can be worked on in. Once its shots are planned it is in Previs and Takes too, ready to
 * be set up there. The page, the stage and the navigation all read this, so they cannot disagree.
 */
export function sceneOpens(scene: SceneFlowEntry): SceneStep | null {
  return scene.shots.length > 0 && !sceneGap(scene, 'shots') ? 'takes' : sceneReach(scene);
}

/** The first thing a scene still needs in a step, and the shot to do it on. Nothing once the step is finished. */
export interface SceneGap {
  planId?: string;
  todo: string;
}

export function sceneGap(scene: SceneFlowEntry, step: SceneStep, target?: 'cover' | 'pick-takes'): SceneGap | undefined {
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
  if (step === 'previs') return first(needsCamera, (shot) => `Approve the camera of ${shot}.`);
  const missing = (shot: (typeof shots)[number]) =>
    shot.dots.take ? 'Pick a take for' : shot.dots.keyframe ? 'Make a take for' : shot.hasFrames ? 'Approve the frame of' : 'Make a frame for';
  const at = shots.findIndex((shot) => needsTake(shot) && (target !== 'pick-takes' || shot.dots.take));
  return at < 0 ? undefined : first((shot) => shot === shots[at], (shot) => `${missing(shots[at])} ${shot}.`);
}
