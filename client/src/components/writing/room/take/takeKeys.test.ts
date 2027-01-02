import { describe, expect, it } from 'vitest';
import { resolveTakeKey, type TakeKeyInput } from './takeKeys';

const base: TakeKeyInput = {
  key: ' ',
  isEditing: false,
  hasOverlayOrDialog: false,
  isButtonOrSummaryFocused: false,
  takeCount: 3,
  canAddNote: true,
};

describe('takeKeys', () => {
  it('maps Space, comma, period, N and 1-9 to take actions', () => {
    expect(resolveTakeKey({ ...base, key: ' ' })).toEqual({ type: 'toggle-play' });
    expect(resolveTakeKey({ ...base, key: ',' })).toEqual({ type: 'step', frames: -1 });
    expect(resolveTakeKey({ ...base, key: '.' })).toEqual({ type: 'step', frames: 1 });
    expect(resolveTakeKey({ ...base, key: 'n' })).toEqual({ type: 'add-note' });
    expect(resolveTakeKey({ ...base, key: 'N' })).toEqual({ type: 'add-note' });
    expect(resolveTakeKey({ ...base, key: '2' })).toEqual({ type: 'select-take', index: 1 });
    expect(resolveTakeKey({ ...base, key: '4' })).toBeUndefined();
  });

  it('returns nothing while editing, in a dialog/overlay, with modifiers, or on Space over a button', () => {
    expect(resolveTakeKey({ ...base, isEditing: true })).toBeUndefined();
    expect(resolveTakeKey({ ...base, hasOverlayOrDialog: true })).toBeUndefined();
    expect(resolveTakeKey({ ...base, metaKey: true })).toBeUndefined();
    expect(resolveTakeKey({ ...base, ctrlKey: true })).toBeUndefined();
    expect(resolveTakeKey({ ...base, altKey: true })).toBeUndefined();
    expect(resolveTakeKey({ ...base, isButtonOrSummaryFocused: true, key: ' ' })).toBeUndefined();
    expect(resolveTakeKey({ ...base, isButtonOrSummaryFocused: true, key: '.' })).toEqual({ type: 'step', frames: 1 });
    expect(resolveTakeKey({ ...base, canAddNote: false, key: 'n' })).toBeUndefined();
  });
});
