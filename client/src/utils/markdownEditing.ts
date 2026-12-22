import {
  EditorSelection, EditorState, StateField, findClusterBreak,
  type ChangeSpec, type Extension, type TransactionSpec,
} from '@codemirror/state';
import { Decoration, EditorView, WidgetType, keymap, type DecorationSet } from '@codemirror/view';
import { readProse, type HiddenMark, type ProseMarks } from './markdown';

export type ProseFormat = 'bold' | 'italic' | 'heading' | 'bullet' | 'quote';

/** What the text means, read again after each change. Prose fields are a few pages at most, so this stays quick. */
const proseField = StateField.define<ProseMarks>({
  create: state => readProse(state.doc.toString()),
  update: (marks, tr) => (tr.docChanged ? readProse(tr.newDoc.toString()) : marks),
});

const marksOf = (state: EditorState) => state.field(proseField, false) ?? readProse(state.doc.toString());

class Bullet extends WidgetType {
  eq() { return true; }
  toDOM() {
    const dot = document.createElement('span');
    dot.textContent = '•\u00a0';
    return dot;
  }
}

const hide = Decoration.replace({});
const bullet = Decoration.replace({ widget: new Bullet() });
const spanClass = { strong: Decoration.mark({ class: 'md-strong' }), em: Decoration.mark({ class: 'md-em' }) };
const lineClass = {
  heading: Decoration.line({ class: 'md-heading' }),
  quote: Decoration.line({ class: 'md-quote' }),
  list: Decoration.line({ class: 'md-list' }),
};

const decorations = EditorView.decorations.compute([proseField], state => {
  const { hidden, spans, lines } = marksOf(state);
  return Decoration.set([
    ...lines.map(line => lineClass[line.style].range(line.from)),
    ...spans.map(span => spanClass[span.style].range(span.from, span.to)),
    ...hidden.map(mark => (mark.bullet ? bullet : hide).range(mark.from, mark.to)),
  ], true);
});

const atomic = EditorView.atomicRanges.of(view => hiddenSet(view.state));
function hiddenSet(state: EditorState): DecorationSet {
  return Decoration.set(marksOf(state).hidden.map(mark => hide.range(mark.from, mark.to)), true);
}

/** Text typed in front of a line's hidden symbol would break it, so the cursor rests after the symbol. */
const keepCursorInLine = EditorState.transactionFilter.of(tr => {
  if (!tr.selection || !tr.selection.main.empty) return tr;
  const at = tr.selection.main.head;
  const mark = marksOf(tr.state).hidden.find(item => item.kind === 'block' && item.from <= at && at < item.to);
  return mark ? [tr, { selection: EditorSelection.cursor(mark.to), sequential: true }] : tr;
});

/** Pairs of inline symbols, as [opening, closing]. */
function pairsOf(state: EditorState) {
  const open = new Map<number, HiddenMark>();
  const pairs: Array<[HiddenMark, HiddenMark]> = [];
  for (const mark of marksOf(state).hidden) {
    if (mark.pair === undefined) continue;
    const first = open.get(mark.pair);
    if (first) pairs.push([first, mark]);
    else open.set(mark.pair, mark);
  }
  return pairs;
}

/** Deleting or typing over part of a bold passage must not leave half a pair of symbols behind. */
const keepPairs = EditorState.transactionFilter.of(tr => {
  const { from, to, empty } = tr.startState.selection.main;
  if (empty || !tr.docChanged || !(tr.isUserEvent('delete') || tr.isUserEvent('input'))) return tr;
  let count = 0, insert = '', exact = false;
  tr.changes.iterChanges((a, b, _c, _d, text) => {
    count += 1;
    exact = a === from && b === to;
    insert = text.toString();
  });
  if (count !== 1 || !exact) return tr;
  let start = from, end = to, before = '', after = '';
  const text = (mark: HiddenMark) => tr.startState.sliceDoc(mark.from, mark.to);
  for (const [open, close] of pairsOf(tr.startState)) {
    const hasOpen = from <= open.from && open.to <= to;
    const hasClose = from <= close.from && close.to <= to;
    if (hasOpen && hasClose) continue;
    if (from <= open.to && close.from <= to) {
      if (insert && !hasOpen && !hasClose) continue;
      start = Math.min(start, open.from);
      end = Math.max(end, close.to);
    } else if (hasClose) before += text(close);
    else if (hasOpen) after = text(open) + after;
  }
  if (start === from && end === to && !before && !after) return tr;
  // Spaces next to a kept symbol go outside it: "** d**" is not bold.
  const line = { left: tr.startState.doc.lineAt(start), right: tr.startState.doc.lineAt(end) };
  if (before) {
    const spaces = /[ \t]*$/.exec(line.left.text.slice(0, start - line.left.from))![0];
    start -= spaces.length;
    before += spaces;
  }
  if (after) {
    const spaces = /^[ \t]*/.exec(line.right.text.slice(end - line.right.from))![0];
    end += spaces.length;
    after = spaces + after;
  }
  return {
    changes: { from: start, to: end, insert: before + insert + after },
    selection: { anchor: start + before.length + insert.length },
    scrollIntoView: true,
    userEvent: tr.isUserEvent('delete') ? 'delete' : 'input',
  };
});

