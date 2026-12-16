import { previsRenderConfig, SHOW_TRANSFORMS, type PrevisRenderConfig, type ShowTransform } from '../../../../server/src/domain/lightingRig';
import type { FilmProject, VersionNode } from '../../types';

/** The project's show transform: a style override wins over the generated style tokens. */
export function projectShowTransform(project: FilmProject | undefined): ShowTransform {
  const value = project?.styleOverrides?.cinematography?.showTransform ?? project?.styleTokens?.cinematography?.showTransform;
  return SHOW_TRANSFORMS.includes(value) ? value : 'aces_filmic';
}

/** Live render config for a Previs node: its Scene's light rig, in the project's transform. */
export function previsRenderConfigFor(project: FilmProject | undefined, previs: VersionNode | undefined): PrevisRenderConfig {
  return previsRenderConfig(previs?.lightRig, projectShowTransform(project));
}
