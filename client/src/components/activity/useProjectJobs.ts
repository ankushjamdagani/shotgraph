import { useCallback, useEffect, useRef, useState } from 'react';
import { apiJson } from '../../services/api';
import { isActiveProjectJob, type ProjectJob } from './projectJobs';

/**
 * Jobs of one project: loaded on open, polled every 2s while any job is active,
 * and refreshed on the server's `studio:jobs` events. Only the newest request's
 * response is applied, and nothing from a previous project lands after a switch.
 */
export function useProjectJobs(projectId?: string) {
  const [jobs, setJobs] = useState<ProjectJob[]>([]);
  const [error, setError] = useState('');
  const base = projectId ? `/api/projects/${projectId}/jobs` : '';
  const currentBase = useRef(base);
  currentBase.current = base;
  const latestRequest = useRef(0);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    if (!base) return;
    const request = ++latestRequest.current;
    const isCurrent = () => !signal?.aborted && currentBase.current === base && latestRequest.current === request;
    try {
      const result = await apiJson<{ jobs: ProjectJob[] }>(base, { signal, errorToast: false });
      if (!isCurrent()) return;
      setJobs(result.jobs);
      setError('');
    } catch (err) {
      if (isCurrent()) setError((err as Error).message);
    }
  }, [base]);

  // Load on mount and on project change.
  useEffect(() => {
    setJobs([]);
    setError('');
    if (!base) return;
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [base, refresh]);

  // Poll every 2s only while at least one job is active.
  const hasActive = jobs.some(isActiveProjectJob);
  useEffect(() => {
    if (!base || !hasActive) return;
    const controller = new AbortController();
    const timer = setInterval(() => {
      void refresh(controller.signal);
    }, 2000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [base, hasActive, refresh]);

  // Server-sent studio:jobs events keep idle tabs and other-tab jobs current.
  useEffect(() => {
    if (!base || typeof EventSource === 'undefined') return;
    const controller = new AbortController();
    const source = new EventSource(`${base}/events`);
    const handleEvent = () => {
      void refresh(controller.signal);
    };
    source.addEventListener('studio:jobs', handleEvent);
    return () => {
      controller.abort();
      source.removeEventListener('studio:jobs', handleEvent);
      source.close();
    };
  }, [base, refresh]);

  const cancel = useCallback(async (job: ProjectJob) => {
    if (!base) return;
    try {
      const { job: updated } = await apiJson<{ job: ProjectJob }>(`${base}/${job.id}/cancel`, { method: 'POST', errorToast: false });
      if (currentBase.current !== base) return;
      setJobs(items => items.map(item => item.id === updated.id ? updated : item));
      setError('');
    } catch (err) {
      if (currentBase.current === base) setError((err as Error).message);
    }
  }, [base]);

  return { jobs, error, cancel, refresh };
}
