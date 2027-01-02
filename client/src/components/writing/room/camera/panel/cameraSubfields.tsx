import { useEffect, useRef, useState } from 'react';
import { cameraMoveWords } from '../../../../../../../server/src/domain/previs/cameraWords';
import type { CameraPath, CameraKeyframe } from '../../../../../../../server/src/domain/previs/camera';
import type { RehearsalMove } from '../../../../../../../server/src/domain/rehearsalIntent';
import type { PrevisLayout } from '../../../../../../../server/src/services/previsLayout';
import { Button } from '../../../../ui/button';
import { simplifyCameraPath } from '../../../../canvas/hud/simplifyCameraPath';
import { clampLensMm, HAS_AMOUNT, MOVE_GROUPS } from '../dials';
import { CommitNumber, Field } from './Field';

const LENS_STOPS = [14, 24, 35, 50, 85, 135] as const;
const LOG_MIN = Math.log(14);
const LOG_MAX = Math.log(135);
const mmToSlider = (mm: number) => Math.max(0, Math.min(1, (Math.log(Math.max(14, Math.min(135, mm))) - LOG_MIN) / (LOG_MAX - LOG_MIN)));
const sliderToMm = (t: number) => Math.round(Math.exp(LOG_MIN + t * (LOG_MAX - LOG_MIN)));
const lensKind = (mm: number) => (mm < 28 ? 'Wide' : mm <= 60 ? 'Normal' : 'Long');

