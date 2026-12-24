import type { ShotPlan } from './storyboard.js';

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
  shotList?: ShotPlan[];
  artifacts?: { metadata?: { planId?: string; [key: string]: unknown }; [key: string]: unknown };
}
export type PanelLinkNode = Pick<VariantNode, 'id' | 'stage' | 'parentId' | 'shotList' | 'artifacts'>;
export function variantRoot(
  nodes: Record<string, VariantNode>,
  id: string,
): string {
  let node = nodes[id];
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
  return Object.values(nodes).filter((other) => {
    if (other.stage !== node.stage) return false;
    // A project has one Idea: its Stories are all versions of each other, and so are its Looks.
    if (['story', 'treatment'].includes(node.stage)) return true;
    if (node.stage === 'script') return other.parentId === node.parentId;
    return other.type === node.type && (variantRoot(nodes, other.id) === root ||
      (node.stage === 'footage' && !!node.shotId && other.shotId === node.shotId && other.sceneId === node.sceneId));
  });
}
/** What takes over from a variant that is deleted: the next one that stays, else the one before it. */
export function replacementVariant<T extends VariantNode>(nodes: Record<string, T>, id: string, removed: ReadonlySet<string> = new Set([id])): T | undefined {
  const family = variantFamily(nodes, id);
  const at = family.findIndex((node) => node.id === id);
  return [...family.slice(at + 1), ...family.slice(0, at).reverse()].find((node) => !removed.has(node.id));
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
  node.variantFamilyId = original.variantFamilyId ?? original.id;
  node.variantLabel = variantLabel(family.indexOf(node));
  if (original.id !== id) node.versionOfId = original.id;
}
