import { useRef, useState } from 'react';
import { MiniMap } from '@xyflow/react';

export function DraggableGraphMinimap() {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; offset: typeof offset; minX: number; maxX: number; minY: number; maxY: number } | null>(null);
  return <div className="pointer-events-none absolute inset-0"
    onPointerDown={event => {
      if (event.button !== 0) return;
      const minimap = event.target instanceof Element ? event.target.closest<HTMLElement>('.react-flow__minimap') : undefined;
      const canvas = event.currentTarget.getBoundingClientRect();
      if (!minimap) return;
      const bounds = minimap.getBoundingClientRect();
      event.stopPropagation();
      minimap.setPointerCapture(event.pointerId);
      drag.current = {
        x: event.clientX, y: event.clientY, offset,
        minX: canvas.left - bounds.left, maxX: canvas.right - bounds.right,
        minY: canvas.top - bounds.top, maxY: canvas.bottom - bounds.bottom,
      };
    }}
    onPointerMove={event => {
      const start = drag.current;
      if (!start) return;
      setOffset({
        x: start.offset.x + Math.min(start.maxX, Math.max(start.minX, event.clientX - start.x)),
        y: start.offset.y + Math.min(start.maxY, Math.max(start.minY, event.clientY - start.y)),
      });
    }}
    onLostPointerCapture={() => { drag.current = null; }}
  >
    <MiniMap nodeColor={node => node.data?.isActiveCut ? '#eab308' : '#71717a'}
      maskColor="rgba(0, 0, 0, 0.75)"
      className="nopan nowheel !pointer-events-auto !bg-surface !border-subtle rounded-xl overflow-hidden cursor-grab active:cursor-grabbing"
      style={{ transform: `translate(${offset.x}px, ${offset.y}px)`, touchAction: 'none' }}
    />
  </div>;
}
