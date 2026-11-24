interface PlanningNode { id: string; stage: string; parentId?: string | null; prompt?: string; artifacts: { textContent?: string } }
interface PlanningProject { nodes: Record<string, PlanningNode> }

/** Resolve visual intent without treating spoken dialogue as a shot description. */
export function planningSubject(project: PlanningProject, node: PlanningNode): string {
  const seen = new Set<string>();
  let current: PlanningNode | undefined = node;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    const text = current.stage === 'script' ? current.artifacts.textContent : current.prompt || current.artifacts.textContent;
    if (typeof text === 'string' && text.trim()) return text.trim();
    current = project.nodes[current.parentId ?? ''];
  }
  return '';
}
