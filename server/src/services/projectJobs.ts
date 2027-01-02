import { cancelAssetJob, listAssetJobs } from '../routes/assetRoutes.js';
import { cancelStoryboardJob, listStoryboardJobs } from '../routes/storyboardRoutes.js';
import { getMediaJob, listMediaJobs, requestJobCancellation, type MediaJob } from './comfyWorkflows.js';
import { cancelMotionJobById, listMotionJobs } from './motionRuntime.js';
import { cancelPrevisBatchJob, listPrevisBatchJobs, type PrevisBatchJob } from './previsBatch.js';
import { cancelShotPlanBatch, listShotPlanBatches, type ShotPlanBatchJob } from './shotPlanBatch.js';
import { cancelTakeBatch, listTakeBatches, type TakeBatchJob } from './takeBatch.js';
import { cancelVoiceJob, listVoiceJobs } from './voiceGenerationService.js';
import { cancelPlaceJob, listPlaceJobs, recoverPlaceJobs } from './builtPlaces.js';
import type { FilmProject } from './projectService.js';

/** A finished set is named by itself: the app adds "is ready". */
const placeJobTitle = ({ name, phaseLabel, status }: { name: string; phaseLabel: string; status: string }) =>
  status !== 'complete' ? `${name}: ${phaseLabel}` : phaseLabel === 'Complete' ? `The 3D set of ${name}` : `The 3D set of ${name} (not in use: the location changed meanwhile)`;

export type JobRegistryKind = 'plan' | 'asset' | 'comfy' | 'motion' | 'previs-batch' | 'shot-plan' | 'take-batch' | 'voice' | 'place';

