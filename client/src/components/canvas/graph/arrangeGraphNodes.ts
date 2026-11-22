export interface GraphLayoutNode {
  id: string;
  column: number;
  parentId?: string | null;
  order?: number;
  width: number;
  height: number;
}

export interface GraphPosition {
  x: number;
  y: number;
}

type Rect = GraphPosition & { width: number; height: number };
const horizontalGap = 64;
const siblingGap = 30;
const rootGap = 48;

/**
 * Use one horizontal column per processing stage. Pack ownership subtrees
 * vertically so sibling scenes and their shots occupy distinct bands.
 * Input order is the editorial order for siblings.
 */
export function arrangeGraphNodes(
  nodes: readonly GraphLayoutNode[],
  fixed: readonly Rect[] = [],
  origin: GraphPosition = { x: 0, y: 0 },
): Record<string, GraphPosition> {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const children = new Map<string, GraphLayoutNode[]>();
  const roots: GraphLayoutNode[] = [];
  const widths = new Map<number, number>();
  for (const node of nodes) {
    widths.set(node.column, Math.max(widths.get(node.column) ?? 0, node.width));
    let parent = node.parentId ? byId.get(node.parentId) : undefined;
    const visited = new Set([node.id]);
    while (parent?.column === node.column && !visited.has(parent.id)) {
      visited.add(parent.id);
      parent = parent.parentId ? byId.get(parent.parentId) : undefined;
    }
    // Same-stage variants are siblings. Restricting depth to forward edges prevents cycles.
    if (parent && parent.column < node.column) {
      const siblings = children.get(parent.id) ?? [];
      siblings.push(node);
      children.set(parent.id, siblings);
    } else {
      roots.push(node);
    }
  }

  const starts = new Map<number, number>();
  let x = origin.x;
  for (const [column, width] of [...widths].sort(([a], [b]) => a - b)) {
    starts.set(column, x);
    x += width + horizontalGap;
  }

  const positions: Record<string, GraphPosition> = {};
  function pack(node: GraphLayoutNode, top: number, block: { id: string; rect: Rect }[]): number {
    const descendants = children.get(node.id) ?? [];
    const startIndex = block.length;
    let cursor = top;
    for (const child of descendants) cursor += pack(child, cursor, block) + siblingGap;
    const childrenHeight = descendants.length ? cursor - top - siblingGap : 0;
    const height = Math.max(node.height, childrenHeight);
    if (childrenHeight && childrenHeight < height) {
      const offset = (height - childrenHeight) / 2;
      for (let index = startIndex; index < block.length; index++) {
        block[index].rect.y += offset;
      }
    }
    block.push({ id: node.id, rect: {
      x: starts.get(node.column)!, y: top + (height - node.height) / 2,
      width: node.width, height: node.height,
    } });
    return height;
  }

  let top = origin.y;
  const obstacles = [...fixed].sort((a, b) => a.y - b.y);
  roots.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.column - b.column);
  for (const root of roots) {
    const block: { id: string; rect: Rect }[] = [];
    const height = pack(root, top, block);
    const blockedShifts = obstacles.flatMap(obstacle => block.flatMap(({ rect }) =>
      rect.x >= obstacle.x + obstacle.width + 20 || rect.x + rect.width + 20 <= obstacle.x ? [] : [{
        start: obstacle.y - rect.y - rect.height - 20,
        end: obstacle.y + obstacle.height + 20 - rect.y,
      }])).sort((a, b) => a.start - b.start);
    let shift = 0;
    for (const interval of blockedShifts) {
      if (interval.start >= shift) break;
      if (interval.end > shift) shift = interval.end;
    }
    for (const { id, rect } of block) positions[id] = { x: rect.x, y: rect.y + shift };
    top += height + shift + rootGap;
  }
  return positions;
}
