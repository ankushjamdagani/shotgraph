import fs from 'node:fs/promises';
import { Frustum, Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { shotPlaceId } from '../domain/assets.js';
import { placeFiles } from '../domain/builtPlace.js';
import type { PlacePlan, PlacePlanObject } from '../domain/placePlan.js';
import { areaShrank, setChanges, type SetChange } from '../domain/setChanges.js';
import { approvedCameraOf, notInSet, setVersionSeen } from '../domain/shotCameras.js';
import { snapshotChange } from '../domain/shotRehearsal.js';
import type { ShotPlan } from '../domain/storyboard.js';
import { cameraToCheck, type CameraToCheck } from './cameraApproval.js';
import { containedPath } from './fileSafety.js';
import { readPlacePlan } from './placePlan/store.js';
import type { FilmProject, ShotCamera, VersionNode } from './projectService.js';
import { checkShotCamera, type CameraProblem } from './shotCamera/check.js';

/** What a change of its 3D set means for an approved camera. */
export type CameraFit =
  | { fit: 'fits' }
  /** Something is in its way now, or hides whom it films. */
  | { fit: 'blocked'; problems: CameraProblem[] }
  /** Things in its picture moved, came or went. Empty when the two versions cannot be compared. */
  | { fit: 'changed'; seen: SetChange[] }
  /** Its plan, light or people changed as well, or the camera itself. */
  | { fit: 'also_changed' }
  /** Nobody has held it against the real shapes of a detailed set yet. */
  | { fit: 'unchecked' }
  | { fit: 'made_without_set' };

export interface CameraRecheck {
  sceneId: string; previsId: string; planId: string; cameraId: string; number: number;
  /** The version it was last looked at in. */
  from?: string;
  fit: CameraFit;
}

export interface SetCamera { scene: VersionNode; previs: VersionNode; plan: ShotPlan; camera: ShotCamera }

/** Every approved camera at a location with this set, in all scenes and all Previs. */
export function approvedCamerasAt(project: FilmProject, placeId: string): SetCamera[] {
  return Object.values(project.nodes).filter(({ stage }) => stage === 'previs').flatMap((previs) => {
    const scene = project.nodes[previs.parentId ?? ''];
    if (!scene || scene.orphaned) return [];
    return (scene.shotList ?? []).flatMap((plan): SetCamera[] => {
      const locationId = shotPlaceId(project, scene, plan);
      const camera = locationId && project.assets?.[locationId]?.builtPlaceId === placeId ? approvedCameraOf(project, previs, plan.id) : undefined;
      return camera ? [{ scene, previs, plan, camera }] : [];
    });
  });
}

const withVersion = (project: FilmProject, placeId: string, versionId: string): FilmProject => ({
  ...project, builtPlaces: { ...project.builtPlaces, [placeId]: { ...project.builtPlaces![placeId], versionId } },
});

/** Whether the camera still is what was approved, had its set not changed. */
const onlySetChanged = (project: FilmProject, placeId: string, { previs, plan, camera }: SetCamera, from: string) =>
  snapshotChange(withVersion(project, placeId, from), previs, plan.id, camera) === 'current';

const HALVES = [-0.5, 0.5];
function corners({ center, size, turn }: PlacePlanObject): Vector3[] {
  const about = new Matrix4().makeRotationY(turn * Math.PI / 180).setPosition(...center);
  return HALVES.flatMap((x) => HALVES.flatMap((y) => HALVES.map((z) => new Vector3(x * size[0], y * size[1], z * size[2]).applyMatrix4(about))));
}

/** Tells which boxes come into the picture. What is hidden behind something counts as well: better one look too many. */
function inPicture({ trajectory, durationSec, aspect }: CameraToCheck): (object: PlacePlanObject) => boolean {
  const lens = new PerspectiveCamera();
  const times = [...Array.from({ length: 24 }, (_, i) => i / 23 * durationSec), ...trajectory.keyframes.map(({ timeSec }) => Math.min(durationSec, Math.max(0, timeSec)))];
  const views = times.map((time) => {
    trajectory.evaluate(time, lens);
    lens.aspect = aspect;
    lens.updateProjectionMatrix();
    lens.updateMatrixWorld();
    return new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(lens.projectionMatrix, lens.matrixWorldInverse));
  });
  return (object) => {
    const points = corners(object);
    return views.some(({ planes }) => planes.every((plane) => points.some((point) => plane.distanceToPoint(point) >= 0)));
  };
}

const problemKey = ({ code, who, what }: CameraProblem) => [code, who, what].join('|');
/** What is wrong now and was not when the user last looked. What blocks a camera always counts. */
export function newProblems(held: CameraToCheck, before: PlacePlan | undefined, after: PlacePlan): CameraProblem[] {
  const known = new Set(before ? checkShotCamera({ ...held, set: before }).map(problemKey) : []);
  return checkShotCamera({ ...held, set: after }).filter((problem) => problem.severity === 'block' || !known.has(problemKey(problem)));
}