const inlineEnding = (state: EditorState, at: number) =>
  marksOf(state).hidden.find(mark => mark.kind !== 'block' && mark.to === at);
const inlineStarting = (state: EditorState, at: number) =>
  marksOf(state).hidden.find(mark => mark.kind !== 'block' && mark.from === at);

/** Backspace deletes the letter the reader sees before the cursor, or turns a heading, bullet or quote back to text. */
export function backspace(state: EditorState): TransactionSpec | null {
  const { head, empty } = state.selection.main;
  if (!empty) return null;
  const block = marksOf(state).hidden.find(mark => mark.kind === 'block' && mark.to === head);
  if (block) return { changes: { from: block.from, to: block.to }, userEvent: 'delete.backward' };

  let at = head;
  for (let mark = inlineEnding(state, at); mark; mark = inlineEnding(state, at)) at = mark.from;
  const line = state.doc.lineAt(at);
  const closing = pairsOf(state).filter(([, close]) => close.from >= at && close.from <= head);
  if (at === line.from || (at === head && !closing.length && !inlineStarting(state, at))) return null;

  let from = line.from + findClusterBreak(line.text, at - line.from, false);
  let to = at;
  // The last letter takes its symbols with it.
  const pairs = pairsOf(state);
  for (let pair = pairs.find(([o, c]) => o.to === from && c.from === to); pair; pair = pairs.find(([o, c]) => o.to === from && c.from === to)) {
    from = pair[0].from;
    to = pair[1].to;
  }
  // "**bold **" is not bold, so a space left at the end moves out of the pair.
  const ends = pairs.filter(([, close]) => close.from >= to).map(([, close]) => close).sort((a, b) => a.from - b.from);
  let end = to;
  for (const close of ends) if (close.from === end) end = close.to;
  const kept = state.sliceDoc(line.from, from);
  const gap = kept.length - kept.trimEnd().length;
  if (end > to && gap) {
    return {
      changes: { from: from - gap, to: end, insert: state.sliceDoc(to, end) + kept.slice(kept.length - gap) },
      selection: { anchor: end - (to - from) },
      userEvent: 'delete.backward',
    };
  }
  return { changes: { from, to }, selection: { anchor: from }, userEvent: 'delete.backward' };
}

/** Enter carries a list or quote on to the next line, and ends it on an empty one. */
export function newline(state: EditorState): TransactionSpec {
  const { from, to } = state.selection.main;
  const line = state.doc.lineAt(from);
  const prefix = /^(\s*)(?:([-*+])|(\d+)([.)])|(>))[ \t]+/.exec(line.text);
  if (prefix && from >= line.from + prefix[0].length) {
    if (from === to && !line.text.slice(prefix[0].length).trim()) {
      return { changes: { from: line.from, to: line.to }, selection: { anchor: line.from }, userEvent: 'delete' };
    }
    const next = prefix[3] ? prefix[1] + (Number(prefix[3]) + 1) + prefix[4] + ' ' : prefix[0];
    return { ...state.replaceSelection('\n' + next), scrollIntoView: true, userEvent: 'input' };
  }
  return { ...state.replaceSelection('\n'), scrollIntoView: true, userEvent: 'input' };
}

