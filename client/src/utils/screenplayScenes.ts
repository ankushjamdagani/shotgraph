import type { FilmProject, VersionNode } from '../types';

export function activeChildren(project: FilmProject, parentId: string, stage: VersionNode['stage']) {
  return Object.values(project.nodes).filter((node) => {
    if (node.stage !== stage || node.parentId !== parentId) return false;
    const selected = node.variantFamilyId && project.variantChoices?.[parentId]?.[node.variantFamilyId];
    return selected ? selected === node.id : !node.versionOfId;
  });
}
