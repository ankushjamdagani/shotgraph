import type { StoryboardPanel } from '../../../server/src/domain/storyboard';
import type { FilmProject, VersionNode } from '../types';
import { apiFetch, apiJson, projectRevision } from './api';
import { createPanelPrevis } from './createPanelPrevis';

export type PrevisBatchProgress = { panelId: string; status: 'creating' | 'blocking' | 'saving' | 'done' | 'failed'; error?: string };

/**
 * Creates a Previs for every saved storyboard panel and suggests its blocking.
 * Node creation and blocking saves write the project, so they run one at a time. Layout suggestions also default to
 * one at a time, in panel order: each suggestion reuses the blocking of earlier panels for continuity (who drives
 * which car, where things sit), so it has to see them saved first.
 */
export async function previsAllPanels(
  initial: FilmProject,
  board: VersionNode,
  options: {
    aspectRatio?: string;
    concurrency?: number;
    previsFor: (project: FilmProject, panel: StoryboardPanel) => VersionNode | undefined;
    onProject: (project: FilmProject) => void;
    onProgress: (progress: PrevisBatchProgress) => void;
  },
) {
  let project = initial;
  const panels = board.storyboardPanels ?? [];
  const targets: { panel: StoryboardPanel; previsId: string }[] = [];
  for (const panel of panels) {
    const existing = options.previsFor(project, panel);
    if (existing) {
      if (!existing.previsBlocking) targets.push({ panel, previsId: existing.id });
      continue;
    }
    options.onProgress({ panelId: panel.id, status: 'creating' });
    try {
      const result = await createPanelPrevis(project, project.nodes[board.id] ?? board, panel, undefined, options.aspectRatio);
      project = result.project;
      options.onProject(project);
      targets.push({ panel, previsId: result.node.id });
    } catch (error) {
      options.onProgress({ panelId: panel.id, status: 'failed', error: error instanceof Error ? error.message : 'Could not create Previs.' });
    }
  }

  let saves = Promise.resolve();
  const save = (panelId: string, previsId: string, layout: unknown, draftId?: string) => {
    saves = saves.then(async () => {
      options.onProgress({ panelId, status: 'saving' });
      try {
        const response = await apiFetch(`/api/projects/${project.id}/nodes/${previsId}/previs-blocking`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          errorToast: false,
          // base null: the batch only fills previs nodes that had no blocking, so unrelated writes never conflict.
          body: JSON.stringify({ blocking: layout, revision: projectRevision(project.id), base: null, ...(draftId ? { appliedDrafts: [draftId] } : {}) }),
        });
        project = (await response.json()).project;
        options.onProject(project);
        options.onProgress({ panelId, status: 'done' });
      } catch (error) {
        options.onProgress({ panelId, status: 'failed', error: error instanceof Error ? error.message : 'Could not save blocking.' });
      }
    });
    return saves;
  };

  const queue = [...targets];
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { panel, previsId } = next;
      options.onProgress({ panelId: panel.id, status: 'blocking' });
      try {
        const { layout, draftId, traceId } = await apiJson<{ layout: unknown; draftId?: string; traceId?: string }>(`/api/projects/${project.id}/nodes/${previsId}/previs-layout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          errorToast: false,
          body: '{}',
        });
        await save(panel.id, previsId, layout, draftId ?? traceId);
      } catch (error) {
        options.onProgress({ panelId: panel.id, status: 'failed', error: error instanceof Error ? error.message : 'Could not suggest blocking.' });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, options.concurrency ?? 1) }, worker));
  await saves;
  return project;
}
