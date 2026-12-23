import { describe, expect, it } from 'vitest';
import { addSet, refreshLabel, type SuggestionBasis, type SuggestionSet } from './storySuggestionSets';

const basis: SuggestionBasis = { structure: 'three_act', feel: 'Tender', pace: '', idea: 'A baker.' };

describe('refreshLabel', () => {
  it('stays quiet while the stories fit', () => {
    expect(refreshLabel(undefined, basis)).toBeUndefined();
    expect(refreshLabel(basis, { ...basis, feel: 'Tender ' })).toBeUndefined();
  });

  it('names the one thing that changed', () => {
    expect(refreshLabel(basis, { ...basis, structure: 'slow_burn' })).toMatch(/^Refresh for .*slow burn/);
    expect(refreshLabel(basis, { ...basis, pace: 'Quick' })).toBe('Refresh for the new pace');
    expect(refreshLabel(basis, { ...basis, pace: 'Quick', feel: '' })).toBe('Refresh for your changes');
  });
});

it('keeps the newest ten sets', () => {
  const sets = Array.from({ length: 12 }, (_, i): SuggestionSet => ({ stories: [], basis: { ...basis, idea: String(i) } }));
  const kept = sets.reduce<SuggestionSet[]>(addSet, []);
  expect(kept.map((set) => set.basis.idea)).toEqual(['2', '3', '4', '5', '6', '7', '8', '9', '10', '11']);
});