/** What the change of the set alone means for a camera that stands in it. */
export function setFit(project: FilmProject, placeId: string, versionId: string, target: SetCamera,
  plans: Record<string, PlacePlan | undefined>, geometry?: Record<string, CameraProblem[]>): CameraFit {
  const from = setVersionSeen(target.camera);
  const before = from ? plans[from] : undefined, after = plans[versionId];
  let held: CameraToCheck | undefined;
  try {
    held = cameraToCheck(project, target);
  } catch {
    // It cannot be filmed as it is saved. Its editor says why.
    return { fit: 'also_changed' };
  }
  if (!after || !held) return { fit: 'changed', seen: [] };
  const problems = newProblems(held, before, after);
  const detailed = project.builtPlaces?.[placeId]?.versions.find(({ id }) => id === versionId)?.kind === 'detail';
  const drawn = detailed && from !== versionId ? geometry?.[target.camera.approvedRehearsal?.id ?? ''] : [];
  if (drawn?.length) {
    // The boxes and the real shapes often name the same trouble, and what the user accepted before is no news.
    const known = new Set([...problems, ...(before ? checkShotCamera({ ...held, set: before }) : [])].map(({ code, who }) => `${code}|${who}`));
    problems.push(...drawn.filter((problem) => problem.severity === 'block' ? !problems.some(({ code }) => code === problem.code) : !known.has(`${problem.code}|${problem.who}`)));
  }
  if (problems.length) return { fit: 'blocked', problems };
  if (!drawn) return { fit: 'unchecked' };
  if (!before) return { fit: 'changed', seen: [] };
  const visible = inPicture(held);
  const objects = [before, after].map((plan) => new Map(plan.objects.map((object) => [object.id, object])));
  const seen = setChanges(before, after).filter(({ id }) => objects.some((plan) => plan.has(id) && visible(plan.get(id)!)));
  if (areaShrank(before, after)) seen.push({ id: 'ground', how: 'resized' });
  return seen.length ? { fit: 'changed', seen } : { fit: 'fits' };
}

/** The approved cameras in a set whose approval no longer counts, and whether each still fits the version. */
export function recheckCameras(project: FilmProject, placeId: string, versionId: string,
  /** By version: cameras can stem from different ones. */
  plans: Record<string, PlacePlan | undefined>,
  /** By approval, for a detailed version. */
  geometry?: Record<string, CameraProblem[]>): CameraRecheck[] {
  if (!project.builtPlaces?.[placeId]) return [];
  const now = withVersion(project, placeId, versionId);
  return approvedCamerasAt(now, placeId).flatMap((target): CameraRecheck[] => {
    const { scene, previs, plan, camera } = target;
    const from = setVersionSeen(camera);
    const entry = { sceneId: scene.id, previsId: previs.id, planId: plan.id, cameraId: camera.id, number: camera.number, ...(from ? { from } : {}) };
    if (notInSet(now, previs, plan.id, camera)) return [{ ...entry, fit: { fit: 'made_without_set' } }];
    if (snapshotChange(now, previs, plan.id, camera) === 'current') return [];
    // Nothing about the set changed for it: something else did, which the shot itself says.
    if (from === versionId) return [];
    const fit = setFit(now, placeId, versionId, target, plans, geometry);
    return [{ ...entry, fit: fit.fit === 'blocked' || !from || onlySetChanged(now, placeId, target, from) ? fit : { fit: 'also_changed' } }];
  });
}

export async function readGeometry(projectRoot: string, placeId: string, versionId: string): Promise<Record<string, CameraProblem[]>> {
  try {
    return JSON.parse(await fs.readFile(containedPath(projectRoot, placeFiles(placeId, versionId).cameras), 'utf8')) as Record<string, CameraProblem[]>;
  } catch {
    return {};
  }
}

/** Reads what a recheck needs: the plan of every version a camera was last looked at in, and the answers about real shapes. */
export async function setRecord(project: FilmProject, placeId: string, also?: ShotCamera): Promise<{
  versionId: string; plans: Record<string, PlacePlan | undefined>; geometry: Record<string, CameraProblem[]>;
} | undefined> {
  const place = project.builtPlaces?.[placeId];
  if (!place) return undefined;
  const { versionId } = place;
  const cameras = [...approvedCamerasAt(project, placeId).map(({ camera }) => camera), ...(also ? [also] : [])];
  const wanted = new Set([versionId, ...cameras.flatMap((camera) => setVersionSeen(camera) ?? [])]);
  const plans = Object.fromEntries(await Promise.all(place.versions.filter(({ id }) => wanted.has(id)).map(async ({ id }) =>
    [id, (await readPlacePlan(project.projectRoot, placeId, id))?.plan] as const)));
  return { versionId, plans, geometry: await readGeometry(project.projectRoot, placeId, versionId) };
}
