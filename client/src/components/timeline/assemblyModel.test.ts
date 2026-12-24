import { describe, expect, it } from 'vitest';
import { dragItem, insideShot, joinShots, placeShot, shotAt, trimShots, type AssemblyItem, type AssemblyShot, trimPlacement, trimShortcut, assemblyDuration, itemStart, overruns, sampleItems, sampleShots } from './assemblyModel';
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

describe('editing the cut', () => {
  const cut = ([['a', 2], ['b', 4], ['c', 2]] as const).map(([id, duration]) => ({ id, duration, scene: 's', name: id, take: '', trimStart: 1, sourceDuration: 6 })) as AssemblyShot[];
  const ids = (shots: AssemblyShot[]) => shots.map((shot) => shot.id).join('');

  it('finds the shot on screen, and the time nearest to a shot', () => {
    expect([0, 1.9, 2, 6, 99].map((time) => shotAt(cut, time)?.id)).toEqual(['a', 'a', 'b', 'c', 'c']);
    expect(insideShot(cut, 'b', 9, 10)).toBeCloseTo(5.9);
    expect(insideShot(cut, 'b', 0, 10)).toBe(2);
    expect(insideShot(joinShots(cut, 'b', 'dissolve', 10), 'b', 9, 10)).toBeCloseTo(5.4);
  });

  it('trims from where a drag began, inside what the take holds', () => {
    const from = { duration: 4, trim: 1 };
    expect(trimShots(cut, 'b', 'end', 9, { fps: 10, from })[1]).toMatchObject({ duration: 5, trimStart: 1 });
    expect(trimShots(cut, 'b', 'start', -9, { fps: 10, from })[1]).toMatchObject({ duration: 5, trimStart: 0 });
    // The end sticks to the playhead when it comes close.
    expect(trimShots(cut, 'b', 'end', -1.05, { fps: 10, from, snapTo: 5 })[1].duration).toBeCloseTo(3);
  });

  it('moves a shot to a slot and drops a dissolve that no longer fits', () => {
    expect(ids(placeShot(cut, 'a', 3, 10))).toBe('bca');
    expect(ids(placeShot(cut, 'c', 0, 10))).toBe('cab');
    expect(placeShot(cut, 'b', 2, 10)).toBe(cut);
    expect(joinShots(cut, 'c', 'dissolve', 10)[2].transition).toBeUndefined();
    const joined = joinShots(cut, 'b', 'dissolve', 10);
    expect(joined[1].transition).toEqual({ kind: 'dissolve', duration: 0.5 });
    expect(placeShot(joined, 'b', 3, 10).at(-1)?.transition).toBeUndefined();
  });

  it('trims a sound from its start without moving what is heard', () => {
    const sound = { id: 's', start: 1, duration: 3, sourceStart: 0.5, sourceDuration: 5 } as AssemblyItem;
    expect(dragItem(sound, 'start', 1, 10)).toMatchObject({ start: 2, duration: 2, sourceStart: 1.5 });
    expect(dragItem(sound, 'start', -9, 10)).toMatchObject({ start: 0.5, duration: 3.5, sourceStart: 0 });
    expect(dragItem(sound, 'end', 9, 10).duration).toBe(4.5);
  });
});
