import { describe, expect, it } from 'vitest';
import { briefChanges } from './briefChanges';

describe('briefChanges', () => {
  it('keeps only what differs from the Idea', () => {
    expect(briefChanges({ genre: 'Mystery', durationSec: 30 }, { genre: 'Mystery', durationSec: 60 })).toEqual({ durationSec: 60 });
  });
  it('treats a cleared field as following the Idea', () => {
    expect(briefChanges({ genre: 'Mystery' }, { genre: '' })).toEqual({});
    expect(briefChanges({ genre: 'Mystery' }, {})).toEqual({});
  });
});
