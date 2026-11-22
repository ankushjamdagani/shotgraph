import { apiJson } from '../../services/api';
import type { FilmProject, WorkingCut } from '../../types';

export function activeWorkingCutId(project: FilmProject) {
  return project.activeWorkingCutId ?? project.workingCutSequence?.originalByScript[project.activeScriptId ?? ''];
}

export function workingCutScenes(project: FilmProject, cutId = activeWorkingCutId(project)) {
  if (project.activeStoryId && !project.activeScriptId && !cutId) return [];
  if (!project.workingCutSequence) {
    return project.scenes.filter(scene => scene.scriptId === project.activeScriptId)
      .map(scene => ({ ...scene, legacyVideoTakeId: project.activeCut[scene.id] }));
  }
  return (project.workingCutSequence.cuts[cutId ?? '']?.scenes ?? []).flatMap(({ sceneId, shots, legacyVideoTakeId }) => {
    const scene = project.scenes.find(item => item.id === sceneId);
    return scene ? [{ ...scene, shots, legacyVideoTakeId }] : [];
  });
}

export async function updateWorkingCut(project: FilmProject, cutId: string, change: { activate: true } | { cut: WorkingCut }) {
  const result = await apiJson<{ project: FilmProject }>(`/api/projects/${project.id}/working-cuts/${cutId}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...change, revision: project.revision ?? 0 }),
  });
  return result.project;
}

export interface TimelineRequest { sceneId?: string; play: boolean; pendingTake?: { shotId: string; takeId: string } }
