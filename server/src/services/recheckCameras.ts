import fs from 'node:fs/promises';
import { Frustum, Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { placeFiles } from '../domain/builtPlace.js';
import type { PlacePlan, PlacePlanObject } from '../domain/placePlan.js';
import { areaShrank, setChanges, type SetChange } from '../domain/setChanges.js';
import { approvedCamerasAt, camerasToLookAt, type SetCamera } from '../domain/setCameras.js';
import { notInSet, setVersionSeen } from '../domain/shotCameras.js';
import { snapshotChange } from '../domain/shotRehearsal.js';
import { cameraToCheck, type CameraToCheck } from './cameraApproval.js';
import type { BakedPlaceManifest } from './builtPlaces.js';
import { containedPath } from './fileSafety.js';
import { viewKey } from './placeBuild/viewQuestion.js';
import { readPlacePlan } from './placePlan/store.js';
import type { FilmProject, ShotCamera } from './projectService.js';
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

const withVersion = (project: FilmProject, placeId: string, versionId: string): FilmProject => ({
  ...project, builtPlaces: { ...project.builtPlaces, [placeId]: { ...project.builtPlaces![placeId], versionId } },
});

/** Whether the camera still is what was approved, had its set not changed. */
const onlySetChanged = (project: FilmProject, placeId: string, { previs, plan, camera }: SetCamera, from: string) =>
  snapshotChange(withVersion(project, placeId, from), previs, plan.id, camera) === 'current';

const HALVES = [-0.5, 0.5];
function corners({ center, size, turn }: Box): Vector3[] {
  const about = new Matrix4().makeRotationY(turn * Math.PI / 180).setPosition(...center);
  return HALVES.flatMap((x) => HALVES.flatMap((y) => HALVES.map((z) => new Vector3(x * size[0], y * size[1], z * size[2]).applyMatrix4(about))));
}

/** Tells which boxes come into the picture. What is hidden behind something counts as well: better one look too many. */
type Box = Pick<PlacePlanObject, 'center' | 'size' | 'turn'>;
function inPicture({ trajectory, durationSec, aspect }: CameraToCheck): (object: Box) => boolean {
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

/** A part of a detailed version as it is drawn: what it looks like, and the box it fills. */
export interface DrawnPart { look: string; min: number[]; max: number[] }
export interface DrawnSet { surroundings: string; parts: Record<string, DrawnPart> }

/** What a recheck needs to know of a set. */
export interface SetRecord {
  versionId: string;
  /** By version: cameras can stem from different ones. */
  plans: Record<string, PlacePlan | undefined>;
  /** Answers about the drawn shapes of the version in use, by `viewKey`. */
  geometry: Record<string, CameraProblem[]>;
  /** The detailed versions, as they are drawn. */
  drawn: Record<string, DrawnSet | undefined>;
}

const boxOf = ({ min, max }: DrawnPart): Box => ({
  center: min.map((value, axis) => (value + max[axis]) / 2) as Box['center'], size: min.map((value, axis) => max[axis] - value) as Box['size'], turn: 0,
});
/** Parts that were built anew. The plan does not tell, since a part keeps its place in it. Parts that came or went are in the plan. */
function redrawn(before: DrawnSet, after: DrawnSet, visible: (box: Box) => boolean): SetChange[] {
  const parts = Object.keys(before.parts).filter((id) => {
    const [was, now] = [before.parts[id], after.parts[id]];
    return now && was.look !== now.look && [was, now].some((part) => visible(boxOf(part)));
  });
  return [...parts, ...(before.surroundings === after.surroundings ? [] : ['light and sky'])].map((id) => ({ id, how: 'redescribed' }));
}

const problemKey = ({ code, who, what }: CameraProblem) => [code, who, what].join('|');
/** What is wrong now and was not when the user last looked. What blocks a camera always counts. */
export function newProblems(held: CameraToCheck, before: PlacePlan | undefined, after: PlacePlan): CameraProblem[] {
  const known = new Set(before ? checkShotCamera({ ...held, set: before }).map(problemKey) : []);
  return checkShotCamera({ ...held, set: after }).filter((problem) => problem.severity === 'block' || !known.has(problemKey(problem)));
}

/** What the change of the set alone means for a camera that stands in it. */
export function setFit(project: FilmProject, placeId: string, target: SetCamera, { versionId, plans, geometry, drawn: versions }: SetRecord): CameraFit {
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
  const drawn = detailed && from !== versionId ? geometry[viewKey(held)] : [];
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
  const was = from ? versions[from] : undefined, now = versions[versionId];
  if (was && now) seen.push(...redrawn(was, now, visible).filter(({ id }) => !seen.some((change) => change.id === id)));
  return seen.length ? { fit: 'changed', seen } : { fit: 'fits' };
}

/** The approved cameras in a set whose approval no longer counts, and whether each still fits the version. */
export function recheckCameras(project: FilmProject, placeId: string, record: SetRecord): CameraRecheck[] {
  if (!project.builtPlaces?.[placeId]) return [];
  const now = withVersion(project, placeId, record.versionId);
  return camerasToLookAt(now, placeId).flatMap((target): CameraRecheck[] => {
    const { scene, previs, plan, camera } = target;
    const from = setVersionSeen(camera);
    const entry = { sceneId: scene.id, previsId: previs.id, planId: plan.id, cameraId: camera.id, number: camera.number, ...(from ? { from } : {}) };
    if (notInSet(now, previs, plan.id, camera)) return [{ ...entry, fit: { fit: 'made_without_set' } }];
    const fit = setFit(now, placeId, target, record);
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

async function readDrawn(projectRoot: string, placeId: string, versionId: string): Promise<DrawnSet | undefined> {
  try {
    const manifest = JSON.parse(await fs.readFile(containedPath(projectRoot, placeFiles(placeId, versionId).manifest), 'utf8')) as BakedPlaceManifest;
    return {
      surroundings: JSON.stringify(manifest.environment ?? null),
      parts: Object.fromEntries(manifest.zones.map(({ id, sha256, bounds }) => [id, {
        look: JSON.stringify([sha256, manifest.materials[id], manifest.lights.filter(({ zone }) => zone === id)]), min: bounds.min, max: bounds.max,
      }])),
    };
  } catch {
    return undefined;
  }
}

/** Reads what a recheck needs. `also` is a camera that is not approved at the moment. */
export async function setRecord(project: FilmProject, placeId: string, also?: ShotCamera): Promise<SetRecord | undefined> {
  const place = project.builtPlaces?.[placeId];
  if (!place) return undefined;
  const { versionId } = place;
  const cameras = [...approvedCamerasAt(project, placeId).map(({ camera }) => camera), ...(also ? [also] : [])];
  const ids = new Set([versionId, ...cameras.flatMap((camera) => setVersionSeen(camera) ?? [])]);
  const wanted = place.versions.filter(({ id }) => ids.has(id));
  const [plans, drawn, geometry] = await Promise.all([
    Promise.all(wanted.map(async ({ id }) => [id, (await readPlacePlan(project.projectRoot, placeId, id))?.plan] as const)),
    Promise.all(wanted.filter(({ kind }) => kind === 'detail').map(async ({ id }) => [id, await readDrawn(project.projectRoot, placeId, id)] as const)),
    readGeometry(project.projectRoot, placeId, versionId),
  ]);
  return { versionId, plans: Object.fromEntries(plans), drawn: Object.fromEntries(drawn), geometry };
}
