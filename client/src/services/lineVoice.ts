import type { FilmProject } from '../types';
import { apiJson } from './api';
import { rebasedWrite } from './rebasedWrite';

const headers = { 'Content-Type': 'application/json' };
const POLL_MS = 250;
const LONGEST_MS = 120_000;

/** Makes a take of the line as it is saved, and waits for it. */
export async function makeLineVoice(
  projectId: string, scriptId: string, elementId: string,
  options: { fresh?: boolean; prefer?: boolean; providerId?: string; modelId?: string } = {},
): Promise<FilmProject> {
  const script = `/api/projects/${projectId}/scripts/${scriptId}`;
  const { job } = await rebasedWrite(projectId, (revision) =>
    apiJson<{ job: { id: string } }>(`${script}/lines/${elementId}/voice`, {
      method: 'POST', headers, errorToast: false, body: JSON.stringify({ revision, ...options }),
    }));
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
