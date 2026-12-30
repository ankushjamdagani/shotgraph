import { shotPlaceId } from '../domain/assets.js';
import { needsNoCamera } from '../domain/shotSpec.js';
import type { BuiltPlace } from '../domain/builtPlace.js';
import { extendDetailedPlace } from './placeBuild/addParts.js';
import type { FilmProject, VersionNode } from './projectService.js';
import {
  cancelPlaceJob, getPlaceJob, listPlaceJobs, startPlacePlanJob, waitForPlaceJob, type PlaceJobRecord, type SaveBuiltPlaceResult,
} from './builtPlaces.js';
import { extractPlaceInput } from './placePlan/input.js';
import type { PlanBuiltPlaceOptions } from './placePlan/plan.js';
import { readPlacePlan } from './placePlan/store.js';

export type SetPlanner = (project: FilmProject, options: PlanBuiltPlaceOptions) => Promise<SaveBuiltPlaceResult>;

export interface SetRequest {
  locationIds: string[];
  /** Plans a new version of this set. */
  placeId?: string;
  change?: string;
  /** Things to add to the set. Nothing that is there changes. */
  needs?: string[];
  engine?: string;
  model?: string;
}

export const isDetailed = (place?: BuiltPlace) => place?.versions.find(({ id }) => id === place.versionId)?.kind === 'detail';
const fail = (message: string, statusCode: number) => Object.assign(new Error(message), { statusCode });
const isActive = (job: PlaceJobRecord) => job.status === 'queued' || job.status === 'running';

/** Who wants a set that is being made. When nobody is left, and nobody asked for the set itself, it stops. */
const wanted = new Map<string, { asked: boolean; waiters: Set<string> }>();
const want = (jobId: string) => {
  const entry = wanted.get(jobId) ?? { asked: false, waiters: new Set<string>() };
  wanted.set(jobId, entry);
  return entry;
};

/** The job that is making or changing something at one of these locations. */
export function activeSetJob(project: FilmProject, locationIds: readonly string[], placeId?: string): PlaceJobRecord | undefined {
  return listPlaceJobs(project.id).find((job) => isActive(job)
    && ((placeId !== undefined && job.placeId === placeId) || job.assetIds?.some((id) => locationIds.includes(id))));
}

/** Starts making a set, or a new version of one. A 409 would tell the page that its project is out of date. Throws when that is not possible, or when one is being made there already. */
export async function startSet(project: FilmProject, request: SetRequest, planner?: SetPlanner): Promise<PlaceJobRecord> {
  const assets = project.assets ?? {};
  for (const id of request.locationIds) {
    if (assets[id]?.category !== 'environment') throw fail(`Unknown location "${id}".`, 400);
  }
  let locationIds = [...new Set(request.locationIds)];
  const { placeId } = request;
  const place = placeId === undefined ? undefined : project.builtPlaces?.[placeId];
  if (placeId !== undefined && !place) throw fail(`3D set "${placeId}" not found`, 404);
  if (place) {
    const linked = Object.values(assets).filter((asset) => asset.category === 'environment' && asset.builtPlaceId === place.id).map(({ id }) => id);
    locationIds = [...new Set([...linked, ...locationIds])];
  }
  // A set that was brought in as a model has no plan. It is planned afresh, as the next version.
  const previousPlan = place && (await readPlacePlan(project.projectRoot, place.id, place.versionId))?.plan;
  if (place && !previousPlan && request.change?.trim()) throw fail('This 3D set has no plan to change. Make it again first.', 400);

  const needs = request.needs?.map((need) => need.trim()).filter(Boolean);
  if (needs && !previousPlan) throw fail('This 3D set has no plan to extend. Make it again first.', 400);

  if (activeSetJob(project, locationIds, placeId)) throw fail('A 3D set is already being made for this location.', 423);
  let input;
  try {
    input = extractPlaceInput(project, locationIds);
  } catch (error) {
    throw fail(error instanceof Error ? error.message : 'Cannot plan this set yet.', 400);
  }
  return startPlacePlanJob(project, {
    assetIds: locationIds, placeId, change: request.change, needs, engine: request.engine, model: request.model, input, previousPlan,
    expected: {
      versionId: place?.versionId,
      assets: Object.fromEntries(locationIds.map((id) => [id, assets[id]?.builtPlaceId])),
    },
  }, planner ?? (needs && isDetailed(place) ? extendDetailedPlace : undefined));
}

