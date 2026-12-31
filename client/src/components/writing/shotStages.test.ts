import { describe, expect, it } from 'vitest';
import type { SceneFlowEntry, SceneShotEntry } from './pipelineFlowModel';
import { nextShotInLine, shotStages, stageInHand } from './shotStages';

const shot = (id: string, fields: object = {}, dots: object = {}) => ({
  id, label: id, plan: { id, action: 'Waits.' }, rehearsalState: 'none', bestLayer: 'sketch', status: { state: 'draft' }, hasFrames: false,
  dots: { sketch: false, previs: false, keyframe: false, take: false, ...dots }, ...fields,
}) as unknown as SceneShotEntry;
const done = (id: string, fields: object = {}) => shot(id, { rehearsalState: 'approved', bestLayer: 'take', ...fields }, { keyframe: true, take: true });

describe('shot stages', () => {
  it('names the first stage that is missing as next', () => {
    expect(shotStages(shot('a'))).toEqual({ camera: 'next', frame: 'later', take: 'later' });
    expect(shotStages(shot('a', { rehearsalState: 'approved' }))).toEqual({ camera: 'done', frame: 'next', take: 'later' });
    expect(shotStages(shot('a', { rehearsalState: 'approved' }, { keyframe: true }))).toEqual({ camera: 'done', frame: 'done', take: 'next' });
    expect(shotStages(done('a'))).toEqual({ camera: 'done', frame: 'done', take: 'done' });
  });
  it('marks only what is older than the stage before it', () => {
    expect(shotStages(done('a', { behind: 'frame' }))).toEqual({ camera: 'done', frame: 'review', take: 'done' });
    expect(shotStages(done('a', { rehearsalState: 'stale' }))).toEqual({ camera: 'review', frame: 'done', take: 'done' });
  });
  it('asks nothing of an imported take', () => {
    expect(stageInHand(shot('a', { bestLayer: 'take' }, { take: true }))).toBeUndefined();
  });
  it('finds the next shot after this one, then from the start', () => {
    const scenes = [[shot('a'), done('b')], [done('c'), shot('d')]].map((shots, index) => ({ index, shots })) as unknown as SceneFlowEntry[];
    expect(nextShotInLine(scenes, 0, 'b')).toMatchObject({ sceneIndex: 1, planId: 'd', number: 2, stage: 'camera' });
    expect(nextShotInLine(scenes, 1, 'd')).toMatchObject({ sceneIndex: 0, planId: 'a' });
    expect(nextShotInLine([scenes[1]], 1, 'd')).toBeUndefined();
    expect(nextShotInLine(scenes, 0, 'b', ({ id }) => id === 'a')).toMatchObject({ planId: 'a' });
    expect(nextShotInLine(scenes, 0, 'b', ({ id }) => id === 'c')).toBeUndefined();
  });
});
