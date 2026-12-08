import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { resolveCreativePlan, buildPlatformPromptsFromPlan } from '../../src/domain/creativePlan.js';
import { skillPromptSynthesizer } from '../../src/skills/prompt/skillPromptSynthesizer.js';
import { enrichPromptWithCreativeSkills } from '../../src/skills/external/creativeSuite.js';
import { ProjectRegistry } from '../../src/services/projectRegistry.js';
import { ProjectService } from '../../src/services/projectService.js';

describe('Creative Plan & Style Truthfulness (F01–F05, F07, F09–F11, F14, F19)', () => {
  it('preserves grainIntensity: 0 and includes lighting + grain in resolved tokens & prompts', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'shotgraph-grain-'));
    try {
      const preset = await ProjectRegistry.requireStylePreset('editorial_grain');
      const resolvedZero = ProjectRegistry.resolveCompositeStyle(preset, {
        grainIntensity: 0,
        lightingMood: 'Natural Available Light',
      });
      expect(resolvedZero.tokens.grainIntensity).toBe(0);
      expect(resolvedZero.tokens.lightingMood).toBe('Natural Available Light');
      expect(resolvedZero.markdown).toContain('clean / grain-free');

      const resolvedGrain = ProjectRegistry.resolveCompositeStyle(preset, {
        grainIntensity: 85,
        lightingMood: 'High-Contrast Noir',
      });
      expect(resolvedGrain.tokens.grainIntensity).toBe(85);
      expect(resolvedGrain.tokens.lightingMood).toBe('High-Contrast Noir');
      expect(resolvedGrain.markdown).not.toBe(resolvedZero.markdown);

      const created = await ProjectService.initProject(projectRoot, 'Zero Grain Film', {
        aspectRatio: '4:3',
        fps: 23.976,
        targetDurationSec: 20,
        basePresetId: 'editorial_grain',
      });
      expect(created.aspectRatio).toBe('4:3');
      expect(created.fps).toBe(23.976);
      await ProjectService.saveProject({
        ...created,
        styleOverrides: { grainIntensity: 0, lightingMood: 'Natural Available Light' },
        styleTokens: resolvedZero.tokens,
        styleMarkdown: resolvedZero.markdown,
      });
      const reloaded = await ProjectService.loadProject(created.projectRoot);
      expect(reloaded.styleTokens?.grainIntensity).toBe(0);
      expect(reloaded.styleTokens?.lightingMood).toBe('Natural Available Light');
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it('rejects unknown style presets explicitly rather than silently falling back to liquid_glass', async () => {
    await expect(ProjectRegistry.requireStylePreset('nonexistent_preset_xyz')).rejects.toThrow(
      /unknown or unavailable style preset/i,
    );
  });

  it('prevents creative skills or defaults from overriding explicit f/8, 24fps, static lock, no haze, no rim light', async () => {
    const plan = resolveCreativePlan({
      shotConcept: 'Two people wait quietly across an oak dining table.',
      targetPlatform: 'runway',
      aspectRatio: '4:3',
      durationSec: 4,
      fps: 24,
      shotType: 'medium_shot',
      lensFocalLength: '35mm',
      aperture: 'f/8',
      shutterAngle: '180° Cinema Standard',
      cameraElevation: 'Eye Level',
      cameraMovement: 'static_lock',
      lightingStyle: 'soft diffused motivated key light, no rim light',
      hazeAtmosphere: 'none',
      grainIntensity: 0,
      creativeSkills: ['video-director', 'take-one', 'rossark-motion'],
      continuitySnapshot: {
        shotId: 'shot_01',
        screenDirection: 'left_to_right',
        eyelineTarget: 'camera-right subject',
        practicalsOn: ['table lamp'],
        characterStates: [],
        checks: {
          eyelineMatch: 'verified',
          actionMatch: 'verified',
          wardrobePropMatch: 'verified',
          geographyMatch: 'verified',
          audioPerspectiveMatch: 'verified',
        },
      },
    });
    expect(plan.continuityContext).toContain('eyeline: camera-right subject');
    expect(plan.continuityContext).toContain('practicals on: table lamp');

    const out = await skillPromptSynthesizer.execute(
      {
        shotConcept: plan.shotConcept,
        targetPlatform: 'runway',
        aspectRatio: '4:3',
        durationSec: 4,
        fps: 24,
        shotType: 'medium_shot',
        lensFocalLength: '35mm',
        aperture: 'f/8',
        shutterAngle: '180° Cinema Standard',
        cameraElevation: 'Eye Level',
        cameraMovement: 'static_lock',
        lightingStyle: 'soft diffused motivated key light, no rim light',
        hazeAtmosphere: 'none',
        grainIntensity: 0,
        creativeSkills: ['video-director', 'take-one', 'rossark-motion'],
        continuityContext: plan.continuityContext,
      },
      { projectRoot: '/tmp', styleTokensJson: { palette: { background: '#111', accent: '#eee' } } },
    );

    expect(out.finalPrompt).toContain('f/8');
    expect(out.finalPrompt).toContain('deep focus');
    expect(out.finalPrompt).toContain('24fps');
    expect(out.finalPrompt).toContain('static lock');
    expect(out.finalPrompt).toContain('no haze');
    expect(out.finalPrompt).toContain('clean grain-free');
    expect(out.finalPrompt).toContain('eyeline: camera-right subject');
    expect(out.finalPrompt).toContain('requested_duration: 4s');
    expect(out.finalPrompt).toContain('provider_duration: 5s');
    expect(out.finalPrompt).not.toMatch(/f\/1\.8|60fps|volumetric/i);

    const generic = out.allPlatformPrompts['generic'];
    expect(generic).toBeDefined();
    expect(generic.parameters?.requestedDurationSec).toBe(4);
    expect(generic.parameters?.providerDurationSec).toBe(4);
  });

  it('treats explicit empty creativeSkills: [] as zero skills vs undefined auto-select', () => {
    const none = enrichPromptWithCreativeSkills('Quiet courtyard at dawn', 'shot', []);
    expect(none.appliedSkills).toEqual([]);
    expect(none.enrichedPrompt).toBe('Quiet courtyard at dawn');

    const auto = enrichPromptWithCreativeSkills('Quiet courtyard at dawn', 'shot', undefined);
    expect(auto.appliedSkills.length).toBeGreaterThan(0);
  });

  it('splits technical artifact guards from overridable artistic guards based on work mode & overrides', () => {
    const animPlan = resolveCreativePlan({
      shotConcept: 'Watercolor robot floating above a paper city with bold title text',
      projectIntent: { mode: 'animation' },
      guardOverrides: { allowTextOverlays: true, allowSurrealFloating: true },
    });
    expect(animPlan.creativeExclusions).not.toContain('cartoonish 3D render look');
    expect(animPlan.creativeExclusions).not.toContain('unsolicited text overlay');
    expect(animPlan.creativeExclusions).not.toContain('floating disembodied objects');
    expect(animPlan.technicalGuards).toContain('compression artifacts');

    const prompts = buildPlatformPromptsFromPlan(animPlan, animPlan.shotConcept);
    expect(prompts.allPlatformPrompts.kling.negativePrompt).toContain('compression artifacts');
    expect(prompts.allPlatformPrompts.kling.negativePrompt).not.toContain('cartoonish 3D render look');
  });

  it('syncs shot continuitySnapshot updates into project.continuityLedger and persists across reload', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'shotgraph-continuity-ledger-'));
    try {
      const created = await ProjectService.initProject(projectRoot, 'Continuity Sync Film', {
        aspectRatio: '16:9',
        fps: 24,
        targetDurationSec: 12,
        basePresetId: 'editorial_grain',
      });
      const shotNode = Object.values(created.nodes).find((n) => n.stage === 'shot');
      expect(shotNode).toBeDefined();
      await ProjectService.updateNode(created, shotNode!.id, {
        continuitySnapshot: {
          shotId: shotNode!.id,
          screenDirection: 'towards_camera',
          eyelineTarget: 'camera-left',
          axis180Line: 'North kitchen axis',
          practicalsOn: ['desk lamp'],
          characterStates: [
            {
              characterName: 'Meera',
              costumeNote: 'grey wool coat',
              handedness: 'left',
              propsHeld: ['brass key'],
            },
          ],
          checks: {
            eyelineMatch: 'verified',
            actionMatch: 'verified',
            wardrobePropMatch: 'verified',
            geographyMatch: 'verified',
            audioPerspectiveMatch: 'unreviewed',
          },
          approvedBy: 'Director',
          approvedAt: '2026-11-25T10:00:00.000Z',
        },
      });
      const reloaded = await ProjectService.loadProject(created.projectRoot);
      expect(reloaded.nodes[shotNode!.id].continuitySnapshot?.screenDirection).toBe('towards_camera');
      expect(reloaded.continuityLedger?.entries?.[shotNode!.id]?.characterStates?.[0]?.propsHeld).toEqual(['brass key']);
      expect(reloaded.continuityLedger?.entries?.[shotNode!.id]?.approvedBy).toBe('Director');
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });
});

