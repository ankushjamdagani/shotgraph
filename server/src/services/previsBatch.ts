import { previsAt, cameraChanges, shotLayout, withItemIds, withPlace } from '../domain/shotSet.js';
import { activePrevis } from '../domain/activeChoices.js';
import { planById } from '../domain/shotPlan.js';
import { effectivePlan } from '../domain/reframe.js';
import { effectiveOptics } from '../domain/previs/camera.js';
import { inCut, type ShotPlan } from '../domain/storyboard.js';
import {
  addCamera,
  approvedCameraOf,
  cameraInUseOf,
  fillCamera,
  isUntouched,
  planFacts,
  removeCamera,
  shotCameraOf,
  shotLocation,
} from '../domain/shotCameras.js';
import { skippedShotWords, type CameraReason } from '../domain/cameraReasons.js';
import { isDeepStrictEqual } from 'node:util';
import { nanoid } from 'nanoid';
import { castSignature, planCast, shotPlaceId } from '../domain/assets.js';
import { rehearsalPanelAspectRatio, seedPrevisShot } from '../domain/rehearsalIntent.js';
import { needsNoCamera } from '../domain/shotSpec.js';
import { applyNodeSaveAttribution, resolveAppliedDraftEntries, type ResolvedDraftAttribution } from '../observability/lineage.js';
import { ATTR, currentTraceId, recordError, withSpan } from '../observability/trace.js';
import { emitJobChange } from './jobEvents.js';
import { previsSubjectKey, type PrevisLayout } from './previsLayout.js';
import { ProjectService, type FilmProject, type ShotCamera, type VersionNode } from './projectService.js';
import { planShotCamera } from './shotCamera/plan.js';
import { keepsItsCamera, putCameraInSet, setOfShot } from './placeShot.js';
import { activeSetJob, makeSet, missingSets, waitForSet, type SetAnswer, type SetPlanner } from './setForShots.js';
import { ensurePrevisShot, ensureScenePrevis } from './scenePrevisNode.js';
export { ensurePrevisShot, ensureScenePrevis };

export type PrevisBatchPanelStatus = 'queued' | 'waiting_for_set' | 'running' | 'done' | 'skipped' | 'failed';

export interface PrevisBatchPanelState {
  planId: string;
  status: PrevisBatchPanelStatus;
  reason?: string;
  previsId?: string;
  /** The camera this job was asked to fill. */
  cameraId?: string;
}

export type PrevisBatchJobStatus = 'queued' | 'running' | 'complete' | 'failed' | 'cancelled';

export interface PrevisBatchJob {
  id: string;
  projectId: string;
  nodeId: string;
  status: PrevisBatchJobStatus;
  panels: PrevisBatchPanelState[];
  traceId?: string;
  createdAt: string;
  updatedAt: string;
  error?: string;
}

const activePrevisBatchJobs = new Map<string, PrevisBatchJob>();
const jobPromises = new Map<string, Promise<void>>();
const jobControllers = new Map<string, AbortController>();

function nowIso(): string {
  return new Date().toISOString();
}

interface LayoutSave {
  blocking: PrevisLayout;
  appliedDrafts?: ResolvedDraftAttribution[];
  requestTraceId?: string;
}

const attribute = (node: VersionNode, before: PrevisLayout | undefined, { blocking, appliedDrafts, requestTraceId }: LayoutSave) =>
  applyNodeSaveAttribution(node, {
    appliedDrafts,
    changesContent: !isDeepStrictEqual(before, blocking),
    requestTraceId: requestTraceId ?? currentTraceId(),
  });

/** Saves where people and movable things start at a place, for every shot there that does not place them itself. */
export function saveStartingPositions(node: VersionNode, options: LayoutSave & { locationId?: string }): void {
  const stored = previsAt(node, options.locationId).previsBlocking;
  Object.assign(node, withPlace(node, options.locationId, { previsBlocking: withItemIds(options.blocking, stored) }));
  attribute(node, stored, options);
}

