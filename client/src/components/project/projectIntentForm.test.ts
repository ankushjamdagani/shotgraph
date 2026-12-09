import { describe, expect, it } from 'vitest';
import { buildProjectIntent } from './projectIntentForm';

describe('buildProjectIntent', () => {
  const saved = { mode: 'narrative_film' as const, genre: 'Noir', tone: 'bleak', language: 'en', constraints: ['no gore'] };

  it('drops a cleared genre instead of keeping the saved one', () => {
    const intent = buildProjectIntent(saved, { mode: 'narrative_film', genre: '   ', language: 'en' });
    expect(intent).not.toHaveProperty('genre');
  });

  it('keeps fields the form does not edit and trims edited ones', () => {
    expect(buildProjectIntent(saved, { mode: 'documentary', genre: ' Drama ', language: ' hi ' })).toEqual({
      mode: 'documentary', genre: 'Drama', tone: 'bleak', language: 'hi', constraints: ['no gore'],
    });
  });

  it('defaults language and constraints', () => {
    expect(buildProjectIntent(undefined, { mode: 'animation', genre: '', language: '' })).toEqual({
      mode: 'animation', language: 'en', constraints: [],
    });
  });
});
