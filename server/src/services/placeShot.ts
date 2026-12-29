import type { PlacePlan } from '../domain/placePlan.js';
import { shotPlaceId } from '../domain/assets.js';
import { stageShotInPlace, type PlaceShotReason } from '../domain/placeStaging.js';
import type { ShotPlan } from '../domain/storyboard.js';
import { readPlacePlan } from './placePlan/store.js';
import type { FilmProject, VersionNode } from './projectService.js';
import { addCamera, isUntouched, planFacts } from '../domain/shotCameras.js';
import { seedPrevisShot } from '../domain/rehearsalIntent.js';
import { ensurePrevisShot } from './scenePrevisNode.js';

export type { PlaceShotReason };

export interface SetOfShot {
  placeId: string;
  versionId: string;
  plan?: PlacePlan;
}

export async function setOfShot(
  project: FilmProject, scene: VersionNode, plan: ShotPlan, read = readPlacePlan,
): Promise<SetOfShot | undefined> {
  const locationId = shotPlaceId(project, scene, plan);
  const placeId = locationId && project.assets?.[locationId]?.builtPlaceId;
  const place = placeId && project.builtPlaces?.[placeId];
  if (!placeId || !place) return undefined;
  const { versionId } = place;
  const data = await read(project.projectRoot, placeId, versionId);
  return { placeId, versionId, plan: data?.plan };
}

export function placeShotInSet(
  project: FilmProject, previs: VersionNode, scene: VersionNode, plan: ShotPlan,
  set: SetOfShot, { replace, aspectRatio }: { replace?: boolean; aspectRatio?: string } = {},
): { placed: true } | { placed: false; reason: PlaceShotReason } {
  const result = stageShotInPlace({ project, scene, previs, plan, placeId: set.placeId, placePlan: set.plan, replace });
  if (result.status === 'skipped') return { placed: false, reason: result.reason };
  const inUse = ensurePrevisShot(project, previs, scene, plan, { aspectRatio });
  // A camera somebody worked on is never replaced: placing it again adds one.
  const camera = isUntouched(inUse.camera, plan) ? inUse.camera : addCamera(inUse.shot, {
    ...seedPrevisShot(plan, aspectRatio ?? scene.artifacts?.metadata?.aspectRatio, project.aspectRatio),
    locationId: inUse.camera.locationId, madeFor: planFacts(plan),
  });
  camera.stagedIn = { placeId: set.placeId, versionId: set.versionId };
  camera.changes = result.changes;
  camera.camera = { ...camera.camera, path: result.path };
  return { placed: true };
}
