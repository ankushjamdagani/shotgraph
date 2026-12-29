import { describe, expect, it } from 'vitest';
import type { SceneFlowEntry, SceneShotEntry } from './pipelineFlowModel';
import { runningWork, sceneJobs } from './sceneJobs';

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
