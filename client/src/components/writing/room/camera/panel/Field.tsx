import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Diamond } from 'lucide-react';
import type { SnapOptions, SnapVariant } from '../stage/stageEngine';

export function Field({
  id,
  label,
  value,
  open,
  onToggle,
  changes,
  onNextMark,
  planDiffers,
  onUsePlan,
  children,
}: {
  id: string;
  label: string;
  value: string;
  open: boolean;
  onToggle: (id: string) => void;
  changes?: boolean;
  onNextMark?: () => void;
  planDiffers?: string;
  onUsePlan?: () => void;
  children: ReactNode;
}) {
  return (
    <div data-camera-field={label} className="border-b border-subtle py-1">
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => onToggle(id)}
          className="flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded px-1.5 text-left text-xs hover:bg-hover focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus"
        >
          <span className="w-20 shrink-0 text-text-muted">{label}</span>
          <span className="min-w-0 flex-1 truncate font-medium text-text-primary">{value}</span>
          <ChevronDown aria-hidden className={`size-3.5 shrink-0 text-text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        {changes && onNextMark && (
          <button
            type="button"
            title={`${label} changes during the shot. Go to the next mark`}
            aria-label={`${label} changes during the shot. Go to the next mark`}
            onClick={onNextMark}
            className="grid size-7 shrink-0 place-items-center rounded text-text-secondary hover:bg-hover hover:text-text-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus"
          >
            <Diamond className="size-3 fill-current" />
          </button>
        )}
      </div>
      {planDiffers && onUsePlan && (
        <div className="px-1.5 pb-1">
          <button
            type="button"
            onClick={onUsePlan}
            className="text-xs text-warning underline underline-offset-4 hover:text-text-primary"
          >
            Plan: {planDiffers}
          </button>
        </div>
      )}
      {open && (
        <div className="mt-1.5 mb-2 rounded-lg border border-subtle bg-surface p-2.5 text-xs">
          {children}
        </div>
      )}
    </div>
  );
}

export interface SnapChoice {
  id: string;
  label: string;
  active?: boolean;
  planned?: boolean;
  variant: SnapVariant;
}

export function SnapTiles({
  choices,
  snap,
  disabled,
  onPick,
}: {
  choices: readonly SnapChoice[];
  snap: (variants: readonly SnapVariant[], options: SnapOptions) => () => void;
  disabled?: boolean;
  onPick: (id: string) => void;
}) {
  const [urls, setUrls] = useState<Record<string, string | null>>({});

  // Which choices there are, and what each of them would show. The second changes with every move of the camera.
  const variantKey = choices.map((c) => c.variant.key).join('|');
  const shows = JSON.stringify(choices.map(({ variant }) => [variant.trajectory?.keyframes, variant.object, variant.light, variant.rider]));
  const drawnKey = useRef('');
  useEffect(() => {
    const anew = drawnKey.current !== variantKey;
    if (anew) setUrls({});
    let abort: (() => void) | undefined;
    const controller = new AbortController();
    const draw = () => {
      drawnKey.current = variantKey;
      abort = snap(choices.map((c) => c.variant), {
        width: 320,
        signal: controller.signal,
        onReady: (key, dataUrl) => setUrls((prev) => ({ ...prev, [key]: dataUrl ?? null })),
      });
    };
    // While the camera is being moved the old pictures stay, and new ones are drawn once it rests.
    const rest = anew ? undefined : setTimeout(draw, 300);
    if (anew) draw();
    return () => {
      clearTimeout(rest);
      controller.abort();
      abort?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variantKey, shows, snap]);

  return (
    <div className="grid grid-cols-3 gap-2 phone:flex phone:overflow-x-auto phone:pb-1">
      {choices.map((choice) => {
        const src = urls[choice.variant.key];
        return (
          <button
            key={choice.id}
            type="button"
            disabled={disabled}
            aria-pressed={choice.active}
            onClick={() => onPick(choice.id)}
            className="group flex shrink-0 flex-col gap-1 rounded-md p-0.5 text-left text-xs text-text-secondary hover:text-text-primary disabled:opacity-40 aria-pressed:font-semibold aria-pressed:text-text-primary phone:w-28 focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus"
          >
            <span
              className={`relative block aspect-[var(--shot-ratio,1.78)] w-full overflow-hidden rounded bg-card ${
                choice.active ? 'ring-2 ring-text-primary' : 'ring-1 ring-subtle group-hover:ring-control'
              }`}
            >
              {src ? (
                <img src={src} alt="" className="size-full object-cover" />
              ) : (
                <span className="grid size-full place-items-center px-1 text-center text-xs text-text-muted">
                  {src === null ? choice.label : ''}
                </span>
              )}
            </span>
            <span className="flex items-center justify-between gap-1 leading-tight">
              <span className="truncate">{choice.label}</span>
              {choice.planned && <span className="shrink-0 text-xs text-warning">Plan</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Number input that commits on Enter or blur. */
export function CommitNumber({
  label,
  value,
  min,
  max,
  step = 0.1,
  disabled,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  onCommit: (next: number) => void;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText(String(value)); }, [value]);

  const commit = () => {
    const parsed = Number(text);
    if (!Number.isFinite(parsed)) {
      setText(String(value));
      return;
    }
    const clamped = Math.min(max, Math.max(min, parsed));
    setText(String(clamped));
    if (clamped !== value) onCommit(clamped);
  };

  return (
    <label className="flex flex-1 flex-col gap-1 text-xs text-text-muted">
      <span>{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={text}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          }
        }}
        className="h-8 w-full min-w-0 rounded border border-control bg-card px-2 font-mono text-xs tabular-nums text-text-primary disabled:opacity-50"
      />
    </label>
  );
}
