import { describe, expect, it } from 'vitest';
import { inferAspectRatio } from './inferAspectRatio';

describe('inferAspectRatio', () => {
  it("returns '9:16' for vertical/short-form keywords (case-insensitive, whole words)", () => {
    expect(inferAspectRatio('A quick Instagram Reels promo')).toBe('9:16');
    expect(inferAspectRatio('TikTok dance transition')).toBe('9:16');
    expect(inferAspectRatio('YouTube Shorts explainer')).toBe('9:16');
    expect(inferAspectRatio('VERTICAL product showcase')).toBe('9:16');
    expect(inferAspectRatio('Instagram ad for sneakers')).toBe('9:16');
  });

  it("returns '16:9' for widescreen/cinematic keywords (case-insensitive, whole words)", () => {
    expect(inferAspectRatio('A short film about two strangers')).toBe('16:9');
    expect(inferAspectRatio('Sci-fi MOVIE opening')).toBe('16:9');
    expect(inferAspectRatio('Cinematic mountain sunrise')).toBe('16:9');
    expect(inferAspectRatio('Teaser trailer for a game')).toBe('16:9');
    expect(inferAspectRatio('Widescreen desert chase')).toBe('16:9');
    expect(inferAspectRatio('Rainy rooftop scene at night')).toBe('16:9');
  });

  it('matches whole words only and returns null when no keyword matches', () => {
    expect(inferAspectRatio('')).toBeNull();
    expect(inferAspectRatio('A love story about a filmmaker')).toBeNull();
    expect(inferAspectRatio('Beautiful scenery and portraits')).toBeNull();
    expect(inferAspectRatio('A short animation about coffee')).toBeNull();
    expect(inferAspectRatio('A portrait of two brothers, told in stories')).toBeNull();
  });
});
