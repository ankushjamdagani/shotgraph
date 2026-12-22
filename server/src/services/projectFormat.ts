import type { FilmProject } from './projectService.js';
import { validateProject } from './projectValidation.js';

export const CURRENT_PROJECT_SCHEMA_VERSION = 11 as const;

/** Pre-release: only the current schema opens. Older projects are not migrated. */
export function readProjectFormat(raw: unknown): FilmProject {
  const version = raw && typeof raw === 'object' ? (raw as { schemaVersion?: unknown }).schemaVersion : undefined;
  if (version !== CURRENT_PROJECT_SCHEMA_VERSION) {
    throw Object.assign(new Error(`Unsupported project schema version (${String(version)}). This build opens version ${CURRENT_PROJECT_SCHEMA_VERSION} projects only.`), { statusCode: 422, code: 'SCHEMA_UNSUPPORTED' });
  }
  const project = raw as FilmProject;
  validateProject(project);
  // Scene records own the plan duration; keep the graph copy in step.
  for (const node of Object.values(project.nodes)) {
    if (node.stage === 'scene' && node.plannedDurationSec !== undefined) {
      const scene = project.scenes.find(item => item.id === node.sceneId);
      if (scene) node.plannedDurationSec = scene.targetDurationSec;
    }
  }
  return project;
}
