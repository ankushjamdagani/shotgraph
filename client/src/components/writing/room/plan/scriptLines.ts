import type { ScriptBeat } from '../../../../../../server/src/domain/screenplay';

export interface ScriptShotRange {
  id: string;
  number: number;
  label: string;
  beatIds?: string[];
}

export interface ScriptLaneItem {
  id: string;
  number: number;
  label: string;
  startIdx: number;
  endIdx: number;
  startId: string;
  endId: string;
  lane: number;
}

/**
 * Resolves `beatIds` to only IDs that still exist in `elements`, ordered by `elements`.
 */
export function resolveCoveredIds(
  elements: readonly Pick<ScriptBeat, 'id'>[],
  beatIds: readonly string[] | undefined,
): string[] {
  if (!beatIds?.length) return [];
  const set = new Set(beatIds);
  return elements.filter((b) => set.has(b.id)).map((b) => b.id);
}

/**
 * The beatIds covered after dragging or stepping `end` ('start' or 'end') to `targetBeatId`.
 * Keeps beatIds in script order and contiguous, and always keeps at least one line.
 */
export function coverRange(
  elements: readonly Pick<ScriptBeat, 'id'>[],
  currentBeatIds: readonly string[] | undefined,
  end: 'start' | 'end',
  targetBeatId: string,
): string[] {
  const targetIdx = elements.findIndex((b) => b.id === targetBeatId);
  if (targetIdx < 0) return resolveCoveredIds(elements, currentBeatIds);
  const resolved = resolveCoveredIds(elements, currentBeatIds);
  if (!resolved.length) return [targetBeatId];

  const first = elements.findIndex((b) => b.id === resolved[0]);
  const last = elements.findIndex((b) => b.id === resolved[resolved.length - 1]);
  const nextFirst = end === 'start' ? Math.min(targetIdx, last) : first;
  const nextLast = end === 'end' ? Math.max(targetIdx, first) : last;
  return elements.slice(nextFirst, nextLast + 1).map((b) => b.id);
}

/**
 * Steps the 'start' or 'end' handle by `delta` (-1 = up, 1 = down) in the script.
 */
export function stepCover(
  elements: readonly Pick<ScriptBeat, 'id'>[],
  currentBeatIds: readonly string[] | undefined,
  end: 'start' | 'end',
  delta: -1 | 1,
): string[] {
  const resolved = resolveCoveredIds(elements, currentBeatIds);
  if (!resolved.length) return [];
  const first = elements.findIndex((b) => b.id === resolved[0]);
  const last = elements.findIndex((b) => b.id === resolved[resolved.length - 1]);
  const targetIdx = (end === 'start' ? first : last) + delta;
  if (targetIdx < 0 || targetIdx >= elements.length) {
    return elements.slice(first, last + 1).map((b) => b.id);
  }
  return coverRange(elements, resolved, end, elements[targetIdx]!.id);
}

/**
 * Computes the next beatIds when a user taps a line (`targetBeatId`).
 * If `selectedEnd` is chosen, moves that end there. Otherwise:
 * - tapping outside the range extends it,
 * - tapping inside the range moves the nearer end ('end' when equidistant).
 */
export function tapBeat(
  elements: readonly Pick<ScriptBeat, 'id'>[],
  currentBeatIds: readonly string[] | undefined,
  targetBeatId: string,
  selectedEnd?: 'start' | 'end',
): string[] {
  const targetIdx = elements.findIndex((b) => b.id === targetBeatId);
  if (targetIdx < 0) return resolveCoveredIds(elements, currentBeatIds);
  const resolved = resolveCoveredIds(elements, currentBeatIds);
  if (!resolved.length) return [targetBeatId];
  if (selectedEnd) return coverRange(elements, resolved, selectedEnd, targetBeatId);

  const first = elements.findIndex((b) => b.id === resolved[0]);
  const last = elements.findIndex((b) => b.id === resolved[resolved.length - 1]);
  if (targetIdx < first) return coverRange(elements, resolved, 'start', targetBeatId);
  if (targetIdx > last) return coverRange(elements, resolved, 'end', targetBeatId);
  const distStart = targetIdx - first;
  const distEnd = last - targetIdx;
  const end = distStart < distEnd ? 'start' : 'end';
  return coverRange(elements, resolved, end, targetBeatId);
}

/**
 * Assigns vertical margin lanes to shots so shots whose covered lines overlap stand side by side.
 */
export function scriptLanes(
  elements: readonly Pick<ScriptBeat, 'id'>[],
  shots: readonly ScriptShotRange[],
): { items: ScriptLaneItem[]; laneCount: number } {
  const occupiedRanges: Array<Array<[number, number]>> = [];
  const items: ScriptLaneItem[] = [];

  for (const shot of shots) {
    const resolved = resolveCoveredIds(elements, shot.beatIds);
    if (!resolved.length) continue;

    const startIdx = elements.findIndex((b) => b.id === resolved[0]);
    const endIdx = elements.findIndex((b) => b.id === resolved[resolved.length - 1]);
    const startId = resolved[0]!;
    const endId = resolved[resolved.length - 1]!;

    let lane = 0;
    while (lane < occupiedRanges.length) {
      const overlaps = occupiedRanges[lane]!.some(
        ([a, b]) => a <= endIdx && startIdx <= b,
      );
      if (!overlaps) break;
      lane += 1;
    }
    if (!occupiedRanges[lane]) occupiedRanges[lane] = [];
    occupiedRanges[lane]!.push([startIdx, endIdx]);
    items.push({ id: shot.id, number: shot.number, label: shot.label, startIdx, endIdx, startId, endId, lane });
  }

  return { items, laneCount: occupiedRanges.length };
}
