import type { TimelineDocument } from '../domain/timeline.js';

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function equal(before: unknown, after: unknown): boolean {
  if (before === after) return true;
  if (!record(before) || !record(after)) return false;
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].every(key => equal(before[key], after[key]));
}

export function editedPlacementIds(previous: TimelineDocument, next: TimelineDocument): Set<string> {
  const edited = new Set<string>();
  const previousItems = new Map([...previous.sequence, ...previous.layers].map(item => [item.id, item]));
  const nextItems = new Map([...next.sequence, ...next.layers].map(item => [item.id, item]));
  for (const [id, before] of previousItems) {
    if (!equal(before, nextItems.get(id))) edited.add(id);
  }

  // A reorder protects every clip whose relationship to another survivor changed.
  // Ignore inserts and removals so unrelated clips can still follow the screenplay.
  const previousIndex = new Map(previous.sequence.map((item, index) => [item.id, index]));
  const survivors = next.sequence.filter(item => previousIndex.has(item.id));
  let highest = -1;
  for (const item of survivors) {
    const index = previousIndex.get(item.id)!;
    if (index < highest) edited.add(item.id);
    highest = Math.max(highest, index);
  }
  let lowest = Infinity;
  for (const item of survivors.reverse()) {
    const index = previousIndex.get(item.id)!;
    if (index > lowest) edited.add(item.id);
    lowest = Math.min(lowest, index);
  }
  return edited;
}
