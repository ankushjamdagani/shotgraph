import { describe, expect, it } from 'vitest';
import {
  initialBoxState,
  resolveExpandedStory,
  shouldAutoFetchSuggestions,
  syncBoxKey,
} from './storySuggestionsState';
import type { DirectionOption } from './useStoryDirections';

const makeStory = (title: string): DirectionOption => ({
  id: title.length,
  title,
  summary: `${title} summary`,
  angle: `${title} angle`,
  synopsis: `${title} opening\n\n${title} middle`,
  payoff: `${title} ending`,
});

describe('storySuggestionsState', () => {
  it('opens by default on an unwritten story and stays closed on a written one', () => {
    expect(initialBoxState(0, false)).toEqual({ key: 0, open: true, showOnArrival: false });
    expect(initialBoxState(0, true)).toEqual({ key: 0, open: false, showOnArrival: false });
  });

  it('latches the open state per story key so typing does not close it', () => {
    const openEmpty = initialBoxState(1, false);
    expect(syncBoxKey(openEmpty, 1, true)).toBe(openEmpty);
    expect(syncBoxKey(openEmpty, 2, true)).toEqual({ key: 2, open: false, showOnArrival: false });
    expect(syncBoxKey({ key: 2, open: false, showOnArrival: false }, 3, false)).toEqual({
      key: 3,
      open: true,
      showOnArrival: false,
    });
  });

  it('keeps exactly one expanded story, defaulting to the first of each set', () => {
    const setA = [makeStory('One'), makeStory('Two'), makeStory('Three')];
    const setB = [makeStory('Four'), makeStory('Five')];

    expect(resolveExpandedStory(undefined, 1, [])).toBeUndefined();
    expect(resolveExpandedStory(undefined, 1, setA)).toBe(setA[0]);

    const picked = { key: 1, set: setA, story: setA[1] };
    expect(resolveExpandedStory(picked, 1, setA)).toBe(setA[1]);
    // Switching sets or stories resets expansion to the first story.
    expect(resolveExpandedStory(picked, 1, setB)).toBe(setB[0]);
    expect(resolveExpandedStory(picked, 2, setA)).toBe(setA[0]);
  });

  it('only auto-fetches when open, seen, ready, with a premise and no kept sets', () => {
    const base = { open: true, seen: true, ready: true, hasPremise: true, setsCount: 0, isGenerating: false };
    expect(shouldAutoFetchSuggestions(base)).toBe(true);
    expect(shouldAutoFetchSuggestions({ ...base, open: false })).toBe(false);
    expect(shouldAutoFetchSuggestions({ ...base, seen: false })).toBe(false);
    expect(shouldAutoFetchSuggestions({ ...base, ready: false })).toBe(false);
    expect(shouldAutoFetchSuggestions({ ...base, hasPremise: false })).toBe(false);
    expect(shouldAutoFetchSuggestions({ ...base, setsCount: 1 })).toBe(false);
    expect(shouldAutoFetchSuggestions({ ...base, isGenerating: true })).toBe(false);
  });
});
