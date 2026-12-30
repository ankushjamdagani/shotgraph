import type { ReactNode } from 'react';
import { Button } from '../../../ui/button';
import { usePhone } from '../../../ui/usePhone';

/** Two pictures of one shot side by side, or one over the other on a phone, and what to hold this one against. */
export function CompareView({ left, right, leftName, choices, value, note, extra, onChange, onStop }: {
  left: ReactNode; right: ReactNode; leftName: string; choices: ReadonlyArray<readonly [string, string]>; value: string; note?: string; extra?: ReactNode;
  onChange: (value: string) => void; onStop: () => void;
}) {
  const name = choices.find(([id]) => id === value)?.[1];
  const phone = usePhone();
  const label = 'absolute left-4 top-4 z-10 rounded-md bg-black/75 px-2 py-1 text-xs font-medium text-white';
  if (phone) {
    const box = 'relative h-[min(calc(100vw/var(--shot-ratio,1.78)),34dvh)] bg-canvas';
    return (
      <div data-compare className="bg-app pt-[env(safe-area-inset-top)] text-sm">
        <div className="flex h-14 items-center justify-between pl-4 pr-1.5">
          <h2 className="text-heading font-semibold">{leftName} next to</h2>
          <Button variant="ghost" className="h-11 text-sm" onClick={onStop}>Done</Button>
        </div>
        <div role="group" aria-label={`${leftName} next to`} className="flex gap-1.5 overflow-x-auto px-4 pb-3 [scrollbar-width:none]">
          {choices.map(([id, words]) => (
            <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)}
              className="h-11 shrink-0 grow rounded-md bg-card px-4 font-medium text-text-secondary aria-pressed:bg-text-primary aria-pressed:text-app focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-focus">{words}</button>
          ))}
        </div>
        <div className={box}>{left}<span className={label}>{leftName}</span></div>
        <div className={`${box} mt-1`}>{right}<span className={label}>{name}</span></div>
        {(note || extra) && <div className="flex min-h-11 items-center gap-2 px-4 text-xs text-text-secondary">{note && <p>{note}</p>}{extra}</div>}
      </div>
    );
  }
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
