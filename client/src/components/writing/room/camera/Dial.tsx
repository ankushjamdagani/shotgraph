import { useEffect, useRef } from 'react';
import { cn } from '../../../ui/cn';
import { withValue, type Stop } from './dials';

/** Named stops on a scale over the foot of the picture. It snaps: between two stops is what dragging the picture is for. */
export function Dial({ label, value, stops, add, disabled, onChange }: {
  label: string; value: string | undefined; stops: readonly Stop[]; disabled?: boolean; onChange: (value: string) => void;
  /** Stands after the last stop. The slider never lands on it, so nothing is added by sliding too far. */
  add?: { label: string; onAdd: () => void };
}) {
  const shown = withValue(stops, value);
  const at = shown.findIndex(([id]) => id === value);
  const columns = shown.length + (add ? 1 : 0), grid = { gridTemplateColumns: `repeat(${columns}, 1fr)` };
  const scale = useRef<HTMLFieldSetElement>(null);
  // Where the scale is wider than its place, the stop it is at stays in the middle.
  useEffect(() => {
    const around = scale.current?.parentElement;
    if (around) around.scrollLeft = (Math.max(0, at) + 0.5) * (scale.current!.scrollWidth / columns) - around.clientWidth / 2;
  }, [at, columns, label]);
  return (
    <fieldset ref={scale} disabled={disabled} className="relative min-w-full px-2 disabled:opacity-50" style={{ width: columns * 76 }}>
      <legend className="sr-only">{label}</legend>
      <div aria-hidden="true" className="relative grid h-7 items-end" style={grid}>
        {shown.map(([id], index) => (
          <span key={id} className="relative flex h-full items-end justify-center">
            {index > 0 && [20, 40, 60, 80].map((left) => <span key={left} className="absolute bottom-0 h-2 w-px bg-white/40" style={{ left: `calc(${left - 50}%)` }} />)}
            <span className={cn('h-4 w-0.5', index === at ? 'bg-white' : 'bg-white/70')} />
            {index === at && <span className="absolute top-0 size-0 border-x-[6px] border-t-[8px] border-x-transparent border-t-white" />}
          </span>
        ))}
      </div>
      <input type="range" aria-label={label} min={0} max={shown.length - 1} step={1} value={Math.max(0, at)} aria-valuetext={shown[at]?.[1] ?? 'Not set'}
        onChange={(event) => onChange(shown[event.target.valueAsNumber][0])}
        className="peer absolute left-0 top-0 h-7 cursor-pointer opacity-0" style={{ width: `${(shown.length / columns) * 100}%` }} />
      <div className="grid rounded peer-focus-visible:outline peer-focus-visible:outline-1 peer-focus-visible:outline-white" style={grid}>
        {shown.map(([id, name]) => (
          <button key={id} type="button" tabIndex={-1} aria-pressed={id === value} onClick={() => onChange(id)}
            className="min-h-8 px-0.5 text-center phone:min-h-11 text-xs leading-tight text-white/80 hover:text-white aria-pressed:text-sm aria-pressed:font-semibold aria-pressed:text-white">{name}</button>
        ))}
        {add && <button type="button" onClick={add.onAdd} className="min-h-8 rounded px-0.5 text-center text-xs font-medium leading-tight text-white/80 hover:text-white phone:min-h-11 focus-visible:outline focus-visible:outline-1 focus-visible:outline-white">+ {add.label}</button>}
      </div>
    </fieldset>
  );
}

/** A short row of choices in the panel. */
export function Chips({ label, value, options, disabled, onChange }: {
  label: string; value: string | undefined; options: readonly Stop[]; disabled?: boolean; onChange: (value: string) => void;
}) {
  return (
    <fieldset disabled={disabled}>
      <legend className="mb-2 text-xs text-text-secondary">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {withValue(options, value).map(([id, name]) => (
          <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)}
            className="h-8 rounded-md bg-card px-3 text-xs phone:px-4 phone:text-sm font-medium text-text-secondary transition-colors duration-fast hover:text-text-primary disabled:opacity-50 aria-pressed:bg-text-primary aria-pressed:text-app focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-focus">{name}</button>
        ))}
      </div>
    </fieldset>
  );
}
