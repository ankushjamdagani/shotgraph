import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { IconButton } from '../../../ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '../../../ui/dropdown-menu';

/** "Camera 2 of 3" with the way to the ones beside it. */
export function VersionBar({ what, number, index, count, note, making, disabled, onStep, list }: {
  what: string;
  /** Its own number, which is never used again and so can run past the count. */
  number: number; index: number; count: number;
  note?: string; making?: string; disabled?: boolean;
  onStep: (by: -1 | 1) => void;
  /** All of them with a picture and their words, behind the number. */
  list?: { items: Array<{ id: string; name: string; words: string; src?: string }>; onPick: (id: string) => void };
}) {
  const place = <>{what} {number}{count > 1 && <span className="text-text-secondary">{number === index + 1 ? ` of ${count}` : ` (${index + 1} of ${count})`}</span>}</>;
  return (
    <div role="group" aria-label={`${what === 'Sketch' ? 'Sketches' : `${what}s`} of this shot`} className="flex h-9 items-center gap-1 rounded-lg border border-subtle bg-surface px-1.5 text-xs max-sm:h-11 max-sm:[&_button]:min-h-11 max-sm:[&_button[aria-label]]:min-w-11 max-sm:text-sm [@container_(min-width:900px)]:absolute [@container_(min-width:900px)]:right-3 [@container_(min-width:900px)]:top-3">
      {count > 1 && <IconButton size="icon-sm" variant="quiet" label={`Previous ${what.toLowerCase()}`} disabled={disabled || index <= 0} onClick={() => onStep(-1)}><ChevronLeft /></IconButton>}
      {list && count > 1 ? <DropdownMenu>
        <DropdownMenuTrigger className="h-7 rounded px-1.5 font-medium tabular-nums text-text-primary hover:bg-hover focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus disabled:opacity-40" disabled={disabled}>{place}</DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-h-[60vh] w-72 overflow-y-auto">
          <DropdownMenuRadioGroup aria-label={`${what}s`} value={list.items[index]?.id} onValueChange={list.onPick}>
            {list.items.map((item) => <DropdownMenuRadioItem key={item.id} value={item.id} className="gap-3">
              <span className="h-10 w-16 shrink-0 overflow-hidden rounded bg-canvas">{item.src && <img alt="" src={item.src} className="size-full object-contain" />}</span>
              <span className="min-w-0"><span className="block font-medium">{item.name}</span><span className="block truncate text-text-secondary">{item.words}</span></span>
            </DropdownMenuRadioItem>)}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu> : <span className="px-1.5 font-medium tabular-nums text-text-primary">{place}</span>}
      {count > 1 && <IconButton size="icon-sm" variant="quiet" label={`Next ${what.toLowerCase()}`} disabled={disabled || index >= count - 1} onClick={() => onStep(1)}><ChevronRight /></IconButton>}
      {note && <span className="truncate pr-1.5 text-text-secondary">{note}</span>}
      {making && <span role="status" className="flex items-center gap-1.5 pr-1.5 text-text-secondary"><Loader2 aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />{making}</span>}
    </div>
  );
}
