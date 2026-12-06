import type { StoryboardPanel } from '../../../server/src/domain/storyboard';
import type { FilmProject, VersionNode } from '../types';
import { apiJson } from './api';

export function createPanelPrevis(project: FilmProject, board: VersionNode, panel: StoryboardPanel, position?: { x: number; y: number }, aspectRatio?: string) {
  return apiJson<{ project: FilmProject; node: VersionNode }>(`/api/projects/${project.id}/nodes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    errorToast: false,
    body: JSON.stringify({
      stage: 'previs',
      storyboardPanelId: panel.id,
      parentId: board.id,
      position,
      shotContextOverrides: { aspectRatio },
    }),
  });
}
