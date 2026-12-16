import { approvedKeyframes } from './shotBundleReadiness.js';
import { renderSchematicSvg, shotSpecFromPanel } from './shotSpec.js';
import type { ShotKeyframes, ShotPlan } from './storyboard.js';
import { scenePrevis, type PlanNode } from './shotPlan.js';

export type PlanPicture =
  | { kind: 'frame'; file: string }
  | { kind: 'reference'; file: string }
  | { kind: 'previs'; file: string }
  | { kind: 'schematic'; url: string };

export function planPreviewPicture(
  nodes: Record<string, PlanNode & { keyframes?: ShotKeyframes; previsShots?: Record<string, { approvedRehearsal?: { frames?: { startUrl?: string } } }> }>,
  owner: { id: string; artifacts: { metadata?: { aspectRatio?: string } } },
  plan: ShotPlan,
  projectAspectRatio?: string,
): PlanPicture {
  const approved = approvedKeyframes(nodes[plan.linkedShotId ?? ''])?.start.mediaUrl;
  if (approved) return { kind: 'frame', file: approved };
  const still = scenePrevis(nodes, owner.id)?.previsShots?.[plan.id]?.approvedRehearsal?.frames?.startUrl;
  if (still) return { kind: 'previs', file: still };
  const file = plan.frame?.mediaUrl;
  if (file != null) return { kind: 'frame', file };
  const reference = plan.reference;
  if (reference?.startsWith('assets/') && !reference.split('/').includes('..')) {
    return { kind: 'reference', file: reference };
  }
  const svg = renderSchematicSvg(shotSpecFromPanel(plan), owner.artifacts.metadata?.aspectRatio ?? projectAspectRatio);
  return { kind: 'schematic', url: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) };
}

/** The picture layers a viewer can force on the whole timeline: a timed storyboard, an animatic, keyframes or takes. */
export const pictureLayers = ['sketch', 'previs', 'keyframe', 'take'] as const;
export type PictureLayer = typeof pictureLayers[number];

type LayerNode = PlanNode & {
  keyframes?: ShotKeyframes;
  previsShots?: Record<string, { approvedRehearsal?: { frames?: { startUrl?: string } } }>;
  preferredVideoTakeId?: string;
  videoTakeArchived?: boolean;
  artifacts: { mediaUrl?: string; metadata?: Record<string, unknown> };
};

/** One layer's picture for a shot plan, or undefined when that layer has not been made yet. */
export function layerPicture(nodes: Record<string, LayerNode>, owner: { id: string }, plan: ShotPlan, layer: PictureLayer):
  { file: string; video: boolean } | undefined {
  const shot = nodes[plan.linkedShotId ?? ''];
  const file = layer === 'sketch' ? plan.frame?.mediaUrl
    : layer === 'previs' ? scenePrevis(nodes, owner.id)?.previsShots?.[plan.id]?.approvedRehearsal?.frames?.startUrl
    : layer === 'keyframe' ? approvedKeyframes(shot)?.start.mediaUrl
    : (() => {
      const take = nodes[shot?.preferredVideoTakeId ?? ''];
      return take && !take.videoTakeArchived ? take.artifacts.mediaUrl : undefined;
    })();
  return file ? { file, video: layer === 'take' } : undefined;
}
