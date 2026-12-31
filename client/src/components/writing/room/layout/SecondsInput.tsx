import { Minus, Plus } from 'lucide-react';
import { IconButton } from '../../../ui/button';
import { cn } from '../../../ui/cn';

/** How long the shot is, with a button on each side for half a second. */
export function SecondsInput({ id, value, disabled, className, onStep, onChange }: {
  id: string; value: number | undefined; disabled?: boolean; className?: string; onStep: (by: number) => void; onChange: (value: number) => void;
}) {
  return (
    <div className={cn('flex h-9 items-center rounded-md border border-control bg-surface', className)}>
      <IconButton size="icon-sm" variant="quiet" label="Shorter" disabled={disabled || (value ?? 4) <= 0.5} onClick={() => onStep(-0.5)}><Minus /></IconButton>
      <input id={id} type="number" min="0.1" max="300" step="0.1" value={value ?? ''} disabled={disabled} onChange={(event) => onChange(event.target.valueAsNumber)}
        className="h-full w-0 min-w-0 flex-1 bg-transparent text-center tabular-nums outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none" />
      <IconButton size="icon-sm" variant="quiet" label="Longer" disabled={disabled || (value ?? 4) >= 300} onClick={() => onStep(0.5)}><Plus /></IconButton>
    </div>
  );
}
