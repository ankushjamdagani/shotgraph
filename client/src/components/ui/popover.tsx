import * as React from 'react';
import { Popover as Primitive } from 'radix-ui';
import { Button } from './button';
import { cn } from './cn';

export const Popover = Primitive.Root;
export const PopoverTrigger = Primitive.Trigger;
export const PopoverAnchor = Primitive.Anchor;

/** Floating panel with the same surface as menus and tooltips: subtle border, dialog shadow, enter motion. With `sheet` it comes up from the foot of a phone. */
export function PopoverContent({
  className,
  side = 'top',
  align = 'end',
  sideOffset = 8,
  collisionPadding = 12,
  sheet,
  ...props
}: React.ComponentProps<typeof Primitive.Content> & { sheet?: boolean }) {
  return (
    <Primitive.Portal>
      <Primitive.Content
        data-sheet={sheet || undefined}
        side={side}
        align={align}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn(
          'z-50 max-w-[calc(100vw-24px)] rounded-lg border border-subtle bg-surface text-text-primary shadow-dialog outline-none data-[state=open]:animate-enter motion-reduce:animate-none',
          className,
        )}
        {...props}
      />
    </Primitive.Portal>
  );
}

/** What a sheet is about and the way out of it. Beside its button, a popover needs neither. */
export function SheetTitle({ children, always }: { children: React.ReactNode; always?: boolean }) {
  return (
    <div className={cn('flex min-h-11 items-center justify-between gap-3 pl-1', !always && 'sm:hidden')}>
      <h2 className="min-w-0 truncate text-heading font-semibold">{children}</h2>
      <Primitive.Close asChild><Button variant="ghost" className="h-11 text-sm">Done</Button></Primitive.Close>
    </div>
  );
}