/** Saves what one camera has of its own. `cameraId` is the one in use when left out. */
export function saveShotLayout(project: FilmProject, nodeId: string, options: LayoutSave & { planId: string; cameraId?: string }): void {
  const { planId, cameraId, blocking } = options;
  const node = project.nodes[nodeId];
  if (node?.stage !== 'previs') throw Object.assign(new Error('Previs not found.'), { statusCode: 404 });
  const shot = cameraId ? shotCameraOf(project, node, planId, cameraId) : cameraInUseOf(project, node, planId);
  if (!shot) throw Object.assign(new Error('This shot is not in the Previs.'), { statusCode: 404 });
  const plans = project.nodes[node.parentId ?? '']?.shotList;
  const stored = shotLayout(project, node, plans, planId, shot.id);
  shot.changes = cameraChanges(project, node, plans, planId, shot, blocking);
  // Someone who has a place by now is no longer missing one.
  const unplaced = shot.unplaced?.filter(({ name }) => !blocking.objects.some((object) =>
    [object.name, project.assets?.[object.subjectId ?? '']?.name].some((other) => other && previsSubjectKey(other) === previsSubjectKey(name))));
  if (unplaced?.length) shot.unplaced = unplaced;
  else delete shot.unplaced;
  attribute(node, stored, options);
}

/** Where a shot plays and which version of a 3D set stands there now, if any. */
export function locatedSet(project: FilmProject, board: VersionNode, panel: ShotPlan) {
  const locationId = shotPlaceId(project, board, panel);
  const placeId = locationId && project.assets?.[locationId]?.builtPlaceId;
  return { locationId, placeId, versionId: placeId ? project.builtPlaces?.[placeId]?.versionId : undefined };
}

function previsPanelBasis(
  project: FilmProject,
  sceneNodeId: string,
  planId: string,
  previsId: string,
) {
  const board = project.nodes[sceneNodeId];
  const panel = board?.shotList?.find((item) => item.id === planId);
  const previs = project.nodes[previsId];
  if (!board || !panel || !previs || previs.stage !== 'previs' || previs.parentId !== sceneNodeId) {
    return undefined;
  }
  const scene = board;
  const shot = cameraInUseOf(project, previs, planId);
  return {
    panel: {
      id: panel.id,
      action: panel.action,
      shotType: panel.shotType,
      seenFrom: panel.seenFrom,
      lens: panel.lens,
      movement: panel.movement,
      look: panel.look,
      lookTarget: panel.lookTarget,
      travel: panel.travel,
      notes: panel.notes,
      duration: panel.duration,
      aspectRatio: panel.aspectRatio,
      reference: panel.reference,
      referenceAssetId: panel.referenceAssetId,
      referenceVariantId: panel.referenceVariantId,
      subjectAssetIds: panel.subjectAssetIds,
      locationId: panel.locationId,
      needsNoCamera: needsNoCamera(panel),
    },
    cast: castSignature(planCast(project, board, panel, previs)),
    ...effectiveOptics(project.camera, shot?.camera?.cameraBody,
      rehearsalPanelAspectRatio(panel, shot?.camera?.aspectRatio ?? board.artifacts.metadata?.aspectRatio, project.aspectRatio),
      effectivePlan(panel, shot?.camera).lens?.trim()),
    previs: {
      id: previs.id,
      parentId: previs.parentId,
      modelEngine: previs.modelEngine,
      modelName: previs.modelName,
      camera: shot?.camera,
      plannedDurationSec: shot?.plannedDurationSec,
      previsBlocking: shotLayout(project, previs, board.shotList, planId, shot?.id),
    },
    set: locatedSet(project, board, panel),
    owner: {
      id: board.id,
      aspectRatio: board.artifacts?.metadata?.aspectRatio,
    },
    scene: scene
      ? {
          environment: scene.artifacts?.environment,
          continuity: scene.artifacts?.continuity,
        }
      : undefined,
  };
}

