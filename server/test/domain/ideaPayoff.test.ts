import { describe, expect, it } from 'vitest';
import { ideaFieldsSchema } from '../../src/domain/idea.js';

describe('idea fields', () => {
  it('validates the six canonical Idea fields', () => {
    const parsed = ideaFieldsSchema.parse({
      pitch: 'A night courier finds a lost robot dog.',
      logLine: 'A courier risks curfew to return a lost robot dog.',
      dramaticQuestion: 'Will Mara risk her livelihood to keep the dog safe?',
      payoff: 'She forgives him',
      formatNotes: '30s vertical',
      tags: ['sci-fi', 'short'],
    });
    expect(parsed).toEqual({
      pitch: 'A night courier finds a lost robot dog.',
      logLine: 'A courier risks curfew to return a lost robot dog.',
      dramaticQuestion: 'Will Mara risk her livelihood to keep the dog safe?',
      payoff: 'She forgives him',
      formatNotes: '30s vertical',
      tags: ['sci-fi', 'short'],
    });
  });
});
