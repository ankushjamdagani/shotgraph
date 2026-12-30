import type { FilmProject, VersionNode } from '../types';
import type { AiActionState } from '../components/ai/useAiAction';
import { apiJson, projectRevision } from './api';
import { makeSets, withMissingSets } from './missingSets';

export type PrevisBatchProgress = {
  planId: string;
  status: 'creating' | 'making_set' | 'blocking' | 'saving' | 'done' | 'skipped' | 'failed';
  error?: string;
  /** Why it was skipped: a `CameraReason`. */
  reason?: string;
};

interface ServerPrevisBatchPanel {
  planId: string;
  status: 'queued' | 'waiting_for_set' | 'running' | 'done' | 'skipped' | 'failed';
  reason?: string;
  previsId?: string;
}

interface ServerPrevisBatchJob {
  id: string;
  projectId: string;
  nodeId: string;
  status: 'queued' | 'running' | 'complete' | 'failed';
  panels: ServerPrevisBatchPanel[];
  traceId?: string;
  error?: string;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function mapPanelProgress(panel: ServerPrevisBatchPanel): PrevisBatchProgress {
  if (panel.status === 'queued') return { planId: panel.planId, status: 'creating' };
  if (panel.status === 'waiting_for_set') return { planId: panel.planId, status: 'making_set' };
  if (panel.status === 'running') return { planId: panel.planId, status: 'blocking' };
  if (panel.status === 'failed') {
    return {
      planId: panel.planId,
      status: 'failed',
      error: panel.reason || 'The camera could not be set up.',
    };
  }
  if (panel.status === 'skipped') return { planId: panel.planId, status: 'skipped', reason: panel.reason };
  return { planId: panel.planId, status: 'done' };
}

async function pollPrevisBatchJob(
  projectId: string,
  initialJob: ServerPrevisBatchJob,
  options: {
    signal?: AbortSignal;
    onProject: (project: FilmProject) => void;
    onProgress: (progress: PrevisBatchProgress) => void;
  },
  initialProject?: FilmProject,
): Promise<FilmProject | undefined> {
  let job = initialJob;
  let latestProject = initialProject;
  const lastSent = new Map<string, string>();
  let lastDoneCount = 0;

  const emit = (current: ServerPrevisBatchJob) => {
    for (const panel of current.panels) {
      const mapped = mapPanelProgress(panel);
      const key = `${mapped.status}:${mapped.error ?? ''}`;
      if (lastSent.get(panel.planId) !== key) {
        lastSent.set(panel.planId, key);
        options.onProgress(mapped);
      }
    }
  };

  const syncProjectIfNeeded = async (current: ServerPrevisBatchJob, force = false) => {
    const doneCount = current.panels.filter((p) => p.status === 'done').length;
    if (!force && doneCount <= lastDoneCount) return;
    lastDoneCount = doneCount;
    latestProject = await apiJson<FilmProject>(`/api/projects/${projectId}`, {
      errorToast: false,
      signal: options.signal,
    });
    options.onProject(latestProject);
  };

  emit(job);

  while (job.status === 'queued' || job.status === 'running') {
    await sleep(2000, options.signal);
    const res = await apiJson<{ job: ServerPrevisBatchJob }>(
      `/api/projects/${projectId}/previs-batch/${job.id}`,
      { errorToast: false, signal: options.signal },
    );
    job = res.job;
    emit(job);
    const terminal = job.status === 'complete' || job.status === 'failed';
    await syncProjectIfNeeded(job, terminal);
  }

  return latestProject;
}

/**
 * Starts a server-side Previs batch job for the storyboard's panels and polls
 * until completion, reporting per-panel progress via `onProgress`.
 */
export async function previsAllPanels(
  initial: FilmProject,
  scene: VersionNode,
  options: {
    aspectRatio?: string;
    /** What makes the 3D sets that are missing. The user is asked first. */
    sets: AiActionState;
    signal?: AbortSignal;
    onProject: (project: FilmProject) => void;
    onProgress: (progress: PrevisBatchProgress) => void;
  },
) {
  const started = await withMissingSets([], (locationIds) => apiJson<{ job: ServerPrevisBatchJob }>(
    `/api/projects/${initial.id}/nodes/${scene.id}/previs-batch`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      errorToast: false,
      signal: options.signal,
      body: JSON.stringify({
        revision: projectRevision(initial.id),
        ...(options.aspectRatio ? { aspectRatio: options.aspectRatio } : {}),
        ...makeSets(options.sets, locationIds),
      }),
    },
  ));
  if (!started) return initial;
  return (await pollPrevisBatchJob(initial.id, started.job, options, initial)) ?? initial;
}

/** Resumes polling if an active Previs batch job is already running for this storyboard. */
export async function resumePrevisBatch(
  projectId: string,
  sceneNodeId: string,
  options: {
    signal?: AbortSignal;
    onProject: (project: FilmProject) => void;
    onProgress: (progress: PrevisBatchProgress) => void;
  },
): Promise<void> {
  const { job } = await apiJson<{ job: ServerPrevisBatchJob | null }>(
    `/api/projects/${projectId}/previs-batch?nodeId=${encodeURIComponent(sceneNodeId)}`,
    { errorToast: false, signal: options.signal },
  );
  if (job && (job.status === 'queued' || job.status === 'running')) {
    await pollPrevisBatchJob(projectId, job, options);
  }
}
