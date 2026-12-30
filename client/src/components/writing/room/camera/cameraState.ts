import { setHasPlan } from '../../../../../../server/src/domain/builtPlace';
import { shotPlaceId } from '../../../../../../server/src/domain/assets';
import { cameraInUseOf, planChanges, setVersionSeen } from '../../../../../../server/src/domain/shotCameras';
import { needsNoCamera } from '../../../../../../server/src/domain/shotSpec';
import type { FilmProject, VersionNode } from '../../../../types';
import { isActiveProjectJob, type ProjectJob } from '../../../activity/projectJobs';
import type { SceneShotEntry } from '../../pipelineFlowModel';

/** The place a shot plays in, as far as its 3D set goes. */
export interface CameraPlace { locationId?: string; name?: string }

export type CameraStepState =
  | { kind: 'no-camera-needed' }
  | { kind: 'no-set'; place: CameraPlace; /** There is a set, but no camera can be placed in it. */ again?: true }
  | { kind: 'making-set'; place: CameraPlace; jobId?: string; words?: string; /** This shot's camera is set up as soon as the set is there. */ follows: boolean }
  | { kind: 'set-failed'; place: CameraPlace; error?: string }
  | { kind: 'setting-up'; jobId?: string }
  | { kind: 'failed'; error?: string }
  /** There is a set, and nobody has asked for a camera in it yet. */
  | { kind: 'not-set-up'; place: CameraPlace }
  | { kind: 'ready' | 'plan-changed' | 'set-changed' | 'done' };

/**
 * What the Camera step shows for one shot. Whether a camera is being made is the job's answer (`shot.cameraJob`), never
 * the camera's own `making`: a server that stopped leaves that behind.
 */
export function cameraStepState({ project, scene, previs, shot, jobs = [] }: {
  project: FilmProject; scene: VersionNode; previs: VersionNode | undefined; shot: SceneShotEntry; jobs?: readonly ProjectJob[];
}): CameraStepState {
  const plan = shot.plan;
  if (!plan || plan.noCamera) return { kind: 'no-camera-needed' };

  // A plan that needs no camera by itself does not hide one somebody worked on.
  const camera = previs && cameraInUseOf(project, previs, plan.id);
  if (camera && shot.rehearsalState !== 'none' && !shot.emptyCamera) {
    if (planChanges(camera, plan).length) return { kind: 'plan-changed' };
    if (shot.rehearsalState === 'approved' && previs.previsShots?.[plan.id]?.approved === camera.id) return { kind: 'done' };
    const set = camera.stagedIn && project.builtPlaces?.[camera.stagedIn.placeId];
    return { kind: set && setVersionSeen(camera) !== set.versionId ? 'set-changed' : 'ready' };
  }
  if (needsNoCamera(plan)) return { kind: 'no-camera-needed' };
  const waits = shot.cameraJob?.state === 'working' && shot.cameraJob.waitsForSet;
  if (shot.cameraJob?.state === 'working' && !waits) return { kind: 'setting-up', jobId: shot.cameraJob.jobId };

  const locationId = shotPlaceId(project, scene, plan) || undefined;
  const asset = locationId ? project.assets?.[locationId] : undefined;
  const place = { locationId, name: asset?.name };
  const set = asset?.builtPlaceId ? project.builtPlaces?.[asset.builtPlaceId] : undefined;
  const job = jobs
    .filter((item) => item.registry === 'place' && locationId && item.assetIds?.includes(locationId))
    .sort((a, b) => b.startedAt - a.startedAt)[0];
  const running = job && isActiveProjectJob(job) ? job : undefined;
  // Cancelling takes this shot out of the wait; the set itself goes on while anybody else wants it.
  if (waits) return { kind: 'making-set', place, jobId: shot.cameraJob!.jobId, words: running?.title?.split(': ').at(-1), follows: true };
  const usable = setHasPlan(set);
  if (!usable) {
    if (running) return { kind: 'making-set', place, jobId: running.id, words: running.title?.split(': ').at(-1), follows: false };
    if (job?.status === 'failed') return { kind: 'set-failed', place, error: job.error };
    return { kind: 'no-set', place, ...(set ? { again: true as const } : {}) };
  }
  if (shot.cameraJob?.state === 'failed') return { kind: 'failed', error: shot.cameraJob.error };
  return { kind: 'not-set-up', place };
}
