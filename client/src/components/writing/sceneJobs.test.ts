import { describe, expect, it } from 'vitest';
import type { SceneFlowEntry, SceneShotEntry } from './pipelineFlowModel';
import { cardJobs, jobLabel, runningWork, sceneJobs, type SceneJob } from './sceneJobs';

type Options = Partial<Omit<SceneShotEntry, 'plan' | 'dots'>> & {
  action?: string;
  noCamera?: boolean;
  keyframe?: boolean;
  take?: boolean;
};

const shot = (id: string, { action = 'Door opens', noCamera, keyframe = false, take = false, ...over }: Options = {}) =>
  ({ id: 'node-' + id, plan: { id, action, noCamera }, rehearsalState: 'none', bestLayer: 'slate',
    hasFrames: false, dots: { keyframe, take }, ...over }) as SceneShotEntry;
const scene = (shots: SceneShotEntry[], lines = 0) =>
  ({ shots, uncoveredBeats: Array.from({ length: lines }, (_, i) => ({ id: String(i), kind: 'dialogue' })) }) as SceneFlowEntry;

const approved = { rehearsalState: 'approved' } as const;
const working = { state: 'working' } as const;
const ready = (id: string) => shot(id, { ...approved, hasFrames: true, keyframe: true });

describe('sceneJobs', () => {
  it.each([
    [scene([]), [{ kind: 'plan', planIds: [] }]],
    [scene([shot('a', { ...approved, take: true, bestLayer: 'take' })]), []],
    [scene([shot('a', { noCamera: true })]), [{ kind: 'make-frames', planIds: ['a'] }]],
    [scene([shot('a', { noCamera: true, rehearsalState: 'draft' })]), [{ kind: 'make-frames', planIds: ['a'] }]],
    [scene([shot('a', { rehearsalState: 'draft', action: ' ' })]), [{ kind: 'describe', planIds: ['a'] }]],
    [scene([shot('a', { action: '' })]), [{ kind: 'describe', planIds: ['a'] }, { kind: 'set-up-cameras', planIds: ['a'] }]],
    [scene([shot('a', { take: true, bestLayer: 'take' })]), []],
    [scene([shot('a', { rehearsalState: 'draft', take: true, bestLayer: 'take' })]), []],
    // Only outdated cameras are left: the card must not say the scene is finished.
    [scene([shot('a', { rehearsalState: 'stale', hasFrames: true, keyframe: true, takeJob: working })]), [{ kind: 'check-cameras', planIds: ['a'] }]],
    [scene([shot('a', { rehearsalState: 'stale', take: true, bestLayer: 'take' })]), []],
    [scene([shot('a', { take: true })]), [{ kind: 'set-up-cameras', planIds: ['a'] }, { kind: 'pick-takes', planIds: ['a'] }]],
    [scene([shot('a', { cameraJob: working }), shot('b', { ...approved, frameJob: working }),
      shot('c', { ...approved, keyframe: true, takeJob: working })]), []],
  ])('lists open jobs for case %#', (entry, jobs) => {
    expect(sceneJobs(entry)).toEqual(jobs);
  });

  it('groups a mixed scene by job and keeps the shot order within each job', () => {
    expect(sceneJobs(scene([shot('a', { rehearsalState: 'draft' }), ready('d'), ready('b'), shot('c')]))).toEqual([
      { kind: 'set-up-cameras', planIds: ['c'] },
      { kind: 'approve-cameras', planIds: ['a'] },
      { kind: 'make-takes', planIds: ['d', 'b'] },
    ]);
  });

  it('orders the work from descriptions through take picks', () => {
    const shots = [
      shot('a', { ...approved, take: true, keyframe: true, hasFrames: true }),
      ready('b'),
      shot('c', { ...approved, hasFrames: true }),
      shot('d', approved),
      shot('e', { rehearsalState: 'draft' }),
      shot('f', { cameraJob: { state: 'failed' } }),
      shot('g', { rehearsalState: 'draft', action: ' ' }),
    ];
    expect(sceneJobs(scene(shots, 2))).toEqual([
      { kind: 'describe', planIds: ['g'] },
      { kind: 'cover', planIds: [], lines: 2 },
      { kind: 'set-up-cameras', planIds: ['f'] },
      { kind: 'approve-cameras', planIds: ['e'] },
      { kind: 'make-frames', planIds: ['d'] },
      { kind: 'approve-frames', planIds: ['c'] },
      { kind: 'make-takes', planIds: ['b'] },
      { kind: 'pick-takes', planIds: ['a'] },
    ]);
  });
});

