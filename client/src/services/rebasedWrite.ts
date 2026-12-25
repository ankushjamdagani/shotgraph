import type { FilmProject } from '../types';
import { ApiError, apiJson, decisionRequired, projectRevision } from './api';
import { projectSaveState } from './projectSaveState';

/**
 * Sends a short write again on the newest project when background work saved something first.
 * `accept` looks at that project and says whether the write still stands.
 */
export async function rebasedWrite<T>(
  projectId: string,
  send: (revision: number, rebases: boolean) => Promise<T>,
  accept: (fresh: FilmProject) => boolean = () => true,
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    const rebases = attempt < 3 && projectSaveState(projectId).canRebase();
    try {
      return await send(projectRevision(projectId), rebases);
    } catch (error) {
      if (!rebases || decisionRequired(error) || !(error instanceof ApiError) || error.status !== 409) throw error;
      // Reading it also makes its revision the known one.
      if (!accept(await apiJson<FilmProject>(`/api/projects/${projectId}`))) throw error;
    }
  }
}
