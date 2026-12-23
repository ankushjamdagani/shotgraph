import { useLayoutEffect, useRef, useState } from 'react';
import type { StoryStructure } from '../../../../server/src/domain/story';
import { cn } from '../ui/cn';
import { CURVE_ROW_PX, CURVE_ROWS, drawTension, STORY_SHAPES, type WrittenParts } from './storyShape';
import type { StoryLayout } from './useStoryLayout';

const layers = [
  ['ghost', 'text-text-muted opacity-70'],
  ['fill', 'story-curve-fill'],
  ['edge', 'story-curve-edge'],
] as const;

/** Tension over the story, drawn with the page's own characters. */
export function StoryCurve({ structure, layout, written, label, className }: {
  structure: StoryStructure;
  layout: StoryLayout;
  written: WrittenParts;
  label: string;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLSpanElement>(null);
  const [columns, setColumns] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const character = (ruler.current?.getBoundingClientRect().width ?? 0) / 20;
      if (character) setColumns(Math.floor(el.clientWidth / character));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // The monospace font can arrive after the first measure.
    if (ruler.current) observer.observe(ruler.current);
    return () => observer.disconnect();
  }, []);
  const rows = CURVE_ROWS[layout];
  const art = drawTension(STORY_SHAPES[structure], columns, rows, written);
  return (
    <div
      ref={box}
      role="img"
      aria-label={label}
      data-testid="story-curve"
      // eslint-disable-next-line no-restricted-syntax -- a drawing made of characters, not text
      className={cn('pointer-events-none relative overflow-hidden font-mono text-[11px]', className)}
      style={{ height: rows * CURVE_ROW_PX, lineHeight: `${CURVE_ROW_PX}px` }}
    >
      <span ref={ruler} aria-hidden="true" className="invisible absolute">{'/'.repeat(20)}</span>
      {layers.map(([name, color]) => (
        <pre key={name} aria-hidden="true" className={cn('absolute left-0 top-0 m-0 [font:inherit]', color)}>{art[name]}</pre>
      ))}
    </div>
  );
}
