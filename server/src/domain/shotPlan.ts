import type { ShotPlan } from './storyboard.js';
import { planForPrevis, type PanelLinkNode } from './variantFamilies.js';

export type PlanNode = PanelLinkNode;

export interface ResolvedPlan<N> {
  scene: N;
  planOwner: N;
  plan: ShotPlan;
  previs?: N;
  shot?: N;
}

function linkedPlan<N extends PlanNode>(nodes: Record<string, N>, planOwner: N, plan: ShotPlan): ResolvedPlan<N> {
  const previs = nodes[plan.linkedPrevisId ?? ''];
  const shot = nodes[plan.linkedShotId ?? ''];
  return {
    planOwner, plan,
    scene: planOwner,
    previs: previs?.stage === 'previs' ? previs : undefined,
    shot: shot?.stage === 'shot' ? shot : undefined,
  };
}

export function planById<N extends PlanNode>(nodes: Record<string, N>, ownerId: string, planId: string): ResolvedPlan<N> | undefined {
  const owner = nodes[ownerId];
  if (owner?.stage !== 'scene') return;
  const plan = owner.shotList?.find(entry => entry.id === planId);
  return plan && linkedPlan(nodes, owner, plan);
}

/** A scene selects the first plan in strip order. Use planById for an explicit selection. */
export function resolvePlan<N extends PlanNode>(nodes: Record<string, N>, nodeId: string): ResolvedPlan<N> | undefined {
  const node = nodes[nodeId];
  if (node?.stage === 'scene') {
    const first = node.shotList?.[0];
    return first && linkedPlan(nodes, node, first);
  }
  if (node?.stage !== 'previs' && node?.stage !== 'shot') return;
  const parent = nodes[node.parentId ?? ''];
  const previs = node.stage === 'previs' ? node : parent?.stage === 'previs' ? parent : undefined;
  const scene = previs ? nodes[previs.parentId ?? ''] : parent;
  if (scene?.stage !== 'scene') return;
  const plan = previs ? planForPrevis(nodes, previs) : scene.shotList?.find(p => p.linkedShotId === node.id);
  if (!plan) return;
  const result = linkedPlan(nodes, scene, plan);
  return { ...result, previs, shot: node.stage === 'shot' ? node : result.shot };
}
