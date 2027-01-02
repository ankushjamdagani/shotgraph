import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ScriptBeat } from '../../../../../../server/src/domain/screenplay';
import { coverageStacks, type ShotPlan } from '../../../../../../server/src/domain/storyboard';
import { cn } from '../../../ui/cn';
import { usePhone } from '../../../ui/usePhone';
import { coverRange, resolveCoveredIds, scriptLanes, stepCover, tapBeat, type ScriptLaneItem } from './scriptLines';

function beatSummary(beat: ScriptBeat): string {
  if (beat.kind === 'dialogue') return `${beat.speaker}: ${beat.line}`;
  if (beat.kind === 'silence') return beat.beatNote;
  return beat.description;
}

interface LineBox {
  top: number;
  height: number;
}

/**
 * The script of this scene with vertical margin lines showing what each shot covers.
 * Handles on the current shot's line drag or step with Up/Down to change `beatIds`.
 */
export function LinedScript({
  slugline,
  elements,
  plans,
  currentPlanId,
  onChangeBeatIds,
  onOpenShot,
}: {
  slugline?: string;
  elements: ScriptBeat[];
  plans: ShotPlan[];
  currentPlanId: string;
  onChangeBeatIds: (beatIds: string[]) => void;
  onOpenShot: (planId: string) => void;
}) {
  const phone = usePhone();
  const rootRef = useRef<HTMLDivElement>(null);
  const [boxes, setBoxes] = useState<Record<string, LineBox>>({});
  const [dragging, setDragging] = useState<{ end: 'start' | 'end'; pointerId: number } | null>(null);
  const [selectedEnd, setSelectedEnd] = useState<'start' | 'end'>();

  const stacks = useMemo(() => coverageStacks(plans), [plans]);
  const currentStackIndex = stacks.findIndex((stack) => stack.some((p) => p.id === currentPlanId));
  const currentLead = stacks[currentStackIndex]?.[0];
  const resolvedBeatIds = useMemo(
    () => resolveCoveredIds(elements, currentLead?.beatIds),
    [elements, currentLead?.beatIds],
  );
  const coveredSet = useMemo(() => new Set(resolvedBeatIds), [resolvedBeatIds]);

  const shots = useMemo(
    () =>
      stacks.map((stack, i) => ({
        id: stack[0]!.id,
        number: i + 1,
        label: stack[0]!.label || 'Untitled shot',
        beatIds: stack[0]!.beatIds,
      })),
    [stacks],
  );

  const { items, laneCount } = useMemo(() => scriptLanes(elements, shots), [elements, shots]);
  const laneStep = phone ? 44 : 24;
  const marginWidth = Math.max(1, laneCount) * laneStep + 12;

  useLayoutEffect(() => {
    const update = () => {
      const root = rootRef.current;
      if (!root) return;
      const next: Record<string, LineBox> = {};
      for (const item of items) {
        const a = root.querySelector<HTMLElement>(`[data-beat-id="${CSS.escape(item.startId)}"]`);
        const b = root.querySelector<HTMLElement>(`[data-beat-id="${CSS.escape(item.endId)}"]`);
        if (!a || !b) continue;
        const top = a.offsetTop;
        const bottom = b.offsetTop + b.offsetHeight;
        next[item.id] = { top, height: Math.max(24, bottom - top) };
      }
      setBoxes(next);
    };
    update();
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(root);
    return () => observer.disconnect();
  }, [elements, items]);

  // Scroll the first covered line into view within the script column only.
  useEffect(() => {
    setSelectedEnd(undefined);
    const root = rootRef.current;
    const firstId = resolvedBeatIds[0];
    if (!root || !firstId) return;
    const beatEl = root.querySelector<HTMLElement>(`[data-beat-id="${CSS.escape(firstId)}"]`);
    if (!beatEl) return;
    const scroller = root.parentElement;
    if (!scroller) return;
    scroller.scrollTop = Math.max(0, beatEl.offsetTop - 48);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPlanId]);

  const nearestBeatId = (clientY: number): string | undefined => {
    const root = rootRef.current;
    if (!root) return undefined;
    const beatEls = [...root.querySelectorAll<HTMLElement>('[data-beat-id]')];
    for (const el of beatEls) {
      const rect = el.getBoundingClientRect();
      if (clientY >= rect.top && clientY <= rect.bottom) return el.dataset.beatId;
    }
    let bestId: string | undefined;
    let bestDist = Infinity;
    for (const el of beatEls) {
      const rect = el.getBoundingClientRect();
      const dist = Math.min(Math.abs(rect.top - clientY), Math.abs(rect.bottom - clientY));
      if (dist < bestDist) {
        bestDist = dist;
        bestId = el.dataset.beatId;
      }
    }
    return bestId;
  };

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== dragging.pointerId) return;
      const id = nearestBeatId(e.clientY);
      if (id) onChangeBeatIds(coverRange(elements, resolvedBeatIds, dragging.end, id));
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId === dragging.pointerId) setDragging(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [dragging, elements, resolvedBeatIds, onChangeBeatIds]);

  const handleBeatTap = (beatId: string) => {
    onChangeBeatIds(tapBeat(elements, resolvedBeatIds, beatId, selectedEnd));
    setSelectedEnd(undefined);
  };

  const renderLine = (item: ScriptLaneItem) => {
    const box = boxes[item.id];
    if (!box) return null;
    const isCurrent = currentLead?.id === item.id;
    const firstIdx = item.startIdx;
    const lastIdx = item.endIdx;
    const laneLeft = item.lane * laneStep;

    if (!isCurrent) {
      return (
        <button
          key={item.id}
          type="button"
          style={{ left: laneLeft, top: box.top, height: Math.max(box.height, phone ? 44 : 24) }}
          aria-label={`Shot ${item.number}, ${item.label}`}
          onClick={() => onOpenShot(item.id)}
          className={cn(
            'group/mark absolute flex flex-col items-center focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus',
            phone ? 'w-11' : 'w-6',
          )}
        >
          <span className="px-1 text-xs font-semibold leading-[22px] text-text-muted group-hover/mark:text-text-primary">
            {item.number}
          </span>
          <span aria-hidden="true" className="w-px flex-1 bg-[var(--border-control)] opacity-70 group-hover/mark:bg-text-primary group-hover/mark:opacity-100" />
        </button>
      );
    }

    const startTop = phone ? 22 : 20;
    const endTop = box.height - (phone ? 44 : 20);

    return (
      <div
        key={item.id}
        style={{ left: laneLeft, top: box.top, height: box.height }}
        className={cn('absolute flex flex-col items-center', phone ? 'w-11' : 'w-6')}
      >
        <span
          aria-current="true"
          aria-label={`Shot ${item.number}, ${item.label}`}
          className="relative z-10 min-h-[22px] rounded bg-[var(--field-tint)] px-1.5 text-xs font-semibold leading-[22px] text-app"
        >
          {item.number}
        </span>
        <span aria-hidden="true" className="w-[3px] flex-1 rounded-full bg-[var(--field-tint)]" />
        <button
          type="button"
          role="slider"
          aria-label="First line of this shot"
          aria-valuemin={1}
          aria-valuemax={elements.length}
          aria-valuenow={firstIdx + 1}
          aria-valuetext={elements[firstIdx] ? beatSummary(elements[firstIdx]!) : undefined}
          style={{ top: startTop }}
          onClick={(event) => { if (event.detail === 0) setSelectedEnd('start'); }}
          onPointerDown={(e) => {
            if (dragging || !e.isPrimary || e.button !== 0) return;
            e.preventDefault();
            e.currentTarget.focus({ preventScroll: true });
            e.currentTarget.setPointerCapture?.(e.pointerId);
            setSelectedEnd('start');
            setDragging({ end: 'start', pointerId: e.pointerId });
          }}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            e.preventDefault();
            e.stopPropagation();
            onChangeBeatIds(stepCover(elements, resolvedBeatIds, 'start', e.key === 'ArrowUp' ? -1 : 1));
          }}
          className={cn(
            'group/handle absolute left-0 z-20 flex cursor-ns-resize touch-none items-center justify-center rounded focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus',
            phone ? 'h-11 w-11' : 'h-5 w-6',
            selectedEnd === 'start' && 'ring-2 ring-[var(--field-tint)]',
          )}
        >
          <span className="h-1 w-3.5 rounded-full bg-[var(--field-tint)] group-hover/handle:bg-text-primary" />
        </button>
        <button
          type="button"
          role="slider"
          aria-label="Last line of this shot"
          aria-valuemin={1}
          aria-valuemax={elements.length}
          aria-valuenow={lastIdx + 1}
          aria-valuetext={elements[lastIdx] ? beatSummary(elements[lastIdx]!) : undefined}
          style={{ top: endTop }}
          onClick={(event) => { if (event.detail === 0) setSelectedEnd('end'); }}
          onPointerDown={(e) => {
            if (dragging || !e.isPrimary || e.button !== 0) return;
            e.preventDefault();
            e.currentTarget.focus({ preventScroll: true });
            e.currentTarget.setPointerCapture?.(e.pointerId);
            setSelectedEnd('end');
            setDragging({ end: 'end', pointerId: e.pointerId });
          }}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            e.preventDefault();
            e.stopPropagation();
            onChangeBeatIds(stepCover(elements, resolvedBeatIds, 'end', e.key === 'ArrowUp' ? -1 : 1));
          }}
          className={cn(
            'group/handle absolute left-0 z-20 flex cursor-ns-resize touch-none items-center justify-center rounded focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus',
            phone ? 'h-11 w-11' : 'h-5 w-6',
            selectedEnd === 'end' && 'ring-2 ring-[var(--field-tint)]',
          )}
        >
          <span className="h-1 w-3.5 rounded-full bg-[var(--field-tint)] group-hover/handle:bg-text-primary" />
        </button>
      </div>
    );
  };

  return (
    <div
      ref={rootRef}
      style={{ paddingLeft: marginWidth }}
      className="relative select-none pb-12 pr-2 font-screenplay text-sm leading-relaxed"
    >
      <div aria-hidden={items.length === 0} className="absolute inset-y-0 left-0">
        {items.map(renderLine)}
      </div>
      {slugline && (
        <h3 className="mb-3 mt-1 font-bold uppercase tracking-wide text-text-primary">
          {slugline}
        </h3>
      )}
      <div className="space-y-2.5">
        {elements.map((beat) => {
          const mine = coveredSet.has(beat.id);
          const clickable = !resolvedBeatIds.length || phone;
          return (
            <div
              key={beat.id}
              data-beat-id={beat.id}
              onClick={clickable && !dragging ? () => handleBeatTap(beat.id) : undefined}
              className={cn(
                'relative rounded px-1 py-0.5 transition-colors',
                phone && 'min-h-11 py-2',
                mine && resolvedBeatIds.length === 1 && (phone ? 'min-h-[110px]' : 'min-h-[60px]'),
                mine && resolvedBeatIds.length > 1 && beat.id === resolvedBeatIds[0] && (phone ? 'min-h-[66px]' : 'min-h-10'),
                mine ? 'text-text-primary' : 'text-text-muted',
                clickable && 'cursor-pointer hover:bg-hover/60',
              )}
            >
              {beat.kind === 'dialogue' ? (
                <div className={cn('space-y-0.5', phone ? 'pl-8' : 'pl-6')}>
                  <div className={cn('font-bold uppercase tracking-wide', phone && 'pl-6')}>{beat.speaker}</div>
                  {beat.delivery && <div className={cn('italic opacity-80', phone && 'pl-3')}>({beat.delivery})</div>}
                  <div>{beat.line}</div>
                </div>
              ) : beat.kind === 'cue' ? (
                <div className="uppercase opacity-85">
                  [{beat.cueType}] {beat.description}
                </div>
              ) : beat.kind === 'silence' ? (
                <div className="italic">({beat.beatNote})</div>
              ) : (
                <div>{beat.description}</div>
              )}
              {!resolvedBeatIds.length && (
                <button
                  type="button"
                  aria-label="Start this shot on this line"
                  onClick={(e) => {
                    e.stopPropagation();
                    onChangeBeatIds([beat.id]);
                  }}
                  className="absolute inset-0 rounded focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus"
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