/** Somebody wants the set itself, whatever becomes of the cameras. */
export function askForSet(jobId: string): void {
  want(jobId).asked = true;
}

/** The set job of a location: the one already running, or a new one. */
export async function makeSet(
  project: FilmProject, locationId: string, options: { engine?: string; model?: string } = {}, planner?: SetPlanner,
): Promise<PlaceJobRecord> {
  const placeId = project.assets?.[locationId]?.builtPlaceId;
  const place = placeId ? project.builtPlaces?.[placeId] : undefined;
  const running = () => activeSetJob(project, [locationId], place?.id);
  const job = running();
  if (job) return job;
  try {
    return await startSet(project, { ...options, locationIds: [locationId], placeId: place?.id }, planner);
  } catch (error) {
    // Somebody else asked for it at the same moment.
    const other = running();
    if (other) return other;
    throw error;
  }
}

export type SetAnswer = { placeId: string } | { ready: true } | { failed: string } | { cancelled: true };

/** Waits for a set on behalf of a camera job. Stopping the wait stops the set, unless somebody else wants it. */
export async function waitForSet(projectId: string, jobId: string, waiter: string, signal?: AbortSignal): Promise<SetAnswer> {
  const { waiters } = want(jobId);
  waiters.add(waiter);
  let stop: (() => void) | undefined;
  try {
    const stopped = new Promise<'stopped'>((resolve) => {
      stop = () => resolve('stopped');
      if (signal?.aborted) stop();
      else signal?.addEventListener('abort', stop, { once: true });
    });
    if (await Promise.race([waitForPlaceJob(jobId), stopped]) === 'stopped') {
      waiters.delete(waiter);
      if (!waiters.size && !want(jobId).asked) cancelPlaceJob(projectId, jobId);
      return { cancelled: true };
    }
    const job = getPlaceJob(projectId, jobId);
    if (job?.status === 'complete' && job.placeId) return { placeId: job.placeId };
    return { failed: job?.status === 'cancelled' ? 'Making the 3D set was stopped.' : job?.error ?? 'The 3D set was not made.' };
  } finally {
    if (stop) signal?.removeEventListener('abort', stop);
    waiters.delete(waiter);
    const job = getPlaceJob(projectId, jobId);
    if (!job || !isActive(job)) wanted.delete(jobId);
  }
}

export interface MissingSet { locationId: string; name: string; planIds: string[] }

/** The sets these shots need and do not have. A shot that needs no camera asks for none. */
export async function missingSets(project: FilmProject, scene: VersionNode, planIds: readonly string[]): Promise<MissingSet[]> {
  const missing = new Map<string, MissingSet>();
  const known = new Map<string, boolean>();
  for (const plan of scene.shotList ?? []) {
    if (!planIds.includes(plan.id) || needsNoCamera(plan)) continue;
    const locationId = shotPlaceId(project, scene, plan);
    const asset = locationId ? project.assets?.[locationId] : undefined;
    if (!locationId || !asset) continue;
    if (!known.has(locationId)) {
      const place = asset.builtPlaceId ? project.builtPlaces?.[asset.builtPlaceId] : undefined;
      known.set(locationId, Boolean(place && await readPlacePlan(project.projectRoot, place.id, place.versionId)));
    }
    if (known.get(locationId)) continue;
    const entry = missing.get(locationId) ?? { locationId, name: asset.name, planIds: [] };
    entry.planIds.push(plan.id);
    missing.set(locationId, entry);
  }
  return [...missing.values()];
}
