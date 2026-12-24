import { describe, expect, it } from 'vitest';
import { draggedTo, ringLayout, screenShares } from './outlineRing';

const on = (step: number) => Array.from({ length: 8 }, (_, i) => (i === step ? 1 : 0));

describe('outline ring', () => {
  it('gives steps room by their share of the screen, and never squeezes a name', () => {
    const { steps } = ringLayout([0, 0, 0.7, 0.3, 0, 0, 0, 0], 700);
    expect(steps[2].width).toBeGreaterThan(steps[3].width);
    expect(steps[3].width).toBeGreaterThan(steps[4].width);
    expect(steps[7].font).toBeLessThan(steps[2].font);
    expect(steps[7].font).toBeGreaterThanOrEqual(11);
    expect(steps.map((step) => step.line > 0)).toEqual([false, false, true, true, false, false, false, false]);
  });

  it('keeps every name on a desktop screen from the first step to the last', () => {
    for (const half of [512, 720, 960]) for (const step of [0, 3, 7]) {
      const { steps } = ringLayout(on(step), half);
      for (const { x, width } of steps) expect(Math.abs(x + width / 2)).toBeLessThan(half);
    }
  });

  it('runs the scale to both edges at every width, and turns to a step that is out of sight', () => {
    for (const half of [195, 720, 1720]) {
      const xs = [...ringLayout(on(0), half).ticks.matchAll(/M(-?[\d.]+) /g)].map((match) => Number(match[1]));
      expect(Math.min(...xs)).toBeLessThan(-half + 20);
      expect(Math.max(...xs)).toBeGreaterThan(half - 20);
    }
    // On a phone the names beside the current one still show.
    const phone = ringLayout(on(3), 195).steps;
    for (const step of [2, 4]) expect(Math.abs(phone[step].x + phone[step].width / 2)).toBeLessThan(165);
    const { steps } = ringLayout(on(0), 195, 7);
    expect(Math.abs(steps[7].x + steps[7].width / 2)).toBeLessThan(1);
  });

  it('shares the screen by height, and the pinned stage by how far it has turned', () => {
    expect(screenShares([{ top: -500, bottom: 300 }, { top: 300, bottom: 900 }], 1000)).toEqual([1 / 3, 2 / 3]);
    const stage = [undefined, { top: 0, bottom: 1000 }, undefined, undefined];
    expect(screenShares(stage, 1000, { at: 1, turned: [0, 0] })).toEqual([0, 1, 0, 0]);
    expect(screenShares(stage, 1000, { at: 1, turned: [1, 0.25] })).toEqual([0, 0, 0.75, 0.25]);
    expect(screenShares([undefined, undefined], 1000)).toEqual([1, 0]);
  });

  it('drags from where the page is, stops at both ends and says how far past the last it went', () => {
    const stops = [0, 1000, 3000];
    expect(draggedTo(stops, 500, 0)).toEqual({ top: 500, past: 0 });
    expect(draggedTo(stops, 500, 1)).toEqual({ top: 2000, past: 0 });
    expect(draggedTo(stops, 500, -4)).toEqual({ top: 0, past: 0 });
    // Deep in the last step a drag goes on from there.
    expect(draggedTo(stops, 2000, 0.25)).toEqual({ top: 2500, past: 0 });
    expect(draggedTo(stops, 3000, 2)).toEqual({ top: 3000, past: 2 });
    expect(draggedTo([0], 0, 1.5)).toEqual({ top: 0, past: 1.5 });
  });
});
