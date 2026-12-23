import { cn } from '../ui/cn';

export function FocusSuggestions({
  items,
  activeValue,
  activeValues,
  onPick,
}: {
  items: readonly string[];
  activeValue?: string;
  /** For a field that holds several of the items at once. */
  activeValues?: readonly string[];
  onPick: (item: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5 pt-2">
      {items.map((item) => {
        const active = (activeValues ?? [activeValue]).some((value) => value?.toLowerCase() === item.toLowerCase());
        return (
          <button
            key={item}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(item)}
            className={cn(
              'rounded-full border px-2.5 py-1 text-xs transition',
              active
                ? 'border-text-primary bg-card text-text-primary'
                : 'border-subtle text-text-muted hover:border-text-muted hover:text-text-primary',
            )}
          >
            {item}
          </button>
        );
      })}
    </div>
  );
}
