import { describe, expect, it } from 'vitest';
import { createAppliedDrafts } from './useSkillGeneration';

describe('createAppliedDrafts', () => {
  const draftA = 'a'.repeat(32);
  const draftB = 'b'.repeat(32);
  const draftC = 'c'.repeat(32);

  it('supports add, set, and clear while validating 32-hex draft ids', () => {
    const drafts = createAppliedDrafts();
    expect(drafts.list()).toEqual([]);

    drafts.add(undefined);
    drafts.add('not-hex');
    drafts.add(draftA);
    drafts.add(draftA);
    drafts.add(draftB);
    expect(drafts.list()).toEqual([draftA, draftB]);

    // Regenerating the whole draft replaces prior accumulated drafts
    drafts.set(draftC);
    expect(drafts.list()).toEqual([draftC]);

    // Adding partial refinements appends without duplicating
    drafts.add(draftB);
    expect(drafts.list()).toEqual([draftC, draftB]);

    // Replacing with a missing draftId clears stale prior ids rather than keeping them
    drafts.set(undefined);
    expect(drafts.list()).toEqual([]);

    drafts.add(draftA);
    drafts.clear();
    expect(drafts.list()).toEqual([]);
  });
});
