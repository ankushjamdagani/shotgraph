import type { ReactNode } from 'react';
import { Button } from '../../../ui/button';

/** Two pictures of one shot side by side, and what to hold this one against. */
export function CompareView({ left, right, leftName, choices, value, note, extra, onChange, onStop }: {
  left: ReactNode; right: ReactNode; leftName: string; choices: ReadonlyArray<readonly [string, string]>; value: string; note?: string; extra?: ReactNode;
  onChange: (value: string) => void; onStop: () => void;
}) {
  const name = choices.find(([id]) => id === value)?.[1];
  const label = 'absolute left-4 top-4 z-10 rounded-md bg-black/75 px-2 py-1 text-xs font-medium text-white';
  return (
    <div className="absolute inset-0 flex flex-col gap-2 bg-canvas px-3 pb-2 pt-16">
      <div role="group" aria-label={`${leftName} next to`} className="flex shrink-0 flex-wrap items-center gap-1.5 text-xs">
        <span className="mr-1 font-medium text-text-primary">{leftName} next to</span>
        {choices.map(([id, words]) => (
          <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)}
            className="h-8 rounded-md bg-card px-3 font-medium text-text-secondary hover:text-text-primary aria-pressed:bg-text-primary aria-pressed:text-app focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-focus">{words}</button>
        ))}
        <Button size="sm" variant="ghost" className="ml-auto" onClick={onStop}>Stop comparing</Button>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-2 gap-2">
        <div className="relative min-h-0 min-w-0">{left}<span className={label}>{leftName}</span></div>
        <div className="relative min-h-0 min-w-0 p-2">{right}<span className={label}>{name}</span></div>
      </div>
      {(note || extra) && <div className="flex min-h-8 shrink-0 items-center gap-2 text-xs text-text-secondary">{note && <p>{note}</p>}{extra}</div>}
    </div>
  );
}
