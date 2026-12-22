import { parser } from '@lezer/markdown';

/**
 * The markdown our prose fields support: headings, bold, italic, lists and quotes. Anything else stays the text it was
 * typed as, so an indented line or a row of dashes in a story never turns into code or a heading.
 */
const prose = parser.configure({
  remove: [
    'LinkReference', 'IndentedCode', 'FencedCode', 'HorizontalRule', 'HTMLBlock', 'SetextHeading',
    'Entity', 'InlineCode', 'HTMLTag', 'Link', 'Image',
  ],
});

/** Symbols that are not shown. `block` ones start a line; `inline` ones come in pairs that share a `pair` number. */
export interface HiddenMark {
  from: number;
  to: number;
  kind: 'block' | 'inline' | 'escape';
  bullet?: boolean;
  pair?: number;
}
export interface TextSpan { from: number; to: number; style: 'strong' | 'em' }
export interface LineStyle { from: number; style: 'heading' | 'quote' | 'list' }
export interface ProseMarks { hidden: HiddenMark[]; spans: TextSpan[]; lines: LineStyle[] }

export function readProse(text: string): ProseMarks {
  const marks: ProseMarks = { hidden: [], spans: [], lines: [] };
  const isGap = (at: number) => text[at] === ' ' || text[at] === '\t';
  const lineStart = (at: number) => text.lastIndexOf('\n', at - 1) + 1;
  let pair = 0;
  prose.parse(text).iterate({
    enter({ name, from, to, node }) {
      if (name === 'StrongEmphasis' || name === 'Emphasis') {
        const open = node.firstChild!, close = node.lastChild!;
        pair += 1;
        marks.spans.push({ from, to, style: name === 'Emphasis' ? 'em' : 'strong' });
        marks.hidden.push({ from: open.from, to: open.to, kind: 'inline', pair });
        marks.hidden.push({ from: close.from, to: close.to, kind: 'inline', pair });
      } else if (name === 'HeaderMark') {
        // Without its space, "#" is still being typed. A closing row of # is left as text.
        if (!isGap(to) || node.prevSibling) return;
        marks.hidden.push({ from, to: to + 1, kind: 'block' });
        marks.lines.push({ from: lineStart(from), style: 'heading' });
      } else if (name === 'QuoteMark') {
        if (to >= text.length || text[to] === '\n') return;
        marks.hidden.push({ from, to: isGap(to) ? to + 1 : to, kind: 'block' });
        marks.lines.push({ from: lineStart(from), style: 'quote' });
      } else if (name === 'ListMark') {
        if (!isGap(to)) return;
        marks.lines.push({ from: lineStart(from), style: 'list' });
        if (to - from === 1) marks.hidden.push({ from, to: to + 1, kind: 'block', bullet: true });
      } else if (name === 'Escape') {
        marks.hidden.push({ from, to: from + 1, kind: 'escape' });
      }
    },
  });
  marks.hidden.sort((a, b) => a.from - b.from || a.to - b.to);
  marks.lines.sort((a, b) => a.from - b.from);
  return marks;
}

/** The words without their symbols, for places that can only show plain text, such as a tooltip. */
export function plainProse(text: string): string {
  let plain = '', at = 0;
  for (const mark of readProse(text).hidden) {
    plain += text.slice(at, mark.from) + (mark.bullet ? '• ' : '');
    at = mark.to;
  }
  return plain + text.slice(at);
}
