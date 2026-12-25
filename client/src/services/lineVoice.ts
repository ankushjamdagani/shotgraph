import type { FilmProject } from '../types';
import { apiJson, latestProject, projectRevision } from './api';
import { rebasedWrite } from './rebasedWrite';

const headers = { 'Content-Type': 'application/json' };
const POLL_MS = 250;
const LONGEST_MS = 120_000;

/**
 * Makes a take of the line as it is saved, and waits for it.
 * `stands` says whether a project still asks for what was pressed: a newer one may name a paid engine.
 */
export async function makeLineVoice(
  projectId: string, scriptId: string, elementId: string,
  { stands = () => true, ...options }: { stands?: (project: FilmProject) => boolean; fresh?: boolean; prefer?: boolean; providerId?: string; modelId?: string } = {},
): Promise<FilmProject> {
  const script = `/api/projects/${projectId}/scripts/${scriptId}`;
  const check = (project: FilmProject) => {
    if (!stands(project)) throw new Error('This line or its voice was changed elsewhere. Look at it, then make the voice again.');
    return true;
  };
  const { job } = await rebasedWrite(projectId, () => {
    // Sent as made from the project that was checked, so anything newer is refused and checked in turn.
    const known = latestProject(projectId);
    if (known) check(known);
    const revision = known?.revision ?? projectRevision(projectId);
    return apiJson<{ job: { id: string } }>(`${script}/lines/${elementId}/voice`, {
      method: 'POST', headers: { ...headers, 'x-project-revision': String(revision) },
      errorToast: false, body: JSON.stringify({ revision, ...options }),
    });
  }, check);
  for (let waited = 0; waited < LONGEST_MS; waited += POLL_MS) {
    const now = await apiJson<{ job: { status: string; error?: { message?: string } }; project: FilmProject }>(
      `${script}/voice-jobs/${job.id}`, { errorToast: false });
    if (now.job.status === 'complete') return now.project;
    if (now.job.status === 'conflict') throw new Error('The line changed while its voice was made. Make it again.');
    if (['failed', 'cancelled', 'interrupted'].includes(now.job.status)) {
      throw new Error(now.job.error?.message || 'Voice generation failed');
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  throw new Error('The voice is taking long. It appears here when it is ready.');
}

export async function preferLineVoice(projectId: string, scriptId: string, elementId: string, preferredTakeId: string) {
  const { project } = await rebasedWrite(projectId, (revision, rebases) =>
    apiJson<{ project: FilmProject }>(`/api/projects/${projectId}/scripts/${scriptId}/lines/${elementId}/voice`, {
      method: 'PATCH', headers, errorToast: false, rebases, body: JSON.stringify({ revision, preferredTakeId }),
    }));
  return project;
}
