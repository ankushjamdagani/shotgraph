import type { ReactNode } from 'react';
import { ArrowRight, Play, Redo2, Sparkles, Square, Undo2, type LucideIcon } from 'lucide-react';
import { cn } from '../ui/cn';

export interface ToolPlay { label: string; playing: boolean; run: () => void }

export interface NextUp {
  /** What it goes to. */
  label: string;
  run: () => void;
}

export interface ToolHistory { undo?: { label: string; run: () => void }; redo?: { label: string; run: () => void } }

/** What is reached for at every step, over the page's lower right corner or inline in Edit's header. */
export function FloatingTools({ history, play, leftToDo, next, asking, onAsk, bottom = 12, inline = false }: {
  history?: ToolHistory;
  play?: ToolPlay;
  leftToDo?: ReactNode;
  next?: NextUp;
  /** The writing partner is open. */
  asking: boolean;
  onAsk: () => void;
  bottom?: number;
  inline?: boolean;
}) {
  const hasBeforeAsk = Boolean(history?.undo || history?.redo || leftToDo || (!inline && (play || next)));
  return (
    <div
      role="toolbar"
      aria-label="Tools"
      data-art-exclusion={!inline || undefined}
      style={inline ? undefined : { bottom }}
      className={inline
        ? 'flex shrink-0 items-center gap-0.5'
        : 'absolute right-3 z-20 flex max-w-[calc(100%-24px)] items-center gap-0.5 rounded-2xl border border-subtle bg-surface p-1 shadow-dialog transition-[bottom] duration-fast motion-reduce:transition-none'}
    >
      {(history?.undo || history?.redo) && <>
        <Tool icon={Undo2} label={history.undo ? `Undo: ${history.undo.label}` : 'Nothing to undo'} disabled={!history.undo} keys="Meta+Z Control+Z" small={inline} onClick={() => history.undo?.run()} />
        <Tool icon={Redo2} label={history.redo ? `Redo: ${history.redo.label}` : 'Nothing to redo'} disabled={!history.redo} keys="Meta+Shift+Z Control+Shift+Z" small={inline} onClick={() => history.redo?.run()} />
      </>}
      {!inline && play && <Tool icon={play.playing ? Square : Play} label={play.label} onClick={play.run} />}
      {leftToDo}
      {!inline && next && (
        <button
          type="button"
          aria-label={`Next: ${next.label}`}
          title={`Next: ${next.label}`}
          onClick={next.run}
          className="flex h-11 min-w-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-sm font-medium text-text-primary transition-colors duration-fast hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
        >
          <span className="truncate">{next.label}</span>
          <ArrowRight className="size-[18px] shrink-0" aria-hidden="true" />
        </button>
      )}
      {!inline && hasBeforeAsk && <span aria-hidden="true" className="mx-0.5 h-6 w-px shrink-0 bg-border-subtle" />}
      <Tool icon={Sparkles} label="Ask AI" pressed={asking} small={inline} onClick={onAsk} />
    </div>
  );
}

function Tool({ icon: Icon, label, pressed, disabled, keys, small, onClick }: {
  icon: LucideIcon; label: string; pressed?: boolean; disabled?: boolean; keys?: string; small?: boolean; onClick: () => void;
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
        'relative grid shrink-0 place-items-center transition-colors duration-fast hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus',
        small ? 'size-control-sm rounded-md text-text-muted hover:text-text-primary' : 'size-11 rounded-lg text-text-primary',
        pressed && 'bg-hover text-text-primary',
        disabled && 'cursor-default text-text-muted opacity-50 hover:bg-transparent',
      )}
    >
      <Icon className={small ? 'size-3.5' : 'size-[18px]'} aria-hidden="true" />
    </button>
  );
}
