import type { FilmProject, VersionNode } from '../types';

export function activeChildren(project: FilmProject, parentId: string, stage: VersionNode['stage']) {
  return Object.values(project.nodes).filter((node) => {
    if (node.stage !== stage || node.parentId !== parentId) return false;
    const selected = node.variantFamilyId && project.variantChoices?.[parentId]?.[node.variantFamilyId];
    return selected ? selected === node.id : !node.versionOfId;
  });
}

export function voiceForScreenplayScene(project: FilmProject, sceneId: string | undefined, screenplayId: string) {
  if (!sceneId) return;
  return Object.values(project.nodes).find((node) => {
    const source = node.voiceController?.source;
    return source?.mode === 'linked-scene' && source.sceneNodeId === sceneId && source.scriptSceneId === screenplayId;
  });
}
