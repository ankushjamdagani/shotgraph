import { describe, expect, it } from 'vitest';
import { trimPlacement, trimShortcut, assemblyDuration, itemStart, overruns, sampleItems, sampleShots } from './assemblyModel';
describe('assembly timing', () => {
  it('moves attached content with reordered shots and keeps cut items fixed', () => {
    const reordered = [sampleShots[1], sampleShots[0], sampleShots[2]];
    expect(itemStart(sampleShots, sampleItems[2])).toBe(6);
    expect(itemStart(reordered, sampleItems[2])).toBe(0);
    expect(itemStart(reordered, sampleItems[1])).toBe(0);
  });
  it('flags overruns after shortening without silently trimming content', () => {
    const shortened = sampleShots.map((s) =>
      s.id === 'arrival' ? { ...s, duration: 3 } : s,
    );
    expect(overruns(shortened, sampleItems[0])).toBe(true);
    expect(overruns(sampleShots, sampleItems[0])).toBe(false);
    expect(overruns(shortened, sampleItems[1])).toBe(false);
    expect(assemblyDuration(shortened, sampleItems)).toBe(20);
  });
});

it('nudges either edge by one frame and holds stills and placeholders beyond 120s', () => {
  const shot = { ...sampleShots[0], duration: 120, sourceDuration: undefined, trimStart: 0 };
  const apply = (key: string, shiftKey: boolean, placeholder = false) => {
    const { edge, delta } = trimShortcut({ key, shiftKey }, 24)!;
    return trimPlacement({ ...shot, placeholder }, edge, delta, 1 / 24);
  };
  expect(apply('.', false).duration).toBeCloseTo(120 + 1 / 24);
  expect(apply('.', false, true).duration).toBeCloseTo(120 + 1 / 24);
  expect(apply(',', false).duration).toBeCloseTo(120 - 1 / 24);
  const trimmed = apply('>', true);
  expect(trimmed.trimStart).toBeCloseTo(1 / 24);
  expect(trimmed.duration).toBeCloseTo(120 - 1 / 24);
  expect(trimPlacement(trimmed, 'start', trimShortcut({ key: '<', shiftKey: true }, 24)!.delta, 1 / 24).trimStart).toBe(0);
  expect(trimPlacement({ ...shot, sourceDuration: 120 }, 'end', 1, 1 / 24).duration).toBe(120);
});
