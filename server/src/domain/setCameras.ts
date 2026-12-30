import type { FilmProject, ShotCamera, VersionNode } from '../services/projectService.js';
import { shotPlaceId } from './assets.js';
import { approvedCameraOf, notInSet, setVersionSeen } from './shotCameras.js';
import { snapshotChange } from './shotRehearsal.js';
import type { ShotPlan } from './storyboard.js';

export interface SetCamera { scene: VersionNode; previs: VersionNode; plan: ShotPlan; camera: ShotCamera }

/** Names a camera in the whole film. A copied Previs has cameras with the ids of the original's. */
export const setCameraKey = ({ previsId, planId, cameraId }: { previsId: string; planId: string; cameraId: string }) => [previsId, planId, cameraId].join('/');
export const keyOfTarget = ({ previs, plan, camera }: SetCamera) => setCameraKey({ previsId: previs.id, planId: plan.id, cameraId: camera.id });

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

/** Whether a change of its set, or a set that came after it, is why this approved camera no longer counts. */
export function setMovedOn(project: FilmProject, placeId: string, { previs, plan, camera }: SetCamera): boolean {
  if (notInSet(project, previs, plan.id, camera)) return true;
  return setVersionSeen(camera) !== project.builtPlaces?.[placeId]?.versionId && snapshotChange(project, previs, plan.id, camera) !== 'current';
}

/** The approved cameras somebody has to look at because of their 3D set. */
export function camerasToLookAt(project: FilmProject, placeId: string): SetCamera[] {
  return project.builtPlaces?.[placeId] ? approvedCamerasAt(project, placeId).filter((target) => setMovedOn(project, placeId, target)) : [];
}
