import { Children, isValidElement, useState, type ReactNode } from 'react';
import { Info, TriangleAlert } from 'lucide-react';
import { cn } from '../../../ui/cn';
import { Popover, PopoverContent, PopoverTrigger, SheetTitle } from '../../../ui/popover';
import type { NoteProps } from './Note';

const count = (number: number, word: string) => `${number} ${word}${number === 1 ? '' : 's'}`;

/**
 * Everything there is to know about this shot, behind one icon on its picture. Its children are `Note`s, straight inside it and not in a
 * fragment. Without any there is no icon. It is red when one of them (`alert`) has to be put right before going on.
 */
export function Warnings({ children, open: shown, onOpenChange }: { children: ReactNode; /** For a button elsewhere that opens it. */ open?: boolean; onOpenChange?: (open: boolean) => void }) {
  const [own, setOwn] = useState(false);
  const open = shown ?? own, setOpen = onOpenChange ?? setOwn;
  const notes = Children.toArray(children).filter(isValidElement<NoteProps>);
  if (!notes.length) return null;
  const blocks = notes.some(({ props }) => props.alert), calm = notes.every(({ props }) => props.calm);
  const label = count(notes.length, calm ? 'note' : 'warning');
  const Icon = calm ? Info : TriangleAlert;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger aria-label={label} className="flex h-9 items-center gap-1.5 rounded-lg border border-subtle bg-surface px-2.5 text-xs font-semibold text-text-primary hover:bg-hover phone:h-11 phone:px-3.5 phone:text-sm focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus">
        <Icon aria-hidden className={cn('size-4', !calm && (blocks ? 'text-danger' : 'text-warning'))} />{notes.length}
      </PopoverTrigger>
      <span role="status" className="sr-only">{label}</span>
      <PopoverContent sheet side="bottom" align="start" aria-label={calm ? 'Notes' : 'Warnings'}
        className="max-h-[min(70vh,var(--radix-popover-content-available-height))] w-[22rem] divide-y divide-subtle overflow-y-auto [&>section]:rounded-none [&>section]:border-x-0 [&>section]:border-b-0 [&>section]:border-subtle [&>section]:p-4 [&>section:first-of-type]:border-t-0"
        // What was pressed shows in the picture or the panel, so the list gets out of its way.
        onClick={(event) => { const pressed = (event.target as Element).closest('button'); if (pressed && !pressed.closest('[data-stays]')) setOpen(false); }}>
        <SheetTitle>{label}</SheetTitle>
        {notes}
      </PopoverContent>
    </Popover>
  );
}
