import type { ShotPlan } from '../../../server/src/domain/storyboard';
import type { FilmProject, VersionNode } from '../types';
import { apiJson } from './api';

export function createPanelPrevis(project: FilmProject, scene: VersionNode, panel: ShotPlan, position?: { x: number; y: number }, aspectRatio?: string) {
  return apiJson<{ project: FilmProject; node: VersionNode }>(`/api/projects/${project.id}/nodes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    errorToast: false,
    body: JSON.stringify({
      stage: 'previs',
      planId: panel.id,
      parentId: scene.id,
      position,
      shotContextOverrides: { aspectRatio },
    }),
  });
}
