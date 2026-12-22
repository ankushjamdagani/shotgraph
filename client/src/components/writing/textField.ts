import { EditorView } from '@codemirror/view';

/**
 * The writing page has two kinds of field: text boxes, and prose editors that hide their markdown symbols.
 * The selection toolbar and Alternatives work on both through these. Positions are always in the stored text.
 */
export type TextField = HTMLTextAreaElement | HTMLInputElement | HTMLElement;

const isBox = (el: Element): el is HTMLTextAreaElement | HTMLInputElement =>
  el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement;

export const editorOf = (el: Element) =>
  !isBox(el) && el instanceof HTMLElement && el.classList.contains('cm-content') ? EditorView.findFromDOM(el) : null;

export function isTextField(el: Element | null): el is TextField {
  if (!el) return false;
  if (editorOf(el)) return true;
  if (!isBox(el) || el.readOnly || el.disabled) return false;
  return el instanceof HTMLTextAreaElement || ['text', 'search', ''].includes(el.type);
}

export function readField(el: TextField) {
  const editor = editorOf(el);
  if (editor) {
    const { from, to } = editor.state.selection.main;
    return { value: editor.state.doc.toString(), start: from, end: to };
  }
  const box = el as HTMLTextAreaElement;
  return { value: box.value, start: box.selectionStart ?? 0, end: box.selectionEnd ?? 0 };
}

export function selectInField(el: TextField, start: number, end: number) {
  const editor = editorOf(el);
  el.focus({ preventScroll: true });
  if (editor) {
    const length = editor.state.doc.length;
    editor.dispatch({ selection: { anchor: Math.min(start, length), head: Math.min(end, length) } });
  } else (el as HTMLTextAreaElement).setSelectionRange(start, end);
}

/** Replaces a passage as if it was typed, so undo works. */
export function replaceInField(el: TextField, start: number, end: number, text: string) {
  selectInField(el, start, end);
  const editor = editorOf(el);
  if (editor) {
    editor.dispatch({ changes: { from: start, to: end, insert: text }, selection: { anchor: start + text.length } });
    return;
  }
  if (document.execCommand('insertText', false, text)) return;
  const box = el as HTMLTextAreaElement;
  const proto = box instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(box, box.value.slice(0, start) + text + box.value.slice(end));
  box.dispatchEvent(new Event('input', { bubbles: true }));
}
