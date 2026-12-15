import type { ReactNode } from 'react';
import { cn } from '../../ui/cn';

export interface GraphNodeHudProps {
  title: string;
  children: ReactNode;
  className?: string;
}

export function GraphNodeHud({ title, children, className }: GraphNodeHudProps) {
  return (
    <section role="region" aria-label={title} className={cn('flex h-full min-h-0 w-full flex-col bg-surface p-3 text-text-primary', className)}>
      <header className="sticky top-0 z-20 -mx-3 -mt-3 mb-3 flex items-center justify-between gap-2 border-b border-subtle bg-surface/95 px-3 py-2.5 backdrop-blur-xl">
        <h3 className="text-sm font-semibold">{title}</h3>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {children}
      </div>
    </section>
  );
}
