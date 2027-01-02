import { filterActiveShotJobs } from '../domain/shotVideoJobs.js';
import { getMediaJob, inspectMediaJob, latestMediaJob, listMediaJobs, listWorkflows, requestJobCancellation, startMediaJob, type MediaJob } from './comfyWorkflows.js';
import type { FilmProject } from './projectService.js';

export interface ShotVideoNote {
  atSec: number;
  text: string;
}

export interface ShotVideoRequest {
  nodeId: string;
  modelId: string;
  prompt?: string;
  reference?: string;
  seed?: number;
  fresh?: boolean;
  reviewId?: string;
  /** What this one take should do differently. */
  note?: string;
  notes?: ShotVideoNote[];
  leaveOut?: string;
  after?: string;
  group?: string;
}

export interface ShotVideoProvider {
  id: string;
  label: string;
  review(project: FilmProject, request: ShotVideoRequest): Promise<unknown>;
  latest(project: FilmProject, nodeId: string): ReturnType<typeof latestMediaJob>;
  jobs(project: FilmProject, nodeId: string): Promise<MediaJob[]>;
  get(project: FilmProject, jobId: string): ReturnType<typeof getMediaJob>;
  cancel(project: FilmProject, jobId: string): ReturnType<typeof requestJobCancellation>;
  takeId(jobId: string): string;
  start(project: FilmProject, request: ShotVideoRequest): Promise<{ id: string }>;
}

async function toWorkflow(project: FilmProject, { modelId, ...input }: ShotVideoRequest) {
  const workflows = await listWorkflows(project);
  if (!workflows.some(workflow => workflow?.id === modelId && workflow.kind === 'video')) {
    throw Object.assign(new Error('Choose a video workflow.'), { statusCode: 422 });
  }
  return { ...input, workflowId: modelId };
}
const comfyUI: ShotVideoProvider = {
  id: 'comfyui',
  label: 'ComfyUI',
  latest: latestMediaJob,
  async jobs(project, nodeId) {
    const all = await listMediaJobs(project);
    const active = filterActiveShotJobs(all, nodeId, (job) => Boolean(project.nodes[comfyUI.takeId(job.id)]));
    return Promise.all(active.map(async (job) => {
      if (job.status === 'complete' || (job.status === 'submitting' && job.error)) return job;
      try {
        return await getMediaJob(project, job.id);
      } catch {
        return job;
      }
    }));
  },
  get: getMediaJob,
  cancel: (project, jobId) => requestJobCancellation(project, jobId, 'shot'),
  takeId: jobId => 'node_comfy_' + jobId,
  review: async (project, request) => inspectMediaJob(project, await toWorkflow(project, request)),
  start: async (project, request) => startMediaJob(project, await toWorkflow(project, request)),
};

export function shotVideoProvider(providerId: string): ShotVideoProvider | undefined {
  return providerId === comfyUI.id ? comfyUI : undefined;
}
