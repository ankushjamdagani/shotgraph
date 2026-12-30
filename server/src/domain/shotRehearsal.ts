import { planFacts } from './planFacts.js';
import { effectivePlan } from './reframe.js';
import { shotLayout } from './shotSet.js';
import { planById } from './shotPlan.js';
import { notInSet, approvedCameraOf, shotCameraOf } from './shotCameras.js';
import { resolveRehearsalContext } from '../services/rehearsalContext.js';
import { stableStringify } from './shotBundle.js';
import { invalidActionMarks, sortActionMarks, type ActionMark } from './generationTiming.js';
import { rehearsalPanelAspectRatio } from './rehearsalIntent.js';
import type { ShotPlan } from './storyboard.js';
import { defaultApertureForLens, parseLensMm, shotSpecFromPanel, specAperture } from './shotSpec.js';
import type { FilmProject, RehearsalSnapshot, ShotCamera, VersionNode } from '../services/projectService.js';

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

/** A camera keeps its own length. The plan's only starts a new camera. */
export function rehearsalDuration(panel: ShotPlan | undefined, camera: Pick<ShotCamera, 'plannedDurationSec'> | undefined) {
  return camera?.plannedDurationSec ?? panel?.duration;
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

/**
 * What of its surroundings a camera depends on. A changed cast or look asks for the frame's approval again (`castChanged`),
 * not the camera's, and a sketch or reference is no part of it.
 */
function cameraContext({ assets: _assets, panel, ...context }: NonNullable<RehearsalSnapshot['context']>) {
  return { ...context, panel: panel.signature };
}

function sceneInputs(project: FilmProject, previs: VersionNode, planId: string, camera: ShotCamera) {
  const match = planById(project, previs.id, planId);
  if (!match) return;
  const { planOwner: board, plan } = match;
  const ratio = rehearsalPanelAspectRatio(plan, camera.camera?.aspectRatio ?? board.artifacts.metadata?.aspectRatio, project.aspectRatio);
  return {
    context: cameraContext(resolveRehearsalContext(project, board, plan, ratio, previs, camera.id)),
    blocking: shotLayout(project, previs, board.shotList, planId, camera.id),
    duration: rehearsalDuration(plan, camera),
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

type RehearsalChange = 'none' | 'current' | 'scene' | 'shot';

/** Whether the approved camera still is what was approved. A camera that is not the approved one gives 'none'. */
export function rehearsalChange(project: FilmProject, previs: VersionNode, planId: string, cameraId?: string): RehearsalChange {
  const camera = approvedCameraOf(project, previs, planId);
  return camera && (!cameraId || camera.id === cameraId) ? snapshotChange(project, previs, planId, camera) : 'none';
}

/** The same for what a camera keeps from its last approval, whether or not it is approved now. */
export function snapshotChange(project: FilmProject, previs: VersionNode, planId: string, shot: ShotCamera): RehearsalChange {
  const approved = shot.approvedRehearsal;
  if (!approved) return 'none';
  const panel = planById(project, previs.id, planId)?.plan;
  const cameraChanged = approved.ownCamera !== undefined
    ? stableStringify(shot.camera ?? {}) !== stableStringify(approved.ownCamera)
    : stableStringify(cameraPlan(shot.camera, rehearsalCameraDefaults(panel, shot.camera))) !== stableStringify(cameraPlan(approved.camera));
  if (cameraChanged || !sameRehearsalDuration(shot.plannedDurationSec, approved.durationSec) ||
      actionMarksFreshnessReasons(shot.actionMarks, approved.actionMarks, approved.durationSec).length ||
      stableStringify(shot.changes) !== stableStringify(approved.ownChanges)) return 'shot';
  const current = sceneInputs(project, previs, planId, shot);
  if (!current || notInSet(project, previs, planId, shot)) return 'scene';
  // Its own light is the camera's. A light that turns out the same, now from another source, changes nothing.
  if (stableStringify(shot.lightRig) !== stableStringify(approved.ownLight) && stableStringify(current.context.scene.environment?.lightRig)
    !== stableStringify(approved.context?.scene.environment?.lightRig)) return 'shot';
  if (approved.keptFor && approved.keptFor === fingerprint(current)) return 'current';
  if (current.duration !== approved.durationSec
      || stableStringify(current.blocking ?? {objects:[]}) !== stableStringify(approved.blocking ?? {objects:[]})) return 'scene';
  if (approved.context) {
    if (current.fps !== approved.fps || current.ratio !== approved.aspectRatio ||
        stableStringify(current.context) !== stableStringify(cameraContext(approved.context))) return 'scene';
  }
  return 'current';
}

/** Said wherever a camera from before the set is approved or kept. */
export const NOT_IN_SET_WORDS = 'This camera is not in the 3D set of its place. Place it in the set first.';

/** Whether a camera can be kept as it is after something around it changed. */
export function mayKeep(project: FilmProject, previs: VersionNode, planId: string, camera: ShotCamera): { ok: true } | { ok: false; reason: string } {
  if (notInSet(project, previs, planId, camera)) return { ok: false, reason: NOT_IN_SET_WORDS };
  return snapshotChange(project, previs, planId, camera) === 'shot' && approvedCameraOf(project, previs, planId)?.id === camera.id
    ? { ok: false, reason: 'You changed this camera. Approve it again.' } : { ok: true };
}

/**
 * The user looked: this camera still suits the plan and the set as they are now. An approval stays the same one.
 * Ask `mayKeep` first.
 */
export function keepCamera(project: FilmProject, previs: VersionNode, planId: string, camera: ShotCamera): void {
  const plan = planById(project, previs.id, planId)?.plan;
  if (!plan) return;
  if (snapshotChange(project, previs, planId, camera) === 'scene') {
    const inputs = sceneInputs(project, previs, planId, camera), version = inputs?.context.builtPlace?.versionId;
    camera.approvedRehearsal!.keptFor = fingerprint(inputs);
    if (version) camera.approvedRehearsal!.keptIn = version;
  }
  camera.madeFor = planFacts(plan);
}

export function sceneChangeReach(project: FilmProject, previs: VersionNode, nextPrevis: VersionNode) {
  const next = { ...project, nodes: { ...project.nodes, [previs.id]: nextPrevis } };
  return Object.keys(previs.previsShots ?? {}).filter(id =>
    rehearsalChange(project, previs, id) === 'current' && rehearsalChange(next, nextPrevis, id) === 'scene');
}

export function currentApprovedRehearsal(project: FilmProject, previs: VersionNode | undefined, planId: string | undefined) {
  if (previs?.stage === 'previs' && planId && rehearsalChange(project, previs, planId) === 'current') {
    return shotCameraOf(project, previs, planId)?.approvedRehearsal;
  }
}