/** The locations whose set the user agreed to make, and the model for it. For any other, only a set that is being made is waited for. */
export interface MakeSets { locationIds: string[]; engine?: string; model?: string }

/**
 * Starts the sets the job's shots lack, one after another, and answers for each of those shots when its set is there.
 * One that fails holds back only its own shots.
 */
async function startMissingSets(
  job: PrevisBatchJob, options: { projectRoot: string; pinned?: string; overwrite: boolean; makeSets?: MakeSets; planSet?: SetPlanner }, signal?: AbortSignal,
): Promise<Map<string, Promise<SetAnswer>>> {
  const answers = new Map<string, Promise<SetAnswer>>();
  const { makeSets } = options;
  if (!makeSets) return answers;
  const load = () => ProjectService.loadProject(options.projectRoot, { trackOpened: false });
  let queue: Promise<unknown> = Promise.resolve();
  const start = await load();
  for (const missing of await setsToMake(start, job.nodeId, job.panels.map(({ planId }) => planId), options)) {
    const { locationId } = missing;
    const running = activeSetJob(start, [locationId], start.assets?.[locationId]?.builtPlaceId);
    const answer = running ? waitForSet(job.projectId, running.id, job.id, signal) : queue.then(async (): Promise<SetAnswer> => {
      if (signal?.aborted) return { cancelled: true };
      try {
        // Its turn may come much later: the set can be there by now, or no shot may need it any more.
        const now = await load();
        const still = await setsToMake(now, job.nodeId, missing.planIds, options);
        if (!still.some((entry) => entry.locationId === locationId)) return { ready: true };
        if (!makeSets.locationIds.includes(locationId)) return { failed: `${missing.name} has no 3D set yet.` };
        const set = await makeSet(now, locationId, makeSets, options.planSet);
        return await waitForSet(job.projectId, set.id, job.id, signal);
      } catch (error) {
        return { failed: error instanceof Error ? error.message : 'The 3D set was not made.' };
      }
    });
    if (!running) queue = answer;
    for (const panel of job.panels) {
      if (!missing.planIds.includes(panel.planId)) continue;
      panel.status = 'waiting_for_set';
      answers.set(panel.planId, answer);
    }
  }
  job.updatedAt = nowIso();
  emitJobChange(job.projectId);
  return answers;
}

/** The sets that setting up these shots would make: only for shots that would get a camera. */
export function setsToMake(project: FilmProject, sceneId: string, planIds: readonly string[], options: { pinned?: string; overwrite?: boolean } = {}) {
  const scene = project.nodes[sceneId];
  const previs = options.pinned ? project.nodes[options.pinned] : activePrevis(project, sceneId);
  return missingSets(project, scene, planIds.filter((planId) => !keepsItsCamera(project, previs, planId, Boolean(options.overwrite))));
}

