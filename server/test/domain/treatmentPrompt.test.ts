import { describe, expect, it } from 'vitest';
import { treatmentFieldsSchema } from '../../src/domain/treatment.js';
import { describeTreatment, isBlackAndWhite, treatmentPhrases } from '../../src/domain/treatmentPrompt.js';

describe('treatment prompt words', () => {
  it('says nothing about fields that are not set', () => {
    expect(treatmentPhrases({})).toEqual([]);
    expect(describeTreatment({})).toBe('');
    expect(describeTreatment({ feel: 'Playful suspense' })).toBe('Feel: Playful suspense');
  });

  it('puts every set field into words', () => {
    const text = describeTreatment({
      feel: 'Playful suspense', lookPresetId: 'gritty-16mm', lookWords: 'Warm storybook realism', grain: 'moderate',
      haze: 'light_beams', lighting: 'Late sun', palette: ['#C8102E', '#F2E2C4'], pace: 'Quick cuts', avoid: ['neon'],
    });
    for (const words of ['Playful suspense', 'Warm storybook realism', 'moderate film grain', 'light beams through haze', 'Late sun', '#C8102E, #F2E2C4', 'Quick cuts', 'neon']) {
      expect(text).toContain(words);
    }
  });

  it('lets an explicit field replace what the preset brings', () => {
    expect(describeTreatment({ lookPresetId: 'warm-35mm-film' })).toContain('subtle film grain');
    const none = describeTreatment({ lookPresetId: 'warm-35mm-film', grain: 'none' });
    expect(none).toContain('clean image without film grain');
    expect(none).not.toContain('subtle film grain');
    expect(isBlackAndWhite({ lookPresetId: 'monochrome-silver' })).toBe(true);
    expect(isBlackAndWhite({ lookPresetId: 'monochrome-silver', palette: ['#C8102E'] })).toBe(false);
  });

  it('distinguishes None from not set', () => {
    expect(describeTreatment({ grain: 'none' })).toContain('clean image without film grain');
    expect(describeTreatment({ haze: 'none' })).toContain('clear air without haze');
  });

  it('writes black and white as one palette choice', () => {
    expect(describeTreatment({ palette: 'black_and_white' })).toContain('black-and-white');
    expect(isBlackAndWhite({ palette: 'black_and_white' })).toBe(true);
    expect(isBlackAndWhite({ lookWords: 'Grainy monochrome photography' })).toBe(true);
    expect(isBlackAndWhite({ lookWords: 'Monochrome photography', palette: ['#C8102E'] })).toBe(false);
    expect(isBlackAndWhite({})).toBe(false);
  });

  it('refuses retired fields and invalid palettes', () => {
    for (const invalid of [{ mood: 'x' }, { grainIntensity: 20 }, { monochrome: true }, { palette: [] }, { palette: ['red'] }, { palette: ['#111111', '#222222', '#333333', '#444444'] }]) {
      expect(treatmentFieldsSchema.safeParse(invalid).success).toBe(false);
    }
  });
});
