import { validateCoverage } from '../domain/storyboard.js';
import type { FilmProject } from './projectService.js';
import { applyGraphDeletion, previewGraphDeletion } from './graphDeletion.js';

/**
 * Takes a shot out of its scene: its plan, its camera in every Previs, and its Shots with their takes.
 * The media files stay where they are, so an undo brings everything back.
 */
export function deleteShotPlan(project: FilmProject, sceneNodeId: string, planId: string) {
  const scene = project.nodes[sceneNodeId];
  const plan = scene?.stage === 'scene' ? scene.shotList?.find(entry => entry.id === planId) : undefined;
  if (!scene || !plan) throw Object.assign(new Error('Shot plan not found.'), { statusCode: 404 });
  if (scene.shotList!.length === 1) throw Object.assign(new Error('A scene keeps at least one shot.'), { statusCode: 409 });
  const versions = Object.values(project.nodes).filter(node => node.stage === 'previs' && node.parentId === sceneNodeId);
  const previsIds = new Set(versions.map(node => node.id));
  const shots = Object.values(project.nodes).filter(node =>
    node.stage === 'shot' && previsIds.has(node.parentId ?? '') && node.artifacts?.metadata?.planId === planId);
  // Saved takes block a deletion in the graph because it can trash their files. Nothing is trashed here.
  if (shots.length) applyGraphDeletion(project, { ...previewGraphDeletion(project, shots.map(shot => shot.id)), blocker: undefined });
  const before = scene.shotList!;
  scene.shotList = validateCoverage(before.filter(entry => entry.id !== planId), before);
  if (scene.sketchSelections) delete scene.sketchSelections[planId];
  for (const previs of versions) if (previs.previsShots) delete previs.previsShots[planId];
  return { scene, plan };
}
