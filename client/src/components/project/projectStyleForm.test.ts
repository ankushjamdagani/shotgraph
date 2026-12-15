import { describe, expect, it } from 'vitest';
import type { FilmProject } from '../../types';
import { buildProjectStylePatch, initialProjectStyleForm } from './projectStyleForm';

describe('projectStyleForm', () => {
  const baseProject = {
    id: 'proj_1',
    name: 'Test Project',
    projectRoot: '/tmp/test',
    targetDurationSec: 30,
    aspectRatio: '16:9',
    fps: 24,
    revision: 7,
    scenes: [],
    timelines: {},
    nodes: {},
    basePresetId: 'editorial_grain',
    styleOverrides: {
      source: 'wizard',
      imageTreatment: {
        renderStyle: 'photographic',
        grainIntensity: 45,
      },
      cinematography: {
        lightingMood: 'Warm Morning Dawn',
        colorHandling: 'kodak',
      },
      palette: {
        background: '#111111',
        accent: '#C2412D',
      },
      negativeConstraints: ['No neon'],
    },
    styleMarkdown: '',
    styleTokens: {},
  } as FilmProject;

  it('initializes form fields from project styleOverrides', () => {
    expect(initialProjectStyleForm(baseProject)).toEqual({
      basePresetId: 'editorial_grain',
      renderStyle: 'photographic',
      lightingMood: 'Warm Morning Dawn',
      showTransform: 'aces_filmic',
      paletteAccent: '#C2412D',
      negativeConstraintsText: 'No neon',
      // A project without a camera package starts on Super 35.
      camera: { body: 'super35', sensorWidthMm: 24.89, sensorHeightMm: 18.66 },
    });
  });

  it('builds PATCH body preserving existing overrides and setting source to user', () => {
    const body = buildProjectStylePatch(baseProject, {
      basePresetId: 'hyper_clean',
      renderStyle: 'stylized_3d',
      lightingMood: '  Bright Studio Key  ',
      showTransform: 'agx',
      paletteAccent: '#38BDF8',
      negativeConstraintsText: 'No heavy grain\n\nNo handheld shake\n',
    });

    expect(body).toEqual({
      revision: 7,
      basePresetId: 'hyper_clean',
      styleOverrides: {
        source: 'user',
        imageTreatment: {
          renderStyle: 'stylized_3d',
          grainIntensity: 45,
        },
        cinematography: {
          lightingMood: 'Bright Studio Key',
          colorHandling: 'kodak',
          showTransform: 'agx',
        },
        palette: {
          background: '#111111',
          accent: '#38BDF8',
        },
        negativeConstraints: ['No heavy grain', 'No handheld shake'],
      },
    });
  });

  it('drops lightingMood when cleared while preserving other cinematography fields', () => {
    const body = buildProjectStylePatch(baseProject, {
      basePresetId: 'editorial_grain',
      renderStyle: 'stop_motion',
      lightingMood: '   ',
      showTransform: 'neutral',
      paletteAccent: '#D97724',
      negativeConstraintsText: '',
    });

    expect(body.styleOverrides.cinematography).toEqual({
      colorHandling: 'kodak',
      showTransform: 'neutral',
    });
    expect(body.styleOverrides.negativeConstraints).toEqual([]);
    expect(body.styleOverrides.source).toBe('user');
  });
});
