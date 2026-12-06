import type { FilmProject, VersionNode } from '../services/projectService.js';

function cameraPlan(camera: VersionNode['shotContextOverrides']) {
  return {
    movement: camera?.cameraMovement ?? 'static',
    lens: camera?.lensFocalLength ?? '35mm Prime',
    aperture: camera?.aperture ?? 'f/1.8',
    position: camera?.cameraOffset ?? [0, 0, 0],
    target: camera?.targetOffset ?? [0, 0, 0],
    shotType: camera?.shotType ?? 'medium_shot',
    elevation: camera?.elevation,
    sensorFormat: camera?.sensorFormat,
    shutterAngle: camera?.shutterAngle,
    motionSpeed: camera?.motionSpeed,
    aspectRatio: camera?.aspectRatio,
  };
}

export function currentApprovedRehearsal(project: FilmProject, previs: VersionNode | undefined) {
  if (previs?.stage !== 'previs' || !previs.approvedRehearsal) return undefined;
  const approved = previs.approvedRehearsal;
  const board = project.nodes[previs.parentId ?? ''];
  const panel = board?.storyboardPanels?.find(item => item.linkedPrevisId === previs.id);
  const scene = project.nodes[board?.parentId ?? ''];
  if (!panel || previs.plannedDurationSec !== approved.durationSec || panel.frame?.mediaUrl !== approved.referenceUrl) return undefined;
  if (JSON.stringify(cameraPlan(previs.shotContextOverrides)) !== JSON.stringify(cameraPlan(approved.camera))) return undefined;
  if (JSON.stringify(scene?.previsBlocking?.objects ?? []) !== JSON.stringify(approved.blocking?.objects ?? [])) return undefined;
  return approved;
}
