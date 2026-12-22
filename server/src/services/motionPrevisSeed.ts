import { shotLayout } from '../domain/shotSet.js';
import { resolvePlan } from '../domain/shotPlan.js';
import { effectiveOptics } from '../domain/previs/camera.js';
import { parseRehearsalMove } from '../domain/rehearsalIntent.js';
import type { PrevisDetailLevel } from '../domain/previsDetail.js';
import type { CameraKeyframe } from '../domain/previs/camera.js';
import { createRehearsalTrajectory } from '../domain/previs/trajectory.js';
import type { PrevisLayout, PrevisObject } from './previsLayout.js';
import type { FilmProject, VersionNode } from './projectService.js';

export interface ShotPrevisSeed {
  durationSec: number;
  detailLevel?: PrevisDetailLevel;
  objects: PrevisObject[];
  cameraPlan?: PrevisLayout['camera'];
  camera?: VersionNode['shotContextOverrides'];
  cameraKeyframes: CameraKeyframe[];
}


function numericAspectRatio(ratio: string | undefined): number {
  switch (ratio) {
    case '9:16':
      return 9 / 16;
    case '1:1':
      return 1;
    case '2.39:1':
      return 2.39;
    case '4:3':
      return 4 / 3;
    case '16:9':
    default:
      return 16 / 9;
  }
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;

function compactKeyframe(kf: CameraKeyframe): CameraKeyframe {
  return {
    timeSec: round4(kf.timeSec),
    position: [round4(kf.position[0]), round4(kf.position[1]), round4(kf.position[2])],
    target: [round4(kf.target[0]), round4(kf.target[1]), round4(kf.target[2])],
    fov: round4(kf.fov),
    ...(kf.roll ? { roll: round4(kf.roll) } : {}),
  };
}

export function resolveShotPrevisSeed(
  project: FilmProject,
  shot: VersionNode | undefined,
  fallbackDurationSec?: number,
): ShotPrevisSeed | undefined {
  if (!shot || shot.stage !== 'shot') return undefined;
  const { previs: previsNode, previsShot, planOwner, plan } = resolvePlan(project.nodes, shot.id) ?? {};
  const rehearsal = shot.sourceRehearsal ?? previsShot?.approvedRehearsal;
  const blocking =
    shot.sourceRehearsal?.blocking ??
    previsShot?.approvedRehearsal?.blocking ??
    (previsNode && plan ? shotLayout(previsNode, planOwner?.shotList, plan.id) : undefined);

  const camera = rehearsal?.camera ?? shot.shotContextOverrides;
  if (!camera?.path?.keys.length && (!blocking || (blocking.objects.length === 0 && !blocking.camera))) {
    return undefined;
  }

  const durationSec = rehearsal?.durationSec ?? shot.plannedDurationSec ?? fallbackDurationSec ?? 4;
  const aspect = numericAspectRatio(rehearsal?.aspectRatio ?? camera?.aspectRatio ?? project.aspectRatio);
  const trajectory = createRehearsalTrajectory(
    parseRehearsalMove(camera?.cameraMovement),
    durationSec,
    camera?.lensFocalLength,
    camera?.cameraOffset,
    camera?.targetOffset,
    camera?.shotType,
    blocking,
    aspect,
    rehearsal?.context ?? effectiveOptics(project.camera, camera?.cameraBody, aspect, camera?.lensFocalLength),
    camera?.path,
  );
  const detailLevel = rehearsal?.detailLevel ?? previsNode?.previsDetailLevel;

  return {
    durationSec,
    ...(detailLevel ? { detailLevel } : {}),
    objects: blocking?.objects ?? [],
    ...(blocking?.camera ? { cameraPlan: blocking.camera } : {}),
    ...(camera ? { camera } : {}),
    cameraKeyframes: trajectory.keyframes.map(compactKeyframe),
  };
}
