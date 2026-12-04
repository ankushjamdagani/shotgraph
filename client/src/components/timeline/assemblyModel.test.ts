import { describe, expect, it } from 'vitest';
import { assemblyDuration, itemStart, overruns, sampleItems, sampleShots } from './assemblyModel';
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
