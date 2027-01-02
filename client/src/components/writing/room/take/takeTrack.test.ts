import { describe, expect, it } from 'vitest';
import { axisTicks, clientXToSec, layoutFlags, percentToSec, secToPercent, stepFrameSec } from './takeTrack';

describe('takeTrack', () => {
  it('converts seconds to percent and back with clamping', () => {
    expect(secToPercent(1.5, 3)).toBe(50);
    expect(secToPercent(-1, 3)).toBe(0);
    expect(secToPercent(5, 3)).toBe(100);
    expect(secToPercent(1, 0)).toBe(0);

    expect(percentToSec(50, 4)).toBe(2);
    expect(percentToSec(-10, 4)).toBe(0);
    expect(percentToSec(150, 4)).toBe(4);
    expect(clientXToSec(150, 100, 200, 4)).toBe(1);
  });

  it('steps by frames within bounds', () => {
    expect(stepFrameSec(1, 1, 24, 3)).toBeCloseTo(25 / 24, 5);
    expect(stepFrameSec(0, -1, 24, 3)).toBe(0);
    expect(stepFrameSec(2.99, 5, 24, 3)).toBe(3);
  });

  it('builds axis ticks with halves when <= 6s and only full seconds above 6s', () => {
    const short = axisTicks(3);
    expect(short.map((t) => t.sec)).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3]);
    expect(short[0]?.label).toBe('0 s');
    expect(short[1]?.label).toBe('0.5');
    expect(short.at(-1)?.label).toBe('');

    const long = axisTicks(8);
    expect(long.every((t) => !t.half)).toBe(true);
    expect(long.map((t) => t.sec)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(long.at(-1)?.label).toBe('');
  });

  it('flips flags past 60% and stacks colliding flag labels onto separate rows', () => {
    const placed = layoutFlags([
      { id: 'a', label: 'Door opens', sec: 1.0 },
      { id: 'b', label: 'She turns', sec: 1.2 },
      { id: 'c', label: 'Glass falls', sec: 3.5 },
    ], 4, 18);

    expect(placed.find((f) => f.id === 'a')).toMatchObject({ flip: false, row: 0 });
    expect(placed.find((f) => f.id === 'b')).toMatchObject({ flip: false, row: 1 });
    expect(placed.find((f) => f.id === 'c')).toMatchObject({ flip: true, row: 0 });
  });

  it('puts moments on two rows where the track is too narrow for their words', () => {
    const moments = [{ id: 'a', label: 'Lifts the handset', sec: 0.9 }, { id: 'b', label: 'Sees the cut cord', sec: 1.9 }];
    expect(layoutFlags(moments, 3.2, 18, 960).map((f) => f.row)).toEqual([0, 0]);
    expect(layoutFlags(moments, 3.2, 18, 358).map((f) => f.row)).toEqual([0, 1]);
  });
});
