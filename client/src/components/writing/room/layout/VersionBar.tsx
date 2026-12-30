import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { IconButton } from '../../../ui/button';

/** "Camera 2 of 3" with the way to the ones beside it. */
export function VersionBar({ what, number, index, count, note, making, disabled, onStep }: {
  what: string;
  /** Its own number, which is never used again and so can run past the count. */
  number: number; index: number; count: number;
  note?: string; making?: string; disabled?: boolean;
  onStep: (by: -1 | 1) => void;
}) {
  return (
    <div role="group" aria-label={`${what === 'Sketch' ? 'Sketches' : `${what}s`} of this shot`} className="flex h-9 items-center gap-1 rounded-lg border border-subtle bg-surface px-1.5 text-xs">
      {count > 1 && <IconButton size="icon-sm" variant="quiet" label={`Previous ${what.toLowerCase()}`} disabled={disabled || index <= 0} onClick={() => onStep(-1)}><ChevronLeft /></IconButton>}
      <span className="px-1.5 font-medium tabular-nums text-text-primary">
        {what} {number}{count > 1 && <span className="text-text-secondary">{number === index + 1 ? ` of ${count}` : ` (${index + 1} of ${count})`}</span>}
      </span>
      {count > 1 && <IconButton size="icon-sm" variant="quiet" label={`Next ${what.toLowerCase()}`} disabled={disabled || index >= count - 1} onClick={() => onStep(1)}><ChevronRight /></IconButton>}
      {note && <span className="pr-1.5 text-text-secondary">{note}</span>}
      {making && <span role="status" className="flex items-center gap-1.5 pr-1.5 text-text-secondary"><Loader2 aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />{making}</span>}
    </div>
  );
}
