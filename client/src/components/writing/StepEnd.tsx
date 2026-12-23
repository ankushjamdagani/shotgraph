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
  /** Set while a blank version of that step is open, so its list of versions has room beside this. */
  anchor?: string;
  primary?: StepAction;
  others?: readonly StepAction[];
  /** Whether this step is finished. An unfinished one still answers, and says what is left. */
  ready: boolean;
  /** How far along an unfinished step is, for example "4 of 8 words". */
  progress?: string;
  /** What is being made, while it is being made. */
  working?: string;
  /** What is left, or why the last try failed. */
  message?: string;
  failed?: boolean;
  className?: string;
}

/** Where a step ends: the one action that makes the next step's first content and goes there. */
export function StepEnd({ to, anchor, primary, others = [], ready, progress, working, message, failed, className }: StepEndProps) {
  return (
    <div data-art-exclusion data-step-end={to} data-step-anchor={anchor} className={cn(PAGE_FLUSH, className)}>
      <div className="flex flex-wrap items-center gap-2">
        {primary && (
          <Button size="lg" variant={ready ? 'primary' : 'secondary'} loading={Boolean(working)} onClick={primary.onClick}>
            {working ?? (failed ? 'Try again' : primary.label)}
          </Button>
        )}
        {others.map((action) => (
          <Button key={action.label} size="lg" variant="quiet" disabled={Boolean(working)} onClick={action.onClick}>
            {action.label}
          </Button>
        ))}
        {!ready && progress && <span className="px-2 text-sm text-text-muted">{progress}</span>}
      </div>
      {message && !working && (
        <p role="alert" className={cn('mt-3 text-sm', failed ? 'text-danger' : 'text-warning')}>
          {message}
        </p>
      )}
    </div>
  );
}
