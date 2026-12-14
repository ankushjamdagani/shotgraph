import type { FilmProject, ProjectStyleOverrides, RenderStyle } from '../../types';

export interface ProjectStyleFormState {
  basePresetId: string;
  renderStyle: RenderStyle;
  lightingMood: string;
  paletteAccent: string;
  negativeConstraintsText: string;
}

export interface ProjectStylePatchBody {
  revision: number;
  basePresetId: string;
  styleOverrides: ProjectStyleOverrides & { source: 'user' };
}

export function initialProjectStyleForm(project: FilmProject): ProjectStyleFormState {
  const overrides = project.styleOverrides;
  const tokens = project.styleTokens;
  const negativeConstraints =
    overrides?.negativeConstraints ??
    (Array.isArray(tokens?.negativeConstraints) ? tokens.negativeConstraints : []);

  return {
    basePresetId: project.basePresetId ?? '',
    renderStyle: (overrides?.imageTreatment?.renderStyle ??
      tokens?.imageTreatment?.renderStyle ??
      'photographic') as RenderStyle,
    lightingMood:
      overrides?.cinematography?.lightingMood ??
      tokens?.cinematography?.lightingMood ??
      '',
    paletteAccent:
      overrides?.palette?.accent ??
      tokens?.palette?.accent ??
      '#38BDF8',
    negativeConstraintsText: Array.isArray(negativeConstraints)
      ? negativeConstraints.join('\n')
      : '',
  };
}

export function buildProjectStylePatch(
  project: Pick<FilmProject, 'revision' | 'styleOverrides'>,
  form: ProjectStyleFormState,
): ProjectStylePatchBody {
  const existing = project.styleOverrides ?? {};
  const { lightingMood: _oldLightingMood, ...restCinematography } = existing.cinematography ?? {};
  const lightingMood = form.lightingMood.trim();
  const paletteAccent = form.paletteAccent.trim();
  const negativeConstraints = form.negativeConstraintsText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  return {
    revision: project.revision ?? 0,
    basePresetId: form.basePresetId,
    styleOverrides: {
      ...existing,
      imageTreatment: {
        ...(existing.imageTreatment ?? {}),
        renderStyle: form.renderStyle,
      },
      cinematography: {
        ...restCinematography,
        ...(lightingMood ? { lightingMood } : {}),
      },
      palette: {
        ...(existing.palette ?? {}),
        ...(paletteAccent ? { accent: paletteAccent } : {}),
      },
      negativeConstraints,
      source: 'user',
    },
  };
}
