import type { StoryboardPanel } from './storyboard.js';

/** Variant links are identity metadata, never production dependencies. */
export interface VariantNode {
  id: string;
  stage: string;
  type?: string;
  shotId?: string;
  parentId?: string | null;
  variantLabel?: string;
  variantFamilyId?: string;
  versionOfId?: string;
  title: string;
  sceneId?: string;
  storyboardPanels?: StoryboardPanel[];
  artifacts?: { metadata?: { storyboardPanelId?: string; [key: string]: unknown }; [key: string]: unknown };
}
export type PanelLinkNode = Pick<VariantNode, 'id' | 'stage' | 'parentId' | 'storyboardPanels' | 'artifacts'>;
export function storyboardPanelForPrevis(nodes: Record<string, PanelLinkNode>, previs: PanelLinkNode | undefined) {
  if (previs?.stage !== 'previs' || !previs.parentId) return undefined;
  const panels = nodes[previs.parentId]?.storyboardPanels;
  return panels?.find(panel => panel.linkedPrevisId === previs.id) ??
    panels?.find(panel => panel.id === previs.artifacts?.metadata?.storyboardPanelId);
}

export function variantRoot(
  nodes: Record<string, VariantNode>,
  id: string,
): string {
  let node = nodes[id];
  if (node?.stage === 'previs') return storyboardPanelForPrevis(nodes, node)?.linkedPrevisId ?? id;
  if (node?.variantFamilyId) return node.variantFamilyId;
  const seen = new Set<string>();
  while (node?.versionOfId && nodes[node.versionOfId] && !seen.has(node.id)) {
    const parent = nodes[node.versionOfId];
    if (parent.stage !== node.stage || parent.type !== node.type) break;
    seen.add(node.id);
    node = parent;
  }
  return node?.id ?? id;
}
export function variantFamily<T extends VariantNode>(
  nodes: Record<string, T>,
  id: string,
): T[] {
  const node = nodes[id];
  if (!node || node.stage === 'ideation') return node ? [node] : [];
  const root = variantRoot(nodes, id);
  return Object.values(nodes).filter(
    (other) =>
      other.stage === node.stage &&
      other.type === node.type &&
      (variantRoot(nodes, other.id) === root ||
        (['story', 'script'].includes(node.stage) &&
          other.parentId === node.parentId &&
          other.sceneId === node.sceneId) ||
        (node.stage === 'storyboard' &&
          !!node.parentId &&
          other.parentId === node.parentId) ||
        (['footage'].includes(node.stage) &&
          !!node.shotId &&
          other.shotId === node.shotId &&
          other.sceneId === node.sceneId)),
  );
}
export function variantLabel(index: number): string {
  let value = index + 1,
    label = '';
  while (value > 0) {
    value--;
    label = String.fromCharCode(65 + (value % 26)) + label;
    value = Math.floor(value / 26);
  }
  return 'Variant ' + label;
}

/** Assign identity when a node is created; loading never rewrites families. */
export function initializeVariantIdentity<T extends VariantNode>(nodes: Record<string, T>, id: string) {
  const node = nodes[id];
  const family = variantFamily(nodes, id);
  const original = family[0] ?? node;
  node.variantFamilyId = node.stage === 'previs' ? variantRoot(nodes, id) : original.variantFamilyId ?? original.id;
  node.variantLabel = variantLabel(family.indexOf(node));
  if (original.id !== id) node.versionOfId = original.id;
}

export function selectedPanelPrevis<T extends VariantNode>(
  nodes: Record<string, T>, panel: StoryboardPanel, choices?: Record<string, string>,
) {
  const root = panel.linkedPrevisId && nodes[panel.linkedPrevisId];
  if (!root) return undefined;
  const selected = choices?.[root.id];
  return variantFamily(nodes, root.id).find(node => node.id === selected) ?? root;
}
