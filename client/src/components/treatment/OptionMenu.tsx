import { useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../ui';
import { cn } from '../ui/cn';

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** A dropdown of suggestions that also takes the user's own words. With `multiple`, it stays open and holds several. */
export function OptionMenu({
  id,
  label,
  options,
  selected,
  multiple = false,
  maxLength,
  onChange,
}: {
  id: string;
  label: string;
  options: readonly string[];
  selected: readonly string[];
  multiple?: boolean;
  maxLength: number;
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  // The user's own entries stay listed while the menu is open, so one cleared by mistake can be chosen again.
  const [own, setOwn] = useState<string[]>([]);
  const listRef = useRef<HTMLDivElement | null>(null);

  const isOwn = (item: string) => !options.some((option) => same(option, item));
  const isSelected = (item: string) => selected.some((other) => same(other, item));
  const listed = [...options, ...own, ...selected.filter((item) => isOwn(item) && !own.some((other) => same(other, item)))];

  const addTyped = () => {
    const parts = (multiple ? typed.split(',') : [typed]).map((part) => part.trim()).filter(Boolean);
    setTyped('');
    if (!parts.length) return;
    if (!multiple) return onChange([parts[0]]);
    const next = [...selected];
    for (const part of parts) if (!next.some((item) => same(item, part))) next.push(part);
    onChange(next);
  };

  const changeOpen = (next: boolean) => {
    if (next) {
      setOwn(selected.filter(isOwn));
      // A single value in the user's own words opens ready to be edited.
      setTyped(multiple ? '' : (selected.find(isOwn) ?? ''));
    } else {
      addTyped();
    }
    setOpen(next);
  };

  const pick = (item: string | undefined) => {
    if (multiple && item) {
      if (isOwn(item)) setOwn((prev) => (prev.some((other) => same(other, item)) ? prev : [...prev, item]));
      onChange(isSelected(item) ? selected.filter((other) => !same(other, item)) : [...selected, item]);
      return;
    }
    setTyped('');
    onChange(item ? [item] : []);
    setOpen(false);
  };

  const moveFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="option"], input')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    event.preventDefault();
    items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  };

  const row = (text: string, active: boolean, choose: () => void) => (
    <button
      key={text}
      type="button"
      role="option"
      aria-selected={active}
      onClick={choose}
      className="relative flex w-full items-center rounded-md py-2 pl-8 pr-3 text-left text-sm outline-none hover:bg-hover focus:bg-hover"
    >
      <span
        aria-hidden="true"
        className={cn(
          'absolute left-2 grid size-3.5 place-items-center',
          multiple && 'rounded-sm border border-control',
          multiple && active && 'border-text-primary bg-text-primary text-surface',
        )}
      >
        {active && <Check className={multiple ? 'size-2.5' : 'size-3.5'} />}
      </span>
      <span className="min-w-0 break-words">{text}</span>
    </button>
  );

  const value = selected.join(', ');
  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-haspopup="listbox"
          title={value || undefined}
          className="flex h-9 w-full min-w-0 items-center justify-between gap-3 text-left text-[13px] font-medium text-text-primary outline-none focus-visible:ring-1 focus-visible:ring-focus"
        >
          <span className="truncate">{value || 'Not set'}</span>
          <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="start"
        sideOffset={5}
        aria-label={label}
        onKeyDown={moveFocus}
        onEscapeKeyDown={() => setTyped('')}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          const list = listRef.current;
          (list?.querySelector<HTMLElement>('[aria-selected="true"]') ?? list?.querySelector<HTMLElement>('button'))?.focus();
        }}
        className="z-[60] w-[max(var(--radix-popover-trigger-width),240px)] p-1"
      >
        <div
          ref={listRef}
          role="listbox"
          aria-label={label}
          aria-multiselectable={multiple || undefined}
          className="max-h-64 overflow-y-auto"
        >
          {!multiple && row('Not set', !selected.length, () => pick(undefined))}
          {listed.map((item) => row(item, isSelected(item), () => pick(item)))}
        </div>
        <div className="mt-1 border-t border-subtle p-1 pt-2">
          <input
            aria-label={multiple ? 'Add your own' : 'Write your own'}
            value={typed}
            maxLength={maxLength}
            placeholder={multiple ? 'Add your own' : 'Write your own'}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
              event.preventDefault();
              addTyped();
              if (!multiple) setOpen(false);
            }}
            className="h-8 w-full rounded-md border border-control bg-transparent px-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus-visible:border-focus"
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}