async function runPrevisBatchJob(
  job: PrevisBatchJob,
  options: {
    projectRoot: string;
    /** The Previs that was active when the batch was asked for. */
    pinned?: string;
    overwrite: boolean;
    aspectRatio?: string;
    planCamera: typeof planShotCamera;
    makeSets?: MakeSets;
    planSet?: SetPlanner;
  },
): Promise<void> {
  await withSpan(
    'previs.batch',
    'job',
    { [ATTR.nodeId]: job.nodeId, 'studio.job.id': job.id },
    async () => {
      job.traceId = job.traceId ?? currentTraceId();
      job.status = 'running';
      job.updatedAt = nowIso();
      emitJobChange(job.projectId);
      const signal = jobControllers.get(job.id)?.signal;

      // The Previs chosen when the batch started, or the one it made: choosing another one meanwhile does not redirect it.
      let { pinned } = options;

      const setOf = await startMissingSets(job, options, signal);
      // Shots whose set is there do not wait for the sets of others.
      const order = [...job.panels.filter(({ planId }) => !setOf.has(planId)), ...job.panels.filter(({ planId }) => setOf.has(planId))];
      for (const panelState of order) {
        const answer = signal?.aborted ? undefined : await setOf.get(panelState.planId);
        if (signal?.aborted) {
          panelState.status = 'skipped';
          panelState.reason = 'cancelled';
          continue;
        }
        if (answer && 'failed' in answer) {
          panelState.status = 'failed';
          panelState.reason = answer.failed;
          job.updatedAt = nowIso();
          emitJobChange(job.projectId);
          continue;
        }
        await withSpan(
          'previs.batch.panel',
          'stage',
          { [ATTR.nodeId]: job.nodeId, [ATTR.planId]: panelState.planId },
          async () => {
            panelState.status = 'running';
            job.updatedAt = nowIso();

            try {
              let previsId: string | undefined;
              let skipReason: CameraReason | undefined;

              // Nobody invents scenery: a shot is filmed in the set of its place, or left alone.
              const before = await ProjectService.loadProject(options.projectRoot, { trackOpened: false });
              const boardBefore = before.nodes[job.nodeId];
              const panelBefore = boardBefore?.shotList?.find((p) => p.id === panelState.planId);
              const located = boardBefore && panelBefore && locatedSet(before, boardBefore, panelBefore);
              const set = located && (await setOfShot(before, boardBefore, panelBefore));

              const linkedProject = await ProjectService.mutateProject(
                options.projectRoot,
                (fresh) => {
                  const freshBoard = fresh.nodes[job.nodeId];
                  const freshPanel = freshBoard?.shotList?.find(
                    (p) => p.id === panelState.planId,
                  );
                  if (!freshBoard || !freshPanel) {
                    skipReason = 'panel.removed';
                    return false;
                  }
                  if (pinned && !fresh.nodes[pinned]) {
                    skipReason = 'panel.removed';
                    return false;
                  }
                  if (needsNoCamera(freshPanel)) {
                    skipReason = 'spec.skips_previs';
                    return false;
                  }
                  if (!isDeepStrictEqual(located, locatedSet(fresh, freshBoard, freshPanel))) {
                    skipReason = 'panel.changed';
                    return false;
                  }
                  const existing = pinned ? fresh.nodes[pinned] : activePrevis(fresh, freshBoard.id);
                  const record = cameraInUseOf(fresh, existing, freshPanel.id);
                  if (existing) previsId = existing.id;
                  if (approvedCameraOf(fresh, existing, freshPanel.id)) {
                    skipReason = 'camera.approved';
                    return false;
                  }
                  skipReason = keepsItsCamera(fresh, existing, freshPanel.id, options.overwrite)
                    ?? (set?.plan ? undefined : set ? 'set.no_plan' : located?.locationId ? 'set.missing' : 'place.missing');
                  if (skipReason || (existing && record)) return false;
                  const previs = existing ?? ensureScenePrevis(fresh, freshBoard).node;
                  ensurePrevisShot(fresh, previs, freshBoard, freshPanel, { aspectRatio: options.aspectRatio });
                  previsId = previs.id;
                },
                { historyLabel: 'Added shot to Previs' },
              );

              if (previsId) {
                panelState.previsId = previsId;
                pinned = previsId;
              }
              if (skipReason) {
                panelState.status = 'skipped';
                panelState.reason = skipReason;
                job.updatedAt = nowIso();
                return;
              }
              if (!previsId || !set?.plan) {
                panelState.status = 'skipped';
                panelState.reason = 'panel.removed';
                job.updatedAt = nowIso();
                return;
              }

              const basis = previsPanelBasis(linkedProject, job.nodeId, panelState.planId, previsId);
              if (!basis) {
                panelState.status = 'skipped';
                panelState.reason = 'panel.removed';
                job.updatedAt = nowIso();
                return;
              }

              /** A camera somebody worked on is never replaced: making it again adds one, as the plan says. */
              const target = (project: FilmProject): { camera: ShotCamera; added: boolean } => {
                const board = project.nodes[job.nodeId], panel = board.shotList!.find((p) => p.id === panelState.planId)!;
                const previs = project.nodes[previsId!], record = cameraInUseOf(project, previs, panel.id)!;
                if (isUntouched(record, panel)) return { camera: record, added: false };
                return { added: true, camera: addCamera(previs.previsShots![panel.id], {
                  ...seedPrevisShot(panel, options.aspectRatio ?? board.artifacts?.metadata?.aspectRatio, project.aspectRatio),
                  locationId: record.locationId, madeFor: planFacts(panel),
                }) };
              };
              // Planned with the size, lens, move and length of the camera that will be saved, on a copy that has it already.
              const planned = structuredClone(linkedProject);
              const { camera: { id: plannedId }, added } = target(planned);

              // Generate outside the project save lock.
              const made = await options.planCamera({
                project: planned, projectRoot: options.projectRoot, previsId, planId: panelState.planId, cameraId: plannedId,
                set: set.plan, input: set.input, placeId: set.placeId, signal,
              });
              const resolvedDrafts = made.traceId
                ? await resolveAppliedDraftEntries(options.projectRoot, [made.traceId], 'previs-layout')
                : undefined;

              let commitOutcome:
                | 'committed'
                | 'panel.removed'
                | 'panel.changed'
                | 'camera.approved'
                | 'cancelled'
                | 'already.has_changes' = 'committed';

              await ProjectService.mutateProject(
                options.projectRoot,
                (fresh) => {
                  const freshBoard = fresh.nodes[job.nodeId];
                  const freshPanel = freshBoard?.shotList?.find(
                    (p) => p.id === panelState.planId,
                  );
                  const freshPrevis = fresh.nodes[previsId!];
                  if (!freshBoard || !freshPanel) {
                    commitOutcome = 'panel.removed';
                    return false;
                  }
                  const freshRecord = cameraInUseOf(fresh, freshPrevis, freshPanel.id);
                  if (
                    !freshPrevis ||
                    freshPrevis.stage !== 'previs' ||
                    freshPrevis.parentId !== freshBoard.id ||
                    !freshRecord
                  ) {
                    commitOutcome = 'panel.changed';
                    return false;
                  }
                  const latestBasis = previsPanelBasis(
                    fresh,
                    job.nodeId,
                    panelState.planId,
                    previsId!,
                  );
                  if (!latestBasis || !isDeepStrictEqual(basis, latestBasis)) {
                    commitOutcome = 'panel.changed';
                    return false;
                  }
                  if (approvedCameraOf(fresh, freshPrevis, freshPanel.id)) {
                    commitOutcome = 'camera.approved';
                    return false;
                  }
                  if (signal?.aborted) {
                    commitOutcome = 'cancelled';
                    return false;
                  }
                  if (freshRecord.changes && !options.overwrite) {
                    commitOutcome = 'already.has_changes';
                    return false;
                  }
                  if (isUntouched(freshRecord, freshPanel) === added) {
                    commitOutcome = 'panel.changed';
                    return false;
                  }
                  const { camera } = target(fresh);
                  putCameraInSet(fresh, previsId!, freshPanel.id, camera.id, set, made, resolvedDrafts);
                },
                { historyLabel: 'Set up a camera in its 3D set' },
              );

              if (commitOutcome === 'committed') {
                panelState.status = 'done';
              } else {
                panelState.status = 'skipped';
                panelState.reason = commitOutcome;
              }
            } catch (error) {
              if (signal?.aborted) {
                panelState.status = 'skipped';
                panelState.reason = 'cancelled';
                return;
              }
              panelState.status = 'failed';
              panelState.reason =
                error instanceof Error ? error.message : 'Could not set up the camera.';
            } finally {
              job.updatedAt = nowIso();
            }
          },
        );
      }

      if (signal?.aborted) {
        job.status = 'cancelled';
        job.updatedAt = nowIso();
        emitJobChange(job.projectId);
        return;
      }
      const anyFailed = job.panels.some((p) => p.status === 'failed');
      const anyDone = job.panels.some((p) => p.status === 'done');
      job.status = anyFailed && !anyDone ? 'failed' : 'complete';
      if (job.status === 'failed') {
        job.error = job.panels.find((p) => p.status === 'failed')?.reason ?? 'Previs batch failed.';
      }
      job.updatedAt = nowIso();
      emitJobChange(job.projectId);
    },
  );
}

