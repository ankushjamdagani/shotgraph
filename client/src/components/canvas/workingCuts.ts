import { projectSaveState } from '../../services/projectSaveState';
import { apiJson, projectRevision } from '../../services/api';
import type { FilmProject, WorkingCut } from '../../types';

export function activeWorkingCutId(project: FilmProject) {
  return project.activeWorkingCutId ?? project.workingCutSequence.originalByScript[project.activeScriptId ?? ''];
}

export function workingCutScenes(project: FilmProject, cutId = activeWorkingCutId(project)) {
  if (project.activeStoryId && !project.activeScriptId && !cutId) return [];
  return (project.workingCutSequence.cuts[cutId ?? '']?.scenes ?? []).flatMap(({ sceneId, shots }) => {
    const scene = project.scenes.find(item => item.id === sceneId);
    return scene ? [{ ...scene, shots }] : [];
  });
}

export async function updateWorkingCut(project: FilmProject, cutId: string, change: { activate: true } | { cut: WorkingCut }) {
  if ('activate' in change && !await projectSaveState(project.id).save(async () => {})) throw new Error('Save pending edits before switching Working Cuts.');
  const result = await apiJson<{ project: FilmProject }>(`/api/projects/${project.id}/working-cuts/${cutId}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...change, revision: 'activate' in change ? projectRevision(project.id) || project.revision || 0 : project.revision ?? 0 }),
  });
  return result.project;
}

export interface TimelineRequest { sceneId?: string; play: boolean; pendingTake?: { shotId: string; takeId: string } }
