import { describe, expect, it } from 'vitest';
import { asksFor, mentionInProse } from '../../src/domain/proseIntent.js';
import { resolveCreativePlan } from '../../src/domain/creativePlan.js';
import { ProjectRegistry } from '../../src/services/projectRegistry.js';

const CARTOON = /\b(?:anime|animated|animation|cartoon)\b/i;

describe('mentionInProse', () => {
  it('counts plain mentions and rules out negated ones', () => {
    expect(mentionInProse('a hand-drawn cartoon world', CARTOON)).toBe(true);
    expect(mentionInProse('No aggressive bouncy cartoon motion', CARTOON)).toBe(false);
    expect(mentionInProse('shot live, not animated', CARTOON)).toBe(false);
    expect(mentionInProse('Animation: off', CARTOON)).toBe(false);
    expect(mentionInProse('Animation: yes', CARTOON)).toBe(true);
    expect(mentionInProse('a quiet street', CARTOON)).toBeUndefined();
  });

  it('treats STYLE.md negative constraint lines as ruled out', () => {
    expect(mentionInProse('- ❌ Cartoon proportions\n- ❌ Anime eyes', CARTOON)).toBe(false);
    expect(asksFor('- ❌ cartoon look\nA cartoon short for kids', CARTOON)).toBe(true);
  });

  it('does not carry a negation across a sentence break', () => {
    expect(asksFor('no rim light. deep focus throughout', /\bdeep\s+focus\b/i)).toBe(true);
    expect(asksFor('avoid deep focus', /\bdeep\s+focus\b/i)).toBe(false);
  });
});

describe('generated style guides keep their guards', () => {
  it('no preset STYLE.md relaxes a creative exclusion or flips deep focus, rim light or monochrome', async () => {
    const shot = { shotConcept: 'A man walks down a street' };
    const base = resolveCreativePlan(shot as never);
    for (const preset of await ProjectRegistry.listStylePresets()) {
      const { markdown } = ProjectRegistry.resolveCompositeStyle(preset);
      const plan = resolveCreativePlan({ ...shot, styleGuideMd: markdown } as never);
      expect({ preset: preset.id, lost: base.creativeExclusions.filter(item => !plan.creativeExclusions.includes(item)) }).toEqual({ preset: preset.id, lost: [] });
      expect({ preset: preset.id, deepFocus: plan.deepFocus, allowRimLight: plan.allowRimLight, monochrome: plan.monochrome })
        .toEqual({ preset: preset.id, deepFocus: base.deepFocus, allowRimLight: base.allowRimLight, monochrome: base.monochrome });
    }
  });
});