const newPrevisJobId = () => `pbj_${nanoid(10)}`;

/** Jobs whose camera is being saved and that start right after. Nobody may take that camera for a lost one. */
const reservedJobs = new Set<string>();
/** An id for a camera's job, before the camera is saved with it. Give it back when saving fails. */
export function reserveCameraJob(): { jobId: string; release: () => void } {
  const jobId = newPrevisJobId();
  reservedJobs.add(jobId);
  return { jobId, release: () => void reservedJobs.delete(jobId) };
}

/** Whether a batch is setting this shot up, or has it in its queue. */
export function isShotBeingSetUp(projectId: string, sceneId: string, planId: string, previsId: string): boolean {
  return [...activePrevisBatchJobs.values()].some((job) => job.projectId === projectId && job.nodeId === sceneId
    && (job.status === 'queued' || job.status === 'running')
    && job.panels.some((panel) => panel.planId === planId && (!panel.previsId || panel.previsId === previsId) && ['queued', 'waiting_for_set', 'running'].includes(panel.status)));
}

/** Whether a camera that waits for its job still has one. After a restart of the server it has not. */
export function isPrevisJobRunning(jobId: string): boolean {
  const status = activePrevisBatchJobs.get(jobId)?.status;
  return reservedJobs.has(jobId) || status === 'queued' || status === 'running';
}

