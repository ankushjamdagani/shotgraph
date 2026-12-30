import type { ReactNode } from 'react';
import { Button } from '../../../ui/button';

/** The next shot of the film that asks for something. */
export function NextWaiting({ number, label, scene, picture, onSkip }: { number: number; label?: string; /** Only when it is in another scene. */ scene?: number; picture: ReactNode; onSkip: () => void }) {
  return (
    <div className="flex items-center gap-3 pt-1 text-xs">
      <span aria-hidden="true" className="relative h-8 w-14 shrink-0 overflow-hidden rounded bg-canvas">{picture}</span>
      <span className="min-w-0 flex-1"><span className="block text-text-secondary">Next waiting{scene ? `, scene ${scene}` : ''}</span><span className="block truncate font-medium text-text-primary">{number} {label || 'Untitled shot'}</span></span>
      <Button size="sm" variant="ghost" onClick={onSkip}>Skip</Button>
    </div>
  );
}
