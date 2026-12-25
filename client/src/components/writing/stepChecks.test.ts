import { describe, expect, it } from 'vitest';
import { countWords, firstClosed, nextUp, openSteps, premiseReady, storyGap, type StepFacts } from './stepChecks';

const nothing: StepFacts = {
  hasStory: false, hasTreatment: false, hasScript: false,
  reach: [], hasPlannedScene: false, hasCut: false,
};
const words = (count: number) => Array.from({ length: count }, (_, i) => `word${i}`).join(' ');

describe('step checks', () => {
  it('counts words, not marks, and copes with languages that use no spaces', () => {
    expect(countWords(undefined)).toBe(0);
    expect(countWords('  … — ! ')).toBe(0);
    expect(countWords("A keeper hears the sea's answer.")).toBe(6);
    expect(countWords('灯台守は海の返事を聞く')).toBeGreaterThan(3);
  });
  it('needs a full premise', () => {
    expect(premiseReady('Arthur boards.')).toBe(false);
    expect(premiseReady('A lighthouse keeper hears the sea answer back.')).toBe(true);
  });
  it('names the first part a story is missing', () => {
    const story = { opening: words(10), middle: words(10), ending: words(5) };
    expect(storyGap(story)).toBeUndefined();
    expect(storyGap({ opening: '', middle: '', ending: '' })?.field).toBe('write-story-opening');
    expect(storyGap({ ...story, middle: ' ' })?.field).toBe('write-story-middle');
    expect(storyGap({ ...story, ending: '' })?.field).toBe('write-story-payoff');
    expect(storyGap({ ...story, opening: words(3) })?.todo).toContain('18 of 25 words');
  });
  it('keeps every step closed in an empty project', () => {
    expect(Object.values(openSteps(nothing))).toEqual(Array(7).fill(false));
  });
  it('opens steps in order', () => {
    const story = { ...nothing, hasStory: true };
    // The treatment is optional: a story written without one leaves it closed.
    expect(openSteps(story)).toMatchObject({ treatment: false, story: true, script: false });
    const script = { ...story, hasScript: true };
    expect(openSteps(script)).toMatchObject({ script: true, scene: false, edit: false });
    // A written script has scenes, but none of them is planned.
    expect(openSteps({ ...script, reach: [null, null] })).toMatchObject({ scene: false, previs: false, edit: false });
    const planned = { ...script, reach: ['shots', null] as StepFacts['reach'] };
    expect(openSteps(planned)).toMatchObject({ scene: true, previs: false, edit: false });
    // Edit does not wait for Previs.
    expect(openSteps({ ...planned, hasPlannedScene: true })).toMatchObject({ previs: false, takes: false, edit: true });
    // `filmFacts` reports a planned scene as open up to Takes.
    expect(openSteps({ ...planned, reach: ['takes', null], hasPlannedScene: true })).toMatchObject({ previs: true, takes: true, edit: true });
    expect(openSteps({ ...planned, reach: ['previs', null] })).toMatchObject({ previs: true, takes: false });
    expect(openSteps({ ...planned, reach: ['shots', 'takes'] })).toMatchObject({ previs: true, takes: true });
  });
  it('never closes a step that already holds work', () => {
    expect(openSteps({ ...nothing, hasStory: true, hasTreatment: true, hasScript: true, reach: ['takes'], hasCut: true })).toEqual(
      { story: true, treatment: true, script: true, scene: true, previs: true, takes: true, edit: true });
  });
  it('points at the first missing step', () => {
    const open = openSteps(nothing);
    expect(firstClosed('edit', open)).toBe('story');
    expect(firstClosed('takes', { ...open, story: true })).toBe('script');
    expect(firstClosed('takes', { ...open, story: true, script: true, scene: true })).toBe('previs');
    // A script can be there without a story.
    expect(firstClosed('takes', { ...open, script: true, scene: true, previs: true })).toBe('takes');
    // It comes before the story.
    expect(firstClosed('treatment', open)).toBe('treatment');
  });
  it('says what comes next, from the look to the last take', () => {
    const shot = (id: string, extra = {}) => ({ plan: { id, action: 'Waits.' }, rehearsalState: 'none', bestLayer: 'plan', dots: {}, ...extra });
    const film = (...shots: object[][]) => ({ scenes: shots.map((list, index) => ({ index, shots: list, uncoveredBeats: [] })) }) as unknown as Parameters<typeof nextUp>[1];
    const all = openSteps({ hasStory: true, hasTreatment: true, hasScript: true, reach: ['takes'], hasPlannedScene: true, hasCut: true });
    expect(nextUp(openSteps(nothing), film())).toMatchObject({ step: 'treatment' });
    expect(nextUp(openSteps({ ...nothing, hasTreatment: true }), film())).toMatchObject({ step: 'story' });
    expect(nextUp(openSteps({ ...nothing, hasStory: true }), film())).toMatchObject({ step: 'script' });
    expect(nextUp(openSteps({ ...nothing, hasStory: true, hasScript: true }), film([]))).toEqual({ step: 'scene', label: 'Plan the shots' });
    expect(nextUp(all, film([shot('a')], []))).toMatchObject({ step: 'scene', label: 'Plan 1 scene', scene: { index: 1 } });
    const settled = { rehearsalState: 'approved' };
    expect(nextUp(all, film([shot('a', settled)], [shot('b'), shot('c')]))).toMatchObject({ step: 'previs', label: 'Approve 2 cameras', planId: 'b' });
    expect(nextUp(all, film([shot('a', { ...settled, bestLayer: 'take' }), shot('b', settled)]))).toMatchObject({ step: 'takes', label: '1 take to make', planId: 'b' });
    expect(nextUp(all, film([shot('a', { ...settled, bestLayer: 'take' })]))).toBeUndefined();
  });
});
