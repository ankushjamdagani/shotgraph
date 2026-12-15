import { expect, it } from 'vitest';
import { markAtPlayhead } from './ActionMarksEditor';

it('adds a mark at the clamped playhead, sorted by time', () => {
  const marks = [{ id: 'b', label: 'Door opens', atSec: 2 }];
  expect(markAtPlayhead(marks, 3, 0.5, 'a')).toEqual([{ id: 'a', label: 'Action 2', atSec: 0.5 }, marks[0]]);
  expect(markAtPlayhead([], 3, 9, 'c')).toEqual([{ id: 'c', label: 'Action 1', atSec: 3 }]);
});

it('does not mark a cut with no length', () => {
  expect(markAtPlayhead([], 0, 1, 'x')).toEqual([]);
});
