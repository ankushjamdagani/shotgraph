import { describe, it, expect } from 'vitest';
import { inferIdeaScale } from '../../src/domain/idea.js';

describe('inferIdeaScale', () => {
  it('infers multi_location for a highway chase', () => {
    expect(inferIdeaScale('A multi-vehicle highway chase between rival couriers at dusk.')).toBe('multi_location');
  });

  it('infers contained for a kitchen two-hander', () => {
    expect(inferIdeaScale('A tense kitchen two-hander between estranged siblings over dinner.')).toBe('contained');
  });

  it('infers expansive for an interstellar war', () => {
    expect(inferIdeaScale('An interstellar war between three galactic factions.')).toBe('expansive');
  });
});
