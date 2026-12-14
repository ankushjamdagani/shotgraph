import { useCallback, useEffect, useRef, useState } from 'react';
import { apiJson } from '../../services/api';
import type { FilmProject } from '../../types';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';

export interface ProjectJob {
  id: string;
  jobId?: string;
  registry?: 'storyboard' | 'asset' | 'comfy' | 'motion' | 'previs-batch';
  nodeId: string;
  assetId?: string;
  panelId?: string;
  title?: string;
  status: 'preparing' | 'submitting' | 'waiting' | 'complete' | 'failed' | 'cancelled';
  phase?: 'queued' | 'running' | 'unknown';
  cancellationRequested?: boolean;
  canCancel?: boolean;
  startedAt: number;
  updatedAt?: number;
  error?: string;
  traceId?: string;
}

export function isActiveProjectJob(job: Pick<ProjectJob, 'status'>): boolean {
  return job.status !== 'complete' && job.status !== 'failed' && job.status !== 'cancelled';
}

export function describeJob(job: ProjectJob) {
  if (job.status === 'cancelled') return 'Cancelled';
  if (job.status === 'complete') return job.cancellationRequested ? 'Result available as an alternate' : 'Result available';
  if (job.status === 'failed') return 'Generation failed';
  if (job.cancellationRequested) return 'Still tracked. The provider cannot safely stop this run from Shotgraph.';
  if (job.status === 'waiting') {
    if (job.registry && job.registry !== 'comfy') {
      return job.phase === 'queued' ? 'Queued' : job.phase === 'running' ? 'Running' : 'Waiting';
    }
    return job.phase === 'queued' ? 'Queued in ComfyUI' : job.phase === 'running' ? 'Generating in ComfyUI' : 'Waiting for ComfyUI';
  }
  return job.status === 'submitting' ? 'Submitting' : 'Preparing';
}

export function ProjectJobs({ project, onOpenNode, onJobs }: {
  project: FilmProject;
  onOpenNode: (id: string) => void;
  onJobs: (jobs: ProjectJob[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [jobs, setJobs] = useState<ProjectJob[]>([]);
  const [error, setError] = useState('');
  const base = `/api/projects/${project.id}/jobs`;
  const onJobsRef = useRef(onJobs);
  onJobsRef.current = onJobs;

  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const result = await apiJson<{ jobs: ProjectJob[] }>(base, { signal, errorToast: false });
      if (!signal?.aborted) {
        setJobs(result.jobs);
        onJobsRef.current(result.jobs);
        setError('');
      }
    } catch (err) {
      if (!signal?.aborted) setError((err as Error).message);
    }
  }, [base]);

  // Refresh on mount / project change, and whenever the dialog opens.
  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh, open]);

  // Poll every 2s only while at least one job is active.
  const hasActive = jobs.some(isActiveProjectJob);
  useEffect(() => {
    if (!hasActive) return;
    const controller = new AbortController();
    const timer = setInterval(() => {
      void refresh(controller.signal);
    }, 2000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [hasActive, refresh]);

  // Subscribe to server-sent studio:jobs events so idle tabs and other-tab jobs update immediately.
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const source = new EventSource(`${base}/events`);
    const handleEvent = () => {
      void refresh();
    };
    source.addEventListener('studio:jobs', handleEvent);
    return () => {
      source.removeEventListener('studio:jobs', handleEvent);
      source.close();
    };
  }, [base, refresh]);

  const active = jobs.filter(isActiveProjectJob).length;
  return <>
    <Button size="sm" variant="secondary" borderTone="subtle" onClick={() => setOpen(true)}>Generation jobs{active ? ' (' + active + ')' : ''}</Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogTitle>Generation jobs</DialogTitle>
        <DialogDescription>Track generation, batch, and render jobs across this project.</DialogDescription>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <ul className="max-h-80 space-y-2 overflow-y-auto">
          {jobs.map(job => {
            const node = job.nodeId ? project.nodes[job.nodeId] : undefined;
            const asset = job.assetId ? project.assets?.[job.assetId] : undefined;
            const label = node?.title ?? (asset ? `Asset: ${asset.name}` : job.title ?? 'Removed node');
            const cancellable = job.canCancel ?? (job.status === 'waiting' && !job.cancellationRequested);
            return (
              <li key={job.id} className="rounded-md border border-subtle p-2">
                <p className="text-sm font-medium">{label}</p>
                <p className="text-xs text-text-muted">{describeJob(job)}</p>
                {job.error && <p className="text-xs text-danger">{job.error}</p>}
                <div className="mt-1 flex items-center gap-1">
                  {node && <Button size="sm" variant="quiet" onClick={() => { setOpen(false); onOpenNode(job.nodeId); }}>Open node</Button>}
                  {cancellable && <Button size="sm" variant="quiet" onClick={async () => {
                    try {
                      const { job: updated } = await apiJson<{ job: ProjectJob }>(`${base}/${job.id}/cancel`, { method: 'POST', errorToast: false });
                      setJobs(items => {
                        const next = items.map(item => item.id === updated.id ? updated : item);
                        onJobsRef.current(next);
                        return next;
                      });
                    } catch (err) { setError((err as Error).message); }
                  }}>{job.registry === 'comfy' || !job.registry ? 'Request cancellation' : 'Cancel'}</Button>}
                </div>
              </li>
            );
          })}
        </ul>
        {!jobs.length && !error && <p className="text-sm text-text-muted">No generation jobs yet.</p>}
      </DialogContent>
    </Dialog>
  </>;
}
