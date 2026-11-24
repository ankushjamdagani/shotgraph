import { describe, expect, it } from 'vitest';
import { ASPECT_RATIOS, canonicalAspectRatio, effectiveShotAspectRatio } from '../../src/domain/aspectRatio.js';
import { PromptSynthesizerInputSchema, skillPromptSynthesizer } from '../../src/skills/prompt/skillPromptSynthesizer.js';

describe('Shot aspect ratio consistency', () => {
  it.each([
    ['9:16 Vertical', '9:16'], ['16:9 Cinema', '16:9'], ['2.39:1 Anamorphic', '2.39:1'],
    ['4:3 Academy', '4:3'], ['1:1 Square', '1:1'], [' 9:16 ', '9:16'],
  ])('recognizes legacy value %s', (value, expected) => expect(canonicalAspectRatio(value)).toBe(expected));
  it('inherits the project and rejects unsupported values without corrupting the fallback', () => {
    expect(effectiveShotAspectRatio(undefined, '16:9')).toBe('16:9');
    expect(effectiveShotAspectRatio('4:3 Academy', '9:16')).toBe('4:3');
    expect(effectiveShotAspectRatio('bogus', '1:1')).toBe('1:1');
    expect(canonicalAspectRatio('9:160')).toBeUndefined();
  });
  it.each(ASPECT_RATIOS)('synthesizes %s without silently substituting square dimensions', async aspectRatio => {
    const input = PromptSynthesizerInputSchema.parse({ shotConcept: 'A birthday candle', aspectRatio });
    const result = await skillPromptSynthesizer.execute(input, { projectRoot: '/tmp/birthday' });
    expect(result.aspectRatioFlag).toBe(`--ar ${aspectRatio}`);
    expect(result.technicalParameters.aspectRatio).toBe(aspectRatio);
    const [width, height] = aspectRatio.split(':').map(Number);
    expect(result.technicalParameters.width / result.technicalParameters.height).toBeCloseTo(width / height, 2);
  });
});
