import type { FilmProject } from './projectService.js';
import { validateProject } from './projectValidation.js';

export function readProjectFormat(raw: unknown): FilmProject {
  const project = raw as FilmProject;
  validateProject(project);
  return project;
}
