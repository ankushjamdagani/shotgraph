import { describe, it, expect } from 'vitest';
import {
  CREATIVE_SKILLS_CATALOG,
  enrichPromptWithCreativeSkills,
  generateEarshotAudioCues,
  generateCookMontageRecipe,
} from '../../src/skills/external/creativeSuite.js';

describe('Creative Suite External Skills Integration', () => {
  it('registers all 9 external creative skills with repos and authors', () => {
    const skillKeys = Object.keys(CREATIVE_SKILLS_CATALOG);
    expect(skillKeys).toContain('huashu-motion');
    expect(skillKeys).toContain('rossark-motion');
    expect(skillKeys).toContain('take-one');
    expect(skillKeys).toContain('reanimate');
    expect(skillKeys).toContain('argo');
    expect(skillKeys).toContain('explainroo');
    expect(skillKeys).toContain('video-director');
    expect(skillKeys).toContain('earshot');
    expect(skillKeys).toContain('cook');
    expect(skillKeys.length).toBe(9);
  });

  it('enriches prompts using Video Director & Take-One directives for shots without overriding omitted framing', () => {
    const base = 'Cyberpunk hacker standing under neon billboard in rain';
    const cleanResult = enrichPromptWithCreativeSkills(base, 'shot', ['video-director', 'take-one']);
    expect(cleanResult.enrichedPrompt).toContain('Cyberpunk hacker');
    expect(cleanResult.enrichedPrompt).toContain('character reference cues carried across coverage');
    expect(cleanResult.enrichedPrompt).not.toContain('anamorphic cinema framing');
    expect(cleanResult.appliedSkills.length).toBe(2);

    const anamorphicResult = enrichPromptWithCreativeSkills(base, 'shot', ['video-director', 'take-one'], {
      aspectRatio: '2.39:1',
      aperture: 'f/1.8',
      hazeAtmosphere: 'volumetric',
    });
    expect(anamorphicResult.enrichedPrompt).toContain('anamorphic cinema framing');
    expect(anamorphicResult.enrichedPrompt).toContain('volumetric atmospheric depth');
    expect(anamorphicResult.skillDirectives.length).toBeGreaterThanOrEqual(4);
  });

  it('enriches motion prompts using Rossark Motion natural physics directives', () => {
    const base = 'Camera sweeping around 3D phone screen';
    const result = enrichPromptWithCreativeSkills(base, 'motion', ['rossark-motion'], { fps: 60 });

    expect(result.enrichedPrompt).toContain('smooth 60fps organic motion');
    expect(result.enrichedPrompt).toContain('subtle weight-shifting inertia');
  });

  it('generates action-responsive Earshot sound spotting cues and respects silent scenes', () => {
    const chaseCues = generateEarshotAudioCues('High-speed car chase through wet downtown traffic', { durationSec: 6 });
    expect(chaseCues.length).toBeGreaterThanOrEqual(3);
    expect(chaseCues[0].type).toBe('ambience');
    expect(chaseCues.some((c) => c.type === 'stinger')).toBe(true);
    expect(chaseCues.every((c) => c.sourceStatus === 'cue_description_only')).toBe(true);

    const silentCues = generateEarshotAudioCues('Silent funeral hall interior, total stillness', { durationSec: 5 });
    expect(silentCues.some((c) => c.type === 'silence')).toBe(true);
    expect(silentCues.some((c) => c.type === 'stinger')).toBe(false);
  });

  it('generates Cook montage pacing recipe aligned to tempo BPM grid', () => {
    const recipe = generateCookMontageRecipe('Cyberpunk Pitch', 16, 120);
    expect(recipe.bpm).toBe(120);
    expect(recipe.cuts.length).toBeGreaterThanOrEqual(4);
    const sumDuration = recipe.cuts.reduce((acc, c) => acc + c.durationSec, 0);
    expect(Math.abs(sumDuration - 16)).toBeLessThanOrEqual(0.1);
  });
});
