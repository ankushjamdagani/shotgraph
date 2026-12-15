import { CAMERA_PRESETS, type CameraPackage } from '../../../../server/src/domain/cameraPackage';
import { SHOW_TRANSFORMS, type ShowTransform } from '../../../../server/src/domain/lightingRig';
import type { FilmProject, ProjectStyleOverrides, RenderStyle } from '../../types';

export interface ProjectStyleFormState {
  camera?: CameraPackage;
  basePresetId: string;
  renderStyle: RenderStyle;
  lightingMood: string;
  showTransform: ShowTransform;
  paletteAccent: string;
  negativeConstraintsText: string;
}

export interface ProjectStylePatchBody {
  revision: number;
  camera?: CameraPackage;
  basePresetId: string;
  styleOverrides: ProjectStyleOverrides & { source: 'user' };
}

export function initialProjectStyleForm(project: FilmProject): ProjectStyleFormState {
  const overrides = project.styleOverrides;
  const tokens = project.styleTokens;
  const negativeConstraints =
    overrides?.negativeConstraints ??
    (Array.isArray(tokens?.negativeConstraints) ? tokens.negativeConstraints : []);

  const rawShowTransform =
    (overrides?.cinematography as { showTransform?: unknown } | undefined)?.showTransform ??
    (tokens?.cinematography as { showTransform?: unknown } | undefined)?.showTransform;
  const showTransform: ShowTransform = SHOW_TRANSFORMS.includes(rawShowTransform as ShowTransform)
    ? (rawShowTransform as ShowTransform)
    : 'aces_filmic';

  return {
    camera: project.camera ?? CAMERA_PRESETS.super35,
    basePresetId: project.basePresetId ?? '',
    renderStyle: (overrides?.imageTreatment?.renderStyle ??
      tokens?.imageTreatment?.renderStyle ??
      'photographic') as RenderStyle,
    lightingMood:
      overrides?.cinematography?.lightingMood ??
      tokens?.cinematography?.lightingMood ??
      '',
    showTransform,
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
  const {
    lightingMood: _oldLightingMood,
    showTransform: _oldShowTransform,
    ...restCinematography
  } = (existing.cinematography ?? {}) as Record<string, unknown>;
  const lightingMood = form.lightingMood.trim();
  const paletteAccent = form.paletteAccent.trim();
  const negativeConstraints = form.negativeConstraintsText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  return {
    camera: form.camera,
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
        showTransform: form.showTransform,
      } as ProjectStyleOverrides['cinematography'],
      palette: {
        ...(existing.palette ?? {}),
        ...(paletteAccent ? { accent: paletteAccent } : {}),
      },
      negativeConstraints,
      source: 'user',
    },
  };
}
