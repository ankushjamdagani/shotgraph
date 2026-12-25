import { describe, expect, it } from 'vitest';
import type { AssemblyItem, AssemblyShot } from '../assemblyModel';
import { dropSlot, frameClock, nameRoom, rulerStep, stackItems } from './cutGeometry';

const shots = [['a', 2], ['b', 4], ['c', 2]].map(([id, duration]) => ({ id, duration, scene: 's', name: id, take: '' })) as AssemblyShot[];
const item = (id: string, start: number, duration: number) => ({ id, start, duration, lane: 'l' }) as AssemblyItem;

describe('cut geometry', () => {
  it('keeps ruler marks apart at any zoom', () => {
    for (const px of [0.5, 3, 20, 47, 90, 400]) expect(rulerStep(px) * px).toBeGreaterThanOrEqual(80);
    expect(rulerStep(90)).toBe(1);
  });

  it('counts frames and carries them into the next second', () => {
    expect(frameClock(4.5, 24)).toBe('0:04:12');
    expect(frameClock(59.999, 24)).toBe('1:00:00');
  });

  it('drops a shot before the one whose middle is still ahead', () => {
    expect([0.5, 1.5, 3.9, 4.1, 7.5].map((time) => dropSlot(shots, time))).toEqual([0, 1, 1, 2, 3]);
  });

  it('gives sounds that overlap a row each, and reuses a row that is free again', () => {
    const { rows, count } = stackItems(shots, [item('late', 3, 1), item('long', 0, 3), item('over', 1, 1)]);
    expect(Object.fromEntries(rows)).toEqual({ long: 0, over: 1, late: 0 });
    expect(count).toBe(2);
    expect(stackItems(shots, []).count).toBe(1);
  });

  it('lets a name run up to the next sound in its row, and no further', () => {
    const items = [item('next', 3, 1), item('first', 0, 1), item('over', 0.5, 1)];
    const room = nameRoom(shots, items, stackItems(shots, items).rows);
    expect(Object.fromEntries(room)).toEqual({ first: 3 });
  });
});
