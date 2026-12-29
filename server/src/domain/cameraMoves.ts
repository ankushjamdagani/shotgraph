import type { AssetNodeLike } from './assets.js';
import { camerasBeingMade, camerasHere, isUntouched, shotLocation, type CameraOwner, type CameraProject } from './shotCameras.js';

/** Sent with a 409 when a save would take a shot away from the place its cameras were made for. */
export const CAMERAS_CHANGE_PLACE = 'cameras_change_place';

/** The cameras of one shot in one Previs that stop counting because the shot moves. */
export interface CamerasLeftBehind {
  planId: string;
  sceneNodeId: string;
  scriptSceneId?: string;
  shot: string;
  scene: string;
  previs: string;
  /** Their numbers. */
  cameras: number[];
  /** Names of the two places. */
  from: string;
  to: string;
}

type MoveProject = CameraProject & { nodes: Record<string, AssetNodeLike & CameraOwner & { title?: string }> };

/** Cameras somebody worked on that count in `before` and stand at another place than their shot in `after`. */
export function camerasLeftBehind(before: MoveProject, after: MoveProject): CamerasLeftBehind[] {
  const nameOf = (id: string) => after.assets?.[id]?.name ?? before.assets?.[id]?.name ?? 'its place';
  return Object.values(before.nodes).flatMap((previs) => {
    const scene = previs.stage === 'previs' ? before.nodes[previs.parentId ?? ''] : undefined;
    return (scene?.shotList ?? []).flatMap((plan) => {
      const from = shotLocation(before, previs, plan.id), to = shotLocation(after, previs, plan.id);
      if (!scene || !from || !to || from === to) return [];
      const shot = previs.previsShots?.[plan.id];
      const cameras = [...camerasHere(shot, from), ...camerasBeingMade(shot, from)]
        .filter((camera) => camera.locationId && !isUntouched(camera, plan))
        .map(({ number }) => number)
        .sort((a, b) => a - b);
      return cameras.length ? [{
        planId: plan.id, sceneNodeId: scene.id, scriptSceneId: scene.artifacts?.scriptSceneId,
        shot: plan.label || 'Shot', scene: scene.title ?? '', previs: previs.title ?? '', cameras, from: nameOf(from), to: nameOf(to),
      }] : [];
    });
  });
}
