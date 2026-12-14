import { describe, it, expect, beforeEach } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import {
  computeStyleHash,
  deriveTreatment,
  presetForTreatment,
  styleAllows,
} from '../../src/domain/styleTreatment.js';
import { resolveCreativePlan } from '../../src/domain/creativePlan.js';
import { isStoryboardFrameStale, storyboardPanelSignature } from '../../src/domain/storyboard.js';
import { type AssetProjectLike } from '../../src/domain/assets.js';
import { syncDownstreamAssetStaleness } from '../../src/services/assetStaleness.js';
import { ProjectRegistry } from '../../src/services/projectRegistry.js';
import { ProjectService } from '../../src/services/projectService.js';
import { attachSkillResult } from '../../src/services/skillAttachment.js';

describe('styleTreatment & Phase 1 style fidelity', () => {
  let studioHome: string;
  let tempDir: string;

  beforeEach(async () => {
    studioHome = await fs.mkdtemp(path.join(os.tmpdir(), 'studio_style_home_'));
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'studio_style_proj_'));
    process.env.STUDIO_HOME = studioHome;
    await ProjectRegistry.initialize();
  });

  it('deriveTreatment classifies look descriptions deterministically', () => {
    expect(deriveTreatment('stylised 3D animated')).toEqual({ renderStyle: 'stylized_3d' });
    expect(deriveTreatment('Pixar-inspired CG animated feature')).toEqual({ renderStyle: 'stylized_3d' });
    expect(deriveTreatment('hand-drawn 2D anime cel-shaded')).toEqual({ renderStyle: '2d_illustrated' });
    expect(deriveTreatment('tactile stop-motion claymation')).toEqual({ renderStyle: 'stop_motion' });
    expect(deriveTreatment('', { mode: 'animation' })).toEqual({ renderStyle: 'stylized_3d' });
    expect(deriveTreatment('observational 35mm live action')).toEqual({ renderStyle: 'photographic' });
    expect(deriveTreatment('no 3D animation, pure documentary photography')).toEqual({ renderStyle: 'photographic' });
    expect(deriveTreatment('moody noir chiaroscuro')).toEqual({
      renderStyle: 'photographic',
      lightingMood: 'High-Contrast Noir',
    });
  });

  it.each(['live action', 'photoreal', 'photographic', 'documentary', '35mm film', '16mm film', 'naturalistic'])(
    'honors an explicit %s Look in animation mode',
    look => expect(deriveTreatment(look, { mode: 'animation' }).renderStyle).toBe('photographic'),
  );

  it('prioritizes an explicit Look over treatment words in the mood', () => {
    expect(deriveTreatment('Warm 35mm Film\nWhimsical illustrated dream', { mode: 'animation' }).renderStyle).toBe('photographic');
    expect(deriveTreatment('2D Illustrated\nNaturalistic lighting', { mode: 'animation' }).renderStyle).toBe('2d_illustrated');
  });

  it('presetForTreatment maps render styles and look text to valid presets', () => {
    expect(presetForTreatment('stylized_3d', 'stylised 3D animated')).toBe('hyper_clean');
    expect(presetForTreatment('photographic', 'documentary observational')).toBe('naturalist_doc');
    expect(presetForTreatment('photographic', 'deep shadow cinema noir')).toBe('cinema_noir');
    expect(presetForTreatment('photographic', 'warm analog 16mm grain')).toBe('analog_16mm');
  });

  it('styleAllows and resolveCreativePlan read tokens.imageTreatment.renderStyle first', () => {
    expect(
      styleAllows({ imageTreatment: { renderStyle: 'stylized_3d' } }, { mode: 'narrative_film' }).stylizedAnimation,
    ).toBe(true);
    expect(
      styleAllows({ imageTreatment: { renderStyle: 'photographic' } }, { mode: 'narrative_film' }).stylizedAnimation,
    ).toBe(false);

    const stylizedPlan = resolveCreativePlan({
      shotConcept: 'Courier runs across rooftops',
      projectIntent: { mode: 'narrative_film' },
      styleTokens: {
        archetype: 'hyper_clean',
        imageTreatment: { renderStyle: 'stylized_3d', grainIntensity: 0 },
      },
    });
    expect(stylizedPlan.creativeExclusions).not.toContain('cartoonish 3D render look');
  });

  it('ProjectService.initProject requires basePresetId and derives wizard styleOverrides', async () => {
    await expect(
      ProjectService.initProject(path.join(tempDir, 'missing_preset'), 'Missing Preset', {
        initGit: false,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    const projDir = path.join(tempDir, 'stylized_proj');
    const project = await ProjectService.initProject(projDir, 'Stylized 3D Film', {
      initGit: false,
      basePresetId: 'hyper_clean',
      genesisConfig: {
        mood: 'Warm & uplifting',
        branches: [
          {
            id: 1,
            title: 'Rooftop',
            aesthetic: 'Observational',
            customLook: 'stylised 3D animated',
            story: 'A courier delivers a letter.',
          },
        ],
      },
    });

    expect(project.basePresetId).toBe('hyper_clean');
    expect(project.styleOverrides?.source).toBe('wizard');
    expect(project.styleOverrides?.imageTreatment?.renderStyle).toBe('stylized_3d');
    expect(project.styleTokens?.imageTreatment?.renderStyle).toBe('stylized_3d');
    expect(project.styleMarkdown).toContain('Render style: stylized_3d');
  });

  it('taste attachment merges into existing styleTokens and preserves imageTreatment', async () => {
    const projDir = path.join(tempDir, 'taste_proj');
    const project = await ProjectService.initProject(projDir, 'Taste Merge', {
      initGit: false,
      basePresetId: 'hyper_clean',
      genesisConfig: {
        branches: [
          {
            id: 1,
            title: 'Main',
            aesthetic: 'stylised 3D animated',
            story: 'Story',
          },
        ],
      },
    });

    const targetNodeId = Object.keys(project.nodes)[0];
    const attached = await attachSkillResult(project, targetNodeId, {
      styleMarkdown: '# Custom Taste',
      palette: { background: '#111111', card: '#222222', accent: '#FF5500', text: '#FFFFFF' },
    });

    expect(attached.status).toBe('attached');
    if (attached.status === 'attached') {
      expect(attached.project.styleTokens?.palette?.accent).toBe('#FF5500');
      expect(attached.project.styleTokens?.imageTreatment?.renderStyle).toBe('stylized_3d');
    }
  });

  it('style change marks storyboard frames and asset-bound nodes stale', () => {
    const tokensA = {
      archetype: 'naturalist_doc',
      palette: { background: '#141716', card: '#1F2422', accent: '#A3B18A', text: '#F1F3F0' },
      imageTreatment: { renderStyle: 'photographic', grainIntensity: 10 },
      cinematography: { lightingMood: 'Overcast Nordic Daylight' },
      negativeConstraints: [],
    };
    const tokensB = {
      ...tokensA,
      imageTreatment: { renderStyle: 'stylized_3d', grainIntensity: 0 },
    };

    const hashA = computeStyleHash(tokensA);
    const hashB = computeStyleHash(tokensB);
    expect(hashA).not.toBe(hashB);

    const panel = {
      id: 'panel_1',
      beat: 'Hero enters',
      notes: '',
      frame: {
        id: 'frame_1',
        mediaUrl: 'assets/images/f1.png',
        source: 'generated' as const,
        createdAt: '2026-12-15T00:00:00.000Z',
        styleHash: hashA,
        panelSignature: storyboardPanelSignature(
          { beat: 'Hero enters', notes: '' },
          { aspectRatio: '16:9', styleHash: hashA },
        ),
      },
    };

    expect(isStoryboardFrameStale(panel, { aspectRatio: '16:9', styleHash: hashA })).toBe(false);
    expect(isStoryboardFrameStale(panel, { aspectRatio: '16:9', styleHash: hashB })).toBe(true);

    const projectLike: AssetProjectLike = {
      aspectRatio: '16:9',
      styleTokens: tokensB,
      nodes: {
        sb_1: {
          id: 'sb_1',
          stage: 'storyboard',
          title: 'Storyboard 1',
          storyboardPanels: [panel as any],
        },
        take_1: {
          id: 'take_1',
          stage: 'footage',
          title: 'Take 1',
          inputStyleHash: hashA,
        },
      },
    };

    syncDownstreamAssetStaleness(projectLike);
    expect(projectLike.nodes.sb_1.isStale).toBe(true);
    expect(projectLike.nodes.take_1.isStale).toBe(true);
  });
});
