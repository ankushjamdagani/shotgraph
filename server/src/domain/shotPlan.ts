import type { ShotPlan } from './storyboard.js';
import type { PanelLinkNode } from './variantFamilies.js';

export type PlanNode = PanelLinkNode & { versionOfId?: string; previsShots?: Record<string, unknown> };

export interface ResolvedPlan<N extends PlanNode> {
  scene: N;
  planOwner: N;
  plan: ShotPlan;
  /** The Scene's Previs: the Shot's own parent for a Shot, else the Scene's selected Previs variant. */
  previs?: N;
  /** This plan's camera and rehearsal inside that Previs. */
  previsShot?: NonNullable<N['previsShots']>[string];
  shot?: N;
}

/**
 * The Previs that stands for a Scene: one per Scene, with variants as siblings. `choices` maps a variant family root
 * to the selected variant; without a choice the original (the one no other Previs was branched from) wins.
 */
export function scenePrevis<N extends PlanNode>(nodes: Record<string, N>, sceneId: string, choices?: Record<string, string>): N | undefined {
  const family = Object.values(nodes).filter(node => node.stage === 'previs' && node.parentId === sceneId);
  const root = family.find(node => !node.versionOfId || !family.some(other => other.id === node.versionOfId)) ?? family[0];
  if (!root) return undefined;
  return family.find(node => node.id === choices?.[root.id]) ?? root;
}

function linkedPlan<N extends PlanNode>(nodes: Record<string, N>, scene: N, plan: ShotPlan, previs?: N): ResolvedPlan<N> {
  const shot = nodes[plan.linkedShotId ?? ''];
  const owner = previs ?? scenePrevis(nodes, scene.id);
  return {
    planOwner: scene, plan, scene,
    previs: owner,
    previsShot: owner?.previsShots?.[plan.id] as ResolvedPlan<N>['previsShot'],
    shot: shot?.stage === 'shot' ? shot : undefined,
  };
}

export function planById<N extends PlanNode>(nodes: Record<string, N>, ownerId: string, planId: string): ResolvedPlan<N> | undefined {
  const owner = nodes[ownerId];
  const scene = owner?.stage === 'previs' ? nodes[owner.parentId ?? ''] : owner;
  if (scene?.stage !== 'scene') return;
  const plan = scene.shotList?.find(entry => entry.id === planId);
  return plan && linkedPlan(nodes, scene, plan, owner?.stage === 'previs' ? owner : undefined);
}

/**
 * The shot plan a Scene or Shot stands for. A Scene selects its first plan in strip order; use planById for an
 * explicit selection, and for a Previs, which holds every plan of its Scene.
 */
export function resolvePlan<N extends PlanNode>(nodes: Record<string, N>, nodeId: string): ResolvedPlan<N> | undefined {
  const node = nodes[nodeId];
  if (node?.stage === 'scene') {
    const first = node.shotList?.[0];
    return first && linkedPlan(nodes, node, first);
  }
  if (node?.stage !== 'shot') return;
  const parent = nodes[node.parentId ?? ''];
  const previs = parent?.stage === 'previs' ? parent : undefined;
  const scene = previs ? nodes[previs.parentId ?? ''] : parent;
  if (scene?.stage !== 'scene') return;
  const plan = scene.shotList?.find(p => p.linkedShotId === node.id)
    ?? scene.shotList?.find(p => p.id === node.artifacts?.metadata?.planId);
  if (!plan) return;
  return { ...linkedPlan(nodes, scene, plan, previs), shot: node };
}
