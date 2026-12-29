import type { SceneFlowEntry, SceneShotEntry } from './pipelineFlowModel';
import { cameraSettled, cameraToApprove, cameraToSetUp, needsCamera, needsTake, outdatedCamera } from './sceneSteps';

type ShotJob = 'describe' | 'set-up-cameras' | 'approve-cameras' | 'check-cameras' | 'make-frames' | 'approve-frames' | 'make-takes' | 'pick-takes';

export type SceneJob =
  | { kind: 'plan'; planIds: [] }
  | { kind: 'cover'; planIds: []; lines: number }
  | { [K in ShotJob]: { kind: K; planIds: string[] } }[ShotJob];

function needsFrame(shot: SceneShotEntry): boolean {
  return Boolean(shot.plan) && cameraSettled(shot) && !shot.hasFrames && !shot.dots.keyframe && !shot.dots.take && shot.frameJob?.state !== 'working';
}

export function sceneJobs(scene: SceneFlowEntry): SceneJob[] {
  const { shots, uncoveredBeats } = scene;
  if (!shots.length) return [{ kind: 'plan', planIds: [] }];

  const jobs: SceneJob[] = [];
  const add = (kind: ShotJob, matches: (shot: SceneShotEntry) => boolean) => {
    const planIds = shots.flatMap((shot) => shot.plan && matches(shot) ? [shot.plan.id] : []);
    if (planIds.length) jobs.push({ kind, planIds });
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

export function runningWork(scene: SceneFlowEntry): { kind: 'cameras' | 'frames' | 'takes'; jobId?: string } | undefined {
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
  return { label, name: `${label} ${preposition} scene ${scene.index + 1}` };
}
