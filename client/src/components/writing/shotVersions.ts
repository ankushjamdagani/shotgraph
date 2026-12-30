import { activeTake } from '../../../../server/src/domain/activeChoices';
import { approvedCameraOf, cameraInUseOf, camerasHere, shotLocation } from '../../../../server/src/domain/shotCameras';
import { snapshotChange } from '../../../../server/src/domain/shotRehearsal';
import { usableShotTakes } from '../../../../server/src/domain/shotTakes';
import type { FilmProject } from '../../types';
import { workingFrame, type SceneFlowEntry, type SceneShotEntry } from './pipelineFlowModel';
import type { ShotStage } from './shotStages';

export interface ShotVersion {
  id: string;
  /** Its own number. A camera's is never used again, so it can run past how many there are. */
  number: number;
  /** Nothing for a camera nobody has approved, or that changed since and does not count: that one is drawn when it is looked at. */
  picture?: string;
  /** What plays: the take, or the approved camera's move. */
  clip?: string;
}

export interface StageVersions {
  all: ShotVersion[];
  /** The one the card starts from. */
  at: number;
  /** The one that counts: approved, or played by the film. */
  chosen?: string;
}

/** Everything made for a shot at each of its three stages. */
export function shotVersions(project: FilmProject, scene: SceneFlowEntry, shot: SceneShotEntry): Record<ShotStage, StageVersions> {
  const planId = shot.plan?.id ?? '';
  const previs = scene.previsNode;
  const record = previs?.previsShots?.[planId];
  const cameras = previs && !shot.emptyCamera ? camerasHere(record, shotLocation(project, previs, planId)) : [];
  const approved = approvedCameraOf(project, previs, planId)?.id;
  const inUse = approved ?? cameraInUseOf(project, previs, planId)?.id;
  /** What it was approved with, unless it has changed since and is not the one that counts. */
  const snapshot = (camera: (typeof cameras)[number]) =>
    previs && camera.approvedRehearsal && (camera.id === approved || snapshotChange(project, previs, planId, camera) === 'current') ? camera.approvedRehearsal : undefined;
  const node = shot.shotNode;
  const frames = node?.keyframes?.takes.filter((frame) => frame.kind === 'keyframe' && (frame.which ?? 'start') === 'start') ?? [];
  const takes = node ? usableShotTakes(project, node.id) : [];
  const take = node && activeTake(project, node.id)?.id;
  const working = workingFrame(node)?.id;
  const place = (list: { id: string }[], id?: string) => {
    const at = list.findIndex((entry) => entry.id === id);
    return at < 0 ? Math.max(0, list.length - 1) : at;
  };
  return {
    camera: {
      all: cameras.map((camera) => {
        const kept = snapshot(camera);
        return { id: camera.id, number: camera.number, picture: kept?.frames?.startUrl, clip: kept?.clips?.cleanUrl };
      }),
      at: place(cameras, inUse),
      chosen: approved,
    },
    frame: {
      all: frames.map(({ id, mediaUrl }, i) => ({ id, number: i + 1, picture: mediaUrl })),
      at: place(frames, working),
      chosen: shot.dots.keyframe ? working : undefined,
    },
    take: {
      all: takes.map(({ id, artifacts }, i) => ({ id, number: i + 1, picture: artifacts.mediaUrl, clip: artifacts.mediaUrl })),
      at: place(takes, take),
      chosen: take,
    },
  };
}

/** The furthest stage with something to see. */
export const stageSeen = (versions: Record<ShotStage, StageVersions>): ShotStage | undefined =>
  (['take', 'frame', 'camera'] as const).find((stage) => versions[stage].all.length > 0);
