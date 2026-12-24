import { describe, expect, it } from 'vitest';
import type { SceneFlowEntry, SceneShotEntry } from './pipelineFlowModel';
import { sceneGap, sceneOpens, sceneReach } from './sceneSteps';

const shot = (id: string, over: Record<string, unknown> = {}) =>
  ({ id, plan: { id, action: 'Door opens', notes: '' }, rehearsalState: 'none', bestLayer: 'slate', hasFrames: false, ...over,
    dots: { sketch: false, previs: false, keyframe: false, take: false, ...(over.dots as object) } }) as unknown as SceneShotEntry;
const scene = (shots: SceneShotEntry[], over: Partial<SceneFlowEntry> = {}) =>
  ({ index: 0, shots, uncoveredBeats: [], ...over }) as unknown as SceneFlowEntry;
const line = { id: 'b', kind: 'dialogue' } as unknown as SceneFlowEntry['uncoveredBeats'][number];

describe('sceneReach', () => {
  it.each([
    [null, scene([])],
    [null, scene([], { planning: { state: 'failed', error: 'No answer.' } })],
    ['shots', scene([], { planning: { state: 'working' } })],
    ['shots', scene([shot('a')])],
    ['previs', scene([shot('a', { cameraJob: { state: 'working' } })])],
    ['previs', scene([shot('a'), shot('b', { rehearsalState: 'draft' })])],
    ['shots', scene([shot('a', { cameraJob: { state: 'failed' } })])],
    ['previs', scene([shot('a', { plan: { id: 'a', action: 'Ring', noCamera: true } })])],
    ['takes', scene([shot('a'), shot('b', { hasFrames: true })])],
    ['takes', scene([shot('a', { dots: { take: true } })])],
  ])('is %s', (reach, entry) => {
    expect(sceneReach(entry)).toBe(reach);
  });
});

describe('sceneOpens', () => {
  it('opens every step once the shots are planned', () => {
    expect(sceneOpens(scene([shot('a')]))).toBe('takes');
    expect(sceneOpens(scene([]))).toBeNull();
    expect(sceneOpens(scene([], { planning: { state: 'working' } }))).toBe('shots');
  });
  it('waits for a description and for every line, but keeps what holds work', () => {
    const bare = shot('b', { plan: { id: 'b', action: ' ' } });
    expect(sceneOpens(scene([shot('a'), bare]))).toBe('shots');
    expect(sceneOpens(scene([shot('a')], { uncoveredBeats: [line] }))).toBe('shots');
    expect(sceneOpens(scene([shot('a', { rehearsalState: 'draft' }), bare]))).toBe('previs');
  });
});

describe('sceneGap', () => {
  it('names the first shot that is not finished in the step', () => {
    const shots = [shot('a'), shot('b', { plan: { id: 'b', action: ' ' }, rehearsalState: 'approved' })];
    expect(sceneGap(scene(shots), 'shots')).toEqual({ planId: 'b', todo: 'Describe shot 2 of scene 1.' });
    expect(sceneGap(scene(shots), 'previs')).toEqual({ planId: 'a', todo: 'Approve the camera of shot 1 of scene 1.' });
    expect(sceneGap(scene(shots), 'takes')?.planId).toBe('a');
  });
  it('asks for shots, and for lines nobody covers', () => {
    expect(sceneGap(scene([]), 'shots')?.todo).toBe('Scene 1 has no shots yet.');
    expect(sceneGap(scene([shot('a')], { uncoveredBeats: [line] }), 'shots')?.todo).toBe('Scene 1: 1 script line has no shot.');
  });
  it('has nothing left in a finished step', () => {
    expect(sceneGap(scene([shot('a')]), 'shots')).toBeUndefined();
    expect(sceneGap(scene([shot('a', { rehearsalState: 'approved' })]), 'previs')).toBeUndefined();
    expect(sceneGap(scene([shot('a', { plan: { id: 'a', action: 'Ring', noCamera: true } })]), 'previs')).toBeUndefined();
    expect(sceneGap(scene([shot('a', { bestLayer: 'take' })]), 'takes')).toBeUndefined();
  });
});
