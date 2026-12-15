import type { StoryboardPanel } from './storyboard.js';
import { storyboardPanelForPrevis, type PanelLinkNode } from './variantFamilies.js';

export type PlanNode = PanelLinkNode;

export interface ResolvedPlan<N> {
  scene?: N;
  planOwner: N;
  plan: StoryboardPanel;
  previs?: N;
  shot?: N;
}

function linkedPlan<N extends PlanNode>(nodes: Record<string, N>, planOwner: N, plan: StoryboardPanel): ResolvedPlan<N> {
  const scene = nodes[planOwner.parentId ?? ''];
  const previs = nodes[plan.linkedPrevisId ?? ''];
  const shot = nodes[plan.linkedShotId ?? ''];
  return {
    planOwner, plan,
    scene: scene?.stage === 'scene' ? scene : undefined,
    previs: previs?.stage === 'previs' ? previs : undefined,
    shot: shot?.stage === 'shot' ? shot : undefined,
  };
}

export function planById<N extends PlanNode>(nodes: Record<string, N>, ownerId: string, planId: string): ResolvedPlan<N> | undefined {
  const owner = nodes[ownerId];
  const plan = owner?.storyboardPanels?.find(entry => entry.id === planId);
  return plan && linkedPlan(nodes, owner, plan);
}

export function resolvePlan<N extends PlanNode>(nodes: Record<string, N>, nodeId: string): ResolvedPlan<N> | undefined {
  const node = nodes[nodeId];
  if (node?.stage !== 'previs' && node?.stage !== 'shot') return;
  const parent = nodes[node.parentId ?? ''];
  const previs = node.stage === 'previs' ? node : parent?.stage === 'previs' ? parent : undefined;
  const owner = nodes[previs?.parentId ?? ''];
  const plan = storyboardPanelForPrevis(nodes, previs);
  if (plan && (node.stage === 'previs' || owner?.stage === 'storyboard')) {
    const result = linkedPlan(nodes, owner, plan);
    return { ...result, previs, shot: node.stage === 'shot' ? node : result.shot };
  }
  if (node.stage === 'shot') {
    for (const board of Object.values(nodes)) {
      if (board.stage !== 'storyboard') continue;
      const direct = board.storyboardPanels?.find(entry => entry.linkedShotId === node.id);
      if (direct) return { ...linkedPlan(nodes, board, direct), previs, shot: node };
    }
  }
}
