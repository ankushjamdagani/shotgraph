import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../ui/cn';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { draggedTo, placeOf, RULER_HEIGHT, screenShares, STEP_LENGTH, type StepPlace } from './outlineRuler';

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

interface Drag { pointer: number; x: number; top: number; stops: number[]; moved: boolean }

/** A short mark every 12 px and a long one every 96. */
const RULER = {
  height: RULER_HEIGHT,
  backgroundImage: 'linear-gradient(90deg, var(--border-control) 1.25px, transparent 1.25px), linear-gradient(90deg, var(--border-control) 1.25px, transparent 1.25px)',
  backgroundSize: '12px 5px, 96px 9px',
  backgroundRepeat: 'repeat-x',
};

/**
 * The steps of the film in the middle of the header, and a ruler along the header's lower edge. The ruler and the line
 * under each name move with the page. Both are drawn straight into the DOM, because they change on every frame of a
 * scroll. The header is what places them, so this must be rendered inside it.
 */
export function StepOutline<Id extends string>({ scrollRef, ruler, active, steps, onSelect }: {
  scrollRef: RefObject<HTMLElement | null>;
  /** Not where the shot room covers the page, nor on a phone. */
  ruler: boolean;
  active: Id;
  steps: OutlineStep<Id>[];
  onSelect: (id: Id) => void;
}) {
  const names = useRef<HTMLElement>(null);
  const rulerRef = useRef<HTMLDivElement>(null);
  const draw = useRef<() => void>(() => {});
  const drag = useRef<Drag | null>(null);
  const ids = steps.map((step) => step.id).join(' ');

  const findPlaces = () => {
    const scroller = scrollRef.current;
    if (!scroller) return null;
    const top = scroller.getBoundingClientRect().top;
    const list = ids.split(' ');
    const anchor = scroller.querySelector<HTMLElement>('[data-step-anchor="edit"]');
    const turn = anchor?.getClientRects().length
      ? { top: anchor.getBoundingClientRect().top - top, length: Number(anchor.dataset.turn) || 1 }
      : undefined;
    const places: StepPlace[] = list.map((id) => {
      const section = scroller.querySelector<HTMLElement>(`[data-section="${id}"]`);
      if (!section || section.getClientRects().length === 0) return undefined;
      // Edit lies over the stage, so its section starts before the frames land.
      if (id === 'edit' && turn) return undefined;
      const box = section.getBoundingClientRect();
      return { top: box.top - top, bottom: box.bottom - top };
    });
    return { scroller, places, at: list.indexOf('scene'), turn };
  };

  // Not a layout effect: the page under it is attached after it.
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    let raf = 0;
    const paint = () => {
      raf = 0;
      const found = findPlaces();
      if (!found) return;
      const { places, at, turn } = found;
      const shares = screenShares(places, scroller.clientHeight, turn && at >= 0 ? { at, turned: 1 - turn.top / turn.length } : undefined);
      const by = `calc(50% - ${(placeOf(shares) * STEP_LENGTH).toFixed(1)}px)`;
      if (rulerRef.current) rulerRef.current.style.backgroundPositionX = `${by}, ${by}`;
      names.current?.querySelectorAll<HTMLElement>('[data-outline-step]').forEach((element, i) => {
        element.style.setProperty('--line', (shares[i] > 0.02 ? 0.3 + shares[i] * 0.7 : 0).toFixed(2));
      });
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(paint); };
    draw.current = paint;
    paint();
    const observer = new ResizeObserver(schedule);
    for (const element of [scroller, ...scroller.children]) observer.observe(element);
    scroller.addEventListener('scroll', schedule, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      scroller.removeEventListener('scroll', schedule);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `findPlaces` only depends on these two.
  }, [scrollRef, ids]);

  // Steps may have opened, or the page changed under the same scroll position.
  useLayoutEffect(() => draw.current());

  const grab = (event: React.PointerEvent<HTMLElement>) => {
    if (drag.current && !drag.current.moved) drag.current = null;
    const found = !ruler ? null : findPlaces();
    if (event.button !== 0 || !event.isPrimary || !found) return;
    const { scroller, places, turn, at } = found;
    const end = scroller.scrollHeight - scroller.clientHeight;
    const all = places.map((place, i) => place ?? (at >= 0 && i === at + 1 ? turn : undefined));
    const stops = [...all.flatMap((place) => (place ? [Math.round(place.top + scroller.scrollTop)] : [])), end, 0]
      .map((stop) => Math.min(end, Math.max(0, stop)))
      .sort((a, b) => a - b)
      .filter((stop, i, sorted) => i === 0 || stop > sorted[i - 1]);
    drag.current = { pointer: event.pointerId, x: event.clientX, top: scroller.scrollTop, stops, moved: false };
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
    scrollRef.current?.scrollTo({ top: draggedTo(held.stops, held.top, -by / STEP_LENGTH), behavior: 'instant' });
  };

  const drop = (event: React.PointerEvent<HTMLElement>) => {
    if (drag.current?.pointer !== event.pointerId) return;
    if (!drag.current.moved) drag.current = null;
    // The click that ends a drag comes right after, and is not a press on a step.
    else setTimeout(() => { drag.current = null; });
  };
  const draggable = { onPointerDown: grab, onPointerMove: move, onPointerUp: drop, onPointerCancel: drop };

  const note = (step: OutlineStep<Id>) => [step.need, step.alert].filter(Boolean).join('. ') || undefined;
  const here = steps.find((step) => step.id === active);

  return (
    <>
      <nav
        ref={names}
        aria-label="Writing sections"
        {...draggable}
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
        className="hidden h-full touch-none select-none items-stretch md:flex"
      >
        {steps.map((step) => (
          <div key={step.id} data-outline-step={step.id} className="relative flex items-center">
            <button
              type="button"
              aria-label={step.title}
              aria-current={step.id === active ? 'location' : undefined}
              aria-description={note(step)}
              title={step.need ?? step.alert}
              onClick={() => onSelect(step.id)}
              className={cn(
                'relative h-9 whitespace-nowrap rounded-md px-2.5 text-sm transition-colors duration-fast hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus lg:px-3.5',
                step.id === active ? 'font-semibold text-text-primary' : step.closed ? 'font-medium text-text-muted' : 'font-medium text-text-secondary',
              )}
            >
              {step.title}
              {step.alert && <span aria-hidden="true" className="absolute right-1 top-1.5 size-1.5 rounded-full bg-warning" />}
            </button>
            <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 bg-notification opacity-[var(--line)]" />
          </div>
        ))}
      </nav>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label={`Step: ${here?.title}`}
            className="flex h-11 items-center gap-1 whitespace-nowrap rounded-lg px-2 text-sm font-semibold text-text-primary focus-visible:outline-2 focus-visible:outline-focus md:hidden">
            {here?.title}<ChevronDown aria-hidden="true" className="size-3.5 text-text-muted" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center" aria-label="Steps" onCloseAutoFocus={(event) => event.preventDefault()}>
          {steps.map((step) => (
            <DropdownMenuItem key={step.id} aria-description={note(step)} onSelect={() => onSelect(step.id)}
              className={cn('min-h-11', step.id === active && 'font-semibold', step.closed && 'text-text-muted')}>
              {step.title}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {ruler && <div ref={rulerRef} aria-hidden="true" data-art-exclusion {...draggable} style={RULER} className="absolute inset-x-0 top-full cursor-ew-resize touch-none" />}
    </>
  );
}
