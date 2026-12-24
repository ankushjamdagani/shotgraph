import type { ShotPlan } from './storyboard.js';
import type { PanelLinkNode } from './variantFamilies.js';
import { activePrevis, shotInPrevis, type ChoiceProject } from './activeChoices.js';

export type PlanNode = PanelLinkNode & { versionOfId?: string; variantFamilyId?: string; previsShots?: Record<string, unknown> };

export interface ResolvedPlan<N extends PlanNode> {
  scene: N;
  planOwner: N;
  plan: ShotPlan;
  /** The Shot's own Previs for a Shot, else the one asked for or the Scene's active one. */
  previs?: N;
  /** This plan's camera and rehearsal inside that Previs. */
  previsShot?: NonNullable<N['previsShots']>[string];
  /** This plan's Shot in that Previs. */
  shot?: N;
}

function linkedPlan<N extends PlanNode>(project: ChoiceProject<N>, scene: N, plan: ShotPlan, previs?: N): ResolvedPlan<N> {
  const owner = previs ?? activePrevis(project, scene.id);
  return {
    planOwner: scene, plan, scene,
    previs: owner,
    previsShot: owner?.previsShots?.[plan.id] as ResolvedPlan<N>['previsShot'],
    shot: shotInPrevis(project, owner?.id, plan.id),
  };
}

export function planById<N extends PlanNode>(project: ChoiceProject<N>, ownerId: string, planId: string): ResolvedPlan<N> | undefined {
  const owner = project.nodes[ownerId];
  const scene = owner?.stage === 'previs' ? project.nodes[owner.parentId ?? ''] : owner;
  if (scene?.stage !== 'scene') return;
  const plan = scene.shotList?.find(entry => entry.id === planId);
  return plan && linkedPlan(project, scene, plan, owner?.stage === 'previs' ? owner : undefined);
}

/**
 * The shot plan a Scene or Shot stands for. A Scene selects its first plan in strip order; use planById for an
 * explicit selection, and for a Previs, which holds every plan of its Scene.
 */
export function resolvePlan<N extends PlanNode>(project: ChoiceProject<N>, nodeId: string): ResolvedPlan<N> | undefined {
  const node = project.nodes[nodeId];
  if (node?.stage === 'scene') {
    const first = node.shotList?.[0];
    return first && linkedPlan(project, node, first);
  }
  if (node?.stage !== 'shot') return;
  const previs = project.nodes[node.parentId ?? ''];
  const scene = previs?.stage === 'previs' ? project.nodes[previs.parentId ?? ''] : undefined;
  if (scene?.stage !== 'scene') return;
  const plan = scene.shotList?.find(p => p.id === node.artifacts?.metadata?.planId);
  if (!plan) return;
  return { ...linkedPlan(project, scene, plan, previs), shot: node };
}
