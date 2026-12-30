import { useState } from 'react';
import { Button } from '../../../ui/button';
import type { LastingWords } from './useTakeWords';

const field = 'mt-2 block w-full resize-none rounded-md border border-control bg-surface p-3 font-normal [field-sizing:content] focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus';
const SOUND: Record<string, string> = { action: 'Action', dialogue: 'Line', silence: 'Pause' };

/** One box at a time: first what every take is told, then what the next one should do differently. */
export function AskForTake({ lasting, note, onNote, again, early }: {
  lasting: LastingWords; note: string; onNote: (note: string) => void;
  /** There is a take to do differently. */
  again: boolean;
  /** No take can be made yet. */
  early?: boolean;
}) {
  const [changing, setChanging] = useState(false);
  const { words, setWords, planned, sounds, toggle, gone, error, retry } = lasting;
  const every = <textarea rows={2} maxLength={2000} autoFocus={changing} aria-label={again ? 'For every take' : undefined} placeholder={early ? 'You can write this now. It is kept.' : 'Anything the plan does not say'}
    value={words} onChange={(event) => setWords(event.target.value)} className={field} />;
  return <>
    {again ? <div className="space-y-2">
      <label className="block font-semibold">What should be different?
        <textarea rows={2} maxLength={1000} placeholder="Optional" value={note} onChange={(event) => onNote(event.target.value)} className={field} />
      </label>
      <p className="text-xs text-text-secondary">Only for the next take.{words && !changing && <> For every take: “{words}”</>}{' '}
        <button type="button" className="font-semibold text-text-primary underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus" onClick={() => setChanging(!changing)}>
          {changing ? 'Done' : words ? 'Change' : 'Add words for every take'}</button></p>
      {changing && every}
    </div> : <div className="space-y-2">
      <label className="block font-semibold">What happens?{every}</label>
      <p className="text-xs text-text-secondary">Added to the plan, and sent with every take.</p>
      {planned && <p className="text-xs text-text-secondary">The plan says: {planned}</p>}
    </div>}
    {error && <p role="alert" className="text-xs text-danger">{error} <button type="button" className="underline" onClick={() => void retry()}>Retry</button></p>}
    {(sounds.length > 0 || gone > 0) && <fieldset className="space-y-2">
      <legend className="font-semibold">Timed into this take</legend>
      {sounds.map(({ id, kind, text, detail, on }) => (
        <label key={id} className="flex items-start gap-2.5">
          <input type="checkbox" checked={on} onChange={(event) => toggle(id, event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--text-primary)]" />
          <span className="min-w-0"><span className="text-text-secondary">{SOUND[kind] ?? 'Sound'}</span> {text}{detail && <span className="text-text-secondary"> ({detail})</span>}</span>
        </label>
      ))}
      {gone > 0 && <p role="note" className="text-xs text-text-secondary">{gone === 1 ? 'One is' : `${gone} are`} no longer in the script, and not sent.</p>}
    </fieldset>}
  </>;
}

/** A number that gives the same take again, for a model that takes one. */
export function SeedChoice({ seed, disabled, onChange }: { seed?: number; disabled?: boolean; onChange: (seed?: number) => void }) {
  return (
    <label className="block min-w-0 text-text-secondary">Seed
      <span className="mt-1 flex h-9 items-center rounded-md border border-control bg-surface text-text-primary focus-within:outline focus-within:outline-1 focus-within:outline-focus">
        <input type="number" min={0} step={1} placeholder="New each time" value={seed ?? ''} disabled={disabled} className="h-full w-full min-w-0 bg-transparent px-3 outline-none"
          onChange={(event) => onChange(event.target.value === '' || !Number.isSafeInteger(event.target.valueAsNumber) || event.target.valueAsNumber < 0 ? undefined : event.target.valueAsNumber)} />
        {seed !== undefined && <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onChange(undefined)}>Clear</Button>}
      </span>
    </label>
  );
}
