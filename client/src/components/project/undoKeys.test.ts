import { describe, expect, it } from 'vitest';
import { midSentence, undoShortcut } from './undoKeys';

const press = (key: string, more = {}) => ({ key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false, ...more });
describe('undo keys', () => {
  it('reads the usual keys of both platforms', () => {
    expect(undoShortcut(press('z', { metaKey: true }), false)).toBe('undo');
    expect(undoShortcut(press('Z', { metaKey: true, shiftKey: true }), false)).toBe('redo');
    expect(undoShortcut(press('z', { ctrlKey: true }), false)).toBe('undo');
    expect(undoShortcut(press('y', { ctrlKey: true }), false)).toBe('redo');
  });
  it('leaves text fields, plain keys and keys someone else used alone', () => {
    expect(undoShortcut(press('z', { metaKey: true }), true)).toBeUndefined();
    expect(undoShortcut(press('z'), false)).toBeUndefined();
    expect(undoShortcut(press('z', { metaKey: true, altKey: true }), false)).toBeUndefined();
    expect(undoShortcut(press('z', { metaKey: true, defaultPrevented: true }), false)).toBeUndefined();
  });
  it('fits a label into the tooltip', () => expect(midSentence('Linked “the kitten”')).toBe('linked “the kitten”'));
});
