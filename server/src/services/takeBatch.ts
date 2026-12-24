import { activeShot } from '../domain/activeChoices.js';
import { nanoid } from 'nanoid';
import { inCut, type ShotPlan } from '../domain/storyboard.js';
import { usableShotTakes } from '../domain/shotTakes.js';
import { ATTR, currentTraceId, withSpan } from '../observability/trace.js';
import { listMediaJobs, type MediaJob } from './comfyWorkflows.js';
import { shotApprovalState } from './frameFreshness.js';
import { emitJobChange } from './jobEvents.js';
import { ProjectService, type FilmProject, type VersionNode } from './projectService.js';
import type { ShotVideoProvider } from './shotVideoProviders.js';

export interface TakeBatchShot {
  planId: string;
  shotId: string;
  status: 'queued' | 'running' | 'done' | 'skipped' | 'failed';
  reason?: string;
}

export interface TakeBatchJob {
  id: string;
  projectId: string;
  /** The Scene. */
  nodeId: string;
  status: 'queued' | 'running' | 'complete' | 'failed' | 'cancelled';
  shots: TakeBatchShot[];
  traceId?: string;
  createdAt: string;
  updatedAt: string;
  error?: string;
}

/** Saves a finished video as a take of its shot. */
export type TakeSaver = (jobId: string) => Promise<unknown>;

const jobs = new Map<string, TakeBatchJob>();
const running = new Map<string, { controller: AbortController; done: Promise<void> }>();
const isActive = (job: TakeBatchJob) => job.status === 'queued' || job.status === 'running';

function touch(job: TakeBatchJob) {
  job.updatedAt = new Date().toISOString();
  emitJobChange(job.projectId);
}

/** Whether the shot has approved frames, is in the cut and has no take yet. `another` allows any angle, and one that has takes. */
function needsTake(project: FilmProject, plan: ShotPlan, shot: VersionNode | undefined, another = false): shot is VersionNode {
  return shot?.stage === 'shot' && (another || (inCut(plan) && usableShotTakes(project, shot.id).length === 0))
    && shotApprovalState(project, shot).status === 'approved';
}

/** The Scene's shots a first take can be made for. `planIds` narrows them; only `another` asks for a second take. */
export function shotsForTakes(project: FilmProject, sceneId: string, planIds?: readonly string[], another = false): TakeBatchShot[] {
  const scene = project.nodes[sceneId];
  if (scene?.stage !== 'scene') throw Object.assign(new Error('Scene not found.'), { statusCode: 404 });
  const busy = new Set([...jobs.values()].filter((job) => job.projectId === project.id && isActive(job))
    .flatMap((job) => job.shots.filter((shot) => shot.status === 'queued' || shot.status === 'running').map((shot) => shot.shotId)));
  return (scene.shotList ?? []).flatMap((plan): TakeBatchShot[] => {
    if (planIds && !planIds.includes(plan.id)) return [];
    const shot = activeShot(project, scene.id, plan.id);
    if (!needsTake(project, plan, shot, another) || busy.has(shot.id)) return [];
    return [{ planId: plan.id, shotId: shot.id, status: 'queued' }];
  });
}

/** Seconds a take has usually needed with this model, from the takes this project already has. */
export async function usualTakeSec(project: FilmProject, modelId: string): Promise<number | undefined> {
  const spent = (await listMediaJobs(project))
    .filter((job) => job.workflowId === modelId && job.status === 'complete' && job.finishedAt)
    .map((job) => (job.finishedAt! - job.startedAt) / 1000)
    .sort((a, b) => a - b);
  return spent.length ? Math.max(1, Math.round(spent[Math.floor(spent.length / 2)])) : undefined;
}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish);
  });

/** Someone saving the project at the same moment is not a reason to lose a take that was made. */
async function saveTake(save: TakeSaver, jobId: string) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await save(jobId);
    } catch (error) {
      if (attempt >= 4 || (error as { statusCode?: number }).statusCode !== 409) throw error;
      await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)));
    }
  }
}

