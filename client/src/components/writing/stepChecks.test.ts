import { describe, expect, it } from 'vitest';
import { countWords, firstClosed, nextUp, openSteps, premiseReady, storyGap, toMakeItems, type StepFacts } from './stepChecks';

const nothing: StepFacts = {
  hasStory: false, hasTreatment: false, hasScript: false,
  hasShots: false, hasPlannedScene: false, hasCut: false,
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
    expect(Object.values(openSteps(nothing))).toEqual(Array(5).fill(false));
  });
  it('opens steps in order', () => {
    const story = { ...nothing, hasStory: true };
    // The treatment is optional: a story written without one leaves it closed.
    expect(openSteps(story)).toMatchObject({ treatment: false, story: true, script: false });
    const script = { ...story, hasScript: true };
    expect(openSteps(script)).toMatchObject({ script: true, scene: false, edit: false });
    const planning = { ...script, hasShots: true };
    expect(openSteps(planning)).toMatchObject({ scene: true, edit: false });
    expect(openSteps({ ...planning, hasPlannedScene: true }).edit).toBe(true);
  });
  it('never closes a step that already holds work', () => {
    expect(openSteps({ ...nothing, hasStory: true, hasTreatment: true, hasScript: true, hasShots: true, hasCut: true })).toEqual(
      { story: true, treatment: true, script: true, scene: true, edit: true });
  });
  it('points at the first missing step', () => {
    const open = openSteps(nothing);
    expect(firstClosed('edit', open)).toBe('story');
    expect(firstClosed('edit', { ...open, story: true })).toBe('script');
    expect(firstClosed('edit', { ...open, story: true, script: true })).toBe('scene');
    // A script can be there without a story.
    expect(firstClosed('edit', { ...open, script: true, scene: true })).toBe('edit');
    // It comes before the story.
    expect(firstClosed('treatment', open)).toBe('treatment');
  });
  it('says what comes next, from the look to the last take', () => {
    const shot = (id: string, extra = {}) => ({ plan: { id, action: 'Waits.' }, rehearsalState: 'none', bestLayer: 'plan', dots: {}, ...extra });
    const film = (...shots: object[][]) => ({ scenes: shots.map((list, index) => ({ index, shots: list, uncoveredBeats: [] })) }) as unknown as Parameters<typeof nextUp>[1];
    const all = openSteps({ hasStory: true, hasTreatment: true, hasScript: true, hasShots: true, hasPlannedScene: true, hasCut: true });
    expect(nextUp(openSteps(nothing), film())).toMatchObject({ step: 'treatment' });
    expect(nextUp(openSteps({ ...nothing, hasTreatment: true }), film())).toMatchObject({ step: 'story' });
    expect(nextUp(openSteps({ ...nothing, hasStory: true }), film())).toMatchObject({ step: 'script' });
    expect(nextUp(openSteps({ ...nothing, hasStory: true, hasScript: true }), film([]))).toEqual({ step: 'scene', label: 'Plan the shots' });
    expect(nextUp(all, film([shot('a')], []))).toMatchObject({ step: 'scene', label: 'Plan the shots', scene: { index: 1 } });
    // Next says what the button of the scene says; the list counts over the whole film.
    const uncovered = film([shot('a')], []);
    uncovered.scenes[0].uncoveredBeats = [{ id: 'line' }] as never;
    expect(toMakeItems(all, uncovered).map((item) => item.label)).toEqual(['Cover 1 script line', 'Plan 1 scene', '1 camera to finish', '1 take to make']);
    const settled = { rehearsalState: 'approved' };
    expect(nextUp(all, film([shot('a', settled)], [shot('b'), shot('c')]))).toMatchObject({ step: 'scene', label: 'Set up 2 cameras', planId: 'b' });
    expect(nextUp(all, film([shot('a', { ...settled, bestLayer: 'take', dots: { take: true } }), shot('b', settled)]))).toMatchObject({ step: 'scene', label: 'Make 1 frame', planId: 'b' });
    expect(nextUp(all, film([shot('a', { ...settled, bestLayer: 'take', dots: { take: true } })]))).toBeUndefined();
  });
});
