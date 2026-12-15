import { effectiveOptics } from './previs/camera.js';
import { DEFAULT_PREVIS_DETAIL } from './previsDetail.js';
import { invalidActionMarks, sortActionMarks, type ActionMark } from './generationTiming.js';
import { storyboardPanelForPrevis } from './variantFamilies.js';
import { rehearsalPanelAspectRatio, rehearsalPanelIntent } from './rehearsalIntent.js';
import type { StoryboardPanel } from './storyboard.js';
import { defaultApertureForLens, parseLensMm, shotSpecFromPanel, specAperture } from './shotSpec.js';
import type { FilmProject, VersionNode } from '../services/projectService.js';

/** Panel-spec defaults for camera fields the Previs card leaves empty. */
export interface RehearsalCameraDefaults { lens?: string; aperture?: string }

export function rehearsalCameraDefaults(panel: StoryboardPanel | undefined, overrides: VersionNode['shotContextOverrides']): RehearsalCameraDefaults {
  if (!panel) return {};
  const spec = shotSpecFromPanel(panel, { lens: overrides?.lensFocalLength, aperture: overrides?.aperture });
  return { ...(panel.lens?.trim() ? { lens: panel.lens.trim() } : {}), aperture: specAperture(spec) };
}

function cameraPlan(camera: VersionNode['shotContextOverrides'], defaults: RehearsalCameraDefaults = {}) {
  const lens = camera?.lensFocalLength ?? defaults.lens ?? '35mm Prime';
  return {
    movement: camera?.cameraMovement ?? 'static',
    lens,
    // No hardcoded f-stop: the card's own, else the panel spec's, else what suits the lens.
    aperture: camera?.aperture ?? defaults.aperture ?? defaultApertureForLens(parseLensMm(lens)),
    position: camera?.cameraOffset ?? [0, 0, 0],
    target: camera?.targetOffset ?? [0, 0, 0],
    shotType: camera?.shotType ?? 'medium_shot',
    elevation: camera?.elevation,
    cameraBody: camera?.cameraBody,
    shutterAngle: camera?.shutterAngle,
    motionSpeed: camera?.motionSpeed,
    aspectRatio: camera?.aspectRatio,
  };
}

export function rehearsalDuration(panel: StoryboardPanel | undefined, previs: VersionNode) {
  return panel?.duration ?? previs.plannedDurationSec;
}

export function sameRehearsalDuration(left: number | undefined, right: number | undefined): boolean {
  return left === right;
}

export function actionMarksFreshnessReasons(
  previsMarks: readonly ActionMark[] | undefined,
  approvedMarks: readonly ActionMark[] | undefined,
  durationSec: number,
): string[] {
  const reasons: string[] = [];
  for (const mark of invalidActionMarks(previsMarks, durationSec)) {
    reasons.push(`Action mark "${mark.label}" at ${mark.atSec.toFixed(2)}s is outside the ${durationSec.toFixed(2)}s duration.`);
  }
  if (JSON.stringify(sortActionMarks(previsMarks ?? [])) !== JSON.stringify(sortActionMarks(approvedMarks ?? []))) {
    reasons.push('Action marks changed since rehearsal approval.');
  }
  return reasons;
}

export function currentApprovedRehearsal(project: FilmProject, previs: VersionNode | undefined) {
  if (previs?.stage !== 'previs' || !previs.approvedRehearsal) return undefined;
  const approved = previs.approvedRehearsal;
  if ((previs.previsDetailLevel ?? DEFAULT_PREVIS_DETAIL) !== (approved.detailLevel ?? DEFAULT_PREVIS_DETAIL)) return undefined;
  const board = project.nodes[previs.parentId ?? ''];
  const panel = storyboardPanelForPrevis(project.nodes, previs);
  const scene = project.nodes[board?.parentId ?? ''];
  if (!board || !panel || !sameRehearsalDuration(previs.plannedDurationSec, approved.durationSec) ||
      !sameRehearsalDuration(rehearsalDuration(panel, previs), approved.durationSec)) return undefined;
  if (approved.context) {
    if (project.fps !== approved.fps) return undefined;
    // Shot blocking replaces the inherited layout. Its approval still depends on the shared stage.
    const capturedScene = approved.context.scene;
    if (capturedScene && 'stage' in capturedScene &&
        JSON.stringify(capturedScene.stage) !== JSON.stringify(scene?.previsBlocking ?? null)) return undefined;
    const ratio = rehearsalPanelAspectRatio(panel, previs.shotContextOverrides?.aspectRatio ?? board.artifacts.metadata?.aspectRatio, project.aspectRatio);
    if (ratio !== approved.aspectRatio) return undefined;
    const optics = effectiveOptics(project.camera, previs.shotContextOverrides?.cameraBody, ratio,
      panel.lens?.trim() || previs.shotContextOverrides?.lensFocalLength);
    if (optics.projection !== approved.context.projection ||
        JSON.stringify(optics.gate) !== JSON.stringify(approved.context.gate)) return undefined;
    const current = rehearsalPanelIntent(panel, ratio, {
      boardRatio: board.artifacts.metadata?.aspectRatio, projectRatio: project.aspectRatio, styleTokens: project.styleTokens,
    });
    if (JSON.stringify(current) !== JSON.stringify(approved.context.panel)) return undefined;
  } else if (panel.frame?.mediaUrl !== approved.referenceUrl) return undefined;
  if (JSON.stringify(cameraPlan(previs.shotContextOverrides, rehearsalCameraDefaults(panel, previs.shotContextOverrides))) !== JSON.stringify(cameraPlan(approved.camera))) return undefined;
  const blocking = previs.previsBlocking ?? scene?.previsBlocking;
  if (JSON.stringify(blocking?.objects ?? []) !== JSON.stringify(approved.blocking?.objects ?? [])) return undefined;
  if (JSON.stringify(blocking?.axis) !== JSON.stringify(approved.blocking?.axis)) return undefined;
  if (JSON.stringify(blocking?.camera) !== JSON.stringify(approved.blocking?.camera)) return undefined;
  if (actionMarksFreshnessReasons(previs.actionMarks, approved.actionMarks, approved.durationSec).length > 0) return undefined;
  return approved;
}
