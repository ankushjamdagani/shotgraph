import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { IconButton } from '../../ui/button';
import { cn } from '../../ui/cn';
import { Tooltip } from '../../ui/tooltip';

export interface GraphNodeHudProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}

export function GraphNodeHud({ title, onClose, children, className }: GraphNodeHudProps) {
  return (
    <section role="region" aria-label={title} className={cn('w-72 max-w-[calc(100vw-2rem)] rounded-dialog border border-control bg-surface p-3 text-text-primary shadow-dialog', className)}>
      <header className="sticky top-0 z-20 -mx-3 -mt-3 mb-3 flex items-center justify-between gap-2 rounded-t-dialog border-b border-subtle bg-surface/95 px-3 py-2.5 backdrop-blur-xl">
        <h3 className="text-sm font-semibold">{title}</h3>
        <div className="flex gap-1">
          <Tooltip label="Close HUD">
            <IconButton size="icon-sm" label="Close HUD" onClick={onClose}><X /></IconButton>
          </Tooltip>
        </div>
      </header>
      {children}
    </section>
  );
}
