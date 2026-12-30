import { previsRenderConfig, SHOW_TRANSFORMS, type PrevisRenderConfig, type ShowTransform } from '../../../../server/src/domain/lightingRig';
import type { LightRig } from '../../../../server/src/domain/scene';
import type { FilmProject } from '../../types';

/** The project's show transform: a style override wins over the generated style tokens. */
export function projectShowTransform(project: FilmProject | undefined): ShowTransform {
  const value = project?.styleOverrides?.cinematography?.showTransform ?? project?.styleTokens?.cinematography?.showTransform;
  return SHOW_TRANSFORMS.includes(value) ? value : 'aces_filmic';
}

/** Live render config of a light, in the project's transform. */
export function previsRenderConfigFor(project: FilmProject | undefined, lightRig: LightRig | undefined): PrevisRenderConfig {
  return previsRenderConfig(lightRig, projectShowTransform(project));
}
