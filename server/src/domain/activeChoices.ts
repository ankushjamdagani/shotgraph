import type { PlanNode } from './shotPlan.js';

/** The parts of a project that decide which variant is active. */
export interface ChoiceProject<N extends PlanNode = PlanNode> {
  nodes: Record<string, N>;
  variantChoices?: Record<string, Record<string, string>>;
  activeWorkingCutId?: string;
  activeScriptId?: string;
}

/** Variant choices belong to the open cut version; before there is a cut, to the active Script. */
export const choiceScope = (project: Omit<ChoiceProject, 'nodes'>) =>
  project.activeWorkingCutId ?? project.activeScriptId ?? 'project';

/**
 * The Previs that stands for a Scene in the open cut: the chosen variant, else the original (the one no other
 * Previs was branched from). Code that works on a given Previs or Shot must use that one, never this.
 */
export function activePrevis<N extends PlanNode>(project: ChoiceProject<N>, sceneId: string): N | undefined {
  const family = Object.values(project.nodes).filter(node => node.stage === 'previs' && node.parentId === sceneId);
  const root = family.find(node => !node.versionOfId || !family.some(other => other.id === node.versionOfId)) ?? family[0];
  if (!root) return undefined;
  const chosen = project.variantChoices?.[choiceScope(project)]?.[root.id];
  return family.find(node => node.id === chosen) ?? root;
}
