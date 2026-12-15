import * as React from 'react';
import { Popover as Primitive } from 'radix-ui';
import { cn } from './cn';

export const Popover = Primitive.Root;
export const PopoverTrigger = Primitive.Trigger;
export const PopoverAnchor = Primitive.Anchor;

/** Floating panel with the same surface as menus and tooltips: subtle border, dialog shadow, enter motion. */
export function PopoverContent({
  className,
  side = 'top',
  align = 'end',
  sideOffset = 8,
  collisionPadding = 12,
  ...props
}: React.ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Content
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
