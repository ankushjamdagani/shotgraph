import type { PrevisLayout } from '../../../../../../server/src/services/previsLayout';
import type { ShotType } from '../../../../../../server/src/domain/creativePlan';
import type { RehearsalMove } from '../../../../../../server/src/domain/rehearsalIntent';
import { cn } from '../../../ui/cn';

type Angle = NonNullable<PrevisLayout['camera']>['angle'];

const SIZES = [
  ['wide_establishing', 'Wide'],
  ['medium_shot', 'Medium'],
  ['medium_close_up', 'Medium close-up'],
  ['close_up', 'Close-up'],
  ['extreme_close_up', 'Extreme close-up'],
] as const satisfies ReadonlyArray<readonly [ShotType, string]>;
const LENSES = [
  ['24mm', '24 mm'],
  ['35mm Prime', '35 mm'],
  ['50mm', '50 mm'],
  ['85mm', '85 mm'],
] as const;
const HEIGHTS: ReadonlyArray<readonly [Angle, string]> = [
  ['low', 'Low'],
  ['eye', 'Eye level'],
  ['high', 'High'],
  ['overhead', 'Overhead'],
];
const MOVES: ReadonlyArray<readonly [RehearsalMove, string]> = [
  ['static', 'Still'],
  ['push_in', 'Push in'],
  ['pull_out', 'Pull back'],
  ['pan_left', 'Turn left'],
  ['pan_right', 'Turn right'],
  ['tilt_up', 'Look up'],
  ['tilt_down', 'Look down'],
  ['crane_up', 'Rise'],
  ['crane_down', 'Sink'],
  ['orbit', 'Go around'],
  ['tracking', 'Follow'],
  ['handheld', 'Handheld'],
];

/** A short list of named choices. A value set in Fine-tune that is not among them is added to the end. */
function Choices({ label, value, options, disabled, onChange }: {
  label: string;
  value: string | undefined;
  options: ReadonlyArray<readonly [string, string]>;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const shown = value && !options.some(([id]) => id === value) ? [...options, [value, value.replaceAll('_', ' ')] as const] : options;
  return (
    <fieldset disabled={disabled} className="space-y-1.5">
      <legend className="mb-1.5">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {shown.map(([id, name]) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === value}
            onClick={() => onChange(id)}
            className={cn(
              'h-8 rounded-md border px-2.5 text-xs font-medium transition-colors duration-fast disabled:opacity-50 focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus',
              id === value
                ? 'border-text-primary bg-card text-text-primary'
                : 'border-subtle text-text-secondary hover:bg-hover hover:text-text-primary',
            )}
          >
            {name}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** The camera in four choices. Everything else about it is under Fine-tune. */
export function SimpleCamera({ size, lens, height, move, customMove, disabled, onSize, onLens, onHeight, onMove, onSimpleMove }: {
  size: string | undefined;
  lens: string;
  /** Absent until the scene has something to look at. */
  height: Angle | undefined;
  move: string;
  /** The camera follows a path someone drew. */
  customMove: boolean;
  disabled: boolean;
  onSize: (value: string) => void;
  onLens: (value: string) => void;
  onHeight: (value: Angle) => void;
  onMove: (value: string) => void;
  onSimpleMove: () => void;
}) {
  if (customMove) {
    return (
      <p className="text-text-secondary">
        This camera follows a path of its own.{' '}
        <button type="button" disabled={disabled} className="text-text-primary underline underline-offset-4" onClick={onSimpleMove}>
          Use a simple move
        </button>
      </p>
    );
  }
  return (
    <>
      <Choices label="Shot type" value={size} options={SIZES} disabled={disabled} onChange={onSize} />
      <Choices label="Lens" value={lens} options={LENSES} disabled={disabled} onChange={onLens} />
      {height && <Choices label="Height" value={height} options={HEIGHTS} disabled={disabled} onChange={(value) => onHeight(value as Angle)} />}
      <Choices label="Move" value={move} options={MOVES} disabled={disabled} onChange={onMove} />
    </>
  );
}
