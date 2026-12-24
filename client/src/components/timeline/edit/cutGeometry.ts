import { itemStart, shotStart, type AssemblyItem, type AssemblyShot } from '../assemblyModel';

/** Seconds between two marks on the ruler, so that they never crowd. */
export function rulerStep(pxPerSec: number): number {
  return [1, 2, 5, 10, 15, 30, 60, 120, 300].find((step) => step * pxPerSec >= 80) ?? 600;
}

/** Minutes and seconds, `0:04`. */
export const shortClock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** Minutes, seconds and frames, `0:04:12`. */
export function frameClock(seconds: number, fps: number): string {
  const frames = Math.round(seconds * fps);
  const base = Math.round(fps);
  return `${shortClock(Math.floor(frames / base))}:${String(frames % base).padStart(2, '0')}`;
}

/** Where a shot dropped at `time` lands: before the first shot whose middle is later. */
export function dropSlot(shots: AssemblyShot[], time: number): number {
  const at = shots.findIndex((shot) => time < shotStart(shots, shot.id) + shot.duration / 2);
  return at < 0 ? shots.length : at;
}

/** Items that play at the same time get a row each. */
export function stackItems(shots: AssemblyShot[], items: AssemblyItem[]): { rows: Map<string, number>; count: number } {
  const ends: number[] = [];
  const rows = new Map([...items].sort((a, b) => itemStart(shots, a) - itemStart(shots, b)).map((item) => {
    const start = itemStart(shots, item);
    const free = ends.findIndex((end) => end <= start + 0.00001);
    const row = free < 0 ? ends.length : free;
    ends[row] = start + item.duration;
    return [item.id, row] as const;
  }));
  return { rows, count: Math.max(1, ends.length) };
}
