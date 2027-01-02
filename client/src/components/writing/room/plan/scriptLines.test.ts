import { expect, it } from 'vitest';
import { coverRange, resolveCoveredIds, scriptLanes, stepCover, tapBeat } from './scriptLines';

const beats = [{ id: 'b1' }, { id: 'b2' }, { id: 'b3' }, { id: 'b4' }, { id: 'b5' }];

it('covers a contiguous range and keeps at least one line', () => {
  expect(coverRange(beats, [], 'start', 'b2')).toEqual(['b2']);
  expect(coverRange(beats, ['b2', 'b3'], 'start', 'b1')).toEqual(['b1', 'b2', 'b3']);
  expect(coverRange(beats, ['b2', 'b3'], 'end', 'b5')).toEqual(['b2', 'b3', 'b4', 'b5']);
  expect(coverRange(beats, ['b2', 'b3'], 'start', 'b5')).toEqual(['b3']);
  expect(coverRange(beats, ['b2', 'b3'], 'end', 'b1')).toEqual(['b2']);
});

it('steps handles up and down within bounds', () => {
  expect(stepCover(beats, ['b2', 'b3'], 'start', -1)).toEqual(['b1', 'b2', 'b3']);
  expect(stepCover(beats, ['b1', 'b3'], 'start', -1)).toEqual(['b1', 'b2', 'b3']);
  expect(stepCover(beats, ['b2', 'b3'], 'start', 1)).toEqual(['b3']);
  expect(stepCover(beats, ['b3'], 'start', 1)).toEqual(['b3']);
  expect(stepCover(beats, ['b2', 'b3'], 'end', 1)).toEqual(['b2', 'b3', 'b4']);
  expect(stepCover(beats, ['b2', 'b5'], 'end', 1)).toEqual(['b2', 'b3', 'b4', 'b5']);
});

it('places overlapping shots in separate lanes and reuses lanes when non-overlapping', () => {
  const { items, laneCount } = scriptLanes(beats, [
    { id: 's1', number: 1, label: 'One', beatIds: ['b1', 'b3'] },
    { id: 's2', number: 2, label: 'Two', beatIds: ['b2', 'b4'] },
    { id: 's3', number: 3, label: 'Three', beatIds: ['b3', 'b4'] },
    { id: 's4', number: 4, label: 'Four', beatIds: ['b5'] },
    { id: 's5', number: 5, label: 'Empty', beatIds: [] },
  ]);
  expect(laneCount).toBe(3);
  expect(items.map((x) => [x.id, x.lane])).toEqual([
    ['s1', 0],
    ['s2', 1],
    ['s3', 2],
    ['s4', 0],
  ]);
});

it('resolves deleted beat IDs out and taps move chosen or nearer end', () => {
  expect(resolveCoveredIds(beats, ['gone', 'b4', 'b2'])).toEqual(['b2', 'b4']);
  expect(resolveCoveredIds(beats, ['gone'])).toEqual([]);
  expect(tapBeat(beats, ['gone'], 'b3')).toEqual(['b3']);
  // Tapping with an explicit selected end moves that end (clamped to 1 line).
  expect(tapBeat(beats, ['b2', 'b4'], 'b5', 'start')).toEqual(['b4']);
  expect(tapBeat(beats, ['b1', 'b4'], 'b2', 'end')).toEqual(['b1', 'b2']);
  // Without a selected end: outside extends, inside moves nearer ('end' on tie).
  expect(tapBeat(beats, ['b2', 'b4'], 'b1')).toEqual(['b1', 'b2', 'b3', 'b4']);
  expect(tapBeat(beats, ['b2', 'b4'], 'b5')).toEqual(['b2', 'b3', 'b4', 'b5']);
  expect(tapBeat(beats, ['b1', 'b5'], 'b2')).toEqual(['b2', 'b3', 'b4', 'b5']);
  expect(tapBeat(beats, ['b1', 'b5'], 'b3')).toEqual(['b1', 'b2', 'b3']);
});
