import { useId } from 'react';
import { Compass, FilePenLine, Sparkles } from 'lucide-react';
import { PAGE_FLUSH } from './pageGrid';

export interface StepStartProps {
  step: 'story' | 'script';
  /** Words written in the step before, and how many generating needs. */
  words: number;
  needed: number;
  error?: string;
  busy: boolean;
  onWrite: () => void;
  onGenerate: () => void;
  /** Story only: opens the editor at its suggested stories. */
  onSuggestions?: () => void;
}

const CARD =
  'rounded-xl border border-subtle bg-card px-5 py-4 text-left transition-colors duration-fast hover:border-control hover:bg-hover disabled:pointer-events-none disabled:opacity-60 focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus';

/** Empty-state entry cards for Story and Script before the writer opens the editor. */
export function StepStart({
  step,
  words,
  needed,
  error,
  busy,
  onWrite,
  onGenerate,
  onSuggestions,
}: StepStartProps) {
  const baseId = useId();
  const story = step === 'story';
  const ready = words >= needed;

  const writeLabel = 'Write from scratch';
  const writeHint = story ? 'Start with a blank page.' : 'Start with an empty first scene.';

  const generateLabel = busy ? 'Generating…' : story ? 'Generate story' : 'Generate script';
  const generateHint = ready
    ? story
      ? 'Turn your idea into a full story.'
      : 'Turn your story into scenes and dialogue.'
    : `${words} of ${needed} words${story ? ' in the premise' : ' in the story'}`;

  const suggestLabel = 'Pick a suggested story';
  const suggestHint = 'Choose from three ideas for this premise.';

  return (
    <div data-art-exclusion className={PAGE_FLUSH}>
      <h2 className="mb-3 text-section font-semibold tracking-[-0.03em]">
        {story ? 'Start the story' : 'Start the script'}
      </h2>
      <div className={`grid gap-3 sm:grid-cols-2 ${onSuggestions ? 'lg:grid-cols-3' : ''}`}>
        <button
          type="button"
          aria-label={writeLabel}
          aria-describedby={`${baseId}-write`}
          disabled={busy}
          onClick={onWrite}
          className={CARD}
        >
          <span className="flex items-center gap-2 text-sm font-medium">
            <FilePenLine size={15} aria-hidden="true" />
            {writeLabel}
          </span>
          <span id={`${baseId}-write`} className="mt-2 block text-sm text-text-muted">
            {writeHint}
          </span>
        </button>

        <button
          type="button"
          aria-label={generateLabel}
          aria-describedby={`${baseId}-generate`}
          disabled={busy || !ready}
          onClick={onGenerate}
          className={CARD}
        >
          <span className="flex items-center gap-2 text-sm font-medium">
            <Sparkles size={15} aria-hidden="true" />
            {generateLabel}
          </span>
          <span id={`${baseId}-generate`} className="mt-2 block text-sm text-text-muted">
            {generateHint}
          </span>
        </button>

        {onSuggestions && (
          <button
            type="button"
            aria-label={suggestLabel}
            aria-describedby={`${baseId}-suggest`}
            disabled={busy || !ready}
            onClick={onSuggestions}
            className={CARD}
          >
            <span className="flex items-center gap-2 text-sm font-medium">
              <Compass size={15} aria-hidden="true" />
              {suggestLabel}
            </span>
            <span id={`${baseId}-suggest`} className="mt-2 block text-sm text-text-muted">
              {suggestHint}
            </span>
          </button>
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
