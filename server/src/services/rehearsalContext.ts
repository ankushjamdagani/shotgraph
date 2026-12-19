import { pathFrames } from '../domain/previs/camera.js';
import { currentApprovedRehearsal } from '../domain/shotRehearsal.js';
import { resolveNodeAssets, type ResolvedAssetEntry } from '../domain/assets.js';
import type { ShotPlan } from '../domain/storyboard.js';
import { describeStandInMotion } from '../domain/previs/motionWords.js';
import { effectiveOptics, plannedDirections, planPrevisCamera } from '../domain/previs/camera.js';
import { parseRehearsalMove, rehearsalPanelIntent } from '../domain/rehearsalIntent.js';
import { resolveStoryboardContext, resolveStoryboardSubjectAssets } from './storyboardContext.js';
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

export function resolveGenerationAssets(project: FilmProject, node: VersionNode) {
  const live = resolveNodeAssets(project, node.id);
  const approvedAssets = node.stage === 'shot' ? node.sourceRehearsal?.context?.assets : undefined;
  if (!approvedAssets) return live.map(describeRehearsalAsset);
  const direct = live.filter(entry => entry.viaNodeId === node.id).map(describeRehearsalAsset);
  const replaced = new Set([...(node.excludedAssetIds ?? []), ...direct.map(asset => asset.id)]);
  return [...approvedAssets.filter(asset => !replaced.has(asset.id)), ...direct];
}

export function resolveRehearsalContext(project: FilmProject, board: VersionNode, panel: ShotPlan, aspectRatio: string, previs?: VersionNode) {
  const camera = previs?.previsShots?.[panel.id]?.camera;
  const sceneContext = resolveStoryboardContext(project, board);
  const scene = sceneContext.sceneNode;
  const script = project.nodes[scene?.parentId ?? ''];
  const screenplay = script?.artifacts.scenes?.find(item => item.id === scene?.artifacts.scriptSceneId);
  const entries = previs ? resolveNodeAssets(project, previs.id) : sceneContext.assets;
  const selected = resolveStoryboardSubjectAssets(entries, panel.subjectAssetIds);
  const subjects = new Map(selected.map(entry => [entry.asset.id, entry]));
  for (const entry of entries) {
    if (entry.viaNodeId === previs?.id) subjects.set(entry.asset.id, entry);
  }
  return {
    ...effectiveOptics(project.camera, camera?.cameraBody, aspectRatio, panel.lens?.trim() || camera?.lensFocalLength),
    panel: rehearsalPanelIntent(panel, aspectRatio, {
      boardRatio: board.artifacts.metadata?.aspectRatio, projectRatio: project.aspectRatio, styleTokens: project.styleTokens,
    }),
    scene: {
      title: screenplay?.slugline ?? scene?.title,
      objective: screenplay?.objective,
      // This Previs's own light (a Previs variant may relight the scene).
      environment: previs
        ? (({ lightRig: _sceneRig, ...rest }) => ({ ...rest, ...(previs.lightRig ? { lightRig: previs.lightRig } : {}) }))(sceneContext.environment ?? {})
        : sceneContext.environment,
      continuity: sceneContext.continuity,
      // The shared set at approval: a later set edit makes rehearsals with their own blocking stale too.
      stage: previs?.previsBlocking ?? null,
    },
    assets: [...subjects.values()].map(describeRehearsalAsset),
  };
}

export function rehearsalAction(panel: ReturnType<typeof rehearsalPanelIntent>) {
  return [panel.action, panel.composition && `Composition: ${panel.composition}`].filter(Boolean).join('\n');
}

export function currentGenerationRehearsal(project: FilmProject, previs: VersionNode | undefined, planId: string | undefined) {
  const approved = currentApprovedRehearsal(project, previs, planId);
  if (!approved?.context) return approved;
  const board = project.nodes[previs?.parentId ?? ''];
  const panel = board?.shotList?.find(item => item.id === approved.context?.panel.id);
  if (!board || !panel) return undefined;
  const current = resolveRehearsalContext(project, board, panel, approved.aspectRatio, previs);
  return JSON.stringify(current) === JSON.stringify(approved.context) ? approved : undefined;
}

export function rehearsalCameraFrames(rehearsal: RehearsalSnapshot) {
  const { camera, blocking, durationSec, aspectRatio } = rehearsal;
  const [width, height] = aspectRatio.split(':').map(Number);
  if (camera.path?.keys.length) return pathFrames(camera.path, durationSec);
  return blocking && planPrevisCamera(blocking, parseRehearsalMove(camera.cameraMovement),
    durationSec, camera.lensFocalLength, width && height ? width / height : 16 / 9,
    camera.shotType, camera.cameraOffset, camera.targetOffset, rehearsal.context);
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
