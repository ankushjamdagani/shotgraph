import { PerspectiveCamera, Vector3 } from 'three';
import type { CameraOptics, CameraPath } from '../../../../../../server/src/domain/previs/camera';
import type { RehearsalMove } from '../../../../../../server/src/domain/rehearsalIntent';
import type { PrevisSideName } from '../../../../../../server/src/domain/shotSpec';
import type { PrevisLayout } from '../../../../../../server/src/services/previsLayout';
import { CameraSplineTrajectory, createRehearsalTrajectory } from '../../../../utils/three/cameraSpline.js';
import type { PrevisViewport3DProps } from '../../../canvas/graph/PrevisViewport3D';
import { goAround as goAroundSubject, toSide } from './dials';
import { withOne } from './handMoves';
import { expectedDistanceForSize, type CameraPose, type FramingAngle, type SizeId } from './measured';

export function poseAt(trajectory: CameraSplineTrajectory, sec: number): CameraPose {
  const eye = new PerspectiveCamera();
  const distance = trajectory.evaluate(sec, eye);
  return {
    position: eye.position.toArray(),
    target: eye.getWorldDirection(new Vector3()).multiplyScalar(distance).add(eye.position).toArray(),
    fov: eye.fov,
  };
}

export function buildChoiceTrajectory({
  patch,
  stageLayout,
  framed,
  framing,
  parsedMove,
  durationSec,
  lens,
  cameraOffset,
  targetOffset,
  shotType,
  viewAspect,
  optics,
  path,
  movedByHand,
  pose,
}: {
  patch: {
    size?: SizeId;
    side?: string;
    height?: FramingAngle;
    viewpoint?: string;
    framedSubject?: string;
    everyone?: boolean;
    move?: RehearsalMove;
  };
  stageLayout: PrevisLayout | undefined;
  framed: { point: [number, number, number]; size: [number, number, number]; kind: PrevisLayout['objects'][number]['kind']; facingDeg: number } | undefined;
  framing: PrevisLayout['camera'];
  parsedMove: RehearsalMove;
  durationSec: number;
  lens: string;
  cameraOffset: [number, number, number];
  targetOffset: [number, number, number];
  shotType: string;
  viewAspect: number;
  optics: CameraOptics;
  path: CameraPath | undefined;
  movedByHand: boolean;
  pose: CameraPose;
}): CameraSplineTrajectory | undefined {
  if (!stageLayout || !framed) return undefined;
  if (patch.move) {
    return createRehearsalTrajectory(patch.move as PrevisViewport3DProps['moveType'], durationSec, lens, cameraOffset, targetOffset, shotType, stageLayout, viewAspect, optics, path);
  }
  if (patch.viewpoint !== undefined && framing) {
    const [, person] = patch.viewpoint.split(':');
    const subjects = person
      ? (patch.viewpoint.startsWith('pov:') ? [person, framing.subjects[0]] : [framing.subjects[0], person]).filter(Boolean) as string[]
      : framing.subjects;
    const nextFraming = patch.viewpoint === 'free'
      ? { ...framing, mount: undefined, shoulder: undefined }
      : { ...framing, ...toSide(stageLayout, framing, patch.viewpoint.startsWith('pov:') ? 'pov' : 'shoulder'), subjects };
    return createRehearsalTrajectory(parsedMove as PrevisViewport3DProps['moveType'], durationSec, lens, [0, 0, 0], [0, 0, 0], shotType, { ...stageLayout, camera: nextFraming }, viewAspect, optics);
  }
  if (patch.framedSubject !== undefined && framing) {
    const nextFraming = patch.everyone
      ? { ...framing, everyone: true as const }
      : { ...framing, ...goAroundSubject(stageLayout, framing, patch.framedSubject) };
    return createRehearsalTrajectory(parsedMove as PrevisViewport3DProps['moveType'], durationSec, lens, [0, 0, 0], [0, 0, 0], shotType, { ...stageLayout, camera: nextFraming }, viewAspect, optics);
  }
  if (movedByHand) {
    const nextPose = withOne(pose, framed.point, {
      ...(patch.size ? { distance: expectedDistanceForSize(patch.size, { size: framed.size, kind: framed.kind }, pose.fov, viewAspect, (patch.height ?? framing?.angle) === 'overhead') } : {}),
      ...(patch.side ? { side: patch.side as PrevisSideName } : {}),
      ...(patch.height ? { height: patch.height } : {}),
      subjectFacingDeg: framed.facingDeg,
    });
    return new CameraSplineTrajectory([{ timeSec: 0, position: [...nextPose.position], target: [...nextPose.target], fov: nextPose.fov }]);
  }
  const nextShotType = patch.size ?? shotType;
  const nextFraming = framing ? {
    ...framing,
    ...(patch.side ? toSide(stageLayout, framing, patch.side) : {}),
    ...(patch.height ? { angle: patch.height } : {}),
  } : undefined;
  return createRehearsalTrajectory(parsedMove as PrevisViewport3DProps['moveType'], durationSec, lens, cameraOffset, targetOffset, nextShotType, { ...stageLayout, camera: nextFraming }, viewAspect, optics);
}
