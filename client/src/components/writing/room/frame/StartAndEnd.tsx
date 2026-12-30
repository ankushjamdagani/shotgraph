import { useRef } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '../../../ui/button';

/** Which end of the shot the picture shows, and what can be done with it. */
export function StartAndEnd({ which, endWanted, busy, onWhich, onAddEnd, onRemoveEnd, onCompare, onImport }: {
  which: 'start' | 'end'; endWanted: boolean; busy: boolean;
  onWhich: (which: 'start' | 'end') => void; onAddEnd: () => void; onRemoveEnd: () => void;
  /** Missing while there is nothing to compare. */
  onCompare?: () => void;
  onImport: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const tab = 'h-7 rounded-md px-3 text-xs font-medium text-text-secondary hover:text-text-primary aria-pressed:bg-text-primary aria-pressed:text-app focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus';
  return (
    <div role="group" aria-label="Frame" className="flex flex-wrap items-center gap-1 rounded-lg border border-subtle bg-surface p-1">
      <button type="button" className={tab} aria-pressed={which === 'start'} onClick={() => onWhich('start')}>How it starts</button>
      {endWanted
        ? <button type="button" className={tab} aria-pressed={which === 'end'} onClick={() => onWhich('end')}>How it ends</button>
        : <Button size="sm" variant="ghost" disabled={busy} onClick={onAddEnd}><Plus aria-hidden />Set how it ends</Button>}
      <span aria-hidden className="mx-1 h-4 w-px bg-border-subtle" />
      {onCompare && <Button size="sm" variant="ghost" onClick={onCompare}>Compare</Button>}
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => input.current?.click()}>Import</Button>
      {endWanted && which === 'end' && <Button size="sm" variant="ghost" disabled={busy} onClick={onRemoveEnd}>Remove</Button>}
      <input hidden ref={input} type="file" aria-label="Import a frame" accept="image/png,image/jpeg,image/webp" onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) onImport(file);
        event.target.value = '';
      }} />
    </div>
  );
}
