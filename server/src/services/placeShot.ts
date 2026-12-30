import type { PlacePlan, PlacePlanInput } from '../domain/placePlan.js';
import { shotPlaceId } from '../domain/assets.js';
import { shotBuiltPlace } from '../domain/placeStaging.js';
import type { CameraReason } from '../domain/cameraReasons.js';
import { approvedCameraOf, cameraInUseOf, shotCameraOf } from '../domain/shotCameras.js';
import type { ShotPlan } from '../domain/storyboard.js';
import { readPlacePlan } from './placePlan/store.js';
import type { FilmProject, VersionNode } from './projectService.js';
import { applyPrevisBlocking } from './previsBatch.js';
import type { ShotCameraResult } from './shotCamera/plan.js';
import type { ResolvedDraftAttribution } from '../observability/lineage.js';

export interface SetOfShot {
  placeId: string;
  versionId: string;
  plan?: PlacePlan;
  /** What the set was planned from. */
  input?: PlacePlanInput;
}

/** The 3D set of the shot's location, with its plan when that can be read. */
export async function setOfShot(
  project: FilmProject, scene: VersionNode, plan: ShotPlan, read = readPlacePlan,
): Promise<SetOfShot | undefined> {
  const locationId = shotPlaceId(project, scene, plan);
  const placeId = locationId && project.assets?.[locationId]?.builtPlaceId;
  const place = placeId && project.builtPlaces?.[placeId];
  if (!placeId || !place) return undefined;
  const { versionId } = place;
  const data = await read(project.projectRoot, placeId, versionId);
  return { placeId, versionId, plan: data?.plan, ...(data?.input ? { input: data.input } : {}) };
}

/** The plan of the set a camera stands in, as the set is now. Throws when there is a set and its plan cannot be read. */
export async function planOfCamera(project: FilmProject, previs: VersionNode, plan: ShotPlan, cameraId: string): Promise<PlacePlan | undefined> {
  const place = shotBuiltPlace(project, previs, plan, cameraId);
  if (!place) return undefined;
  const set = (await readPlacePlan(project.projectRoot, place.placeId, place.versionId))?.plan;
  if (!set) {
    const name = project.builtPlaces?.[place.placeId]?.name ?? 'the location';
    throw Object.assign(new Error(`The 3D set of ${name} could not be read, so this camera cannot be checked. Make the set again.`), { statusCode: 422 });
  }
  return set;
}

/** Why a shot in a set gets no camera of its own accord. `replace` is for someone who asked for a new one. */
export function keepsItsCamera(project: FilmProject, previs: VersionNode | undefined, planId: string, replace: boolean): CameraReason | undefined {
  if (approvedCameraOf(project, previs, planId)) return 'camera.approved';
  if (replace) return undefined;
  const camera = cameraInUseOf(project, previs, planId);
  return camera?.stagedIn ? 'camera.placed' : camera?.changes || camera?.floor ? 'already.has_changes' : camera?.camera?.path ? 'camera.custom' : undefined;
}

/** Writes a planned camera, with what the set lacks for it and who still has no place. */
export function putCameraInSet(project: FilmProject, previsId: string, planId: string, cameraId: string, set: SetOfShot,
  made: ShotCameraResult, appliedDrafts?: ResolvedDraftAttribution[]): void {
  const camera = shotCameraOf(project, project.nodes[previsId], planId, cameraId);
  if (!camera) throw new Error('This camera is gone.');
  // First of all: what a camera in a set inherits differs from what one on the scene's stage does.
  camera.stagedIn = { placeId: set.placeId, versionId: set.versionId };
  const { path: _path, ...settings } = camera.camera ?? {};
  camera.camera = { ...settings, ...(made.path ? { path: made.path } : {}) };
  delete camera.missing;
  delete camera.unplaced;
  if (made.missing.length) camera.missing = made.missing;
  if (made.unplaced.length) camera.unplaced = made.unplaced;
  applyPrevisBlocking(project, previsId, { blocking: made.layout, planId, cameraId, appliedDrafts, requestTraceId: made.traceId });
}