/**
 * Makes one camera from its plan. The click has already added it, marked with this job (`making`). It is filled when
 * the job is done, and taken out again when the job fails or is cancelled.
 */
export function startCameraJob(options: {
  project: FilmProject;
  projectRoot: string;
  jobId: string;
  previsId: string;
  planId: string;
  cameraId: string;
  /** Another pick made meanwhile stays in use. */
  inUseAtClick: string | undefined;
  /** Nothing is made when the set has gone by the time the job starts. */
  onlyInSet?: boolean;
  /** The side and height to keep, from a camera that was set up without the set. */
  keep?: Parameters<typeof planShotCamera>[0]['keep'];
  /** The sketch whose framing it takes over. */
  framing?: Parameters<typeof planShotCamera>[0]['framing'];
  planCamera?: typeof planShotCamera;
}): PrevisBatchJob {
  const { project, projectRoot, jobId, previsId, planId, cameraId } = options;
  const job: PrevisBatchJob = {
    id: jobId, projectId: project.id, nodeId: project.nodes[previsId].parentId!, status: 'running',
    panels: [{ planId, previsId, cameraId, status: 'running' }],
    traceId: currentTraceId(), createdAt: nowIso(), updatedAt: nowIso(),
  };
  const controller = new AbortController();
  activePrevisBatchJobs.set(jobId, job);
  reservedJobs.delete(jobId);
  jobControllers.set(jobId, controller);
  emitJobChange(job.projectId);
  const cancelled = new Promise<never>((_, reject) => controller.signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true }));
  cancelled.catch(() => {});
  /** The camera, while it still waits for this job. */
  const waiting = (fresh: FilmProject) => {
    const previs = fresh.nodes[previsId], shot = previs?.previsShots?.[planId];
    const camera = shot?.cameras.find(({ id, making }) => id === cameraId && making === jobId);
    return camera && shot ? { previs, shot, camera } : undefined;
  };

  const make = async () => {
    const start = await ProjectService.loadProject(projectRoot, { trackOpened: false });
    const { planOwner: scene, plan } = planById(start, previsId, planId) ?? {};
    if (!scene || !plan) throw new Error('The shot was removed.');
    const set = await setOfShot(start, scene, plan);
    if (!set && options.onlyInSet) throw new Error('cancelled');
    const { locationId } = locatedSet(start, scene, plan);
    if (!set) throw new Error(skippedShotWords(locationId ? 'set.missing' : 'place.missing', start.assets?.[locationId ?? '']?.name));
    if (!set.plan) throw new Error(skippedShotWords('set.no_plan', start.builtPlaces?.[set.placeId]?.name));
    const made = await (options.planCamera ?? planShotCamera)({
      project: start, projectRoot, previsId, planId, cameraId, set: set.plan, input: set.input, placeId: set.placeId, signal: controller.signal, keep: options.keep, framing: options.framing,
    });
    if (options.framing && !made.sketched) throw new Error('No camera in this set could take over the framing of the sketch. Try again, or let Camera set one up from the plan.');
    const appliedDrafts = made.traceId ? await resolveAppliedDraftEntries(projectRoot, [made.traceId], 'previs-layout') : undefined;
    return (fresh: FilmProject, { shot }: NonNullable<ReturnType<typeof waiting>>) => {
      const now = locatedSet(fresh, fresh.nodes[scene.id], planById(fresh, previsId, planId)!.plan);
      if (now.placeId !== set.placeId || now.versionId !== set.versionId) {
        throw new Error(skippedShotWords('set.changed', fresh.builtPlaces?.[set.placeId]?.name));
      }
      putCameraInSet(fresh, previsId, planId, cameraId, set, made, appliedDrafts);
      fillCamera(shot, cameraId, {}, options.inUseAtClick);
    };
  };

  const run = withSpan('previs.camera', 'job', { [ATTR.nodeId]: previsId, [ATTR.planId]: planId, 'studio.job.id': jobId }, async () => {
    const [panel] = job.panels;
    try {
      const fill = await Promise.race([make(), cancelled]);
      let filled = false;
      await ProjectService.mutateProject(projectRoot, (fresh) => {
        const found = waiting(fresh);
        if (!found || controller.signal.aborted) return false;
        // What was made was measured against the set of the place the shot was at.
        if (found.camera.locationId !== shotLocation(fresh, found.previs, planId)) {
          throw new Error('The shot moved to another place while its camera was being made. Make it again from the plan.');
        }
        fill(fresh, found);
        filled = true;
      }, { historyLabel: options.framing ? 'Made a camera from the sketch' : 'Made a camera from the plan' });
      if (!filled) throw new Error('cancelled');
      panel.status = 'done';
      job.status = 'complete';
    } catch (error) {
      await ProjectService.mutateProject(projectRoot, (fresh) => {
        const found = waiting(fresh);
        if (!found) return false;
        removeCamera(found.shot, cameraId, shotLocation(fresh, found.previs, planId));
      }, { historyLabel: 'Took out a camera that was not made' }).catch((failure) => recordError(failure));
      if (controller.signal.aborted || (error instanceof Error && error.message === 'cancelled')) {
        panel.status = 'skipped';
        panel.reason = 'cancelled';
        job.status = 'cancelled';
      } else {
        recordError(error);
        panel.status = 'failed';
        panel.reason = job.error = error instanceof Error ? error.message : 'Could not make the camera.';
        job.status = 'failed';
      }
    } finally {
      job.updatedAt = nowIso();
      emitJobChange(job.projectId);
    }
  });
  jobPromises.set(jobId, run);
  void run.finally(() => {
    jobPromises.delete(jobId);
    jobControllers.delete(jobId);
  });
  return job;
}

