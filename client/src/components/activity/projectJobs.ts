import type { FilmProject } from '../../types';

export interface ProjectJob {
  id: string;
  jobId?: string;
  registry?: 'plan' | 'asset' | 'comfy' | 'motion' | 'previs-batch' | 'shot-plan' | 'take-batch' | 'voice' | 'place';
  nodeId: string;
  assetId?: string;
  assetIds?: string[];
  placeId?: string;
  planId?: string;
  title?: string;
  kind?: 'keyframe' | 'keyframe-batch' | 'treatment-images' | 'place';
  which?: 'start' | 'end';
  changeOf?: string;
  modelId?: string;
  status: 'preparing' | 'submitting' | 'waiting' | 'complete' | 'failed' | 'cancelled';
  phase?: 'queued' | 'running' | 'unknown';
  cancellationRequested?: boolean;
  canCancel?: boolean;
  startedAt: number;
  updatedAt?: number;
  error?: string;
  traceId?: string;
  /** Where each part of a batch stands. */
  items?: ProjectJobItem[];
}

export interface ProjectJobItem {
  nodeId: string;
  planId?: string;
  status: 'queued' | 'waiting_for_set' | 'running' | 'done' | 'skipped' | 'failed';
  error?: string;
  /** Why it was skipped: a `CameraReason`. */
  reason?: string;
  previsId?: string;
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

export function jobTitle(job: Pick<ProjectJob, 'nodeId' | 'assetId' | 'title' | 'registry'>, project: Pick<FilmProject, 'nodes' | 'assets'>): string {
  const node = job.nodeId ? project.nodes[job.nodeId] : undefined;
  const asset = job.assetId ? project.assets?.[job.assetId] : undefined;
  // The node is the whole script; the job made one line of it.
  if (job.registry === 'voice' && node) return `A voice in ${node.title}`;
  return node?.title ?? (asset ? `Asset: ${asset.name}` : job.title ?? 'Removed node');
}

export function formatElapsed(startedAt: number, now = Date.now()): string {
  const totalSeconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export interface JobTransition {
  type: 'complete' | 'failed';
  job: ProjectJob;
}

/**
 * Compare previous job statuses with the latest list and emit toast-worthy
 * transitions (active -> complete or active -> failed).
 * Passing `null` for `prevStatuses` represents the first load and emits nothing.
 */
export function detectJobTransitions(
  prevStatuses: ReadonlyMap<string, ProjectJob['status']> | null,
  nextJobs: readonly ProjectJob[],
): { transitions: JobTransition[]; nextStatuses: Map<string, ProjectJob['status']> } {
  const nextStatuses = new Map<string, ProjectJob['status']>();
  const transitions: JobTransition[] = [];

  for (const job of nextJobs) {
    nextStatuses.set(job.id, job.status);
    if (!prevStatuses) continue;
    const prev = prevStatuses.get(job.id);
    if (!prev || !isActiveProjectJob({ status: prev })) continue;
    if (job.status === 'complete' || job.status === 'failed') {
      transitions.push({ type: job.status, job });
    }
  }

  return { transitions, nextStatuses };
}
