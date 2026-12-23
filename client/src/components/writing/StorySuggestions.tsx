import { ChevronLeft, ChevronRight, Loader2, Sparkles } from 'lucide-react';
import { cn } from '../ui/cn';
import type { useStorySuggestions } from './useStorySuggestions';
import type { DirectionOption } from './useStoryDirections';

export const quietButton =
  'inline-flex min-h-9 items-center gap-2 rounded text-sm text-text-muted transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-60 motion-reduce:transition-none';
const arrow = `${quietButton} w-8 justify-center`;

export function Pager({ what, position, onPrevious, onNext }: { what: string; position: string; onPrevious: () => void; onNext: () => void }) {
  return (
    <div className="-ml-2 flex items-center whitespace-nowrap text-sm tabular-nums text-text-muted">
      <button type="button" aria-label={`Previous ${what}`} onClick={onPrevious} className={arrow}><ChevronLeft aria-hidden="true" className="size-4" /></button>
      <span aria-live="polite">{position}</span>
      <button type="button" aria-label={`Next ${what}`} onClick={onNext} className={arrow}><ChevronRight aria-hidden="true" className="size-4" /></button>
    </div>
  );
}

/** Three stories beside the title. Clicking one shows it on the page, in place of the writer's own. */
export function StorySuggestions({ suggestions, shown, own, written, onShow }: {
  suggestions: ReturnType<typeof useStorySuggestions>;
  shown?: DirectionOption;
  /** Titles of the idea's stories: a suggestion that became one says so. */
  own: string[];
  written: boolean;
  onShow: (story: DirectionOption | undefined) => void;
}) {
  const { list, stories, position, refresh, ready, isGenerating, error, elapsed, more, cancel, previous, next } = suggestions;
  const turn = (go: () => void) => () => {
    onShow(undefined);
    go();
  };
  return (
    // As tall as its three rows from the start: they load as the story first saves, and would push what is below from under a click.
    <section ref={list} aria-label="Suggested stories" aria-busy={isGenerating} className="-ml-3 min-h-64 min-w-0">
      <h3 className="px-3 pb-1.5 pt-2 text-sm font-medium">{written ? 'Suggested stories' : 'Start from a suggested story'}</h3>
      {stories.map((story) => {
        const on = shown === story;
        return (
          <button key={story.title} type="button" aria-pressed={on} onClick={() => onShow(on ? undefined : story)}
            className={cn(
              'block w-full rounded-lg px-3 py-1.5 text-left transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus motion-reduce:transition-none',
              on && 'bg-card',
            )}>
            <span className="story-suggested block text-writing font-medium">{story.title}</span>
            <span className="line-clamp-2 text-sm text-text-muted">{own.includes(story.title) ? 'In your stories' : story.angle || story.summary}</span>
          </button>
        );
      })}
      {!stories.length && isGenerating && [0, 1, 2].map((row) => (
        <div key={row} aria-hidden="true" className="space-y-2.5 px-3 py-3">
          <div className="h-3.5 w-2/5 rounded bg-card" />
          <div className="h-3 w-4/5 rounded bg-card" />
        </div>
      ))}
      {!stories.length && !isGenerating && !error && !ready && (
        <p className="px-3 text-sm text-text-muted">Connect a text model to get three stories from your idea.</p>
      )}
      {error && !isGenerating && <p role="status" className="px-3 py-1 text-sm text-warning">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-x-4 px-3">
        <button type="button" disabled={isGenerating || !ready} onClick={() => { onShow(undefined); void more(); }} className={cn(quietButton, 'text-text-primary')}>
          {isGenerating ? <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" /> : <Sparkles aria-hidden="true" className="size-4" />}
          {isGenerating ? `Writing three… ${elapsed}s` : !stories.length ? 'Suggest stories' : refresh ?? 'More stories'}
        </button>
        {isGenerating
          ? <button type="button" onClick={cancel} className={quietButton}>Cancel</button>
          : position && <Pager what="three stories" position={position} onPrevious={turn(previous)} onNext={turn(next)} />}
      </div>
    </section>
  );
}
