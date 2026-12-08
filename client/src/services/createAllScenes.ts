import type { FilmProject, VersionNode } from '../types';
import { apiJson } from './api';

const ALL_SCENES_MAPPED_ERROR = 'All scenes from this Script already have active Scene nodes.';
const MAX_SCENES = 50;

export async function createAllScenes(
  project: FilmProject,
  scriptNode: VersionNode,
  onProject: (project: FilmProject) => void,
): Promise<{ created: number }> {
  let currentProject = project;
  let created = 0;

  for (let i = 0; i < MAX_SCENES; i++) {
    let sceneResult: { project: FilmProject; node: VersionNode };
    try {
      sceneResult = await apiJson<{ project: FilmProject; node: VersionNode }>(
        `/api/projects/${currentProject.id}/nodes`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          errorToast: false,
          body: JSON.stringify({
            stage: 'scene',
            parentId: scriptNode.id,
            projectId: currentProject.id,
          }),
        },
      );
    } catch (error) {
      const status = (error as { status?: number })?.status;
      const message = error instanceof Error ? error.message : (error as { message?: string })?.message;
      if (status === 400 && message === ALL_SCENES_MAPPED_ERROR) {
        break;
      }
      throw error;
    }

    currentProject = sceneResult.project;
    onProject(currentProject);

    const storyboardResult = await apiJson<{ project: FilmProject; node: VersionNode }>(
      `/api/projects/${currentProject.id}/nodes`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        errorToast: false,
        body: JSON.stringify({
          stage: 'storyboard',
          parentId: sceneResult.node.id,
          sceneId: sceneResult.node.sceneId,
          projectId: currentProject.id,
        }),
      },
    );

    currentProject = storyboardResult.project;
    onProject(currentProject);
    created += 1;
  }

  return { created };
}
