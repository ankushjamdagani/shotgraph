import type { FilmProject, VersionNode } from "../../types";
import { graphNodeTypes, resolveNodeKind } from "./graph/GraphNodeCard";

export interface InspectorBreadcrumbItem {
  id: string;
  title: string;
  stage: string;
  /** Node kind label, e.g. "Script". Ancestors show this; the current node shows its title. */
  kindLabel: string;
}

export function inspectorBreadcrumb(
  project: Pick<FilmProject, "nodes">,
  id: string | null | undefined,
): InspectorBreadcrumbItem[] {
  if (!id) return [];
  const items: InspectorBreadcrumbItem[] = [];
  const seen = new Set<string>();
  let currentId: string | null | undefined = id;

  while (currentId && !seen.has(currentId)) {
    const node: VersionNode | undefined = project.nodes[currentId];
    if (!node) break;
    seen.add(currentId);
    items.push({
      id: currentId,
      title: node.title || node.stage || currentId,
      stage: node.stage ?? "",
      kindLabel: graphNodeTypes[resolveNodeKind(node.stage, node.type)].label,
    });
    currentId = node.parentId;
  }

  return items.reverse();
}
