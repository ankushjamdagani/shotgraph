import { describe, expect, it } from 'vitest';
import { EditorSelection, EditorState, type TransactionSpec } from '@codemirror/state';
import { plainProse } from './markdown';
import { backspace, isFormatted, markdownEditing, newline, toggleFormat, type ProseFormat } from './markdownEditing';

/** `|` marks the cursor, or both ends of the selection. */
function at(text: string) {
  const start = text.indexOf('|');
  const end = text.indexOf('|', start + 1);
  const doc = text.replaceAll('|', '');
  return EditorState.create({
    doc,
    selection: EditorSelection.range(start, end < 0 ? start : end - 1),
    extensions: markdownEditing,
  });
}
function show(state: EditorState) {
  const { from, to } = state.selection.main;
  const doc = state.doc.toString();
  return from === to ? doc.slice(0, from) + '|' + doc.slice(from) : doc.slice(0, from) + '|' + doc.slice(from, to) + '|' + doc.slice(to);
}
const after = (state: EditorState, spec: TransactionSpec | null) => (spec ? show(state.update(spec).state) : null);
const format = (text: string, kind: ProseFormat) => { const s = at(text); return after(s, toggleFormat(s, kind)); };
const press = (text: string, key: typeof backspace) => { const s = at(text); return after(s, key(s)); };

describe('formatting a selection', () => {
  it('adds and removes bold and italic', () => {
    expect(format('An |island|.', 'bold')).toBe('An **|island|**.');
    expect(format('An **|island|**.', 'bold')).toBe('An |island|.');
    expect(format('An |**island**|.', 'bold')).toBe('An |island|.');
    expect(format('An **|island|**.', 'italic')).toBe('An ***|island|***.');
    expect(format('An ***|island|***.', 'bold')).toBe('An *|island|*.');
  });
  it('keeps spaces out of the pair and formats the word at the cursor', () => {
    const s = at('An| island |sinks');
    expect(s.update(toggleFormat(s, 'bold')!).state.doc.toString()).toBe('An **island** sinks');
    const word = at('An isl|and sinks');
    expect(word.update(toggleFormat(word, 'bold')!).state.doc.toString()).toBe('An **island** sinks');
  });
  it('joins with emphasis it cuts into, and wraps each line on its own', () => {
    const text = (input: string, kind: ProseFormat) => { const s = at(input); return s.update(toggleFormat(s, kind)!).state.doc.toString(); };
    expect(text('|one **two| three**', 'bold')).toBe('**one two three**');
    expect(text('|one *two| three*', 'bold')).toBe('**one *two three***');
    expect(text('|- one\n\n- two|', 'bold')).toBe('- **one**\n\n- **two**');
  });
  it('toggles headings, bullets and quotes by line', () => {
    expect(format('a\n|b|', 'heading')).toBe('a\n## |b|');
    expect(format('## |b|', 'heading')).toBe('|b|');
    expect(format('## |b|', 'bullet')).toBe('- |b|');
    expect(isFormatted(at('> |b|'), 'quote')).toBe(true);
    expect(isFormatted(at('> |a\nb|'), 'quote')).toBe(false);
  });
});

describe('typing around hidden symbols', () => {
  it('deletes the letter before the cursor, not the symbols', () => {
    expect(press('**bold**|', backspace)).toBe('**bol|**');
    expect(press('**b**|', backspace)).toBe('|');
    expect(press('***b***|', backspace)).toBe('|');
    expect(press('**a b**|', backspace)).toBe('**a** |');
    expect(press('a **|b**', backspace)).toBe('a|**b**');
    expect(press('plain|', backspace)).toBeNull();
  });
  it('turns a heading or bullet back to text', () => {
    expect(press('## |Title', backspace)).toBe('|Title');
    expect(press('- |one', backspace)).toBe('|one');
  });
  it('continues and ends lists', () => {
    expect(press('- one|', newline)).toBe('- one\n- |');
    expect(press('9. one|', newline)).toBe('9. one\n10. |');
    expect(press('- one\n- |', newline)).toBe('- one\n|');
    expect(press('plain|', newline)).toBe('plain\n|');
  });
  it('never leaves half a pair when part of it is deleted', () => {
    const cut = (text: string, insert = '') => {
      const s = at(text);
      return s.update({ ...s.replaceSelection(insert), userEvent: insert ? 'input.type' : 'delete.selection' }).state.doc.toString();
    };
    expect(cut('a |b **c| d**')).toBe('a  **d**');
    expect(cut('a **b| c** d|')).toBe('a **b**');
    expect(cut('a **b |c** d|')).toBe('a **b** ');
    expect(cut('a **|b|** c')).toBe('a  c');
    expect(cut('a **|b|** c', 'x')).toBe('a **x** c');
  });
  it('keeps the cursor after the symbol that starts a line', () => {
    const s = at('a\n## Title|');
    expect(s.update({ selection: { anchor: 2 } }).state.selection.main.head).toBe(5);
  });
});

describe('plain text', () => {
  it('drops symbols and leaves other text alone', () => {
    expect(plainProse('## The **last** *train*\n- one\n> two')).toBe('The last train\n• one\ntwo');
    expect(plainProse('5 * 3 * 2, #hashtag\n    indented\nTitle\n---\n[a](b) `c` <d>')).toBe('5 * 3 * 2, #hashtag\n    indented\nTitle\n---\n[a](b) `c` <d>');
  });
});