export function startPrevisBatchJob(options: {
  project: FilmProject;
  projectRoot: string;
  nodeId: string;
  planIds?: string[];
  overwrite?: boolean;
  aspectRatio?: string;
  planCamera?: typeof planShotCamera;
  /** Makes the 3D sets these shots lack first. Only when the user was told which. */
  makeSets?: MakeSets;
  planSet?: SetPlanner;
}): PrevisBatchJob {
  const board = options.project.nodes[options.nodeId];
  if (!board || board.stage !== 'scene') {
    throw Object.assign(new Error('Scene not found.'), { statusCode: 404 });
  }

  const savedPanels = (board.shotList ?? []).filter(inCut);
  const requestedIds = options.planIds?.length
    ? Array.from(new Set(options.planIds)).filter(id => !board.shotList?.some(panel => panel.id === id && !inCut(panel)))
    : savedPanels.map((p) => p.id);

  const job: PrevisBatchJob = {
    id: newPrevisJobId(),
    projectId: options.project.id,
    nodeId: options.nodeId,
    status: 'queued',
    panels: requestedIds.map((planId) => {
      const previs = activePrevis(options.project, board.id);
      return {
        planId,
        status: 'queued',
        ...(previs ? { previsId: previs.id } : {}),
      };
    }),
    traceId: currentTraceId(),
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };

  activePrevisBatchJobs.set(job.id, job);
  jobControllers.set(job.id, new AbortController());
  emitJobChange(job.projectId);
  const runPromise = runPrevisBatchJob(job, {
    projectRoot: options.projectRoot,
    pinned: activePrevis(options.project, board.id)?.id,
    overwrite: Boolean(options.overwrite),
    aspectRatio: options.aspectRatio,
    planCamera: options.planCamera ?? planShotCamera,
    makeSets: options.makeSets,
    planSet: options.planSet,
  });
  jobPromises.set(job.id, runPromise);
  void runPromise.finally(() => {
    jobPromises.delete(job.id);
    jobControllers.delete(job.id);
  });
  return job;
}

