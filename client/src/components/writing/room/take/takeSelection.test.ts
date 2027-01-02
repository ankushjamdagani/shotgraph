import { describe, expect, it } from 'vitest';
import { leaveTakeSelection, selectedTake, takeArriveSelection } from './takeSelection';

const takes = [{ id: 't1' }, { id: 't2' }];

describe('takeSelection', () => {
  it('selects New take when isNew is set or there are no takes', () => {
    expect(selectedTake({ isNew: true }, takes, takes[0])).toBeUndefined();
    expect(selectedTake(undefined, [], undefined)).toBeUndefined();
    expect(selectedTake({ id: 't1' }, [], undefined)).toBeUndefined();
  });

  it('selects the pinned take, falling back when it is not visible', () => {
    expect(selectedTake({ id: 't2' }, takes, takes[0])).toEqual({ id: 't2' });
    expect(selectedTake({ id: 'missing' }, takes, takes[0])).toEqual({ id: 't1' });
    expect(selectedTake(undefined, takes, takes[0])).toEqual({ id: 't1' });
  });

  it('shows the first arrived take only when still looking at where it was asked from', () => {
    expect(takeArriveSelection({ isNew: true }, { isNew: true }, 't3', true)).toEqual({ id: 't3' });
    expect(takeArriveSelection({ id: 't1' }, { isNew: false, afterId: 't1' }, 't3', true)).toEqual({ id: 't3' });
    // Moved away to another take or New take: do not pull away.
    expect(takeArriveSelection({ id: 't1' }, { isNew: true }, 't3', true)).toEqual({ id: 't1' });
    expect(takeArriveSelection({ isNew: true }, { isNew: false, afterId: 't1' }, 't3', true)).toEqual({ isNew: true });
    expect(takeArriveSelection({ id: 't2' }, { isNew: false, afterId: 't1' }, 't3', true)).toEqual({ id: 't2' });
    // Second take of the same group does not pull away from the first.
    expect(takeArriveSelection({ id: 't3' }, { isNew: true }, 't4', false)).toEqual({ id: 't3' });
  });

  it('drops New take when leaving for Frame', () => {
    expect(leaveTakeSelection({ isNew: true })).toBeUndefined();
    expect(leaveTakeSelection({ id: 't1' })).toEqual({ id: 't1' });
  });
});
