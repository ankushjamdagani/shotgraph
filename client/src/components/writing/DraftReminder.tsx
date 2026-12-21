import { ChevronDown, Info } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

export function DraftReminder({
  source,
  draft,
  onReview,
  onDismiss,
  busy,
  compact = false,
}: {
  source: 'Idea' | 'Story';
  draft: 'story' | 'screenplay';
  onReview: () => void;
  onDismiss: () => Promise<void>;
  busy?: boolean;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative inline-flex items-center">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`${source} updated`}
        title={`${source} updated`}
        onClick={() => setOpen((v) => !v)}
        className={
          compact
            ? 'inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-control bg-card px-1.5 font-mono text-[11px] font-medium tabular-nums text-text-primary transition hover:border-text-primary/40 hover:bg-hover focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus'
            : 'inline-flex items-center gap-1.5 rounded-full border border-sky-400/25 bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-200 transition hover:bg-sky-500/20 focus-visible:outline-2 focus-visible:outline-focus'
        }
      >
        {compact ? (
          <span>1</span>
        ) : (
          <>
            <Info size={12} aria-hidden="true" className="shrink-0 text-sky-300" />
            <span>{source} updated</span>
            <ChevronDown size={12} aria-hidden="true" className="shrink-0 opacity-70" />
          </>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={`${source} updated`}
          className="absolute left-0 top-full z-30 mt-2 w-72 rounded-xl border border-subtle bg-surface p-3 text-xs shadow-xl"
        >
          <p className="font-medium text-text-primary">
            {source} updated · Your {draft} is unchanged
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onReview();
              }}
              className="rounded-lg border border-control bg-card px-2.5 py-1 font-medium text-text-primary transition hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
            >
              Preview AI review prompt
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                void onDismiss();
              }}
              className="rounded-lg px-2.5 py-1 font-medium text-text-muted transition hover:bg-hover hover:text-text-primary disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-focus"
            >
              {busy ? 'Dismissing…' : 'Keep as-is'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
