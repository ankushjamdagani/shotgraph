import { recoverLegacyScriptText } from '../domain/scriptText.js';
import type { FilmProject } from './projectService.js';
import { validateProject } from './projectValidation.js';

export function readProjectFormat(raw: unknown): FilmProject {
  const project = raw as FilmProject;
  validateProject(project);
  for (const node of Object.values(project.nodes)) recoverLegacyScriptText(node);
  return project;
}
