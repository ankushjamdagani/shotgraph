import { cameraHeightWords, cameraMoveWords } from '../domain/previs/cameraWords.js';
import { samplePrevisObject } from '../domain/previs/motion.js';
import { createRehearsalTrajectory } from '../domain/previs/trajectory.js';
import { currentApprovedRehearsal as currentGenerationRehearsal } from '../domain/shotRehearsal.js';
export { currentGenerationRehearsal };
import { shotBuiltPlace } from '../domain/placeStaging.js';
import { shotCameraOf } from '../domain/shotCameras.js';
import { shotLight } from '../domain/shotSet.js';
import { planCast, resolveNodeAssets, type ResolvedAssetEntry } from '../domain/assets.js';
import type { ShotPlan } from '../domain/storyboard.js';
import { describeStandInMotion } from '../domain/previs/motionWords.js';
import { effectivePlan } from '../domain/reframe.js';
import { effectiveOptics, pathFrames, plannedDirections, planPrevisCamera, resolvePrevisCameraSubjects } from '../domain/previs/camera.js';
import { parseRehearsalMove, rehearsalPanelIntent } from '../domain/rehearsalIntent.js';
import { resolveStoryboardContext } from './storyboardContext.js';
import type { FilmProject, RehearsalSnapshot, VersionNode } from './projectService.js';

function describeRehearsalAsset({ asset, variant, viaNodeId }: ResolvedAssetEntry) {
  return {
    id: asset.id,
    name: asset.name,
    coreDescription: asset.coreDescription,
    variantId: variant.id,
    variantLabel: variant.label,
    variantDescription: variant.promptDelta,
    mediaUrl: variant.media?.mediaUrl,
    viaNodeId,
  };
}

/** Always the live cast. The assets saved in a rehearsal only record what it was made with. */
export function resolveGenerationAssets(project: FilmProject, node: VersionNode) {
  return resolveNodeAssets(project, node.id).map(describeRehearsalAsset);
}

export function resolveRehearsalContext(project: FilmProject, board: VersionNode, panel: ShotPlan, aspectRatio: string, previs?: VersionNode, cameraId?: string) {
  const made = shotCameraOf(project, previs, panel.id, cameraId), camera = made?.camera;
  const sceneContext = resolveStoryboardContext(project, board, panel.locationId);
  const scene = sceneContext.sceneNode;
  const script = project.nodes[scene?.parentId ?? ''];
  const screenplay = script?.artifacts.scenes?.find(item => item.id === scene?.artifacts.scriptSceneId);
  const subjects = planCast(project, board, panel, previs);
  const lightRig = previs && shotLight(previs, panel.locationId, made);
  const builtPlace = previs && shotBuiltPlace(project, previs, panel, cameraId);
  return {
    ...effectiveOptics(project.camera, camera?.cameraBody, aspectRatio, effectivePlan(panel, camera).lens?.trim()),
    ...(builtPlace ? { builtPlace } : {}),
    // Approval compares the written plan, including fields the camera overrides.
    panel: rehearsalPanelIntent(panel, {
      boardRatio: board.artifacts.metadata?.aspectRatio, projectRatio: project.aspectRatio, styleTokens: project.styleTokens,
    }),
    scene: {
      title: project.assets?.[panel.locationId ?? '']?.name ?? screenplay?.slugline ?? scene?.title,
      objective: screenplay?.objective,
      // The light of this camera in this Previs (a Previs variant may relight the scene).
      environment: previs
        ? (({ lightRig: _sceneRig, ...rest }) => ({ ...rest, ...(lightRig ? { lightRig } : {}) }))(sceneContext.environment ?? {})
        : sceneContext.environment,
      continuity: sceneContext.continuity,
    },
    assets: subjects.map(describeRehearsalAsset),
  };
}

export function rehearsalAction(panel: ReturnType<typeof rehearsalPanelIntent>) {
  return [panel.action, panel.composition && `Composition: ${panel.composition}`].filter(Boolean).join('\n');
}

function rehearsalOptics({ camera, aspectRatio, context }: RehearsalSnapshot) {
  return context?.gate ? context : effectiveOptics(undefined, camera.cameraBody, aspectRatio, camera.lensFocalLength);
}

export function rehearsalCameraFrames(rehearsal: RehearsalSnapshot) {
  const { camera, blocking, durationSec, aspectRatio } = rehearsal;
  const [width, height] = aspectRatio.split(':').map(Number);
  if (camera.path?.keys.length) return pathFrames(camera.path, durationSec);
  return blocking && planPrevisCamera(blocking, parseRehearsalMove(camera.cameraMovement),
    durationSec, camera.lensFocalLength, width && height ? width / height : 16 / 9,
    camera.shotType, camera.cameraOffset, camera.targetOffset, rehearsalOptics(rehearsal));
}

export function rehearsalCameraWords(rehearsal: RehearsalSnapshot) {
  const { camera, durationSec, aspectRatio } = rehearsal;
  const [width, height] = aspectRatio.split(':').map(Number);
  const planned = rehearsalCameraFrames(rehearsal);
  const frames = planned?.length ? planned : createRehearsalTrajectory(
    parseRehearsalMove(camera.cameraMovement), durationSec, camera.lensFocalLength, camera.cameraOffset,
    camera.targetOffset, camera.shotType, undefined, width && height ? width / height : 16 / 9, rehearsalOptics(rehearsal),
  ).keyframes;
  const cameraElevation = cameraHeightWords(frames);
  if (!camera.path) return { cameraElevation };
  const [lead] = resolvePrevisCameraSubjects(rehearsal.blocking);
  return { cameraElevation, cameraMoveWords: cameraMoveWords(frames, lead && {
    start: samplePrevisObject(lead, 0).position.toArray(),
    end: samplePrevisObject(lead, 1).position.toArray(),
  }) };
}

/**
 * Bearing the rehearsal camera looks along at its first keyframe, in the light-rig convention (0° = +Z, 90° = +X).
 * Undefined without blocking or a plan.
 */
export function rehearsalCameraYawDeg(rehearsal: RehearsalSnapshot | undefined): number | undefined {
  const first = rehearsal && rehearsalCameraFrames(rehearsal)?.[0];
  if (!first) return undefined;
  const dx = first.target[0] - first.position[0];
  const dz = first.target[2] - first.position[2];
  return Math.hypot(dx, dz) < 1e-6 ? undefined : Math.atan2(dx, dz) * 180 / Math.PI;
}

/** A travel-bound camera is independent of facing. Describe all movers in its actual screen space. */
export function rehearsalMotion(rehearsal?: RehearsalSnapshot) {
  const layout = rehearsal?.blocking;
  const movers = describeStandInMotion(layout);
  if (!rehearsal || !layout?.camera?.travel) return movers;
  const frames = rehearsalCameraFrames(rehearsal);
  return movers.map(mover => {
    const object = layout.objects.find(item => item.name === mover.name);
    const sample = object && plannedDirections(layout, frames, 0, 1, 0.5, object);
    if (sample?.screenTravel === undefined) return mover;
    const parts = [];
    if (Math.abs(sample.screenTravel) > 0.38) parts.push(sample.screenTravel > 0 ? 'screen-right' : 'screen-left');
    if (Math.abs(sample.travelDepth) > 0.38) parts.push(sample.travelDepth > 0 ? 'toward the camera' : 'away from the camera');
    const vertical = mover.words.match(/upward|downward/)?.[0];
    if (vertical) parts.push(vertical);
    return { name: mover.name, words: parts.join(', ') || 'through the shot' };
  });
}
