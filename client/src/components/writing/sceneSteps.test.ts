import { describe, expect, it } from 'vitest';
import type { SceneFlowEntry, SceneShotEntry } from './pipelineFlowModel';
import { needsCamera, needsTake, sceneGap, sceneOpens, sceneReach, shotMarks, shotNow } from './sceneSteps';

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

describe('shotNow', () => {
  it.each([
    ['shots', shot('a', { plan: { id: 'a', action: '  ' }, bestLayer: 'take' })],
    ['previs', shot('a')],
    ['previs', shot('a', { rehearsalState: 'draft', hasFrames: true })],
    ['previs', shot('a', { rehearsalState: 'stale', dots: { take: true } })],
    ['takes', shot('a', { rehearsalState: 'draft', bestLayer: 'take' })],
    ['takes', shot('a', { rehearsalState: 'approved' })],
    ['takes', shot('a', { plan: { id: 'a', action: 'Ring', noCamera: true } })],
    ['takes', shot('a', { hasFrames: true })],
    ['takes', shot('a', { dots: { keyframe: true } })],
    ['takes', shot('a', { dots: { take: true } })],
  ])('places the shot in %s', (step, entry) => {
    expect(shotNow(entry)).toBe(step);
  });
});

describe('shotMarks', () => {
  it.each([
    [shot('a', { plan: { id: 'a', action: ' ' } }), false, false, false],
    [shot('a', { rehearsalState: 'draft' }), true, false, false],
    [shot('a', { rehearsalState: 'approved' }), true, true, false],
    [shot('a', { plan: { id: 'a', action: 'Ring', noCamera: true } }), true, true, false],
    [shot('a', { dots: { take: true } }), true, false, false],
  ])('marks the completed work for %j', (entry, described, camera, take) => {
    expect(shotMarks(entry)).toEqual({ described, camera, take });
    expect(needsCamera(entry)).toBe(!camera);
    expect(needsTake(entry)).toBe(!take);
  });

  it('asks nothing more of a chosen import whose camera was never set up', () => {
    const entry = shot('a', { plan: { id: 'a', action: '' }, bestLayer: 'take', dots: { take: true } });
    expect(shotMarks(entry)).toEqual({ described: true, camera: true, take: true });
    expect(needsCamera(entry)).toBe(false);
    expect(needsTake(entry)).toBe(false);
  });
});

it('goes to the requested card job even when an earlier shot has other gaps', () => {
  const entry = scene([shot('a', { plan: { id: 'a', action: '' } }), shot('b', { dots: { take: true } })], { uncoveredBeats: [line] });
  expect(sceneGap(entry, 'shots', 'cover')).toEqual({ todo: 'Scene 1: 1 script line has no shot.' });
  expect(sceneGap(entry, 'takes', 'pick-takes')).toEqual({ planId: 'b', todo: 'Pick a take for shot 2 of scene 1.' });
});
