import { canonicalAspectRatio } from '../../../server/src/domain/aspectRatio';
import type { StoryboardPanel } from '../../../server/src/domain/storyboard';
import type { FilmProject, VersionNode } from '../types';
import { apiJson } from './api';

const shotTypes: Record<string, string> = {
  EWS: 'extreme_wide',
  WS: 'wide_establishing',
  MS: 'medium_shot',
  MCU: 'medium_close_up',
  CU: 'close_up',
  ECU: 'extreme_close_up',
  OTS: 'over_the_shoulder',
  POV: 'pov',
  Insert: 'macro_detail',
};

const rehearsalMoves: Record<string, string> = {
  'Push-In': 'push_in',
  Crane: 'crane',
  Orbit: 'orbit',
  'Dolly Zoom': 'dolly_zoom',
};

export function createPanelPrevis(project: FilmProject, board: VersionNode, panel: StoryboardPanel, position?: { x: number; y: number }, aspectRatio?: string) {
  const index = board.storyboardPanels?.findIndex(({ id }) => id === panel.id) ?? 0;
  const prompt = [
    panel.beat,
    panel.notes && `Composition: ${panel.notes}`,
    panel.dialogueCue && `Cue: ${panel.dialogueCue}`,
  ].filter(Boolean).join('\n');

  return apiJson<{ project: FilmProject; node: VersionNode }>(`/api/projects/${project.id}/nodes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    errorToast: false,
    body: JSON.stringify({
      stage: 'previs',
      storyboardPanelId: panel.id,
      parentId: board.id,
      sceneId: board.sceneId ?? project.nodes[board.parentId ?? '']?.sceneId,
      title: panel.label || `Panel ${index + 1}`,
      prompt,
      position,
      plannedDurationSec: panel.duration ?? 4,
      shotContextOverrides: {
        shotType: shotTypes[panel.shotSize ?? ''] ?? 'medium_shot',
        lensFocalLength: panel.lens,
        cameraMovement: rehearsalMoves[panel.movement ?? ''] ?? 'static',
        aspectRatio: canonicalAspectRatio(panel.aspectRatio ?? aspectRatio ?? board.artifacts.metadata?.aspectRatio)
          ?? canonicalAspectRatio(project.aspectRatio) ?? '16:9',
        continuityNotes: panel.eyeline ? `Eyeline: ${panel.eyeline}` : undefined,
      },
    }),
  });
}
