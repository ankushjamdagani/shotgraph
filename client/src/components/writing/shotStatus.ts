import { cameraSettled, cameraToApprove } from './sceneSteps';
import type { SceneRailStation, SceneShotEntry } from './pipelineFlowModel';

export type ShotStatusKind =
  | 'working'
  | 'failed'
  | 'review'
  | 'done'
  | 'pick_take'
  | 'make_take'
  | 'pick_frame'
  | 'describe'
  | 'make_frame'
  | 'check_camera'
  | 'set_camera';

export interface ShotStatus {
  kind: ShotStatusKind;
  /** The next thing to do, in words short enough for a frame. */
  label: string;
  /** The room step where it is done. */
  step: SceneRailStation;
  tone: 'idle' | 'active' | 'warning' | 'done';
}

/** An approved camera, frame or take that something upstream has changed since. */
export function needsLook(shot: SceneShotEntry): boolean {
  if (shot.rehearsalState === 'stale' || shot.behind) return true;
  // An unfinished shot also reads as stale, but only something already made can be out of date.
  const made = Boolean(shot.shotNode?.sourceRehearsal) || (Boolean(shot.shotNode?.isStale) && (shot.hasFrames || shot.dots.take));
  return shot.status.state === 'stale' && made;
}

/** Where a shot stands and what comes next. The stage and the shot room both read this. */
export function shotStatus(shot: SceneShotEntry): ShotStatus {
  if (shot.takeJob?.state === 'working') return { kind: 'working', label: 'Making the take', step: 'shots', tone: 'active' };
  if (shot.frameJob?.state === 'working') return { kind: 'working', label: 'Making the frame', step: 'shots', tone: 'active' };
  if (shot.status.state === 'running') return { kind: 'working', label: 'Working', step: 'shots', tone: 'active' };
  if (shot.status.state === 'failed') return { kind: 'failed', label: 'Failed', step: 'shots', tone: 'warning' };
  if (needsLook(shot)) {
    return { kind: 'review', label: 'Needs a look', step: shot.rehearsalState === 'stale' ? 'previs' : 'shots', tone: 'warning' };
  }
  if (shot.bestLayer === 'take') return { kind: 'done', label: 'Done', step: 'shots', tone: 'done' };
  if (shot.dots.take) return { kind: 'pick_take', label: 'Pick a take', step: 'shots', tone: 'active' };
  if (shot.takeJob) return { kind: 'failed', label: 'No take', step: 'shots', tone: 'warning' };
  if (shot.dots.keyframe) return { kind: 'make_take', label: 'Make a take', step: 'shots', tone: 'active' };
  if (shot.frameJob) return { kind: 'failed', label: 'No frame', step: 'shots', tone: 'warning' };
  if (shot.hasFrames) return { kind: 'pick_frame', label: 'Approve frame', step: 'shots', tone: 'active' };
  if (shot.cameraJob?.state === 'working') return { kind: 'working', label: shot.cameraJob.waitsForSet ? 'Waiting for the 3D set' : 'Setting up the camera', step: 'previs', tone: 'active' };
  if (!shot.plan?.action?.trim()) return { kind: 'describe', label: 'Describe', step: 'plan', tone: 'idle' };
  if (cameraSettled(shot)) return { kind: 'make_frame', label: 'Make a frame', step: 'shots', tone: 'active' };
  if (shot.withoutSet) return { kind: 'check_camera', label: 'Place it in the set', step: 'previs', tone: 'active' };
  if (cameraToApprove(shot)) return { kind: 'check_camera', label: 'Check camera', step: 'previs', tone: 'active' };
  if (shot.cameraJob) return { kind: 'failed', label: 'No camera', step: 'plan', tone: 'warning' };
  return { kind: 'set_camera', label: 'Set up camera', step: 'plan', tone: 'idle' };
}

export function shotBadge(shot: SceneShotEntry, hasDraftStill: boolean): string | null {
  const status = shotStatus(shot);
  if (status.tone === 'warning') return status.label;
  if (shot.bestLayer === 'take') return null;
  if (shot.dots.take) return 'Pick a take';
  if (shot.bestLayer === 'keyframe' || shot.dots.keyframe) return 'Frame';
  if (shot.hasFrames) return 'Not approved';
  if (shot.bestLayer === 'previs' || shot.rehearsalState === 'approved') return 'Camera';
  if (hasDraftStill || cameraToApprove(shot)) return 'Check camera';
  return shot.diagramUrl ? 'Diagram' : 'Sketch';
}
