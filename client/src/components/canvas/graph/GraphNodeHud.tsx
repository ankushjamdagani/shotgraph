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
      <header className="mb-3 flex items-center justify-between gap-2">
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
