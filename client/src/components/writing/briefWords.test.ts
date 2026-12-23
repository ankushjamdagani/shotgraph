import { describe, expect, it } from 'vitest';
import { articleFor, briefWords, clockWords, hasRule, parseBriefField, parseRuntime, runtimeWords, stepRuntime, storyDifferences, toggleRule } from './briefWords';

describe('brief wording', () => {
  it('reads runtimes the way people type them', () => {
    expect(['45', '45s', '45 sec', '45-second', '1 min', '1.5 minutes', '2:30', '1h'].map(parseRuntime))
      .toEqual([45, 45, 45, 45, 60, 90, 150, 3600]);
    expect(['', 'soon', '0', '-5', '90000', '1:75'].map(parseRuntime)).toEqual(Array(6).fill(undefined));
  });
  it('says runtimes in words that parse back', () => {
    expect([12.5, 30, 60, 90, 180, 7200].map(runtimeWords))
      .toEqual(['12.5-second', '30-second', '60-second', '90-second', '3-minute', '120-minute']);
    for (const sec of [12.5, 30, 60, 90, 180, 7200]) expect(parseRuntime(runtimeWords(sec))).toBe(sec);
  });
  it('writes kinds, styles and genres inside a sentence', () => {
    expect(briefWords('kind', 'Music video')).toBe('music video');
    expect(briefWords('style', '2D cartoon')).toBe('2D cartoon');
    expect(briefWords('genre', 'Dry comedy')).toBe('dry comedy');
    expect(briefWords('genre', 'LGBTQ romance')).toBe('LGBTQ romance');
    expect(briefWords('language', 'Hindi')).toBe('Hindi');
  });
  it('steps the length by more as it grows', () => {
    expect([undefined, 5, 30, 32, 60, 180].map((sec) => stepRuntime(sec, 1))).toEqual([30, 10, 35, 35, 75, 240]);
    expect([5, 30, 32, 60, 180, 240].map((sec) => stepRuntime(sec, -1))).toEqual([5, 25, 30, 55, 165, 180]);
    for (const sec of [5, 45, 90, 5400]) expect(parseRuntime(clockWords(sec))).toBe(sec);
  });
  it('picks the article', () => {
    expect(['30-second', '80-second', '8-second', '11-second', '18-second', 'animation', 'mystery'].map(articleFor))
      .toEqual(['A', 'An', 'An', 'An', 'An', 'An', 'A']);
  });
  it('lists only what a Story really changes', () => {
    expect(storyDifferences({ durationSec: 30, genre: 'Mystery' }, { durationSec: 60, genre: 'Mystery', rules: 'One location' }))
      .toEqual(['durationSec', 'rules']);
  });
  it('adds and removes rules without touching the others', () => {
    expect(toggleRule('', 'No dialogue')).toBe('No dialogue');
    expect(toggleRule('Shot in one take', 'No dialogue')).toBe('Shot in one take, No dialogue');
    expect(toggleRule('no dialogue, Shot in one take', 'No dialogue')).toBe('Shot in one take');
    expect(hasRule('One location,\nno dialogue', 'No dialogue')).toBe(true);
    expect(hasRule('No dialogue at night', 'No dialogue')).toBe(false);
  });
  it('checks values before they are saved', () => {
    expect(parseBriefField('genre', '  ')).toEqual({});
    expect(parseBriefField('durationSec', 'soon').error).toMatch(/45 seconds/);
    expect(parseBriefField('language', 'x').error).toBeTruthy();
    expect(parseBriefField('kind', 'Tone poem')).toEqual({ value: 'Tone poem' });
    expect(parseBriefField('style', ' anime ')).toEqual({ value: 'Anime' });
  });
});
