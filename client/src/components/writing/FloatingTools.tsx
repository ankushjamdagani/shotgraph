import { ArrowRight, Play, Redo2, Sparkles, Square, Undo2, type LucideIcon } from 'lucide-react';
import { cn } from '../ui/cn';

export interface ToolPlay { label: string; playing: boolean; run: () => void }

export interface NextUp {
  /** What it goes to. */
  label: string;
  /** How many of them are left. */
  count?: number;
  run: () => void;
}

export interface ToolHistory { undo?: { label: string; run: () => void }; redo?: { label: string; run: () => void } }

/** What is reached for at every step, over the page's lower right corner. */
export function FloatingTools({ history, play, next, asking, onAsk, bottom }: {
  history?: ToolHistory;
  play?: ToolPlay;
  next?: NextUp;
  /** The writing partner is open. */
  asking: boolean;
  onAsk: () => void;
  bottom: number;
}) {
  return (
    <div
      role="toolbar"
      aria-label="Tools"
      data-art-exclusion
      style={{ bottom }}
      className="absolute right-3 z-20 flex gap-0.5 rounded-2xl border border-subtle bg-surface p-1 shadow-dialog transition-[bottom] duration-fast motion-reduce:transition-none lg:flex-col"
    >
      {(history?.undo || history?.redo) && <>
        <Tool icon={Undo2} label={history.undo ? `Undo: ${history.undo.label}` : 'Nothing to undo'} disabled={!history.undo} keys="Meta+Z Control+Z" onClick={() => history.undo?.run()} />
        <Tool icon={Redo2} label={history.redo ? `Redo: ${history.redo.label}` : 'Nothing to redo'} disabled={!history.redo} keys="Meta+Shift+Z Control+Shift+Z" onClick={() => history.redo?.run()} />
      </>}
      {play && <Tool icon={play.playing ? Square : Play} label={play.label} onClick={play.run} />}
      {next && <Tool icon={ArrowRight} label={`Next: ${next.label}`} count={next.count} onClick={next.run} />}
      <Tool icon={Sparkles} label="Ask AI" pressed={asking} onClick={onAsk} />
    </div>
  );
}

function Tool({ icon: Icon, label, count, pressed, disabled, keys, onClick }: {
  icon: LucideIcon; label: string; count?: number; pressed?: boolean; disabled?: boolean; keys?: string; onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      // Keeps the focus and its place when the last step is undone.
      aria-disabled={disabled || undefined}
      aria-keyshortcuts={keys}
      title={label}
      onClick={onClick}
      className={cn(
        'relative grid size-11 place-items-center rounded-lg text-text-primary transition-colors duration-fast hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus',
        pressed && 'bg-hover',
        disabled && 'cursor-default text-text-muted opacity-50 hover:bg-transparent',
      )}
    >
      <Icon className="size-[18px]" aria-hidden="true" />
      {count !== undefined && (
        <span aria-hidden="true" className="absolute right-0.5 top-0.5 min-w-[17px] rounded-full bg-text-primary px-1 text-center text-xs font-semibold leading-[17px] text-app">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </button>
  );
}
