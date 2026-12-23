import { describe, expect, it } from 'vitest';
import { countWords, firstClosed, openSteps, premiseReady, storyGap, type StepFacts } from './stepChecks';

const nothing: StepFacts = {
  hasStory: false, hasTreatment: false, hasScript: false, sceneCount: 0, shotCount: 0,
  hasDescribedShot: false, hasPrevis: false, hasApprovedCamera: false, hasShoot: false, hasCut: false,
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
    expect(openSteps({ ...script, sceneCount: 1 })).toMatchObject({ scene: true, previs: false, edit: false });
    const shot = { ...script, sceneCount: 1, shotCount: 1 };
    expect(openSteps(shot)).toMatchObject({ edit: true, previs: false, takes: false });
    expect(openSteps({ ...shot, hasDescribedShot: true })).toMatchObject({ previs: true, takes: false });
    expect(openSteps({ ...shot, hasApprovedCamera: true }).takes).toBe(true);
  });
  it('never closes a step that already holds work', () => {
    expect(openSteps({ ...nothing, hasStory: true, hasTreatment: true, hasScript: true, sceneCount: 2,
      shotCount: 1, hasPrevis: true, hasShoot: true })).toEqual(
      { story: true, treatment: true, script: true, scene: true, previs: true, takes: true, edit: true });
  });
  it('points at the first missing step', () => {
    const open = openSteps(nothing);
    expect(firstClosed('edit', open)).toBe('story');
    expect(firstClosed('takes', { ...open, story: true })).toBe('script');
    expect(firstClosed('takes', { ...open, story: true, script: true, scene: true })).toBe('previs');
    // It comes before the story.
    expect(firstClosed('treatment', open)).toBe('treatment');
  });
});
