import { useMemo, useRef, useState } from 'react';
import type { ScreenplayScene } from '../../../../server/src/domain/screenplay';
import { paginate } from './screenplayLayout';
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';

export function ScreenplayTools({
  scenes,
  index,
  jump,
  move,
}: {
  scenes: ScreenplayScene[];
  index: number;
  jump: (n: number) => void;
  move: (from: number, to: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const preview = useRef<HTMLDialogElement>(null);
  const { pages, words, seconds } = useMemo(() => paginate(scenes), [scenes]);
  return (
    <>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        Scenes ({scenes.length})
      </button>
      <button type="button" onClick={() => preview.current?.showModal()}>
        Preview · {pages.length} {pages.length === 1 ? 'page' : 'pages'}
      </button>
      <span
        className="text-text-muted"
        title="Dialogue at 150 words per minute, action and cues at 180, two seconds per pause"
      >
        {words} words · ≈ {Math.floor(seconds / 60)}m {seconds % 60}s
      </span>
      {open && (
        <nav
          aria-label="Screenplay scenes"
          className="order-last max-h-[30vh] w-full overflow-auto border-t border-subtle py-1"
        >
          {scenes.map((scene, i) => (
            <div
              key={scene.id}
              draggable
              onDragStart={(e) =>
                e.dataTransfer.setData('application/x-screenplay-scene', scene.id)
              }
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData('application/x-screenplay-scene');
                const from = scenes.findIndex((s) => s.id === id);
                if (from >= 0) move(from, i);
              }}
              className={
                'flex items-center gap-2 p-1 ' + (index === i ? 'bg-surface font-bold' : '')
              }
            >
              <GripVertical size={14} className="cursor-grab" />
              <button
                type="button"
                aria-current={i === index ? 'true' : undefined}
                className="flex-1 truncate text-left"
                onClick={() => {
                  setOpen(false);
                  jump(i);
                }}
              >
                {i + 1}. {scene.slugline}
              </button>
              <button
                type="button"
                aria-label={'Move scene ' + (i + 1) + ' up'}
                disabled={!i}
                onClick={() => move(i, i - 1)}
              >
                <ArrowUp size={16} />
              </button>
              <button
                type="button"
                aria-label={'Move scene ' + (i + 1) + ' down'}
                disabled={i === scenes.length - 1}
                onClick={() => move(i, i + 1)}
              >
                <ArrowDown size={16} />
              </button>
            </div>
          ))}
        </nav>
      )}
      <dialog
        ref={preview}
        aria-label="Screenplay pages"
        className="m-auto max-h-[90vh] max-w-[95vw] overflow-auto rounded-xl bg-surface px-3 text-text-primary shadow-xl backdrop:bg-black/60"
      >
        <div className="sticky left-0 top-0 flex justify-between bg-surface p-3">
          <strong>US Letter · Courier 12</strong>
          <button type="button" onClick={() => preview.current?.close()}>
            Close preview
          </button>
        </div>
        {pages.map((lines, i) => (
          <div
            key={i}
            aria-label={'Page ' + (i + 1)}
            className="relative mb-4 bg-white text-black"
            style={{
              width: '8.5in',
              height: '11in',
              padding: '1in 1in 1in 1.5in',
              font: '12pt/12pt "Courier New", Courier, monospace',
              whiteSpace: 'pre',
            }}
          >
            <span className="absolute right-[1in] top-[0.5in]">{i + 1}.</span>
            {lines.join('\n')}
          </div>
        ))}
      </dialog>
    </>
  );
}
