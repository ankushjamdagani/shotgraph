import { getMediaJob, inspectMediaJob, latestMediaJob, listWorkflows, requestJobCancellation, startMediaJob } from './comfyWorkflows.js';
import type { FilmProject } from './projectService.js';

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
}

export interface ShotVideoProvider {
  id: string;
  label: string;
  review(project: FilmProject, request: ShotVideoRequest): Promise<unknown>;
  latest(project: FilmProject, nodeId: string): ReturnType<typeof latestMediaJob>;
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
  get: getMediaJob,
  cancel: (project, jobId) => requestJobCancellation(project, jobId, 'shot'),
  takeId: jobId => 'node_comfy_' + jobId,
  review: async (project, request) => inspectMediaJob(project, await toWorkflow(project, request)),
  start: async (project, request) => startMediaJob(project, await toWorkflow(project, request)),
};

export function shotVideoProvider(providerId: string): ShotVideoProvider | undefined {
  return providerId === comfyUI.id ? comfyUI : undefined;
}
