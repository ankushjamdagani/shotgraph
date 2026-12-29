import { effectivePlan } from './reframe.js';
import { shotLayout } from './shotSet.js';
import { planById } from './shotPlan.js';
import { resolveRehearsalContext } from '../services/rehearsalContext.js';
import { stableStringify } from './shotBundle.js';
import { DEFAULT_PREVIS_DETAIL } from './previsDetail.js';
import { invalidActionMarks, sortActionMarks, type ActionMark } from './generationTiming.js';
import { rehearsalPanelAspectRatio } from './rehearsalIntent.js';
import type { ShotPlan } from './storyboard.js';
import { defaultApertureForLens, parseLensMm, shotSpecFromPanel, specAperture } from './shotSpec.js';
import type { FilmProject, PrevisShot, RehearsalSnapshot, VersionNode } from '../services/projectService.js';

/** Panel-spec defaults for camera fields the Previs card leaves empty. */
export interface RehearsalCameraDefaults { lens?: string; aperture?: string }

export function rehearsalCameraDefaults(panel: ShotPlan | undefined, overrides: VersionNode['shotContextOverrides']): RehearsalCameraDefaults {
  if (!panel) return {};
  const effective = effectivePlan(panel, overrides);
  const spec = shotSpecFromPanel(effective, { aperture: overrides?.aperture });
  return { ...(effective.lens?.trim() ? { lens: effective.lens.trim() } : {}), aperture: specAperture(spec) };
}

function cameraPlan(camera: VersionNode['shotContextOverrides'], defaults: RehearsalCameraDefaults = {}) {
  const lens = camera?.lensFocalLength ?? defaults.lens ?? '35mm Prime';
  return {
    path: camera?.path,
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

export function rehearsalDuration(panel: ShotPlan | undefined, shot: PrevisShot | undefined) {
  return panel?.duration ?? shot?.plannedDurationSec;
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

/** A changed cast or look asks for the frame's approval again (`castChanged`), not the camera's. */
function withoutAssets({ assets: _assets, ...context }: NonNullable<RehearsalSnapshot['context']>) {
  return context;
}

function sceneInputs(project: FilmProject, previs: VersionNode, planId: string) {
  const match = planById(project, previs.id, planId);
  if (!match) return;
  const { planOwner: board, plan } = match;
  const shot = previs.previsShots?.[planId];
  const ratio = rehearsalPanelAspectRatio(plan, shot?.camera?.aspectRatio ?? board.artifacts.metadata?.aspectRatio, project.aspectRatio);
  return {
    context: withoutAssets(resolveRehearsalContext(project, board, plan, ratio, previs)),
    blocking: shotLayout(previs, board.shotList, planId),
    detailLevel: previs.previsDetailLevel ?? DEFAULT_PREVIS_DETAIL,
    duration: rehearsalDuration(plan, shot),
    fps: project.fps, ratio,
  };
}

function fingerprint(inputs: ReturnType<typeof sceneInputs>) {
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(stableStringify(inputs))) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  }
  return hash.toString(16);
}

export function rehearsalChange(project: FilmProject, previs: VersionNode, planId: string): 'none' | 'current' | 'scene' | 'shot' {
  const shot = previs.previsShots?.[planId];
  const approved = shot?.approvedRehearsal;
  if (!shot || !approved) return 'none';
  const panel = planById(project, previs.id, planId)?.plan;
  const cameraChanged = approved.ownCamera !== undefined
    ? stableStringify(shot.camera ?? {}) !== stableStringify(approved.ownCamera)
    : stableStringify(cameraPlan(shot.camera, rehearsalCameraDefaults(panel, shot.camera))) !== stableStringify(cameraPlan(approved.camera));
  if (cameraChanged || !sameRehearsalDuration(shot.plannedDurationSec, approved.durationSec) ||
      actionMarksFreshnessReasons(shot.actionMarks, approved.actionMarks, approved.durationSec).length ||
      stableStringify(shot.changes) !== stableStringify(approved.ownChanges)) return 'shot';
  const current = sceneInputs(project, previs, planId);
  if (!current) return 'scene';
  if (approved.keptFor && approved.keptFor === fingerprint(current)) return 'current';
  if (current.duration !== approved.durationSec || current.detailLevel !== (approved.detailLevel ?? DEFAULT_PREVIS_DETAIL)
      || stableStringify(current.blocking ?? {objects:[]}) !== stableStringify(approved.blocking ?? {objects:[]})) return 'scene';
  if (approved.context) {
    if (current.fps !== approved.fps || current.ratio !== approved.aspectRatio ||
        stableStringify(current.context) !== stableStringify(withoutAssets(approved.context))) return 'scene';
  } else if (panel?.frame?.mediaUrl !== approved.referenceUrl) return 'scene';
  return 'current';
}

export function keepCamera(project: FilmProject, previs: VersionNode, planId: string) {
  if (rehearsalChange(project, previs, planId) !== 'scene') return false;
  const inputs = sceneInputs(project, previs, planId);
  if (!inputs) return false;
  previs.previsShots![planId].approvedRehearsal!.keptFor = fingerprint(inputs);
  return true;
}

export function sceneChangeReach(project: FilmProject, previs: VersionNode, nextPrevis: VersionNode) {
  const next = { ...project, nodes: { ...project.nodes, [previs.id]: nextPrevis } };
  return Object.keys(previs.previsShots ?? {}).filter(id =>
    rehearsalChange(project, previs, id) === 'current' && rehearsalChange(next, nextPrevis, id) === 'scene');
}

export function currentApprovedRehearsal(project: FilmProject, previs: VersionNode | undefined, planId: string | undefined) {
  if (previs?.stage === 'previs' && planId && rehearsalChange(project, previs, planId) === 'current') {
    return previs.previsShots?.[planId]?.approvedRehearsal;
  }
}