describe('monochrome resolution', () => {
  const plan = (input: Record<string, unknown>) => resolveCreativePlan({ shotConcept: 'A sparrow dives between wet rooftops', ...input } as never);
  const generatedStyle = '### 2. Photographed Image & Lighting\n- Lighting Mood: `Motivated Natural Key`\n- Monochrome: No\n- Contrast / Saturation: balanced / natural';

  it('reads the generated STYLE.md line "Monochrome: No" as colour', () => {
    const resolved = plan({ styleGuideMd: generatedStyle, direction: { look: 'teal noir' } });
    expect(resolved.monochrome).toBe(false);
    expect(buildPlatformPromptsFromPlan(resolved, resolved.shotConcept).active.prompt).not.toContain('black-and-white');
    expect(plan({ styleGuideMd: generatedStyle.replace('Monochrome: No', 'Monochrome: Yes') })).toMatchObject({ monochrome: true, monochromeSource: 'project_style' });
  });

  it('honours negated prose and appended "monochrome: false" direction text', () => {
    expect(plan({ styleGuideMd: 'Shoot in colour, not black and white.' }).monochrome).toBe(false);
    expect(plan({ styleGuideMd: 'look: teal noir\nmonochrome: false' }).monochrome).toBe(false);
    expect(plan({ styleGuideMd: 'no rim light, monochrome silver tones' }).monochrome).toBe(true);
  });

  it('lets explicit settings and specific prose beat project-wide style', () => {
    expect(plan({ styleGuideMd: '- Monochrome: Yes', direction: { monochrome: false } })).toMatchObject({ monochrome: false, monochromeSource: 'direction_node' });
    expect(plan({ styleTokens: { imageTreatment: { monochrome: true } }, direction: { notes: 'shoot it in black and white' } })).toMatchObject({ monochrome: true, monochromeSource: 'direction_node' });
    expect(plan({ styleTokens: { imageTreatment: { monochrome: true } }, monochrome: false })).toMatchObject({ monochrome: false, monochromeSource: 'shot' });
    expect(plan({ styleTokens: { imageTreatment: { monochrome: false } }, styleGuideMd: 'monochrome' })).toMatchObject({ monochrome: false, monochromeSource: 'project_style' });
    expect(plan({})).toMatchObject({ monochrome: false, monochromeSource: 'default' });
  });
});
