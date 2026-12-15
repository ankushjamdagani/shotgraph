import { approvedKeyframes } from './shotBundleReadiness.js';
import { renderSchematicSvg, shotSpecFromPanel } from './shotSpec.js';
import type { ShotKeyframes, StoryboardPanel } from './storyboard.js';

export type PlanPicture =
  | { kind: 'frame'; file: string }
  | { kind: 'reference'; file: string }
  | { kind: 'previs'; file: string }
  | { kind: 'schematic'; url: string };

export function planPreviewPicture(
  nodes: Record<string, { keyframes?: ShotKeyframes; approvedRehearsal?: { frames?: { startUrl?: string } } }>,
  owner: { artifacts: { metadata?: { aspectRatio?: string } } },
  plan: StoryboardPanel,
  projectAspectRatio?: string,
): PlanPicture {
  const approved = approvedKeyframes(nodes[plan.linkedShotId ?? ''])?.start.mediaUrl;
  if (approved) return { kind: 'frame', file: approved };
  const still = nodes[plan.linkedPrevisId ?? '']?.approvedRehearsal?.frames?.startUrl;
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
