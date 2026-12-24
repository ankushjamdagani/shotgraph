import { useState } from 'react';
import { cn } from '../ui/cn';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { quietButton } from './StorySuggestions';

/** A quiet sign that the idea moved on after this story was written. Opens what changed and what to do about it. */
export function IdeaChanged({ reason, onReview, onKeep }: { reason?: string; onReview: () => void; onKeep: () => void }) {
  const [open, setOpen] = useState(false);
  // This page calls the pitch the premise.
  const changed = /^Idea changed: (.+)$/.exec(reason ?? '')?.[1].replace(/\bPitch\b/, 'Premise');
  const choose = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className={cn(quietButton, 'shrink-0 whitespace-nowrap text-text-primary')}>
          <span aria-hidden="true" className="size-[7px] rounded-full bg-warning" />
          Idea changed
        </button>
      </PopoverTrigger>
      <PopoverContent side="bottom" className="w-80 p-4 text-sm">
        <p className="text-text-muted">Changed since this story was written</p>
        <p className="mb-3 mt-1">{changed ?? 'The idea'}</p>
        <div className="flex flex-wrap items-center gap-4">
          <button type="button" onClick={choose(onReview)}
            className="inline-flex min-h-9 items-center rounded-lg border border-control px-3 transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus motion-reduce:transition-none">
            Suggest a revision
          </button>
          <button type="button" onClick={choose(onKeep)} className={quietButton}>Keep story</button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
