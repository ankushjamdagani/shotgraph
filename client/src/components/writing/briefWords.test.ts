import { describe, expect, it } from 'vitest';
import { articleFor, briefWords, parseBriefField, parseRuntime, runtimeWords, storyDifferences } from './briefWords';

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
  it('writes formats and genres inside a sentence', () => {
    expect(briefWords('mode', 'music_video')).toBe('music video');
    expect(briefWords('genre', 'Dry comedy')).toBe('dry comedy');
    expect(briefWords('genre', 'LGBTQ romance')).toBe('LGBTQ romance');
    expect(briefWords('language', 'Hindi')).toBe('Hindi');
  });
  it('picks the article', () => {
    expect(['30-second', '80-second', '8-second', '11-second', '18-second', 'animation', 'mystery'].map(articleFor))
      .toEqual(['A', 'An', 'An', 'An', 'An', 'An', 'A']);
  });
  it('lists only what a Story really changes', () => {
    expect(storyDifferences({ durationSec: 30, genre: 'Mystery' }, { durationSec: 60, genre: 'Mystery', rules: 'One location' }))
      .toEqual(['durationSec', 'rules']);
  });
  it('checks values before they are saved', () => {
    expect(parseBriefField('genre', '  ')).toEqual({});
    expect(parseBriefField('durationSec', 'soon').error).toMatch(/45 seconds/);
    expect(parseBriefField('language', 'x').error).toBeTruthy();
    expect(parseBriefField('mode', 'narrative_film')).toEqual({ value: 'narrative_film' });
  });
});
