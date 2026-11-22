import { useEffect, useState } from 'react';
import { apiJson } from '../../services/api';
import type { FilmProject } from '../../types';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';

export interface ProjectJob {
  id: string;
  nodeId: string;
  status: 'preparing' | 'submitting' | 'waiting' | 'complete' | 'failed';
  phase?: 'queued' | 'running' | 'unknown';
  cancellationRequested?: boolean;
  startedAt: number;
  error?: string;
}

export function describeJob(job: ProjectJob) {
  if (job.status === 'complete') return job.cancellationRequested ? 'Result available as an alternate' : 'Result available';
  if (job.status === 'failed') return 'Generation failed';
  if (job.cancellationRequested) return 'Still tracked. The provider cannot safely stop this run from Shotgraph.';
  if (job.status === 'waiting') return job.phase === 'queued' ? 'Queued in ComfyUI' : job.phase === 'running' ? 'Generating in ComfyUI' : 'Waiting for ComfyUI';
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
  const base = `/api/projects/${project.id}/comfy/jobs`;
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const result = await apiJson<{ jobs: ProjectJob[] }>(base, { signal: controller.signal, errorToast: false });
        if (!controller.signal.aborted) {
          setJobs(result.jobs);
          onJobs(result.jobs);
          setError('');
        }
      } catch (error) {
        if (!controller.signal.aborted) setError((error as Error).message);
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, open ? 2200 : 5500);
      }
    };
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [base, onJobs, open]);

  const active = jobs.filter(job => job.status !== 'complete' && job.status !== 'failed').length;
  return <>
    <Button size="sm" variant="secondary" borderTone="subtle" onClick={() => setOpen(true)}>Generation jobs{active ? ' (' + active + ')' : ''}</Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogTitle>Generation jobs</DialogTitle>
        <DialogDescription>Track image and video generation across this project.</DialogDescription>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <ul className="max-h-80 space-y-2 overflow-y-auto">
          {jobs.map(job => <li key={job.id} className="rounded-md border border-subtle p-2">
            <p className="text-sm font-medium">{project.nodes[job.nodeId]?.title ?? 'Removed node'}</p>
            <p className="text-xs text-text-muted">{describeJob(job)}</p>
            {job.error && <p className="text-xs text-danger">{job.error}</p>}
            {project.nodes[job.nodeId] && <Button size="sm" variant="quiet" onClick={() => { setOpen(false); onOpenNode(job.nodeId); }}>Open node</Button>}
            {job.status === 'waiting' && !job.cancellationRequested && <Button size="sm" variant="quiet" onClick={async () => {
              try {
                const { job: updated } = await apiJson<{ job: ProjectJob }>(base + '/' + job.id + '/cancel', { method: 'POST', errorToast: false });
                setJobs(items => items.map(item => item.id === updated.id ? updated : item));
              } catch (error) { setError((error as Error).message); }
            }}>Request cancellation</Button>}
          </li>)}
        </ul>
        {!jobs.length && !error && <p className="text-sm text-text-muted">No generation jobs yet.</p>}
      </DialogContent>
    </Dialog>
  </>;
}
