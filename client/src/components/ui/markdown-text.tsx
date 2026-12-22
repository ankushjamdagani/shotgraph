import { useMemo, type ReactNode } from 'react';
import { readProse } from '../../utils/markdown';
import { cn } from './cn';

/**
 * Shows formatted prose without its markdown symbols. It renders inline, so it can sit in a clamped paragraph;
 * the parent decides whether line breaks show (`whitespace-pre-line`).
 */
export function MarkdownText({ children: text }: { children: string }) {
  const parts = useMemo(() => {
    const { hidden, spans, lines } = readProse(text);
    const headings = lines.filter(line => line.style === 'heading').map(line => {
      const end = text.indexOf('\n', line.from);
      return { from: line.from, to: end < 0 ? text.length : end };
    });
    const edges = [...new Set([0, text.length, ...[...hidden, ...spans, ...headings].flatMap(range => [range.from, range.to])])]
      .sort((a, b) => a - b);
    const out: ReactNode[] = [];
    for (let i = 0; i < edges.length - 1; i += 1) {
      const from = edges[i], to = edges[i + 1];
      const covers = (range: { from: number; to: number }) => range.from <= from && range.to >= to;
      const mark = hidden.find(covers);
      if (mark) {
        if (mark.bullet) out.push('• ');
        continue;
      }
      const strong = headings.some(covers) || spans.some(span => span.style === 'strong' && covers(span));
      const em = spans.some(span => span.style === 'em' && covers(span));
      const words = text.slice(from, to);
      out.push(strong || em
        ? <span key={from} className={cn(strong && 'font-semibold', em && 'italic')}>{words}</span>
        : words);
    }
    return out;
  }, [text]);
  return <>{parts}</>;
}
