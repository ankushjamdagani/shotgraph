import { recoverLegacyScriptText } from '../domain/scriptText.js';
import {
  type AudioMetadataInspector,
  CURRENT_PROJECT_SCHEMA_VERSION,
  migrateProjectToCanonical,
} from './projectMigration.js';
import type { FilmProject } from './projectService.js';
import { validateProject } from './projectValidation.js';

export function readProjectFormat(raw: unknown): FilmProject {
  if (raw && typeof raw === 'object' && (raw as any).schemaVersion === CURRENT_PROJECT_SCHEMA_VERSION) {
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
  throw new Error('Legacy project schemas must pass through migrateProjectToCanonical.');
}

export async function readOrMigrateProjectFormat(
  raw: unknown,
  options: { projectRoot?: string; inspectAudio?: AudioMetadataInspector } = {},
): Promise<{ project: FilmProject; migrated: boolean }> {
  return migrateProjectToCanonical(raw, options);
}
