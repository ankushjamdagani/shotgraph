import { describe, expect, it } from 'vitest';
import { draggedTo, placeOf, screenShares } from './outlineRuler';

describe('outline ruler', () => {
  it('shares the screen by height, and the pinned stage by how far it has turned', () => {
    expect(screenShares([{ top: -500, bottom: 300 }, { top: 300, bottom: 900 }], 1000)).toEqual([1 / 3, 2 / 3]);
    const stage = [undefined, { top: 0, bottom: 1000 }, undefined];
    expect(screenShares(stage, 1000, { at: 1, turned: 0 })).toEqual([0, 1, 0]);
    expect(screenShares(stage, 1000, { at: 1, turned: 0.25 })).toEqual([0, 0.75, 0.25]);
    expect(screenShares([undefined, undefined], 1000)).toEqual([1, 0]);
  });

  it('knows the place between two steps', () => {
    expect(placeOf([0, 0.5, 0.5])).toBe(1.5);
    expect(placeOf([1, 0, 0])).toBe(0);
  });

  it('drags from where the page is and stops at both ends', () => {
    const stops = [0, 1000, 3000];
    expect(draggedTo(stops, 500, 0)).toBe(500);
    expect(draggedTo(stops, 500, 1)).toBe(2000);
    expect(draggedTo(stops, 500, -4)).toBe(0);
    // Deep in the last step a drag goes on from there.
    expect(draggedTo(stops, 2000, 0.25)).toBe(2500);
    expect(draggedTo(stops, 3000, 2)).toBe(3000);
    expect(draggedTo([0], 0, 1.5)).toBe(0);
  });
});
