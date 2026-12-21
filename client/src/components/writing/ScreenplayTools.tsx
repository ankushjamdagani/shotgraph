import { useRef, useState } from 'react';
import type { ScreenplayScene } from '../../../../server/src/domain/screenplay';
import { ArrowDown, ArrowUp, GripVertical, ListOrdered } from 'lucide-react';

export function ScreenplayTools({
  scenes,
  index,
  jump,
  move,
  scenesOpen,
  onScenesOpenChange,
  scenesTriggerRef: externalTriggerRef,
}: {
  scenes: ScreenplayScene[];
  index: number;
  jump: (n: number) => void;
  move: (from: number, to: number) => void;
  scenesOpen?: boolean;
  onScenesOpenChange?: (open: boolean) => void;
  scenesTriggerRef?: React.RefObject<HTMLButtonElement | null>;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = scenesOpen ?? internalOpen;
  const setOpen = onScenesOpenChange ?? setInternalOpen;
  const internalTriggerRef = useRef<HTMLButtonElement>(null);
  const scenesTriggerRef = externalTriggerRef ?? internalTriggerRef;

  return (
    <>
      <button
        ref={scenesTriggerRef}
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-subtle bg-surface px-2.5 py-1 text-xs font-medium text-text-primary transition hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus aria-expanded:border-control aria-expanded:bg-hover"
      >
        <ListOrdered size={13} aria-hidden="true" />
        <span>Scenes ({scenes.length})</span>
      </button>
      {scenesOpen === undefined && open && (
        <ScreenplaySceneNavigator
          scenes={scenes}
          index={index}
          jump={jump}
          move={move}
          onClose={(restoreFocus) => {
            setOpen(false);
            if (restoreFocus) {
              requestAnimationFrame(() => scenesTriggerRef.current?.focus());
            }
          }}
        />
      )}
    </>
  );
}

export function ScreenplaySceneNavigator({
  scenes,
  index,
  jump,
  move,
  onClose,
}: {
  scenes: ScreenplayScene[];
  index: number;
  jump: (n: number) => void;
  move: (from: number, to: number) => void;
  onClose: (restoreFocus: boolean) => void;
}) {
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [dropIdx, setDropIdx] = useState<number | null>(null);

  return (
    <nav
      aria-label="Screenplay scenes"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          setDraggedIdx(null);
          setDropIdx(null);
          onClose(true);
        }
      }}
      className="max-h-[32vh] w-full space-y-0.5 overflow-y-auto border-t border-subtle pt-2"
    >
      {scenes.map((scene, i) => {
        const isActive = index === i;
        const isDragged = draggedIdx === i;
        const isDropTarget = dropIdx === i && draggedIdx !== null && draggedIdx !== i;
        const dropEdge =
          isDropTarget && draggedIdx < i
            ? 'border-b-2 border-b-accent-primary'
            : isDropTarget
              ? 'border-t-2 border-t-accent-primary'
              : '';

        return (
          <div
            key={scene.id}
            draggable={scenes.length > 1}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('application/x-screenplay-scene', scene.id);
              setDraggedIdx(i);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (dropIdx !== i) setDropIdx(i);
            }}
            onDragLeave={() => {
              if (dropIdx === i) setDropIdx(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              const id = e.dataTransfer.getData('application/x-screenplay-scene');
              const from = scenes.findIndex((s) => s.id === id);
              setDraggedIdx(null);
              setDropIdx(null);
              if (from >= 0 && from !== i) move(from, i);
            }}
            onDragEnd={() => {
              setDraggedIdx(null);
              setDropIdx(null);
            }}
            className={`flex items-center gap-2 rounded-md border-l-2 px-2 py-1.5 transition ${
              isActive
                ? 'border-l-accent-primary bg-hover text-text-primary'
                : 'border-l-transparent text-text-secondary hover:bg-surface/80 hover:text-text-primary'
            } ${isDragged ? 'opacity-45' : ''} ${dropEdge}`}
          >
            <GripVertical
              size={14}
              aria-hidden="true"
              className={
                scenes.length > 1
                  ? 'shrink-0 cursor-grab text-text-muted active:cursor-grabbing'
                  : 'shrink-0 text-text-muted/30'
              }
            />
            <button
              type="button"
              aria-current={isActive ? 'true' : undefined}
              className="flex min-w-0 flex-1 items-center gap-2 rounded text-left focus-visible:outline-2 focus-visible:outline-focus"
              onClick={() => {
                setDraggedIdx(null);
                setDropIdx(null);
                onClose(false);
                jump(i);
              }}
            >
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                  isActive ? 'bg-text-primary text-surface' : 'bg-surface text-text-muted'
                }`}
              >
                {i + 1}
              </span>
              <span className={`truncate text-xs ${isActive ? 'font-semibold' : 'font-medium'}`}>
                {scene.slugline || `Scene ${i + 1}`}
              </span>
              <span className="ml-auto shrink-0 text-[11px] tabular-nums text-text-muted">
                {scene.elements.length} {scene.elements.length === 1 ? 'beat' : 'beats'}
              </span>
            </button>
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                aria-label={'Move scene ' + (i + 1) + ' up'}
                disabled={!i}
                onClick={() => move(i, i - 1)}
                className="rounded p-1 text-text-muted transition hover:bg-surface hover:text-text-primary disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-focus"
              >
                <ArrowUp size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label={'Move scene ' + (i + 1) + ' down'}
                disabled={i === scenes.length - 1}
                onClick={() => move(i, i + 1)}
                className="rounded p-1 text-text-muted transition hover:bg-surface hover:text-text-primary disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-focus"
              >
                <ArrowDown size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
        );
      })}
    </nav>
  );
}
