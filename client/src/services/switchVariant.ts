import type { FilmProject } from '../types';
import { ApiError, apiJson, projectRevision } from './api';
import { projectSaveState } from './projectSaveState';

/** The place a source that is chosen per use, such as a sound, is switched in. */
export interface VariantPlace { placementId?: string; consumerId?: string }

/** Returns whether everything typed so far is saved. */
export async function saveOpenEdits(projectId: string): Promise<boolean> {
  const state = projectSaveState(projectId);
  return !state.hasUnsavedChanges() || state.save(async () => {});
}

/**
 * Makes a node the one in use among its variants, in every view: the steps after it follow to its own branch. Open
 * edits are saved first. Returns nothing when they could not be, and throws when the switch itself fails.
 */
export async function switchVariant(projectId: string, nodeId: string, place: VariantPlace = {}): Promise<FilmProject | undefined> {
  if (!(await saveOpenEdits(projectId))) return undefined;
  const state = projectSaveState(projectId);
  for (let attempt = 0; ; attempt += 1) {
    const rebases = attempt < 3 && state.canRebase();
    try {
      const { project } = await apiJson<{ project: FilmProject }>(`/api/projects/${projectId}/nodes/${nodeId}/activate-variant`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        errorToast: false,
        rebases,
        prepare: () => {
          const revision = projectRevision(projectId);
          return { revision, body: JSON.stringify({ revision, ...place }) };
        },
      });
      return project;
    } catch (error) {
      // A background job saved something first, and the switch does not depend on it.
      if (!rebases || !(error instanceof ApiError) || error.status !== 409) throw error;
      await apiJson<FilmProject>(`/api/projects/${projectId}`);
    }
  }
}
