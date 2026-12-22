import { useEffect, useLayoutEffect, useRef } from 'react';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { Annotation, Compartment, EditorState, Transaction } from '@codemirror/state';
import { EditorView, keymap, placeholder as placeholderText } from '@codemirror/view';
import { markdownEditing } from '../../utils/markdownEditing';
import { cn } from './cn';

const fromOutside = Annotation.define<boolean>();

// Everything about the type comes from the element around the editor, so it reads like the text field it replaces.
const look = EditorView.theme({
  '&': { font: 'inherit', color: 'inherit', background: 'transparent' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: 'inherit', overflow: 'visible' },
  '.cm-content': { padding: '0', minHeight: 'inherit', caretColor: 'currentColor' },
  '.cm-line': { padding: '0' },
  '.cm-placeholder': { color: 'inherit', opacity: '0.55' },
  '.md-strong': { fontWeight: '650' },
  '.md-em': { fontStyle: 'italic' },
  '.md-heading': { fontSize: '1.2em', fontWeight: '650' },
  '.md-list': { paddingLeft: '1em', textIndent: '-1em' },
  '.md-quote': { paddingLeft: '0.8em', boxShadow: 'inset 2px 0 0 0 currentColor', opacity: '0.8' },
});

interface MarkdownEditorProps {
  id: string;
  /** Names the field for assistive tech and tests: a <label> cannot point at an editor. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  onFocus?: () => void;
  placeholder?: string;
  /** Lines kept free, like a textarea's `rows`. */
  rows?: number;
  className?: string;
  disabled?: boolean;
}

/** A prose field that shows formatting instead of markdown symbols. Its value is still a plain markdown string. */
export function MarkdownEditor({
  id, label, value, onChange, onFocus, placeholder = '', rows = 1, className, disabled = false,
}: MarkdownEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef({ onChange, onFocus });
  useLayoutEffect(() => {
    latest.current = { onChange, onFocus };
  });
  const settings = useRef(new Compartment());
  const first = useRef({ value });

  const options = () => [
    placeholderText(placeholder),
    EditorView.contentAttributes.of({
      id,
      'aria-label': label,
      'aria-placeholder': placeholder,
      spellcheck: 'true',
      autocorrect: 'on',
      autocapitalize: 'sentences',
      'data-selection-prose': 'true',
      ...(disabled ? { 'aria-disabled': 'true' } : {}),
    }),
    EditorView.editable.of(!disabled),
    EditorState.readOnly.of(disabled),
  ];
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useLayoutEffect(() => {
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: first.current.value,
        extensions: [
          settings.current.of(optionsRef.current()),
          markdownEditing,
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          EditorView.lineWrapping,
          look,
          EditorView.updateListener.of(update => {
            if (update.focusChanged && update.view.hasFocus) latest.current.onFocus?.();
            if (!update.docChanged || update.transactions.some(tr => tr.annotation(fromOutside))) return;
            latest.current.onChange(update.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = editor;
    return () => {
      first.current = { value: editor.state.doc.toString() };
      view.current = null;
      editor.destroy();
    };
  }, []);

  useLayoutEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const current = editor.state.doc.toString();
    // The editor stores every line break as \n.
    const next = value.replace(/\r\n?/g, '\n');
    if (next === current) return;
    editor.dispatch({
      changes: { from: 0, to: current.length, insert: next },
      annotations: [fromOutside.of(true), Transaction.addToHistory.of(false)],
    });
  }, [value]);

  useEffect(() => {
    view.current?.dispatch({ effects: settings.current.reconfigure(optionsRef.current()) });
  }, [id, label, placeholder, disabled]);

  return (
    <div ref={host} className={cn('w-full cursor-text [&_.cm-editor]:min-h-[inherit] [&_.cm-scroller]:min-h-[inherit]', className)}
      style={{ minHeight: `${rows}lh` }} />
  );
}

/** Puts the cursor in a field when its visible label is clicked, as a <label> does. */
export const focusField = (id: string) => () => document.getElementById(id)?.focus();
