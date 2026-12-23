import { isDeepStrictEqual } from 'node:util';
import { nanoid } from 'nanoid';
import { sceneSettingFacts } from '../domain/sceneSetting.js';
import { shotPlannerInput, withFreshPlanIds } from '../domain/shotPlannerInput.js';
import { normalizeShotSubjects } from '../domain/shotSubjects.js';
import { mergeAndNormalizePlans, type ShotPlan } from '../domain/storyboard.js';
import { applyNodeSaveAttribution } from '../observability/lineage.js';
import type { LineageRef } from '../observability/lineageSnapshot.js';
import { ATTR, currentTraceId, withSpan } from '../observability/trace.js';
import { emitJobChange } from './jobEvents.js';
import { ProjectService, type FilmProject, type VersionNode } from './projectService.js';
import { normalizeShotPlaces } from './shotPlace.js';

export interface ShotPlanBatchScene {
  nodeId: string;
  status: 'queued' | 'running' | 'done' | 'skipped' | 'failed';
  reason?: string;
}

export interface ShotPlanBatchJob {
  id: string;
  projectId: string;
  status: 'queued' | 'running' | 'complete' | 'failed' | 'cancelled';
  scenes: ShotPlanBatchScene[];
  traceId?: string;
  createdAt: string;
  updatedAt: string;
  error?: string;
}

/** Drafts the shots of one Scene. */
export type ShotPlanner = (options: {
  project: FilmProject;
  scene: VersionNode;
  input: ReturnType<typeof scenePlannerInput>;
  signal: AbortSignal;
}) => Promise<{ panels: ShotPlan[]; lineage?: LineageRef }>;

/** Scenes drafted at the same time. Each one is a separate run of the text model. */
const AT_ONCE = 3;

const jobs = new Map<string, ShotPlanBatchJob>();
const running = new Map<string, { controller: AbortController; done: Promise<void> }>();
const isActive = (job: ShotPlanBatchJob) => job.status === 'queued' || job.status === 'running';

/** Setting and notes are read from the project: location and time from the Script, the rest from the Scene. */
export function sceneFactsForPlanner(project: FilmProject, scene: VersionNode) {
  const { lightRig: _rig, ...setting } = sceneSettingFacts(project, scene.id);
  const notes = scene.artifacts?.sceneNotes?.trim();
  return { setting, ...(notes ? { notes } : {}) };
}

function scenePlannerInput(project: FilmProject, scene: VersionNode) {
  const input = shotPlannerInput(project, scene);
  return { ...input, scene: { ...input.scene, ...sceneFactsForPlanner(project, scene) } };
}

function touch(job: ShotPlanBatchJob) {
  job.updatedAt = new Date().toISOString();
  emitJobChange(job.projectId);
}

async function planScene(job: ShotPlanBatchJob, item: ShotPlanBatchScene, projectRoot: string, plan: ShotPlanner, signal: AbortSignal) {
  await withSpan('shotlist.batch.scene', 'stage', { [ATTR.nodeId]: item.nodeId }, async () => {
    item.status = 'running';
    touch(job);
    const skip = (reason: string) => { item.status = 'skipped'; item.reason = reason; };
    try {
      const project = await ProjectService.mutateProject(projectRoot, () => false);
      const scene = project.nodes[item.nodeId];
      if (scene?.stage !== 'scene') return skip('scene.removed');
      if (scene.shotList?.length) return skip('already.planned');
      const input = scenePlannerInput(project, scene);
      const drafted = await plan({ project, scene, input, signal });
      if (signal.aborted) return skip('cancelled');
      const panels = withFreshPlanIds(drafted.panels, nanoid(6));
      await ProjectService.mutateProject(projectRoot, (fresh) => {
        const target = fresh.nodes[item.nodeId];
        // Whoever planned the scene meanwhile keeps their shots.
        if (target?.stage !== 'scene') { skip('scene.removed'); return false; }
        if (target.shotList?.length) { skip('already.planned'); return false; }
        if (!isDeepStrictEqual(scenePlannerInput(fresh, target), input)) throw new Error('The scene changed while its shots were being planned. Plan them again.');
        target.shotList = normalizeShotSubjects(fresh, normalizeShotPlaces(fresh, target, mergeAndNormalizePlans([], panels)), { drop: true });
        const traceId = currentTraceId();
        applyNodeSaveAttribution(target, {
          changesContent: true,
          ...(traceId ? { appliedDrafts: [{ traceId, action: 'shotList.breakdown', skillId: 'shotListPlanner', lineage: drafted.lineage }] } : {}),
        });
      }, { historyLabel: 'Planned shots', historyDetail: scene.title });
      if (item.status === 'running') item.status = 'done';
    } catch (error) {
      if (signal.aborted) return skip('cancelled');
      item.status = 'failed';
      item.reason = error instanceof Error ? error.message : 'Could not plan the shots.';
    } finally {
      touch(job);
    }
  });
}