export function LensField({
  currentMm,
  lens,
  aspect,
  fov,
  planLens,
  subjectName,
  open,
  changes,
  busy,
  onToggle,
  onNextMark,
  onApplyLens,
}: {
  currentMm: number;
  /** As it is stored, which the plan is compared with. */
  lens: string;
  aspect: number;
  fov: number;
  planLens?: string;
  subjectName: string;
  open: boolean;
  changes: boolean;
  busy: boolean;
  onToggle: (id: string) => void;
  onNextMark: () => void;
  onApplyLens: (mm: number, zoomOnly: boolean) => void;
}) {
  const [zoomOnly, setZoomOnly] = useState(false);
  const mmOf = (label?: string) => Number(label?.match(/\d+/)?.[0]) || undefined;
  // What it takes in, seen from above.
  const half = Math.tan((fov * Math.PI) / 360) * aspect;
  const [side, far] = half > 1.5 ? [42, 42 / half] : [28 * half, 28];

  return (
    <Field
      id="lens"
      label="Lens"
      value={`${currentMm} mm, ${lensKind(currentMm)}`}
      open={open}
      onToggle={onToggle}
      changes={changes}
      onNextMark={onNextMark}
      planDiffers={mmOf(planLens) && mmOf(lens) !== mmOf(planLens) ? `${mmOf(planLens)} mm` : undefined}
      onUsePlan={() => {
        const m = Number(planLens?.match(/\d+/)?.[0]);
        if (Number.isFinite(m)) onApplyLens(m, zoomOnly);
      }}
    >
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <CommitNumber label="Focal length (mm)" value={currentMm} min={8} max={300} step={1} disabled={busy} onCommit={(v) => onApplyLens(clampLensMm(v), zoomOnly)} />
          <svg aria-hidden viewBox="0 0 92 36" className="h-9 w-[92px] shrink-0 text-text-secondary">
            <path d={`M46 34 L${46 - side} ${34 - far} H${46 + side} Z`} fill="currentColor" fillOpacity=".16" stroke="currentColor" />
          </svg>
        </div>
        <div className="space-y-1">
          <input
            type="range"
            aria-label="Lens focal length"
            min={0}
            max={1}
            step={0.005}
            value={mmToSlider(currentMm)}
            disabled={busy}
            onChange={(e) => onApplyLens(sliderToMm(e.target.valueAsNumber), zoomOnly)}
            className="w-full accent-text-primary"
          />
          <div className="flex justify-between text-xs text-text-muted">
            {LENS_STOPS.map((stop) => (
              <button key={stop} type="button" onClick={() => onApplyLens(stop, zoomOnly)} className="hover:text-text-primary">
                {stop}
              </button>
            ))}
          </div>
        </div>
        <div className="flex gap-1.5">
          {([[false, `Keep ${subjectName}’s size`], [true, 'Zoom']] as const).map(([val, label]) => (
            <button
              key={label}
              type="button"
              aria-pressed={zoomOnly === val}
              onClick={() => setZoomOnly(val)}
              className="h-7 flex-1 rounded bg-card px-2 text-xs text-text-secondary aria-pressed:bg-text-primary aria-pressed:text-app"
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </Field>
  );
}

export function MoveField({
  ownMove,
  parsedMove,
  keyframes,
  framing,
  open,
  busy,
  pending,
  onToggle,
  onChangePath,
  onSetMoveType,
  onEditFraming,
  onHoverMove,
}: {
  ownMove?: CameraPath;
  parsedMove: RehearsalMove;
  keyframes: readonly CameraKeyframe[];
  framing: PrevisLayout['camera'];
  open: boolean;
  busy: boolean;
  pending: boolean;
  onToggle: (id: string) => void;
  onChangePath: (path?: CameraPath) => void;
  onSetMoveType: (move: RehearsalMove) => void;
  onEditFraming: (patch: Partial<NonNullable<PrevisLayout['camera']>>) => void;
  onHoverMove: (move: RehearsalMove | undefined) => void;
}) {
  const hoverTimer = useRef<number | undefined>(undefined);
  const stop = useRef(onHoverMove);
  stop.current = onHoverMove;
  useEffect(() => () => {
    window.clearTimeout(hoverTimer.current);
    stop.current(undefined);
  }, []);

  const startHover = (move: RehearsalMove) => {
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => onHoverMove(move), 200);
  };
  const stopHover = () => {
    window.clearTimeout(hoverTimer.current);
    onHoverMove(undefined);
  };

  const moveLabel = ownMove
    ? 'Custom path'
    : (MOVE_GROUPS.flatMap((g) => g.moves).find(([id]) => id === parsedMove)?.[1] ?? parsedMove);

  return (
    <Field id="move" label="Movement" value={moveLabel} open={open} onToggle={onToggle}>
      {ownMove ? (
        <div className="space-y-2.5">
          <p className="text-text-secondary">{cameraMoveWords([...keyframes])}</p>
          <div className="grid grid-cols-2 gap-1.5">
            {([['linear', 'Even'], ['smooth', 'Smooth']] as const).map(([easing, label]) => (
              <button
                key={easing}
                type="button"
                disabled={pending}
                aria-pressed={ownMove.easing === easing}
                onClick={() => onChangePath({ ...ownMove, easing })}
                className="h-8 rounded bg-card px-2 text-xs text-text-secondary aria-pressed:bg-text-primary aria-pressed:text-app"
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" disabled={pending || ownMove.keys.length < 3} onClick={() => onChangePath({ ...simplifyCameraPath(ownMove, 6), easing: 'smooth' })}>
              Make it smoother
            </Button>
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => onChangePath()}>
              Use a simple move
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {MOVE_GROUPS.map((group) => (
            <div key={group.label} className="space-y-1">
              <div className="text-xs font-medium text-text-muted">{group.label}</div>
              <div className="flex flex-wrap gap-1">
                {group.moves.map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    disabled={busy}
                    aria-pressed={parsedMove === id}
                    onPointerEnter={() => startHover(id)}
                    onPointerLeave={stopHover}
                    onFocus={() => startHover(id)}
                    onBlur={stopHover}
                    onClick={() => { stopHover(); onSetMoveType(id); }}
                    className="h-7 rounded bg-card px-2.5 text-xs text-text-secondary hover:text-text-primary aria-pressed:bg-text-primary aria-pressed:text-app"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          ))}
          {framing && HAS_AMOUNT.has(parsedMove) && (
            <div className="flex items-center justify-between gap-2 border-t border-subtle pt-2">
              <span className="text-text-muted">How far</span>
              <div className="flex gap-1">
                {([['little', 'A little'], [undefined, 'Some'], ['lot', 'A lot']] as const).map(([val, label]) => (
                  <button
                    key={label}
                    type="button"
                    disabled={busy}
                    aria-pressed={(framing.amount ?? undefined) === val}
                    onClick={() => onEditFraming({ amount: val })}
                    className="h-7 rounded bg-card px-2 text-xs text-text-secondary aria-pressed:bg-text-primary aria-pressed:text-app"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </Field>
  );
}
