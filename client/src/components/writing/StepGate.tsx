import { ArrowRight, Sparkles } from 'lucide-react';
import { PAGE_COLUMN } from './pageGrid';

/** The way from one written step to the next. It always answers: pressed too early, it says what is missing. */
export function StepGate({
  label,
  words,
  needed,
  error,
  onContinue,
  busy,
  draftHint,
  onDraft,
}: {
  label: string;
  /** Words written so far in the step before, and how many the next one needs. */
  words: number;
  needed: number;
  error?: string;
  onContinue: () => void;
  busy: boolean;
  draftHint: string;
  onDraft: () => Promise<void>;
}) {
  const ready = words >= needed;
  const button =
    'inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors duration-fast disabled:opacity-60 focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-focus';
  return (
    <div data-art-exclusion className={PAGE_COLUMN}>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onContinue}
          disabled={busy}
          className={`${button} ${ready ? 'bg-text-primary text-app hover:opacity-90' : 'border border-control bg-card text-text-primary hover:bg-hover'}`}
        >
          {label}
          <ArrowRight className="size-4" aria-hidden="true" />
        </button>
        {ready ? (
          <button
            type="button"
            onClick={() => void onDraft()}
            disabled={busy}
            title={draftHint}
            className={`${button} border border-subtle bg-card text-text-primary hover:border-control hover:bg-hover`}
          >
            <Sparkles className="size-4" aria-hidden="true" />
            {busy ? 'Drafting…' : 'Draft with AI'}
          </button>
        ) : (
          <span className="text-sm tabular-nums text-text-muted">
            {words} of {needed} words
          </span>
        )}
      </div>
      {error && !ready && (
        <p role="alert" className="mt-3 text-sm text-warning">
          {error}
        </p>
      )}
    </div>
  );
}
