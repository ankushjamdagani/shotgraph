import { needsNoCamera } from '../../../../server/src/domain/shotSpec';
import { listWords } from '../../services/cameraMoves';
import type { SceneFlowEntry, SceneShotEntry } from './pipelineFlowModel';
import { cameraSettled, cameraToApprove, cameraToSetUp, needsCamera, needsTake, outdatedCamera } from './sceneSteps';

type ShotJob = 'describe' | 'set-up-cameras' | 'approve-cameras' | 'check-cameras' | 'make-frames' | 'approve-frames' | 'make-takes' | 'pick-takes';

/** A 3D set that is made on the way to the cameras. */
export interface SetToMake { locationId: string; name: string }

export type SceneJob =
  | { kind: 'set-up-cameras'; planIds: string[]; sets?: SetToMake[] }
  | { kind: 'plan'; planIds: [] }
  | { kind: 'cover'; planIds: []; lines: number }
  | { [K in Exclude<ShotJob, 'set-up-cameras'>]: { kind: K; planIds: string[] } }[Exclude<ShotJob, 'set-up-cameras'>];

function needsFrame(shot: SceneShotEntry): boolean {
  return Boolean(shot.plan) && cameraSettled(shot) && !shot.hasFrames && !shot.dots.keyframe && !shot.dots.take && shot.frameJob?.state !== 'working';
}

/** The sets these shots need before a camera can be placed. */
export function setsToMake(shots: readonly SceneShotEntry[], planIds: readonly string[]): SetToMake[] {
  const missing = shots.flatMap(({ plan, place }) => plan && planIds.includes(plan.id) && place && !place.hasSet && !needsNoCamera(plan) ? [place] : []);
  return [...new Map(missing.map(({ locationId, name }) => [locationId, { locationId, name }])).values()];
}

export function sceneJobs(scene: SceneFlowEntry): SceneJob[] {
  const { shots, uncoveredBeats } = scene;
  if (!shots.length) return [{ kind: 'plan', planIds: [] }];

  const jobs: SceneJob[] = [];
  const add = (kind: ShotJob, matches: (shot: SceneShotEntry) => boolean) => {
    const planIds = shots.flatMap((shot) => shot.plan && matches(shot) ? [shot.plan.id] : []);
    if (!planIds.length) return;
    const sets = kind === 'set-up-cameras' ? setsToMake(shots, planIds) : [];
    jobs.push(sets.length ? { kind: 'set-up-cameras', planIds, sets } : { kind, planIds });
  };

  add('describe', (shot) => !shot.plan?.action.trim());
  if (uncoveredBeats.length) jobs.push({ kind: 'cover', planIds: [], lines: uncoveredBeats.length });
  add('set-up-cameras', (shot) => needsCamera(shot) && cameraToSetUp(shot) && shot.cameraJob?.state !== 'working');
  add('approve-cameras', (shot) => needsCamera(shot) && cameraToApprove(shot) && Boolean(shot.plan?.action.trim()));
  add('check-cameras', outdatedCamera);
  add('make-frames', needsFrame);
  add('approve-frames', (shot) => shot.hasFrames && !shot.dots.keyframe && !shot.dots.take);
  add('make-takes', (shot) => shot.dots.keyframe && !shot.dots.take && shot.takeJob?.state !== 'working');
  add('pick-takes', (shot) => shot.dots.take && needsTake(shot));
  return jobs;
}

export function runningWork(scene: SceneFlowEntry): { kind: 'sets' | 'cameras' | 'frames' | 'takes'; jobId?: string; set?: string } | undefined {
  const cameras = scene.shots.filter((shot) => shot.cameraJob?.state === 'working');
  if (cameras.length && cameras.every((shot) => shot.cameraJob!.waitsForSet)) {
    return { kind: 'sets', jobId: cameras[0].cameraJob!.jobId, set: cameras[0].place?.name };
  }
  for (const [kind, field] of [['cameras', 'cameraJob'], ['frames', 'frameJob'], ['takes', 'takeJob']] as const) {
    const job = scene.shots.find((shot) => shot[field]?.state === 'working')?.[field];
    if (job) return { kind, jobId: job.jobId };
  }
}

export function cardJobs(scene: SceneFlowEntry) {
  const jobs = sceneJobs(scene);
  return jobs.filter(({ kind }) => kind !== 'set-up-cameras' || !['describe', 'cover'].includes(jobs[0].kind));
}

export function jobLabel(job: SceneJob, scene: SceneFlowEntry) {
  if (job.kind === 'plan') {
    const label = scene.planning?.state === 'failed' ? 'Try again' : 'Plan the shots';
    return { label, name: label };
  }
  const count = job.kind === 'cover' ? job.lines : job.planIds.length;
  const [verb, noun, preposition] = {
    describe: ['Describe', 'shot', 'of'],
    cover: ['Cover', 'script line', 'of'],
    'set-up-cameras': ['Set up', 'camera', 'for'],
    'approve-cameras': ['Approve', 'camera', 'of'],
    'check-cameras': ['Check', 'camera', 'of'],
    'make-frames': ['Make', 'frame', 'for'],
    'approve-frames': ['Approve', 'frame', 'of'],
    'make-takes': ['Make', 'take', 'for'],
    'pick-takes': ['Pick', 'take', 'for'],
  }[job.kind];
  const label = `${verb} ${count} ${noun}${count === 1 ? '' : 's'}`;
  const of = `${preposition} scene ${scene.index + 1}`;
  if (job.kind === 'set-up-cameras' && job.sets) {
    const cameras = `${count} ${noun}${count === 1 ? '' : 's'}`;
    return {
      label: `Make ${job.sets.length === 1 ? 'the 3D set' : `${job.sets.length} 3D sets`}, then ${cameras}`,
      name: `Make the 3D ${job.sets.length === 1 ? 'set' : 'sets'} of ${listWords(job.sets.map(({ name }) => name))}, then ${cameras} ${of}`,
    };
  }
  return { label, name: `${label} ${of}` };
}