const PREFIX = /^(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+|\d+[.)][ \t]+)/;
const block = {
  heading: { is: /^#{1,6}[ \t]+/, add: '## ' },
  bullet: { is: /^[-*+][ \t]+/, add: '- ' },
  quote: { is: /^>[ \t]?/, add: '> ' },
};

function selectedLines(state: EditorState) {
  const { from, to } = state.selection.main;
  const lines = [];
  for (let n = state.doc.lineAt(from).number; n <= state.doc.lineAt(to).number; n += 1) lines.push(state.doc.line(n));
  const written = lines.filter(line => line.text.trim());
  return written.length ? written : lines.slice(0, 1);
}

/** The emphasis of one kind around the selection, whether or not the selection holds the symbols. */
function around(state: EditorState, style: TextStyle) {
  const { from, to } = state.selection.main;
  const spans = marksOf(state).spans.filter(span => span.style === style);
  return pairsOf(state).find(([open, close]) =>
    spans.some(span => span.from === open.from && span.to === close.to) && open.from <= from && to <= close.to);
}
type TextStyle = 'strong' | 'em';

export function isFormatted(state: EditorState, format: ProseFormat): boolean {
  if (format === 'bold' || format === 'italic') return !!around(state, format === 'bold' ? 'strong' : 'em');
  return selectedLines(state).every(line => block[format].is.test(line.text));
}

/** Turns a format on for the selection, or off when it already has it. */
export function toggleFormat(state: EditorState, format: ProseFormat): TransactionSpec | null {
  const done = (changes: ChangeSpec): TransactionSpec => {
    const set = state.changes(changes);
    const { anchor, head } = state.selection.main;
    const forward = anchor <= head;
    return {
      changes: set,
      selection: { anchor: set.mapPos(anchor, forward ? 1 : -1), head: set.mapPos(head, forward ? -1 : 1) },
      userEvent: 'format',
    };
  };

  if (format !== 'bold' && format !== 'italic') {
    const { add } = block[format];
    const on = isFormatted(state, format);
    const changes = selectedLines(state).map(line => {
      const old = PREFIX.exec(line.text)?.[0].length ?? 0;
      return { from: line.from, to: line.from + old, insert: on ? '' : add };
    });
    const set = state.changes(changes);
    const { anchor, head } = state.selection.main;
    return { changes: set, selection: { anchor: set.mapPos(anchor, 1), head: set.mapPos(head, 1) }, userEvent: 'format' };
  }

  const style = format === 'bold' ? 'strong' : 'em';
  const symbol = format === 'bold' ? '**' : '*';
  const range = state.selection.main.empty ? state.wordAt(state.selection.main.head) : state.selection.main;
  const wrapped = around(state, style);
  if (wrapped) return done(wrapped.map(mark => ({ from: mark.from, to: mark.to })));
  if (!range) return null;

  const { spans } = marksOf(state);
  const pairs = pairsOf(state);
  const changes: Array<{ from: number; to?: number; insert?: string }> = [];
  for (let n = state.doc.lineAt(range.from).number; n <= state.doc.lineAt(range.to).number; n += 1) {
    const line = state.doc.line(n);
    let from = Math.max(range.from, line.from + (PREFIX.exec(line.text)?.[0].length ?? 0));
    let to = Math.min(range.to, line.to);
    // Emphasis cannot cross other emphasis, so a passage that cuts into one takes all of it.
    for (let grew = true; grew;) {
      grew = false;
      for (const span of spans) {
        const [open, close] = pairs.find(([o, c]) => o.from === span.from && c.to === span.to)!;
        const apart = to <= span.from || from >= span.to;
        const inside = from >= open.to && to <= close.from;
        const outside = from <= span.from && to >= span.to;
        if (apart || inside || outside) continue;
        from = Math.min(from, span.from);
        to = Math.max(to, span.to);
        grew = true;
      }
    }
    from = Math.max(from, line.from);
    to = Math.min(to, line.to);
    const words = state.sliceDoc(from, to);
    if (!words.trim()) continue;
    from += words.length - words.trimStart().length;
    to -= words.length - words.trimEnd().length;
    changes.push({ from, insert: symbol });
    for (const span of spans) {
      if (span.style !== style || span.from < from || span.to > to) continue;
      const pair = pairs.find(([o, c]) => o.from === span.from && c.to === span.to)!;
      changes.push(...pair.map(mark => ({ from: mark.from, to: mark.to })));
    }
    changes.push({ from: to, insert: symbol });
  }
  return changes.length ? done(changes) : null;
}

const run = (make: (state: EditorState) => TransactionSpec | null) => (view: EditorView) => {
  const spec = make(view.state);
  if (spec) view.dispatch(spec);
  return !!spec;
};

/** From the start of a heading or bullet, left goes to the line above instead of in front of the hidden symbol. */
const leaveLine = run(state => {
  const { head, empty } = state.selection.main;
  const mark = empty && marksOf(state).hidden.find(item => item.kind === 'block' && item.to === head);
  return mark ? { selection: { anchor: Math.max(0, state.doc.lineAt(head).from - 1) }, scrollIntoView: true } : null;
});

/** A space typed at the end of a bold passage goes after it: "**bold **" would stop being bold. */
const spaceLeavesEmphasis = EditorView.inputHandler.of((view, from, to, text) => {
  if (from !== to || !/^\s+$/.test(text)) return false;
  let at = from;
  for (const [, close] of pairsOf(view.state).sort((a, b) => a[1].from - b[1].from)) if (close.from === at) at = close.to;
  if (at === from) return false;
  view.dispatch({ changes: { from: at, insert: text }, selection: { anchor: at + text.length }, userEvent: 'input.type' });
  return true;
});

export const markdownEditing: Extension = [
  proseField,
  decorations,
  atomic,
  keepCursorInLine,
  keepPairs,
  spaceLeavesEmphasis,
  keymap.of([
    { key: 'Mod-b', run: run(state => toggleFormat(state, 'bold')), preventDefault: true },
    { key: 'Mod-i', run: run(state => toggleFormat(state, 'italic')), preventDefault: true },
    { key: 'Backspace', run: run(backspace) },
    { key: 'Enter', run: run(newline) },
    { key: 'ArrowLeft', run: leaveLine },
  ]),
];