describe('runningWork', () => {
  const cameras = shot('a', { cameraJob: working });
  const frames = shot('b', { frameJob: { ...working, jobId: 'f' } });
  const takes = shot('c', { takeJob: { ...working, jobId: 't' } });

  it.each([
    [[takes, frames, cameras], { kind: 'cameras' }],
    [[takes, frames], { kind: 'frames', jobId: 'f' }],
    [[takes], { kind: 'takes', jobId: 't' }],
    [[shot('a', { cameraJob: { state: 'failed' } })], undefined],
  ])('prioritizes cameras, then frames, then takes in case %#', (shots, expected) => {
    expect(runningWork(scene(shots))).toEqual(expected);
  });
});

describe('cardJobs', () => {
  it('waits for descriptions and coverage before setup but keeps later jobs', () => {
    const shots = [shot('a', { action: '' }), shot('b'), shot('c', { rehearsalState: 'draft' }), shot('d', approved), ready('e')];
    const kinds = (entry: SceneFlowEntry) => cardJobs(entry).map((job) => job.kind);
    const later = ['approve-cameras', 'make-frames', 'make-takes'];
    expect(kinds(scene(shots, 2))).toEqual(['describe', 'cover', ...later]);
    expect(kinds(scene(shots))).toEqual(['describe', ...later]);
    expect(kinds(scene(shots.slice(1), 2))).toEqual(['cover', ...later]);
    expect(kinds(scene(shots.slice(1)))).toEqual(['set-up-cameras', ...later]);
  });
});

describe('jobLabel', () => {
  const entry = { ...scene([]), index: 2 };
  it('only offers to retry a failed plan', () => {
    const plan = sceneJobs(entry)[0];
    expect(jobLabel(plan, entry)).toEqual({ label: 'Plan the shots', name: 'Plan the shots' });
    expect(jobLabel(plan, { ...entry, planning: { state: 'failed' } })).toEqual({ label: 'Try again', name: 'Try again' });
  });

  it.each<[SceneJob, string, string]>([
    [{ kind: 'describe', planIds: ['a'] }, 'Describe 1 shot', 'of'],
    [{ kind: 'cover', lines: 2, planIds: [] }, 'Cover 2 script lines', 'of'],
    [{ kind: 'set-up-cameras', planIds: ['a'] }, 'Set up 1 camera', 'for'],
    [{ kind: 'approve-cameras', planIds: Array(12).fill('a') }, 'Approve 12 cameras', 'of'],
    [{ kind: 'make-frames', planIds: ['a', 'b'] }, 'Make 2 frames', 'for'],
    [{ kind: 'approve-frames', planIds: ['a'] }, 'Approve 1 frame', 'of'],
    [{ kind: 'make-takes', planIds: ['a'] }, 'Make 1 take', 'for'],
    [{ kind: 'pick-takes', planIds: ['a', 'b'] }, 'Pick 2 takes', 'for'],
  ])('names %s', (job, label, prep) => {
    expect(jobLabel(job, entry)).toEqual({ label, name: `${label} ${prep} scene 3` });
  });
});

describe('3D sets on the way to the cameras', () => {
  const at = (name: string, hasSet = false) => ({ place: { locationId: name, name, hasSet } });

  it('names the sets that are missing, once each, and none for a shot without a camera', () => {
    const entry = { ...scene([shot('a', at('Pier')), shot('b', at('Pier')), shot('c', at('Yard', true)), shot('d', { ...at('Road'), noCamera: true })]), index: 0 };
    const [job] = sceneJobs(entry);
    expect(job).toEqual({ kind: 'set-up-cameras', planIds: ['a', 'b', 'c'], sets: [{ locationId: 'Pier', name: 'Pier' }] });
    expect(jobLabel(job, entry)).toEqual({ label: 'Make the 3D set, then 3 cameras', name: 'Make the 3D set of Pier, then 3 cameras for scene 1' });
  });

  it('says that a set is being made while every camera waits for one', () => {
    const waits = shot('a', { ...at('Pier'), cameraJob: { ...working, jobId: 'b', waitsForSet: true } });
    expect(runningWork(scene([waits]))).toEqual({ kind: 'sets', jobId: 'b', set: 'Pier' });
    expect(runningWork(scene([waits, shot('b', { cameraJob: { ...working, jobId: 'b' } })]))).toMatchObject({ kind: 'cameras' });
  });

  it('leads to a camera from before the set instead of approving it', () => {
    expect(sceneJobs(scene([shot('a', { rehearsalState: 'draft', withoutSet: true })]))).toEqual([{ kind: 'check-cameras', planIds: ['a'] }]);
  });
});
