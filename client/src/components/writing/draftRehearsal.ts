import { shotCameraOf } from '../../../../server/src/domain/shotCameras';
import { DEFAULT_PREVIS_DETAIL } from '../../../../server/src/domain/previsDetail';
import { rehearsalPanelAspectRatio } from '../../../../server/src/domain/rehearsalIntent';
import { rehearsalCameraDefaults, rehearsalDuration } from '../../../../server/src/domain/shotRehearsal';
import { shotLayout } from '../../../../server/src/domain/shotSet';
import type { ShotPlan } from '../../../../server/src/domain/storyboard';
import { resolveRehearsalContext } from '../../../../server/src/services/rehearsalContext';
import type { FilmProject, VersionNode } from '../../types';

/** What approving this shot's camera now would capture, or undefined before it has a camera. */
export function draftRehearsal(project: FilmProject, scene: VersionNode, previs: VersionNode, plan: ShotPlan) {
  const record = shotCameraOf(project, previs, plan.id);
  const durationSec = rehearsalDuration(plan, record);
  if (!record?.camera || !durationSec) return undefined;
  const defaults = rehearsalCameraDefaults(plan, record.camera);
  const aspectRatio = rehearsalPanelAspectRatio(
    plan,
    record.camera.aspectRatio ?? scene.artifacts.metadata?.aspectRatio,
    project.aspectRatio,
  );
  return {
    durationSec,
    aspectRatio,
    camera: {
      cameraMovement: 'static' as const,
      lensFocalLength: defaults.lens ?? '35mm Prime',
      aperture: defaults.aperture,
      ...record.camera,
    },
    context: resolveRehearsalContext(project, scene, plan, aspectRatio, previs),
    detailLevel: previs.previsDetailLevel ?? DEFAULT_PREVIS_DETAIL,
    blocking: shotLayout(project, previs, scene.shotList, plan.id),
  };
}
