import { nanoid } from 'nanoid';
import type { PrevisShot, ShotCamera } from '../services/projectService.js';
import { shotPlaceId, type AssetNodeLike, type AssetProjectLike } from './assets.js';
import { seedPrevisShot } from './rehearsalIntent.js';
import { stableStringify } from './shotBundle.js';
import type { ShotPlan } from './storyboard.js';

/** What a camera was made from in the plan. Sketches and references are not part of it: they never change a camera. */
export type PlanFacts = Pick<ShotPlan,
  'action' | 'shotType' | 'lens' | 'movement' | 'look' | 'lookTarget' | 'travel' | 'duration' | 'notes' | 'subjectAssetIds' | 'locationId'>;

const FACTS = ['action', 'shotType', 'lens', 'movement', 'look', 'lookTarget', 'travel', 'duration', 'notes', 'subjectAssetIds', 'locationId'] as const satisfies ReadonlyArray<keyof PlanFacts>;

/** Always from the plan as written, never as one of its cameras films it. */
export function planFacts(plan: ShotPlan): PlanFacts {
  const facts: PlanFacts = { action: plan.action, notes: plan.notes };
  for (const key of FACTS) if (plan[key] !== undefined) Object.assign(facts, { [key]: plan[key] });
  return structuredClone(facts);
}

/** Names of what differs, for "The action and the length changed." */
export function planChanges(camera: Pick<ShotCamera, 'madeFor'>, plan: ShotPlan): Array<keyof PlanFacts> {
  const now = planFacts(plan);
  // An emptied field and one that was never filled are the same to a camera.
  const value = (facts: PlanFacts, key: keyof PlanFacts) => stableStringify(facts[key] || null);
  return FACTS.filter((key) => value(camera.madeFor, key) !== value(now, key));
}

/** A camera made before its scene had a location belongs to no place, and works in any. */
const standsAt = (camera: ShotCamera, locationId: string) => !camera.locationId || camera.locationId === locationId;

/** The cameras that can be used while the shot is at this location. */
export function camerasHere(shot: PrevisShot | undefined, locationId: string): ShotCamera[] {
  return (shot?.cameras ?? []).filter((camera) => !camera.making && standsAt(camera, locationId));
}

export function camerasBeingMade(shot: PrevisShot | undefined, locationId: string): ShotCamera[] {
  return (shot?.cameras ?? []).filter((camera) => camera.making && standsAt(camera, locationId));
}

/** The one on screen in the camera panel. */
export function cameraInUse(shot: PrevisShot | undefined, locationId: string): ShotCamera | undefined {
  const here = camerasHere(shot, locationId);
  return here.find(({ id }) => id === shot?.inUse) ?? here.at(-1);
}

/** The one frames and takes are made from. A camera that only keeps an old snapshot is not approved. */
export function approvedCamera(shot: PrevisShot | undefined, locationId: string): ShotCamera | undefined {
  return camerasHere(shot, locationId).find(({ id, approvedRehearsal }) => id === shot?.approved && approvedRehearsal);
}

/** The camera that stands for the shot outside the camera panel: the approved one, else the one in use. */
export function countingCamera(shot: PrevisShot | undefined, locationId: string): ShotCamera | undefined {
  return approvedCamera(shot, locationId) ?? cameraInUse(shot, locationId);
}

/** Still as it was seeded from the plan: nobody framed it, placed it, moved anyone or approved it. */
export function isUntouched(camera: ShotCamera, plan: ShotPlan): boolean {
  if (camera.making || camera.approvedRehearsal || camera.changes || camera.stagedIn || camera.lightRig || camera.actionMarks?.length) return false;
  const { shotType, lens, movement, duration } = camera.madeFor;
  const seed = seedPrevisShot({ ...plan, shotType, lens, movement, duration }, undefined, undefined);
  // A batch may have seeded it with an aspect ratio of its own.
  const settings = (made: ShotCamera['camera']) => stableStringify({ ...made, aspectRatio: undefined });
  return settings(camera.camera) === settings(seed.camera) && (camera.plannedDurationSec ?? seed.plannedDurationSec) === seed.plannedDurationSec;
}

/** Adds a camera and puts it in use, unless a job still has to fill it. */
export function addCamera(shot: PrevisShot, camera: Omit<ShotCamera, 'id' | 'number'>): ShotCamera {
  shot.lastNumber += 1;
  const added: ShotCamera = { ...camera, id: `cam_${nanoid(10)}`, number: shot.lastNumber };
  shot.cameras.push(added);
  if (!added.making) shot.inUse = added.id;
  return added;
}

/** What a camera consists of, to tell whether anyone has worked on it since its job made it. */
export const madeSignature = ({ asMade: _asMade, ...camera }: ShotCamera): string => stableStringify(camera);

/** Ends a reservation. The camera is put in use only if the user did not pick another one since the click. */
export function fillCamera(shot: PrevisShot, cameraId: string, made: Partial<ShotCamera>, inUseAtClick: string | undefined): void {
  const camera = shot.cameras.find(({ id }) => id === cameraId);
  if (!camera) return;
  Object.assign(camera, made);
  delete camera.making;
  camera.asMade = madeSignature(camera);
  if (shot.inUse === inUseAtClick) shot.inUse = camera.id;
}

/** Takes a camera out. The approved one follows it in use, else the newest at the shot's place. */
export function removeCamera(shot: PrevisShot, cameraId: string, locationId: string): void {
  shot.cameras = shot.cameras.filter(({ id }) => id !== cameraId);
  if (shot.approved === cameraId) delete shot.approved;
  if (shot.inUse !== cameraId) return;
  const next = countingCamera({ ...shot, inUse: undefined }, locationId);
  if (next) shot.inUse = next.id;
  else delete shot.inUse;
}

/** Whose cameras are asked for. It may be a changed copy of the Previs in the project. */
export interface CameraOwner { parentId?: string | null; previsShots?: Record<string, PrevisShot> }
export type CameraProject = Pick<AssetProjectLike, 'assets'> & { nodes: Record<string, AssetNodeLike> };

/** Where a shot of this Previs plays, as cameras store it: '' without a location. */
export function shotLocation(project: CameraProject, previs: CameraOwner, planId: string): string {
  const scene = project.nodes[previs.parentId ?? ''];
  const plan = scene?.shotList?.find(({ id }) => id === planId);
  return (plan && shotPlaceId(project, scene, plan)) ?? '';
}

/** The camera that counts for a shot of this Previs, or the one asked for. */
export function shotCameraOf(project: CameraProject, previs: CameraOwner | undefined, planId: string, cameraId?: string): ShotCamera | undefined {
  const shot = previs?.previsShots?.[planId];
  if (!previs || !shot) return undefined;
  return cameraId ? shot.cameras.find(({ id }) => id === cameraId) : countingCamera(shot, shotLocation(project, previs, planId));
}

export function cameraInUseOf(project: CameraProject, previs: CameraOwner | undefined, planId: string): ShotCamera | undefined {
  return previs && cameraInUse(previs.previsShots?.[planId], shotLocation(project, previs, planId));
}

export function approvedCameraOf(project: CameraProject, previs: CameraOwner | undefined, planId: string): ShotCamera | undefined {
  return previs && approvedCamera(previs.previsShots?.[planId], shotLocation(project, previs, planId));
}

/** What was approved under this id, also when another camera is approved by now: its pictures still belong to it. */
export function rehearsalById(shot: PrevisShot | undefined, rehearsalId: string) {
  return shot?.cameras.find(({ approvedRehearsal }) => approvedRehearsal?.id === rehearsalId)?.approvedRehearsal;
}
