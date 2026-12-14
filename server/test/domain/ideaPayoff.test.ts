import { describe, expect, it } from 'vitest';
import { ideaFieldsSchema } from '../../src/domain/idea.js';

describe('idea fields', () => {
  it('keeps payoff and format notes separate from ending feel', () => {
    const parsed = ideaFieldsSchema.parse({ endingFeel: 'bittersweet', payoff: 'She forgives him', formatNotes: '30s vertical' });
    expect(parsed).toMatchObject({ endingFeel: 'bittersweet', payoff: 'She forgives him', formatNotes: '30s vertical' });
  });
});
