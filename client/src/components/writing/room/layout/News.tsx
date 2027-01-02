import { useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger, SheetTitle } from '../../../ui/popover';
import { orderNews, type NewsItem } from './newsOrder';

export type { NewsItem };

/**
 * Status notes under the panel's fields: one sentence with its actions, the most urgent first,
 * and "N more" that opens the rest.
 */
export function News({ items }: { items: readonly NewsItem[] }) {
  const [open, setOpen] = useState(false);
  const ordered = orderNews(items);
  if (!ordered.length) return null;

  const first = ordered[0]!;
  const restCount = ordered.length - 1;

  return (
    <div className="space-y-2 border-t border-subtle pt-3 text-xs leading-relaxed">
      <div role={first.alert ? 'alert' : 'note'} className="space-y-1.5">
        <p className={first.alert ? 'font-medium text-danger' : 'text-text-secondary'}>
          {first.title}
        </p>
        {first.children && <div className="text-text-secondary">{first.children}</div>}
        {(first.actions || restCount > 0) && (
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {first.actions}
            {restCount > 0 && (
              <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className="text-xs font-medium text-text-muted underline underline-offset-4 hover:text-text-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus"
                  >
                    {restCount} more
                  </button>
                </PopoverTrigger>
                <PopoverContent
                  sheet
                  side="bottom"
                  align="start"
                  aria-label="More status"
                  className="max-h-[min(70vh,var(--radix-popover-content-available-height))] w-[22rem] divide-y divide-subtle overflow-y-auto p-0"
                  onClick={(event) => {
                    const pressed = (event.target as Element).closest('button');
                    if (pressed && !pressed.closest('[data-stays]')) setOpen(false);
                  }}
                >
                  <SheetTitle>Status</SheetTitle>
                  {ordered.slice(1).map((item) => (
                    <section key={item.id} role={item.alert ? 'alert' : 'note'} className="space-y-2 p-4 text-xs">
                      <p className={item.alert ? 'font-semibold text-danger' : 'font-semibold text-text-primary'}>
                        {item.title}
                      </p>
                      {item.children && <div className="text-text-secondary">{item.children}</div>}
                      {item.actions && <div className="flex flex-wrap gap-2">{item.actions}</div>}
                    </section>
                  ))}
                </PopoverContent>
              </Popover>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