export function getPrevisBatchJob(jobId: string): PrevisBatchJob | undefined {
  return activePrevisBatchJobs.get(jobId);
}

export function getActivePrevisBatchJob(
  projectId: string,
  nodeId: string,
): PrevisBatchJob | undefined {
  let latest: PrevisBatchJob | undefined;
  for (const job of activePrevisBatchJobs.values()) {
    if (
      job.projectId === projectId &&
      job.nodeId === nodeId &&
      (job.status === 'queued' || job.status === 'running')
    ) {
      if (!latest || job.createdAt > latest.createdAt) {
        latest = job;
      }
    }
  }
  return latest;
}

export async function waitForPrevisBatchJob(jobId: string): Promise<PrevisBatchJob | undefined> {
  await jobPromises.get(jobId);
  return activePrevisBatchJobs.get(jobId);
}

export function listPrevisBatchJobs(projectId: string): PrevisBatchJob[] {
  const result: PrevisBatchJob[] = [];
  for (const job of activePrevisBatchJobs.values()) {
    if (job.projectId === projectId) result.push(job);
  }
  return result;
}

export function cancelPrevisBatchJob(projectId: string, jobId: string): PrevisBatchJob | undefined {
  const job = activePrevisBatchJobs.get(jobId);
  if (!job || job.projectId !== projectId) return undefined;
  if (job.status !== 'queued' && job.status !== 'running') return job;
  jobControllers.get(jobId)?.abort();
  job.status = 'cancelled';
  job.updatedAt = nowIso();
  for (const panel of job.panels) {
    if (panel.status === 'queued') {
      panel.status = 'skipped';
      panel.reason = 'cancelled';
    }
  }
  emitJobChange(projectId);
  return job;
}

export function clearPrevisBatchJobs(): void {
  activePrevisBatchJobs.clear();
  jobPromises.clear();
  jobControllers.clear();
}
