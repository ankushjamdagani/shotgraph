import { useState, type PointerEvent, type ReactNode } from 'react';

export function CompareLine({ left, right, leftName, rightName }: {
  left: ReactNode; right: ReactNode; leftName: string; rightName: string;
}) {
  const [at, setAt] = useState(50);
  const move = (value: number) => setAt(Math.min(100, Math.max(0, value)));
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    move((e.clientX - box.left) * 100 / box.width);
  };
  const label = 'absolute bottom-2 rounded bg-black/70 px-2 py-1 text-xs text-white';
  return <div data-room-overlay data-wipe className="absolute inset-0 cursor-ew-resize touch-none select-none"
    onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); drag(e); }}
    onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) drag(e); }}>
    <div className="absolute inset-0 bg-black">{right}</div>
    <div className="absolute inset-0 bg-black" style={{ clipPath: `inset(0 ${100-at}% 0 0)` }}>{left}</div>
    <div role="slider" tabIndex={0} aria-label="Move the line" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(at)}
      style={{ left: at + '%' }} className="absolute inset-y-0 grid w-0.5 place-items-center bg-white focus-visible:ring-2 focus-visible:ring-focus"
      onKeyDown={e => {
        const to: Record<string, number> = { Home: 0, End: 100, ArrowLeft: at-2, ArrowRight: at+2, ArrowDown: at-2, ArrowUp: at+2 };
        if (e.key in to) { e.stopPropagation(); e.preventDefault(); move(to[e.key]); }
      }}><span className="absolute size-7 rounded-full bg-white shadow-lg" /></div>
    <span className={label + ' left-2'}>{leftName}</span><span className={label + ' right-2'}>{rightName}</span>
  </div>;
}
