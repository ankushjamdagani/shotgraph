import { describe, expect, it } from 'vitest';
import { scriptCharacters } from './scriptCharacters';

describe('scriptCharacters', () => {
  const cast = [
    { name: 'Arthur', role: 'Stiff, perfectionist lighthouse keeper' },
    { name: 'Barnaby', role: 'Unbothered tabby who steals the last match' },
  ];

  it('folds the Idea protagonist into the Story character it describes, not a second person', () => {
    const result = scriptCharacters({ nameOrRole: 'A stiff, perfectionist lighthouse keeper', want: 'Light the lamp on time', flaw: 'Rigid' }, cast, []);
    expect(result.map(character => character.name)).toEqual(['Arthur', 'Barnaby']);
    expect(result[0]!.description).toBe('Stiff, perfectionist lighthouse keeper · Want: Light the lamp on time · Flaw: Rigid');
  });

  it('falls back to the Story lead when nothing matches, and keeps the protagonist alone when there is no Story cast', () => {
    expect(scriptCharacters({ nameOrRole: 'The hero', want: 'Win' }, cast, [])[0]).toMatchObject({ name: 'Arthur', description: expect.stringContaining('Want: Win') });
    expect(scriptCharacters({ nameOrRole: 'The hero' }, [], [])).toEqual([{ name: 'The hero', description: 'Protagonist' }]);
  });

  it('merges a character asset into the cast member of the same name and appends the rest', () => {
    const result = scriptCharacters(undefined, cast, [
      { id: 'asset_a', name: 'arthur', coreDescription: 'Tall, grey moustache' },
      { id: 'asset_g', name: 'Gull', coreDescription: 'Herring gull' },
    ]);
    expect(result).toEqual([
      { id: 'asset_a', name: 'Arthur', description: 'Tall, grey moustache' },
      { name: 'Barnaby', description: 'Unbothered tabby who steals the last match' },
      { id: 'asset_g', name: 'Gull', description: 'Herring gull' },
    ]);
  });
});