async function makeTake(options: {
  job: TakeBatchJob; item: TakeBatchShot; projectRoot: string; provider: ShotVideoProvider; modelId: string;
  save: TakeSaver; pollMs: number; signal: AbortSignal; another?: { note?: string };
}) {
  const { job, item, projectRoot, provider, modelId, save, pollMs, signal, another } = options;
  await withSpan('take.batch.shot', 'stage', { [ATTR.nodeId]: item.shotId }, async () => {
    item.status = 'running';
    touch(job);
    try {
      const project = await ProjectService.mutateProject(projectRoot, () => false);
      // The shots before this one took a while. It may have left the cut or got a take since. It keeps its own Previs
      // even when another one was chosen meanwhile.
      const plan = project.nodes[job.nodeId]?.shotList?.find((entry) => entry.id === item.planId);
      if (!plan || !needsTake(project, plan, project.nodes[item.shotId], Boolean(another))) {
        return void Object.assign(item, { status: 'skipped', reason: 'not.needed' });
      }
      const request = { nodeId: item.shotId, modelId, seed: 0, ...(another ? { fresh: true, note: another.note } : {}) };
      const { reviewId } = (await provider.review(project, request)) as { reviewId: string };
      if (signal.aborted) return void Object.assign(item, { status: 'skipped', reason: 'cancelled' });
      let made: MediaJob = (await provider.start(project, { ...request, reviewId })) as MediaJob;
      let lost = 0;
      while (made.status !== 'complete' && made.status !== 'failed') {
        await pause(pollMs, signal);
        if (signal.aborted) {
          // What already runs may still finish; it then stays in the shot's history.
          await provider.cancel(project, made.id).catch(() => undefined);
          return void Object.assign(item, { status: 'skipped', reason: 'cancelled' });
        }
        try {
          made = (await provider.get(project, made.id)) ?? made;
          lost = 0;
        } catch (error) {
          if ((lost += 1) >= 10) throw error;
        }
      }
      if (made.status === 'failed') throw new Error(made.error || 'The take could not be made.');
      await saveTake(save, made.id);
      item.status = 'done';
    } catch (error) {
      item.status = 'failed';
      item.reason = error instanceof Error ? error.message : 'The take could not be made.';
    } finally {
      touch(job);
    }
  });
}

/** Makes one take for each given shot, one after another, and saves it. One shot failing never stops the others. */
export function startTakeBatch(options: {
  project: FilmProject;
  projectRoot: string;
  sceneId: string;
  provider: ShotVideoProvider;
  modelId: string;
  planIds?: string[];
  /** One more take of a shot that may already have some, with what should be different about it. */
  another?: { note?: string };
  save: TakeSaver;
  pollMs?: number;
}): TakeBatchJob {
  const { project, projectRoot, sceneId, provider, modelId, planIds, another, save, pollMs = 2000 } = options;
  const shots = shotsForTakes(project, sceneId, planIds, Boolean(another));
  if (!shots.length) throw Object.assign(new Error('No shot is waiting for a take. Approve its frame first.'), { statusCode: 409 });
  const now = new Date().toISOString();
  const job: TakeBatchJob = {
    id: `tkb_${nanoid(10)}`, projectId: project.id, nodeId: sceneId, status: 'queued', shots,
    traceId: currentTraceId(), createdAt: now, updatedAt: now,
  };
  const controller = new AbortController();
  jobs.set(job.id, job);
  const done = withSpan('take.batch', 'job', { 'studio.job.id': job.id, [ATTR.nodeId]: sceneId }, async () => {
    job.traceId ??= currentTraceId();
    job.status = 'running';
    touch(job);
    for (const item of shots) {
      if (controller.signal.aborted) break;
      await makeTake({ job, item, projectRoot, provider, modelId, save, pollMs, signal: controller.signal, another });
    }
    if (!controller.signal.aborted) {
      const failed = shots.filter((shot) => shot.status === 'failed');
      job.status = failed.length && !shots.some((shot) => shot.status === 'done') ? 'failed' : 'complete';
      if (failed.length) job.error = failed[0].reason;
    }
    touch(job);
  }).finally(() => running.delete(job.id));
  running.set(job.id, { controller, done });
  return job;
}

export const listTakeBatches = (projectId: string) => [...jobs.values()].filter((job) => job.projectId === projectId);

export function cancelTakeBatch(projectId: string, jobId: string): TakeBatchJob | undefined {
  const job = jobs.get(jobId);
  if (job?.projectId !== projectId) return undefined;
  if (!isActive(job)) return job;
  job.status = 'cancelled';
  for (const shot of job.shots) {
    if (shot.status === 'queued') Object.assign(shot, { status: 'skipped', reason: 'cancelled' });
  }
  running.get(jobId)?.controller.abort();
  touch(job);
  return job;
}

export async function waitForTakeBatch(jobId: string) {
  await running.get(jobId)?.done;
  return jobs.get(jobId);
}

export function clearTakeBatches() {
  for (const { controller } of running.values()) controller.abort();
  jobs.clear();
  running.clear();
}
