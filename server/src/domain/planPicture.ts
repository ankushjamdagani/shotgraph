import { findScriptSceneForSceneNode, orderedCast, planCast, shotPlaceId } from './assets.js';
import { filmedPlan } from './reframe.js';
import { approvedKeyframes } from './shotBundleReadiness.js';
import { renderDiagramSvg, shotSpecFromPanel } from './shotSpec.js';
import type { ShotKeyframes, ShotPlan } from './storyboard.js';
import { activePrevis, activeShot, activeTake, type ChoiceProject } from './activeChoices.js';
import type { PlanNode } from './shotPlan.js';
import { approvedCameraOf, type CameraOwner, type CameraProject } from './shotCameras.js';

export type PlanPicture =
  | { kind: 'frame'; file: string }
  | { kind: 'reference'; file: string }
  | { kind: 'previs'; file: string }
  | { kind: 'diagram'; url: string };

export function planPreviewPicture(
  project: PictureProject,
  owner: { id: string; artifacts: { metadata?: { aspectRatio?: string } } },
  plan: ShotPlan,
  projectAspectRatio?: string,
): PlanPicture {
  const approved = approvedKeyframes(activeShot(project, owner.id, plan.id))?.start.mediaUrl;
  if (approved) return { kind: 'frame', file: approved };
  const still = previsStill(project, owner.id, plan.id);
  if (still) return { kind: 'previs', file: still };
  const file = plan.frame?.mediaUrl;
  if (file != null) return { kind: 'frame', file };
  const reference = plan.reference;
  if (reference?.startsWith('assets/') && !reference.split('/').includes('..')) {
    return { kind: 'reference', file: reference };
  }
  const svg = planDiagram(project, owner.id, filmedPlan(project, owner.id, plan), owner.artifacts.metadata?.aspectRatio ?? projectAspectRatio);
  return { kind: 'diagram', url: diagramSrc(svg) };
}

export const diagramSrc = (svg: string) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);

/**
 * The plan drawn by code: size, move, who is in it and where. It is no sketch: it is never saved, rated,
 * compared or sent to a model.
 */
export function planDiagram(project: PictureProject, sceneId: string, plan: ShotPlan, ratio: string | undefined): string {
  const scene = project.nodes[sceneId];
  const cast = scene ? orderedCast(planCast(project, scene, plan)).filter(({ asset }) => asset.category !== 'environment') : [];
  const place = project.assets?.[shotPlaceId(project, scene, plan) ?? '']?.name;
  const time = scene && findScriptSceneForSceneNode(project, scene)?.timeOfDay?.toLowerCase();
  const planOnly = { ...plan, look: undefined, lookTarget: undefined, travel: undefined, transition: undefined, lens: undefined };
  return renderDiagramSvg(shotSpecFromPanel(planOnly), plan.aspectRatio ?? ratio,
    cast.slice(0, 4).map(({ asset }) => ({ name: asset.name, kind: asset.category === 'character' ? 'actor' : 'prop' })),
    [place, place && time].filter(Boolean).join(', ') || undefined);
}

/** The picture layers a viewer can force on the whole timeline: a timed storyboard, an animatic, keyframes or takes. */
export const pictureLayers = ['sketch', 'previs', 'keyframe', 'take'] as const;
export type PictureLayer = typeof pictureLayers[number];

type PictureProject = ChoiceProject<LayerNode> & CameraProject;
type LayerNode = PlanNode & Pick<CameraOwner, 'previsShots'> & {
  keyframes?: ShotKeyframes;
  videoTakeArchived?: boolean;
  artifacts: { mediaUrl?: string; metadata?: Record<string, unknown> };
};

/** The picture of the approved camera. */
function previsStill(project: PictureProject, sceneId: string, planId: string) {
  return approvedCameraOf(project, activePrevis(project, sceneId), planId)?.approvedRehearsal?.frames?.startUrl;
}

/** One layer's picture for a shot plan, or undefined when that layer has not been made yet. */
export function layerPicture(project: PictureProject, owner: { id: string }, plan: ShotPlan, layer: PictureLayer):
  { file: string; video: boolean } | undefined {
  const shot = activeShot(project, owner.id, plan.id);
  const file = layer === 'sketch' ? plan.frame?.mediaUrl
    : layer === 'previs' ? previsStill(project, owner.id, plan.id)
    : layer === 'keyframe' ? approvedKeyframes(shot)?.start.mediaUrl
    : (() => {
      const take = activeTake(project, shot?.id);
      return take && !take.videoTakeArchived ? take.artifacts.mediaUrl : undefined;
    })();
  return file ? { file, video: layer === 'take' } : undefined;
}
