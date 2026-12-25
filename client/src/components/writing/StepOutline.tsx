import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { cn } from '../ui/cn';
import { draggedTo, RING_HEIGHT, ringLayout, screenShares, type StepPlace } from './outlineRing';

export interface OutlineStep<Id extends string> {
  id: Id;
  title: string;
  /** Set while the step is closed: what it waits for. */
  need?: string;
  /** Not reached yet: listed, but faded. */
  closed?: boolean;
  /** Something in it asks for a decision. */
  alert?: string;
}

/** How far the ring is dragged from one step to the next. */
const DRAG_STEP = 150;
interface Drag {
  pointer: number;
  x: number;
  top: number;
  stops: number[];
  /** The last step that is on the page. */
  last: number;
  /** How far past the page's end the ring was already turned. */
  past: number;
  moved: boolean;
}

/** The steps the pinned film stage turns to, after the one it starts on. */
const STAGE = 'scene';

/**
 * The steps of the film along the header's lower edge. It turns with the page: a step gets wider the more of the
 * screen it fills. Drawn straight into the DOM, because it moves on every frame of a scroll.
 */
export function StepOutline<Id extends string>({ scrollRef, hidden, active, steps, onSelect }: {
  scrollRef: RefObject<HTMLElement | null>;
  /** Keeps its place under the shot room, which covers it. */
  hidden: boolean;
  active: Id;
  steps: OutlineStep<Id>[];
  onSelect: (id: Id) => void;
}) {
  const root = useRef<HTMLElement>(null);
  const scale = useRef<SVGPathElement>(null);
  const draw = useRef<() => void>(() => {});
  /** A step the ring is turned to by hand, away from the page: with the keyboard, or by dragging past the page's end. */
  const turnTo = useRef<number | undefined>(undefined);
  const drag = useRef<Drag | null>(null);
  const ids = steps.map((step) => step.id).join(' ');

  const findPlaces = () => {
    const scroller = scrollRef.current;
    if (!scroller) return null;
    const top = scroller.getBoundingClientRect().top;
    const list = ids.split(' ');
    const places: StepPlace[] = list.map((id) => {
      const section = scroller.querySelector<HTMLElement>(`[data-section="${id}"]`);
      if (!section || section.getClientRects().length === 0) return undefined;
      // Edit lies over the stage, which turns to it as to its own steps.
      if (id !== STAGE && scroller.querySelector(`[data-step-anchor="${id}"]`)?.getClientRects().length) return undefined;
      const box = section.getBoundingClientRect();
      return { top: box.top - top, bottom: box.bottom - top };
    });
    const at = list.indexOf(STAGE);
    const turns = places[at] ? list.slice(at + 1).map((id) => {
      const anchor = scroller.querySelector<HTMLElement>(`[data-step-anchor="${id}"]`);
      return anchor ? { top: anchor.getBoundingClientRect().top - top, length: Number(anchor.dataset.turn) || 1 } : undefined;
    }) : [];
    return { scroller, places, at, turns };
  };

  // Not a layout effect: the page under it is attached after it.
  useEffect(() => {
    const scroller = scrollRef.current;
    const strip = root.current;
    if (!scroller || !strip) return;
    let raf = 0;
    const paint = () => {
      raf = 0;
      const found = findPlaces();
      if (!found) return;
      const shares = screenShares(found.places, scroller.clientHeight, found.at < 0 ? undefined : {
        at: found.at,
        turned: found.turns.map((turn) => (turn ? 1 - turn.top / turn.length : 0)),
      });
      const ring = ringLayout(shares, strip.clientWidth / 2, turnTo.current);
      scale.current?.setAttribute('d', ring.ticks);
      strip.querySelectorAll<HTMLElement>('[data-outline-step]').forEach((element, i) => {
        const step = ring.steps[i];
        element.style.transform = `translateX(${step.x.toFixed(1)}px)`;
        element.style.width = `${step.width.toFixed(1)}px`;
        element.style.fontSize = `${step.font.toFixed(2)}px`;
        element.style.setProperty('--line', step.line.toFixed(2));
      });
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(paint); };
    draw.current = paint;
    paint();
    const observer = new ResizeObserver(schedule);
    for (const element of [strip, scroller, ...scroller.children]) observer.observe(element);
    // Scrolling the page takes the ring back to it, unless a hand or the keyboard still holds it.
    const onScroll = () => {
      if (!drag.current && !strip.querySelector(':focus-visible')) turnTo.current = undefined;
      schedule();
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      scroller.removeEventListener('scroll', onScroll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `findPlaces` only depends on these two.
  }, [scrollRef, ids]);

  // Steps may have opened, or the page changed under the same scroll position.
  useLayoutEffect(() => draw.current());

  const turn = (index: number | undefined) => {
    turnTo.current = index;
    draw.current();
  };

  const grab = (event: React.PointerEvent<HTMLElement>) => {
    if (drag.current && !drag.current.moved) drag.current = null;
    const found = findPlaces();
    if (event.button !== 0 || !event.isPrimary || !found) return;
    const { scroller, places, turns, at } = found;
    const end = scroller.scrollHeight - scroller.clientHeight;
    const all = places.map((place, i) => place ?? (at >= 0 && i > at ? turns[i - at - 1] : undefined));
    const stops = [...all.flatMap((place) => (place ? [Math.round(place.top + scroller.scrollTop)] : [])), end, 0]
      .map((stop) => Math.min(end, Math.max(0, stop)))
      .sort((a, b) => a - b)
      .filter((stop, i, sorted) => i === 0 || stop > sorted[i - 1]);
    const last = all.reduce((found, place, i) => (place ? i : found), 0);
    const atEnd = scroller.scrollTop >= end - 2;
    drag.current = {
      pointer: event.pointerId,
      x: event.clientX,
      top: scroller.scrollTop,
      stops,
      last,
      past: atEnd && turnTo.current !== undefined ? Math.max(0, turnTo.current - last) : 0,
      moved: false,
    };
  };

  const move = (event: React.PointerEvent<HTMLElement>) => {
    const held = drag.current;
    if (!held || held.pointer !== event.pointerId) return;
    // Let go outside the window before the drag had begun.
    if (event.buttons === 0) return void (drag.current = null);
    const by = event.clientX - held.x;
    if (!held.moved) {
      if (Math.abs(by) <= 4) return;
      held.moved = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    const { top, past } = draggedTo(held.stops, held.top, held.past - by / DRAG_STEP);
    // Steps that are not on the page yet are reached by turning the ring alone.
    turn(past > 0 ? Math.min(steps.length - 1, held.last + past) : undefined);
    scrollRef.current?.scrollTo({ top, behavior: 'instant' });
  };

  const drop = (event: React.PointerEvent<HTMLElement>) => {
    if (drag.current?.pointer !== event.pointerId) return;
    if (!drag.current.moved) drag.current = null;
    // The click that ends a drag comes right after, and is not a press on a step.
    else setTimeout(() => { drag.current = null; });
  };

  return (
    <nav
      ref={root}
      aria-label="Writing sections"
      data-art-exclusion
      onPointerDown={grab}
      onPointerMove={move}
      onPointerUp={drop}
      onPointerCancel={drop}
      onClickCapture={(event) => {
        // A press of Enter has no detail, so it is never taken for the end of a drag.
        if (drag.current?.moved && event.detail > 0) event.stopPropagation();
      }}
      onKeyDown={(event) => {
        const by = { ArrowRight: 1, ArrowLeft: -1, Home: -Infinity, End: Infinity }[event.key];
        if (by === undefined) return;
        event.preventDefault();
        const buttons = [...event.currentTarget.querySelectorAll('button')];
        const at = buttons.findIndex((button) => button === document.activeElement);
        buttons[Math.min(buttons.length - 1, Math.max(0, at + by))]?.focus();
      }}
      style={{ height: RING_HEIGHT }}
      className={cn('absolute inset-x-0 top-0 z-10 cursor-ew-resize touch-none select-none overflow-clip', hidden && 'invisible')}
    >
      <div className="absolute left-1/2 top-0">
        <svg aria-hidden="true" width="1" height={RING_HEIGHT} className="pointer-events-none absolute left-0 top-0 overflow-visible">
          <path ref={scale} fill="none" stroke="var(--border-control)" strokeWidth="1.25" />
        </svg>
        {steps.map((step, index) => {
          const here = step.id === active;
          return (
            <div key={step.id} data-outline-step={step.id} className="pointer-events-none absolute left-0 top-0 flex h-[38px] justify-center">
              <span aria-hidden="true" className="absolute inset-x-0 top-0 h-0.5 bg-notification opacity-[var(--line)]" />
              <button
                type="button"
                aria-label={step.title}
                aria-current={here ? 'location' : undefined}
                aria-description={[step.need, step.alert].filter(Boolean).join('. ') || undefined}
                title={step.need ?? step.alert}
                onFocus={(event) => { if (event.currentTarget.matches(':focus-visible')) turn(index); }}
                onBlur={(event) => {
                  // A press on another name must not turn the ring away under the pointer.
                  if (!drag.current && !root.current?.contains(event.relatedTarget)) turn(undefined);
                }}
                onClick={(event) => {
                  // With the keyboard the ring stays on the focused name, which can be another than the page goes to.
                  if (!event.currentTarget.matches(':focus-visible')) turn(undefined);
                  onSelect(step.id);
                }}
                className={cn(
                  'pointer-events-auto relative mt-[7px] flex h-[30px] shrink-0 cursor-pointer items-center whitespace-nowrap rounded px-[.45em] transition-colors duration-fast hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
                  here ? 'font-semibold' : 'font-medium',
                  step.closed ? 'text-text-muted' : 'text-text-primary',
                )}
              >
                {step.title}
                {step.alert && <span aria-hidden="true" className="absolute right-0 top-1.5 size-1.5 rounded-full bg-warning" />}
              </button>
            </div>
          );
        })}
      </div>
    </nav>
  );
}
