import { describe, expect, it } from 'vitest';
import { creativeBriefSchema, readBrief } from '../../src/domain/creativeBrief.js';

describe('creative brief', () => {
  const project = { targetDurationSec: 45, projectIntent: { language: 'en', genre: 'Drama' } };

  it('seeds legacy choices and preserves cleared fields on subsequent reads', () => {
    expect(readBrief(project, {}, { mood: 'Quiet' })).toEqual(
      expect.objectContaining({
        genre: 'Drama',
        mood: 'Quiet',
        language: 'en',
        durationSec: 45,
      }),
    );
    expect(readBrief(project, { creativeBrief: {} }, { mood: 'Quiet' })).toEqual({});
  });

  it('snapshots the idea for new stories and keeps variations independent', () => {
    const idea = { creativeBrief: { genre: 'Mystery', durationSec: 90 } };
    const story = { creativeBrief: creativeBriefSchema.parse(readBrief(project, idea)) };
    idea.creativeBrief.genre = 'Adventure';
    const copy = creativeBriefSchema.parse(readBrief(project, story));
    copy.durationSec = 120;
    expect(story.creativeBrief).toEqual({ genre: 'Mystery', durationSec: 90 });
    expect(readBrief(project, idea).genre).toBe('Adventure');
  });

  it('keeps production settings out and validates duration and language', () => {
    for (const invalid of [
      { fps: 24 },
      { aspectRatio: '9:16' },
      { durationSec: 0 },
      { durationSec: 86401 },
      { language: 'x' },
    ]) {
      expect(creativeBriefSchema.safeParse(invalid).success).toBe(false);
    }
  });
});