export interface NormalizedProjectJob {
  id: string;
  jobId: string;
  registry: JobRegistryKind;
  nodeId: string;
  assetId?: string;
  assetIds?: string[];
  placeId?: string;
  planId?: string;
  status: 'preparing' | 'submitting' | 'waiting' | 'complete' | 'failed' | 'cancelled';
  phase?: 'queued' | 'running' | 'unknown';
  cancellationRequested?: boolean;
  canCancel: boolean;
  startedAt: number;
  updatedAt?: number;
  error?: string;
  traceId?: string;
  title?: string;
  kind?: 'keyframe' | 'keyframe-batch' | 'treatment-images' | 'place';
  /** Which end of its shot a frame shows. */
  which?: 'start' | 'end';
  changeOf?: string;
  modelId?: string;
  counts?: import('../routes/storyboardRoutes.js').KeyframeJob['counts'];
  /** Where each part of a batch stands: a scene being planned, or a shot whose camera, frame or take is being made. */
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

export const TERMINAL_JOB_LIMIT = 50;
export const TERMINAL_JOB_WINDOW_MS = 24 * 60 * 60 * 1000;

export function isTerminalJobStatus(status: NormalizedProjectJob['status']): boolean {
  return status === 'complete' || status === 'failed' || status === 'cancelled';
}

function parseTs(value: string | number | undefined, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function mapQueueStatus(status: 'queued' | 'running' | 'complete' | 'failed' | 'cancelled'): {
  status: NormalizedProjectJob['status'];
  phase?: NormalizedProjectJob['phase'];
  canCancel: boolean;
} {
  if (status === 'queued') return { status: 'waiting', phase: 'queued', canCancel: true };
  if (status === 'running') return { status: 'waiting', phase: 'running', canCancel: true };
  return { status, canCancel: false };
}

function normalizeShotPlanBatch(job: ShotPlanBatchJob, now: number): NormalizedProjectJob {
  const startedAt = parseTs(job.createdAt, now);
  return {
    id: job.id,
    jobId: job.id,
    registry: 'shot-plan',
    nodeId: '',
    ...mapQueueStatus(job.status),
    startedAt,
    updatedAt: parseTs(job.updatedAt, startedAt),
    ...(job.error ? { error: job.error } : {}),
    ...(job.traceId ? { traceId: job.traceId } : {}),
    title: `Shot plans (${job.scenes.length} ${job.scenes.length === 1 ? 'scene' : 'scenes'})`,
    items: job.scenes.map(({ nodeId, status, reason }) => ({ nodeId, status, ...(status === 'failed' ? { error: reason } : {}) })),
  };
}

function normalizePrevisBatch(job: PrevisBatchJob, now: number): NormalizedProjectJob {
  const startedAt = parseTs(job.createdAt, now);
  return {
    id: job.id,
    jobId: job.id,
    registry: 'previs-batch',
    nodeId: job.nodeId,
    ...mapQueueStatus(job.status),
    startedAt,
    updatedAt: parseTs(job.updatedAt, startedAt),
    ...(job.error ? { error: job.error } : {}),
    ...(job.traceId ? { traceId: job.traceId } : {}),
    title: `Previs batch (${job.panels.length})`,
    items: job.panels.map(({ planId, previsId, status, reason }) => ({
      nodeId: job.nodeId, planId, previsId, status, ...(status === 'failed' ? { error: reason } : status === 'skipped' ? { reason } : {}),
    })),
  };
}

function normalizeTakeBatch(job: TakeBatchJob, now: number): NormalizedProjectJob {
  const startedAt = parseTs(job.createdAt, now);
  return {
    id: job.id,
    jobId: job.id,
    registry: 'take-batch',
    nodeId: job.nodeId,
    ...mapQueueStatus(job.status),
    startedAt,
    updatedAt: parseTs(job.updatedAt, startedAt),
    ...(job.error ? { error: job.error } : {}),
    ...(job.traceId ? { traceId: job.traceId } : {}),
    title: `Takes (${job.shots.length})`,
    items: job.shots.map(({ planId, status, reason }) => ({
      nodeId: job.nodeId, planId, status, ...(status === 'failed' ? { error: reason } : {}),
    })),
  };
}

function normalizeComfyJob(job: MediaJob): NormalizedProjectJob {
  return {
    id: job.id,
    jobId: job.id,
    registry: 'comfy',
    nodeId: job.nodeId,
    status: job.status,
    ...(job.phase ? { phase: job.phase } : {}),
    ...(job.cancellationRequested ? { cancellationRequested: true } : {}),
    canCancel: job.status === 'waiting' && !job.cancellationRequested,
    startedAt: job.startedAt,
    ...(job.error ? { error: job.error } : {}),
    ...(job.traceId ? { traceId: job.traceId } : {}),
  };
}

export async function listProjectJobs(
  project: FilmProject,
  options: { now?: number; refreshComfy?: boolean } = {},
): Promise<NormalizedProjectJob[]> {
  const now = options.now ?? Date.now();
  const normalized: NormalizedProjectJob[] = [];

  for (const job of listStoryboardJobs(project.id)) {
    const mapped = mapQueueStatus(job.status);
    normalized.push({
      id: job.id,
      jobId: job.id,
      registry: 'plan',
      nodeId: job.nodeId,
      ...(job.kind === 'panel' ? { planId: job.planId } : {}),
      ...mapped,
      startedAt: parseTs(job.createdAt, now),
      updatedAt: parseTs(job.updatedAt, parseTs(job.createdAt, now)),
      ...(job.error ? { error: job.error } : {}),
      ...(job.traceId ? { traceId: job.traceId } : {}),
      ...(job.kind === 'keyframe' && job.which && job.which !== 'both' ? { which: job.which, changeOf: job.changeOf, modelId: job.options.modelId } : {}),
      ...('counts' in job ? { kind: job.kind, counts: job.counts, ...('items' in job && job.items ? { items: job.items } : {}) } : {}),
      title: job.kind === 'panel' ? 'Storyboard sketch' : job.kind === 'batch' ? `Sketch batch (${job.planIds.length})`
        : job.kind === 'treatment-images' ? 'Look images'
        : job.kind === 'keyframe' ? 'Shot keyframe' : 'Shot keyframe batch',
    });
  }

  for (const job of listAssetJobs(project.id)) {
    const mapped = mapQueueStatus(job.status);
    const assetName = project.assets?.[job.assetId]?.name;
    normalized.push({
      id: job.id,
      jobId: job.id,
      registry: 'asset',
      nodeId: '',
      assetId: job.assetId,
      ...mapped,
      startedAt: parseTs(job.createdAt, now),
      updatedAt: parseTs(job.updatedAt, parseTs(job.createdAt, now)),
      ...(job.error ? { error: job.error } : {}),
      ...(job.traceId ? { traceId: job.traceId } : {}),
      title: assetName ? `Asset: ${assetName}` : 'Asset generation',
    });
  }

  normalized.push(
    ...listShotPlanBatches(project.id).map((job) => normalizeShotPlanBatch(job, now)),
    ...listPrevisBatchJobs(project.id).map((job) => normalizePrevisBatch(job, now)),
    ...listTakeBatches(project.id).map((job) => normalizeTakeBatch(job, now)),
  );

  const motionJobs = await listMotionJobs(project.id, project.projectRoot);
  for (const job of motionJobs) {
    const mapped = mapQueueStatus(job.status);
    const startedAt = parseTs(job.startedAt, parseTs(job.finishedAt, now));
    const updatedAt = parseTs(job.finishedAt, startedAt);
    normalized.push({
      id: job.id,
      jobId: job.id,
      registry: 'motion',
      nodeId: job.nodeId,
      ...mapped,
      startedAt,
      updatedAt,
      ...(job.error ? { error: job.error } : {}),
      ...(job.traceId ? { traceId: job.traceId } : {}),
      title: `Motion ${job.action}`,
    });
  }

  for (const job of listVoiceJobs(project.id)) {
    const mapped =
      job.status === 'queued'
        ? { status: 'waiting' as const, phase: 'queued' as const, canCancel: true }
        : job.status === 'running'
          ? { status: 'waiting' as const, phase: 'running' as const, canCancel: true }
          : job.status === 'complete'
            ? { status: 'complete' as const, canCancel: false }
            : job.status === 'cancelled'
              ? { status: 'cancelled' as const, canCancel: false }
              : { status: 'failed' as const, canCancel: false };
    normalized.push({
      id: job.id,
      jobId: job.id,
      registry: 'voice',
      nodeId: job.scriptId,
      ...mapped,
      startedAt: parseTs(job.createdAt, now),
      updatedAt: parseTs(job.updatedAt, parseTs(job.createdAt, now)),
      ...(job.error ? { error: job.error.message } : {}),
      title: job.kind === 'read' ? 'Table read' : `Voice: ${job.transcriptExcerpt.slice(0, 40)}`,
    });
  }

  await recoverPlaceJobs(project);
  for (const job of listPlaceJobs(project.id)) {
    const mapped = mapQueueStatus(job.status);
    normalized.push({
      id: job.id,
      jobId: job.id,
      registry: 'place',
      kind: 'place',
      nodeId: '',
      ...(job.placeId ? { placeId: job.placeId } : {}),
      ...(job.assetIds?.length ? { assetIds: job.assetIds } : {}),
      ...mapped,
      startedAt: parseTs(job.createdAt, now),
      updatedAt: parseTs(job.updatedAt, parseTs(job.createdAt, now)),
      ...(job.error ? { error: job.error } : {}),
      ...(job.traceId ? { traceId: job.traceId } : {}),
      title: placeJobTitle(job),
    });
  }

  const recordedComfy = await listMediaJobs(project);
  const comfyJobs = options.refreshComfy === false
    ? recordedComfy
    : await Promise.all(
        recordedComfy.slice(0, 50).map((job) =>
          job.status === 'waiting' ? getMediaJob(project, job.id).catch(() => job) : job,
        ),
      );
  for (const job of comfyJobs) {
    if (job) normalized.push(normalizeComfyJob(job));
  }

  return applyJobRetention(normalized, now);
}

export function applyJobRetention(
  jobs: NormalizedProjectJob[],
  now = Date.now(),
): NormalizedProjectJob[] {
  const active: NormalizedProjectJob[] = [];
  const terminal: NormalizedProjectJob[] = [];

  for (const job of jobs) {
    if (isTerminalJobStatus(job.status)) {
      const finishedAt = job.updatedAt ?? job.startedAt;
      if (now - finishedAt <= TERMINAL_JOB_WINDOW_MS) {
        terminal.push(job);
      }
    } else {
      active.push(job);
    }
  }

  terminal.sort((a, b) => (b.updatedAt ?? b.startedAt) - (a.updatedAt ?? a.startedAt));
  const retainedTerminal = terminal.slice(0, TERMINAL_JOB_LIMIT);

  return [...active, ...retainedTerminal].sort((a, b) => b.startedAt - a.startedAt);
}

export async function cancelProjectJob(
  project: FilmProject,
  jobId: string,
): Promise<NormalizedProjectJob | undefined> {
  const sb = cancelStoryboardJob(project.id, jobId);
  if (sb) {
    const mapped = mapQueueStatus(sb.status);
    return {
      id: sb.id,
      jobId: sb.id,
      registry: 'plan',
      nodeId: sb.nodeId,
      ...('counts' in sb ? { kind: sb.kind, counts: sb.counts } : {}),
      ...mapped,
      startedAt: parseTs(sb.createdAt, Date.now()),
      updatedAt: parseTs(sb.updatedAt, Date.now()),
      ...(sb.error ? { error: sb.error } : {}),
      ...(sb.traceId ? { traceId: sb.traceId } : {}),
    };
  }

  const asset = cancelAssetJob(project.id, jobId);
  if (asset) {
    const mapped = mapQueueStatus(asset.status);
    return {
      id: asset.id,
      jobId: asset.id,
      registry: 'asset',
      nodeId: '',
      assetId: asset.assetId,
      ...mapped,
      startedAt: parseTs(asset.createdAt, Date.now()),
      updatedAt: parseTs(asset.updatedAt, Date.now()),
      ...(asset.error ? { error: asset.error } : {}),
      ...(asset.traceId ? { traceId: asset.traceId } : {}),
    };
  }

  const shotPlans = cancelShotPlanBatch(project.id, jobId);
  if (shotPlans) return normalizeShotPlanBatch(shotPlans, Date.now());

  const previs = cancelPrevisBatchJob(project.id, jobId);
  if (previs) return normalizePrevisBatch(previs, Date.now());

  const takes = cancelTakeBatch(project.id, jobId);
  if (takes) return normalizeTakeBatch(takes, Date.now());

  const voice = cancelVoiceJob(project.id, jobId);
  if (voice) {
    return {
      id: voice.id,
      jobId: voice.id,
      registry: 'voice',
      nodeId: voice.scriptId,
      status: 'cancelled',
      canCancel: false,
      startedAt: parseTs(voice.createdAt, Date.now()),
      updatedAt: parseTs(voice.updatedAt, Date.now()),
    };
  }

  const motion = cancelMotionJobById(project.id, jobId);
  if (motion) {
    const mapped = mapQueueStatus(motion.status);
    return {
      id: motion.id,
      jobId: motion.id,
      registry: 'motion',
      nodeId: motion.nodeId,
      ...mapped,
      startedAt: parseTs(motion.startedAt, Date.now()),
      ...(motion.error ? { error: motion.error } : {}),
      ...(motion.traceId ? { traceId: motion.traceId } : {}),
    };
  }

  const place = cancelPlaceJob(project.id, jobId);
  if (place) {
    const mapped = mapQueueStatus(place.status);
    return {
      id: place.id,
      jobId: place.id,
      registry: 'place',
      kind: 'place',
      nodeId: '',
      ...mapped,
      startedAt: parseTs(place.createdAt, Date.now()),
      updatedAt: parseTs(place.updatedAt, Date.now()),
      ...(place.error ? { error: place.error } : {}),
      ...(place.traceId ? { traceId: place.traceId } : {}),
      title: placeJobTitle(place),
    };
  }

  if (/^[a-f0-9]{64}$/.test(jobId)) {
    const comfy = await requestJobCancellation(project, jobId);
    if (comfy) return normalizeComfyJob(comfy);
  }

  return undefined;
}
