import type { FilmProject } from '../../src/services/projectService.js';
import { syncScriptScenes } from '../../src/services/scriptSceneSync.js';

/**
 * Fixtures that overwrite `script.artifacts.scenes` directly: run the Script → Scene sync the PATCH route runs.
 * Scene nodes bound to a scene the fixture kept are adopted; the others are deleted with their work.
 */
export function syncFixtureScriptScenes(project: FilmProject, scriptId: string) {
  const kept = new Set((project.nodes[scriptId]?.artifacts.scenes ?? []).map((scene) => scene.id));
  const removedScenes: Record<string, 'delete'> = {};
  for (const node of Object.values(project.nodes)) {
    const bound = node.artifacts?.scriptSceneId;
    if (node.stage === 'scene' && node.parentId === scriptId && !node.orphaned && bound && !kept.has(bound)) removedScenes[bound] = 'delete';
  }
  return syncScriptScenes(project, scriptId, { removedScenes });
}