/** Drafts shots for every given Scene that has none. One scene failing never stops the others. */
export function startShotPlanBatch(options: {
  project: FilmProject;
  projectRoot: string;
  nodeIds: string[];
  plan: ShotPlanner;
}): ShotPlanBatchJob {
  const { project, projectRoot, plan } = options;
  const busy = new Set([...jobs.values()].filter((job) => job.projectId === project.id && isActive(job))
    .flatMap((job) => job.scenes.filter((scene) => scene.status === 'queued' || scene.status === 'running').map((scene) => scene.nodeId)));
  const nodeIds = [...new Set(options.nodeIds)];
  for (const id of nodeIds) {
    if (project.nodes[id]?.stage !== 'scene') throw Object.assign(new Error('Scene not found.'), { statusCode: 404 });
  }
  const wanted = nodeIds.filter((id) => !busy.has(id) && !project.nodes[id].shotList?.length);
  if (!wanted.length) throw Object.assign(new Error('Every scene has shots, or they are being planned.'), { statusCode: 409 });
  const now = new Date().toISOString();
  const job: ShotPlanBatchJob = {
    id: `spb_${nanoid(10)}`,
    projectId: project.id,
    status: 'queued',
    scenes: wanted.map((nodeId) => ({ nodeId, status: 'queued' })),
    traceId: currentTraceId(),
    createdAt: now,
    updatedAt: now,
  };
  const controller = new AbortController();
  jobs.set(job.id, job);
  const done = withSpan('shotlist.batch', 'job', { 'studio.job.id': job.id }, async () => {
    job.traceId ??= currentTraceId();
    job.status = 'running';
    touch(job);
    const queue = [...job.scenes];
    const work = async () => {
      for (let item = queue.shift(); item && !controller.signal.aborted; item = queue.shift()) {
        await planScene(job, item, projectRoot, plan, controller.signal);
      }
    };
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, work));
    if (!controller.signal.aborted) {
      const failed = job.scenes.filter((scene) => scene.status === 'failed');
      job.status = failed.length && !job.scenes.some((scene) => scene.status === 'done') ? 'failed' : 'complete';
      if (failed.length) job.error = failed[0].reason;
    }
    touch(job);
  }).finally(() => running.delete(job.id));
  running.set(job.id, { controller, done });
  return job;
}

export const listShotPlanBatches = (projectId: string) => [...jobs.values()].filter((job) => job.projectId === projectId);

export function cancelShotPlanBatch(projectId: string, jobId: string): ShotPlanBatchJob | undefined {
  const job = jobs.get(jobId);
  if (job?.projectId !== projectId) return undefined;
  if (!isActive(job)) return job;
  job.status = 'cancelled';
  for (const scene of job.scenes) {
    if (scene.status === 'queued') Object.assign(scene, { status: 'skipped', reason: 'cancelled' });
  }
  running.get(jobId)?.controller.abort();
  touch(job);
  return job;
}

export async function waitForShotPlanBatch(jobId: string) {
  await running.get(jobId)?.done;
  return jobs.get(jobId);
}

export function clearShotPlanBatches() {
  for (const { controller } of running.values()) controller.abort();
  jobs.clear();
  running.clear();
}
