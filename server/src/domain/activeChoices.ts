import type { PlanNode } from './shotPlan.js';

/** The parts of a project that decide which variant is active. */
export interface ChoiceProject<N extends PlanNode = PlanNode> {
  nodes: Record<string, N>;
  variantChoices?: Record<string, Record<string, string>>;
  activeWorkingCutId?: string;
  activeScriptId?: string;
  timelines?: Record<string, { takes?: Record<string, string> }>;
}

/** Variant choices belong to the open cut version; before there is a cut, to the active Script. */
export const choiceScope = (project: Omit<ChoiceProject, 'nodes'>) =>
  project.activeWorkingCutId ?? project.activeScriptId ?? 'project';

/** Choices are kept under the family's identity, which outlives its original. */
const familyKey = (node: PlanNode) => node.variantFamilyId ?? node.id;

/** The version of each of a Script's Scenes that the open cut plays, in no particular order. */
export function activeScenes<N extends PlanNode>(project: ChoiceProject<N>, scriptId: string): N[] {
  const choices = project.variantChoices ?? {};
  return Object.values(project.nodes).filter(node => {
    if (node.stage !== 'scene' || node.parentId !== scriptId) return false;
    const key = familyKey(node);
    const chosen = choices[project.activeWorkingCutId ?? scriptId]?.[key] ?? choices[scriptId]?.[key];
    return project.nodes[chosen ?? ''] ? chosen === node.id : !node.versionOfId;
  });
}

function previsFamily<N extends PlanNode>(project: ChoiceProject<N>, sceneId: string) {
  const family = Object.values(project.nodes).filter(node => node.stage === 'previs' && node.parentId === sceneId);
  const root = family.find(node => !node.versionOfId || !family.some(other => other.id === node.versionOfId)) ?? family[0];
  return { family, root };
}

/**
 * The Previs that stands for a Scene in the open cut: the chosen variant, else the original (the one no other
 * Previs was branched from). Code that works on a given Previs or Shot must use that one, never this.
 */
export function activePrevis<N extends PlanNode>(project: ChoiceProject<N>, sceneId: string): N | undefined {
  const { family, root } = previsFamily(project, sceneId);
  if (!root) return undefined;
  const chosen = project.variantChoices?.[choiceScope(project)]?.[familyKey(root)];
  return family.find(node => node.id === chosen) ?? root;
}

/** The project as it looks with this Previs chosen, for work on a Shot whose Previs may not be the active one. */
export function withPrevis<P extends ChoiceProject>(project: P, previs: PlanNode | undefined): P {
  const root = previs?.stage === 'previs' && previsFamily(project, previs.parentId ?? '').root;
  if (!previs || !root) return project;
  const scope = choiceScope(project);
  return { ...project, variantChoices: { ...project.variantChoices, [scope]: { ...project.variantChoices?.[scope], [familyKey(root)]: previs.id } } };
}

const plansShot = (node: PlanNode, planId: string) => node.stage === 'shot' && node.artifacts?.metadata?.planId === planId;

/** The Shot a Previs has for a shot plan. Each Previs has its own, with its own camera, frames and takes. */
export function shotInPrevis<N extends PlanNode>(project: Pick<ChoiceProject<N>, 'nodes'>, previsId: string | undefined, planId: string): N | undefined {
  if (!previsId) return undefined;
  return Object.values(project.nodes).find(node => node.parentId === previsId && plansShot(node, planId));
}

/** The Shot that stands for a shot plan in the open cut: the one in the Scene's active Previs. */
export function activeShot<N extends PlanNode>(project: ChoiceProject<N>, sceneId: string, planId: string): N | undefined {
  return shotInPrevis(project, activePrevis(project, sceneId)?.id, planId);
}

/** The take the open cut plays for a Shot (its ★). Each cut version has its own pick. */
export function activeTake<N extends PlanNode>(project: ChoiceProject<N>, shotId: string | undefined): N | undefined {
  return project.nodes[project.timelines?.[project.activeWorkingCutId ?? '']?.takes?.[shotId ?? ''] ?? ''];
}

/** Every Shot of a shot plan, one per Previs that has it. */
export function planShots<N extends PlanNode>(project: Pick<ChoiceProject<N>, 'nodes'>, sceneId: string, planId: string): N[] {
  return Object.values(project.nodes).filter(node => plansShot(node, planId) && project.nodes[node.parentId ?? '']?.parentId === sceneId);
}

/** The shot plans of a Scene that have a Shot in any Previs, and so cannot be deleted. */
export function plansWithShots(project: Pick<ChoiceProject, 'nodes'>, sceneId: string): Set<string> {
  return new Set(Object.values(project.nodes).flatMap(node => {
    const planId = node.stage === 'shot' && project.nodes[node.parentId ?? '']?.parentId === sceneId ? node.artifacts?.metadata?.planId : undefined;
    return planId ? [planId] : [];
  }));
}
