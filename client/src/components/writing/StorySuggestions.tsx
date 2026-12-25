import { useId, useState, type RefObject } from 'react';
import { Check, ChevronLeft, ChevronRight, Copy, Loader2, Sparkles } from 'lucide-react';
import { Button, IconButton } from '../ui/button';
import { cn } from '../ui/cn';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { useCopied } from './useCopied';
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

const wholeStory = (story: DirectionOption) =>
  [story.title, story.angle || story.summary, story.synopsis, story.payoff].filter(Boolean).join('\n\n');

/** A row of the list. The expanded story shows its angle and how it begins; the others show their titles. */
function Suggestion({ story, expanded, shown, own, onClick }: {
  story: DirectionOption;
  expanded: boolean;
  shown: boolean;
  own: boolean;
  onClick: () => void;
}) {
  const { copied, copy } = useCopied();
  return (
    <div className="group/story relative border-b border-dashed border-subtle transition-colors hover:bg-hover motion-reduce:transition-none">
      <button type="button" aria-label={story.title} aria-expanded={expanded} aria-pressed={shown} onClick={onClick}
        className={cn('block w-full pl-4 pr-12 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus', expanded ? 'story-suggested py-4' : 'py-3')}>
        <span className="block text-writing font-semibold leading-snug">{story.title}</span>
        {expanded && <span className="mt-1 line-clamp-2 text-sm opacity-80">{story.angle || story.summary}</span>}
        {expanded && <span className="mt-2.5 line-clamp-3 text-sm opacity-80">{story.synopsis}</span>}
        {own && <span className="mt-1 block text-sm text-text-muted">In your stories</span>}
      </button>
      <IconButton label={copied ? 'Copied' : `Copy story: ${story.title}`} variant="ghost" onClick={() => void copy(wholeStory(story))}
        className={cn('absolute right-2 size-8', expanded ? 'story-suggested top-2.5' : 'top-2 text-text-muted hover:text-text-primary')}>
        {copied ? <Check aria-hidden="true" className="size-4" /> : <Copy aria-hidden="true" className="size-4" />}
      </IconButton>
    </div>
  );
}

const choice =
  'block w-full rounded-md px-3 py-2 text-left text-sm transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus motion-reduce:transition-none';

/** Takes the expanded story. A story that is already written is only replaced after asking. */
function TakeStory({ written, title, taking, onTake }: {
  written: boolean;
  title: string;
  taking: boolean;
  onTake: (target: 'current' | 'copy') => void;
}) {
  const [asking, setAsking] = useState(false);
  const pick = (target: 'current' | 'copy') => () => {
    setAsking(false);
    onTake(target);
  };
  const name = title.trim() ? `“${title.trim()}”` : 'your story';
  return (
    <div className="flex items-center gap-3">
      {written ? (
        <Popover open={asking} onOpenChange={setAsking}>
          <PopoverTrigger asChild><Button size="lg" loading={taking}>Select</Button></PopoverTrigger>
          <PopoverContent side="bottom" align="start" aria-label="Use this story" className="w-72 p-1.5">
            <button type="button" onClick={pick('current')} className={choice}>
              <span className="block font-medium">Update current story</span>
              <span className="block text-text-muted">Replaces the text of {name}</span>
            </button>
            <button type="button" onClick={pick('copy')} className={choice}>
              <span className="block font-medium">Add as a copy</span>
              <span className="block text-text-muted">Keeps {name} and opens this beside it</span>
            </button>
          </PopoverContent>
        </Popover>
      ) : <Button size="lg" loading={taking} onClick={pick('current')}>Select</Button>}
    </div>
  );
}

/** Three stories in a dashed box beside the title. When closed, a quiet button sits at the top right of the column. */
export function StorySuggestions({
  open,
  suggestions,
  expanded,
  shown,
  own,
  written,
  title,
  taking,
  triggerRef,
  onOpen,
  onHide,
  onExpand,
  onTurn,
  onTake,
}: {
  open: boolean;
  suggestions: ReturnType<typeof useStorySuggestions>;
  expanded?: DirectionOption;
  shown?: DirectionOption;
  /** Titles of the idea's stories: a suggestion that became one says so. */
  own: string[];
  written: boolean;
  /** The title of the writer's own story. */
  title: string;
  taking: boolean;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  onOpen: () => void;
  onHide: () => void;
  onExpand: (story: DirectionOption) => void;
  /** Another set is about to take this one's place. */
  onTurn: () => void;
  onTake: (target: 'current' | 'copy') => void;
}) {
  const listId = useId();
  const { list, stories, position, refresh, ready, isGenerating, error, elapsed, more, cancel, previous, next } = suggestions;
  const turn = (go: () => void) => () => {
    onTurn();
    go();
  };
  if (!open) {
    return (
      // The story's header runs on under this column, and its own buttons must stay in reach.
      <div className="pointer-events-none flex items-start justify-end pt-6 lg:pt-8">
        <button
          ref={triggerRef}
          type="button"
          aria-expanded={false}
          onClick={onOpen}
          className={cn(quietButton, 'pointer-events-auto')}
        >
          <Sparkles aria-hidden="true" className="size-4" />
          Suggest stories
        </button>
      </div>
    );
  }
  return (
    // As tall as its three rows and Select from the start: the rows load as the story first saves, and would push what is below from under a click.
    // Beside the title it hangs from the line above the story, so it has no top edge of its own.
    <section id={listId} ref={list} aria-label="Suggested stories" aria-busy={isGenerating}
      className="flex min-h-80 min-w-0 flex-col self-start rounded-b-[14px] border border-dashed border-control [@container_(max-width:859px)]:rounded-t-[14px] [@container_(min-width:860px)]:border-t-0">
      {stories.map((story) => (
        <Suggestion key={story.title} story={story} expanded={expanded === story} shown={shown === story} own={own.includes(story.title)}
          onClick={() => onExpand(story)} />
      ))}
      {!stories.length && isGenerating && [0, 1, 2].map((row) => (
        <div key={row} aria-hidden="true" className="space-y-2.5 border-b border-dashed border-subtle px-4 py-4">
          <div className="h-3.5 w-2/5 rounded bg-card" />
          <div className="h-3 w-4/5 rounded bg-card" />
        </div>
      ))}
      {!stories.length && !isGenerating && !error && (
        <p className="px-4 pt-4 text-sm text-text-muted">
          {ready ? 'Get three stories written from your idea.' : 'Connect a text model to get three stories from your idea.'}
        </p>
      )}
      {error && !isGenerating && <p role="status" className="px-4 pt-3 text-sm text-warning">{error}</p>}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 pb-4 pt-3.5">
        {expanded && <TakeStory written={written} title={title} taking={taking} onTake={onTake} />}
        <button type="button" disabled={isGenerating || !ready} onClick={() => { onTurn(); void more(); }} className={cn(quietButton, !expanded && 'text-text-primary')}>
          {isGenerating ? <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" /> : !expanded && <Sparkles aria-hidden="true" className="size-4" />}
          {isGenerating ? `Writing three… ${elapsed}s` : !stories.length ? 'Suggest stories' : refresh ?? 'More stories'}
        </button>
        <div className="flex items-center gap-3">
          {isGenerating
            ? <button type="button" onClick={cancel} className={quietButton}>Cancel</button>
            : position && <Pager what="three stories" position={position} onPrevious={turn(previous)} onNext={turn(next)} />}
          <button type="button" disabled={taking} onClick={onHide} className={quietButton}>Hide</button>
        </div>
      </div>
    </section>
  );
}
