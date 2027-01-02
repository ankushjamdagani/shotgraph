import { useState } from 'react';
import type { Notes } from '../../../canvas/hud/shot/frameDrafts';
import { markedSize } from './frameSelection';

type Pin = Notes['notes'][number];
export async function markedCopy(src: string, pins: Pin[]) {
  const image = new Image();
  image.src = src;
  await image.decode();
  const canvas = Object.assign(document.createElement('canvas'), markedSize(image.width, image.height));
  const { width, height } = canvas;
  const pen = canvas.getContext('2d')!;
  pen.drawImage(image, 0, 0, width, height);
  const radius = Math.max(width, height) / 48;
  pen.font = `bold ${radius}px sans-serif`;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pins.forEach(({ x, y }, i) => {
    pen.beginPath();
    pen.arc(x * width, y * height, radius, 0, 2 * Math.PI);
    pen.fillStyle = '#fff';
    pen.fill();
    pen.strokeStyle = '#111';
    pen.lineWidth = radius / 10;
    pen.stroke();
    pen.fillStyle = '#111';
    pen.fillText(String(i + 1), x * width, y * height);
  });
  return canvas.toDataURL('image/jpeg', 0.92);
}

const clamp = (n: number) => Math.min(1, Math.max(0, n));
function coordinates(el: HTMLElement, x: number, y: number) {
  const box = el.getBoundingClientRect();
  return { x: clamp((x - box.left) / box.width), y: clamp((y - box.top) / box.height) };
}

export function FramePins({ src, name, pins, add, update, focus }: {
  src: string; name: string; pins: Pin[]; add: (x: number, y: number) => void;
  update: (i: number, patch: Partial<Pin>) => void; focus: (i: number) => void;
}) {
  const [ratio, setRatio] = useState<number>();
  return <div className="absolute inset-0 grid place-items-center [container-type:size]">
    <div className="relative cursor-crosshair" style={{ aspectRatio: ratio, width: ratio ? `min(100%, ${100*ratio}cqh)` : '100%' }}>
      <img src={src} alt={name} draggable={false} className="block w-full select-none"
        onLoad={({ currentTarget: img }) => setRatio(img.naturalWidth / img.naturalHeight)}
        onClick={e => { const { x, y } = coordinates(e.currentTarget, e.clientX, e.clientY); add(x, y); }} />
      {pins.map(({ x, y }, i) => <button key={i} aria-label={`Move note ${i+1}`}
        className="absolute grid size-11 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none place-items-center rounded-full focus-visible:ring-2 focus-visible:ring-focus"
        style={{ left: `${x*100}%`, top: `${y*100}%` }}
        onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={e => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) update(i, coordinates(e.currentTarget.parentElement!, e.clientX, e.clientY));
        }}
        onClick={() => focus(i)}
        onKeyDown={e => {
          if (!['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
          e.preventDefault(); e.stopPropagation();
          update(i, { x: clamp(x + (e.key === 'ArrowLeft' ? -.01 : e.key === 'ArrowRight' ? .01 : 0)),
            y: clamp(y + (e.key === 'ArrowUp' ? -.01 : e.key === 'ArrowDown' ? .01 : 0)) });
        }}>
        <span className="grid size-7 place-items-center rounded-full bg-white text-sm font-bold text-black shadow-lg ring-2 ring-black">{i+1}</span>
      </button>)}
    </div>
  </div>;
}
