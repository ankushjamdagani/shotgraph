import { useEffect, useRef, type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { PAGE_FLUSH } from './pageGrid';
import { Button } from '../ui/button';
import { cn } from '../ui/cn';

export interface StepAction {
  label: string;
  onClick: () => void;
}

export interface StepEndProps {
  /** The step this leads to, so the navigation can find it. */
  to: string;
  /** Switches that step's variants, while a blank one is open among others. */
  pill?: ReactNode;
  /** The next step's name. */
  next: string;
  primary: StepAction;
  others?: readonly StepAction[];
  /** Whether this step is finished. Until then the bar says what is left instead of offering actions. */
  ready: boolean;
  /** Said once this step is finished. */
  readyTitle: string;
  readyDetail?: string;
  /** What an unfinished step needs. Clicking it goes there. */
  todo?: string;
  /** What can be done even while this step is unfinished. */
  anyway?: StepAction;
  /** What is being made, while it is being made. */
  working?: string;
  /** What is left, or why the last try failed. */
  message?: string;
  failed?: boolean;
  /** Follows whether the bar is on screen. */
  onShown?: (shown: boolean) => void;
}

/**
 * Where a step ends: a bar after its last line, as wide as its content, with the action that makes the next step's first
 * content and goes there. It scrolls with the page. On a page too short to scroll it lies on the lower edge.
 */
export function StepEnd({ to, pill, next, primary, others = [], ready, readyTitle, readyDetail, todo, anyway, working, message, failed, onShown }: StepEndProps) {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!bar.current || !onShown) return;
    const observer = new IntersectionObserver(([entry]) => onShown(entry.isIntersecting));
    observer.observe(bar.current);
    return () => {
      observer.disconnect();
      onShown(false);
    };
  }, [onShown]);
  const said = working ? undefined : message;
  const offered = ready || Boolean(working) || failed;
  return (
    <div ref={bar} data-step-end={to}
      className="mt-auto rounded-t-2xl border border-b-0 border-control bg-surface px-4 py-3.5 shadow-dialog sm:px-5">
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-6 gap-y-3">
        {/* The message takes the place of the small line, so the bar keeps its height. */}
        <div className="flex min-w-0 flex-1 basis-64 flex-col">
          {!offered && !said && <span className="text-xs text-text-muted">Next</span>}
          <span className="text-heading font-medium">{offered ? readyTitle : next}</span>
          {said
            ? <p role="alert" className={cn('text-xs', failed ? 'text-danger' : 'text-warning')}>{said}</p>
            : offered && <span className="text-xs text-text-muted">{readyDetail ?? `Next: ${next}`}</span>}
          {pill && <div className="mt-2 flex">{pill}</div>}
        </div>
        {offered ? (
          <div className="flex flex-wrap items-center gap-2">
            {others.map((action) => (
              <Button key={action.label} size="lg" variant="quiet" disabled={Boolean(working)} onClick={action.onClick}>
                {action.label}
              </Button>
            ))}
            <Button size="lg" loading={Boolean(working)} onClick={primary.onClick}>
              {working ?? (failed ? 'Try again' : primary.label)}
              {!working && !failed && <ArrowRight aria-hidden="true" />}
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <button type="button" onClick={primary.onClick}
              className="min-h-9 rounded text-left text-sm text-text-muted transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none">
              {todo}
            </button>
            {anyway && <Button size="lg" variant="secondary" onClick={anyway.onClick}>{anyway.label}</Button>}
          </div>
        )}
      </div>
    </div>
  );
}

/** A step the film is missing, such as a look removed on the canvas, offered where it belongs. */
export function SkippedStep({ to, action, ready, working }: { to: string; action: StepAction; ready: boolean; working?: string }) {
  return (
    <div data-art-exclusion data-step-end={to} className={cn(PAGE_FLUSH, 'pb-6 pt-2 lg:pb-8')}>
      <Button size="lg" variant={ready ? 'secondary' : 'quiet'} loading={Boolean(working)} onClick={action.onClick}>
        {working ?? action.label}
      </Button>
    </div>
  );
}
