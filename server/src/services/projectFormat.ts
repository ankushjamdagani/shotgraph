import { recoverLegacyScriptText } from '../domain/scriptText.js';
import type { FilmProject } from './projectService.js';
import { validateProject } from './projectValidation.js';

export function readProjectFormat(raw: unknown): FilmProject {
  const project = raw as FilmProject;
  validateProject(project);
  for (const node of Object.values(project.nodes)) {
    recoverLegacyScriptText(node);
    // Scene records own the plan duration; old graph copies could disagree.
    if (node.stage === 'scene' && node.plannedDurationSec !== undefined) {
      const scene = project.scenes.find(item => item.id === node.sceneId);
      if (scene) node.plannedDurationSec = scene.targetDurationSec;
    }
  }
  return project;
}
