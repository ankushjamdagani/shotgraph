import { ArrowRight, Play, Sparkles, Square, type LucideIcon } from 'lucide-react';
import { cn } from '../ui/cn';

export interface ToolPlay { label: string; playing: boolean; run: () => void }

export interface NextUp {
  /** What it goes to. */
  label: string;
  /** How many of them are left. */
  count?: number;
  run: () => void;
}

/** What is reached for at every step, over the page's lower right corner. */
export function FloatingTools({ play, next, asking, onAsk, bottom }: {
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
      {play && <Tool icon={play.playing ? Square : Play} label={play.label} onClick={play.run} />}
      {next && <Tool icon={ArrowRight} label={`Next: ${next.label}`} count={next.count} onClick={next.run} />}
      <Tool icon={Sparkles} label="Ask AI" pressed={asking} onClick={onAsk} />
    </div>
  );
}

function Tool({ icon: Icon, label, count, pressed, onClick }: {
  icon: LucideIcon; label: string; count?: number; pressed?: boolean; onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      onClick={onClick}
      className={cn(
        'relative grid size-11 place-items-center rounded-lg text-text-primary transition-colors duration-fast hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus',
        pressed && 'bg-hover',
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
