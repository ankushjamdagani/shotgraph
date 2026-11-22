import { useRef, useState } from 'react';
import { MiniMap } from '@xyflow/react';
import { Grip } from 'lucide-react';

export function DraggableGraphMinimap() {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [size, setSize] = useState({ width: 200, height: 150 });
  const drag = useRef<{ x: number; y: number; offset: typeof offset; size: typeof size; resize: boolean; bounds: DOMRect; canvas: DOMRect } | null>(null);
  const resize = (width: number, height: number, canvas: DOMRect) => setSize({
    width: Math.max(140, Math.min(canvas.width - 32, 560, width)),
    height: Math.max(100, Math.min(canvas.height - 32, 420, height)),
  });
  return <div className="pointer-events-none absolute inset-0"
    onPointerMove={event => {
      const start = drag.current;
      if (!start) return;
      const dx = event.clientX - start.x, dy = event.clientY - start.y;
      if (start.resize) resize(start.size.width - dx, start.size.height - dy, start.canvas);
      else setOffset({
        x: start.offset.x + Math.min(start.canvas.right - start.bounds.right, Math.max(start.canvas.left - start.bounds.left, dx)),
        y: start.offset.y + Math.min(start.canvas.bottom - start.bounds.bottom, Math.max(start.canvas.top - start.bounds.top, dy)),
      });
    }}
    onPointerUp={event => { drag.current = null; event.currentTarget.releasePointerCapture(event.pointerId); }}
    onLostPointerCapture={() => { drag.current = null; }}
    onPointerDownCapture={event => {
      if (event.button !== 0) return;
      const target = event.target instanceof Element ? event.target : null;
      const map = target?.closest<HTMLElement>('[data-minimap]');
      if (!map) return;
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { x: event.clientX, y: event.clientY, offset, size,
        resize: !!target?.closest('[data-resize-minimap]'), bounds: map.getBoundingClientRect(), canvas: event.currentTarget.getBoundingClientRect() };
    }}>
    <div data-minimap className="nopan nowheel pointer-events-auto absolute z-10 bottom-4 right-4 rounded-xl border border-subtle bg-surface"
      style={{ width: size.width, height: size.height, transform: `translate(${offset.x}px, ${offset.y}px)`, touchAction: 'none' }}>
      <MiniMap nodeColor={node => node.data?.isActiveCut ? 'var(--text-primary)' : 'var(--text-muted)'}
        maskColor="var(--row-hover)"
        className="!pointer-events-auto !relative !inset-0 !m-0 !h-full !w-full !bg-surface rounded-xl overflow-hidden cursor-grab active:cursor-grabbing"
        style={{ width: size.width, height: size.height }} />
      <button type="button" data-resize-minimap aria-label="Resize minimap" title="Drag to resize, or use arrow keys"
        className="absolute z-10 -left-1 -top-1 flex size-6 cursor-nwse-resize items-center justify-center rounded-md border border-subtle bg-card text-text-muted focus-visible:outline focus-visible:outline-focus"
        onKeyDown={event => {
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
          event.preventDefault(); event.stopPropagation();
          const canvas = event.currentTarget.parentElement?.parentElement?.getBoundingClientRect();
          if (canvas) resize(size.width + (event.key === 'ArrowLeft' ? 20 : event.key === 'ArrowRight' ? -20 : 0), size.height + (event.key === 'ArrowUp' ? 20 : event.key === 'ArrowDown' ? -20 : 0), canvas);
        }}><Grip className="size-3.5" /></button>
    </div>
  </div>;
}
