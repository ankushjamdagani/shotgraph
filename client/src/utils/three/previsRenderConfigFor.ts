import { previsRenderConfig, SHOW_TRANSFORMS, type PrevisRenderConfig, type ShowTransform } from '../../../../server/src/domain/lightingRig';
import type { LightRig } from '../../../../server/src/domain/scene';
import type { FilmProject, VersionNode } from '../../types';

/** The project's show transform: a style override wins over the generated style tokens. */
export function projectShowTransform(project: FilmProject | undefined): ShowTransform {
  const value = project?.styleOverrides?.cinematography?.showTransform ?? project?.styleTokens?.cinematography?.showTransform;
  return SHOW_TRANSFORMS.includes(value) ? value : 'aces_filmic';
}

/** Live render config for a Previs node: the rig of the scene its board sits under, in the project's transform. */
export function previsRenderConfigFor(project: FilmProject | undefined, previs: VersionNode | undefined): PrevisRenderConfig {
  const board = project?.nodes[previs?.parentId ?? ''];
  const scene = project?.nodes[board?.parentId ?? ''];
  const rig = (scene?.artifacts?.environment as { lightRig?: LightRig } | undefined)?.lightRig;
  return previsRenderConfig(rig, projectShowTransform(project));
}
