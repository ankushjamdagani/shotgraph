import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { apiFetch } from '../../services/api';
import { toast } from '../../services/toastService';
import type { FilmProject } from '../../types';

interface Generation {
  jobId: string | null;
  error: string | null;
  createdVariantIds: string[];
}

const NONE: Generation = { jobId: null, error: null, createdVariantIds: [] };
/** Kept outside React, so a picture goes on being made while its card is closed. */
const generations = new Map<string, Generation>();
const listeners = new Set<() => void>();
const show = new Map<string, (project: FilmProject) => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const set = (key: string, next: Generation) => {
  generations.set(key, next);
  listeners.forEach((listener) => listener());
};

async function poll(projectId: string, assetId: string, jobId: string) {
  const key = `${projectId}:${assetId}`;
  const current = () => generations.get(key)?.jobId === jobId;
  try {
    while (current()) {
      const response = await apiFetch(`/api/projects/${projectId}/assets/${assetId}/generations/${jobId}`, {
        errorToast: false,
        signal: AbortSignal.timeout(15_000),
      });
      const { job, project } = await response.json();
      if (!current()) return;
      if (!job?.status) throw new Error('Could not check generation status.');
      if (job.status === 'failed') throw new Error(job.error || 'Generation failed');
      if (job.status === 'cancelled') return set(key, NONE);
      if (job.status === 'complete') {
        if (project) show.get(projectId)?.(project);
        return set(key, { jobId: null, error: null, createdVariantIds: job.createdVariantIds ?? [] });
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  } catch (error) {
    if (!current()) return;
    const message = error instanceof Error ? error.message : 'Could not check generation status.';
    set(key, { ...NONE, error: message });
    toast.error(message);
  }
}

/** Whether a picture of it is being made, for whoever only shows that. */
export function useAssetMaking(projectId: string | undefined, assetId: string | undefined): boolean {
  return useSyncExternalStore(subscribe, () => Boolean(generations.get(`${projectId}:${assetId}`)?.jobId));
}

/** Follows one picture job per asset; survives the card closing. */
export function useAssetGeneration(projectId: string, assetId: string, onProject: (project: FilmProject) => void) {
  const key = `${projectId}:${assetId}`;
  const { jobId, error, createdVariantIds } = useSyncExternalStore(subscribe, () => generations.get(key) ?? NONE);
  useEffect(() => void show.set(projectId, onProject), [projectId, onProject]);

  const follow = useCallback((id: string) => {
    set(key, { ...NONE, jobId: id });
    void poll(projectId, assetId, id);
  }, [assetId, key, projectId]);
  const clear = useCallback(() => {
    if (!generations.get(key)?.jobId) set(key, NONE);
  }, [key]);
  const cancel = useCallback(async () => {
    const running = generations.get(key)?.jobId;
    if (!running) return;
    await apiFetch(`/api/projects/${projectId}/jobs/${running}/cancel`, { method: 'POST' });
    if (generations.get(key)?.jobId === running) set(key, NONE);
  }, [key, projectId]);

  return { running: jobId !== null, error, createdVariantIds, follow, cancel, clear };
}
