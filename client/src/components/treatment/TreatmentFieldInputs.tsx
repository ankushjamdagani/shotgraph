import {
  BLACK_AND_WHITE,
  GRAIN_LEVELS,
  HAZE_LEVELS,
  type TreatmentFields,
} from '../../../../server/src/domain/treatment';
import { Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui';
import { cn } from '../ui/cn';

const NOT_SET = '__not_set__';
const label = (value: string) => value[0].toUpperCase() + value.slice(1).replaceAll('_', ' ');

function LevelSelect<T extends string>({
  id,
  value,
  levels,
  unsetLabel = 'Not set',
  className,
  onChange,
}: {
  id: string;
  value: T | undefined;
  levels: readonly T[];
  unsetLabel?: string;
  className?: string;
  onChange: (next: T | undefined) => void;
}) {
  return (
    <Select
      value={value ?? NOT_SET}
      onValueChange={(next) => onChange(next === NOT_SET ? undefined : (next as T))}
    >
      <SelectTrigger id={id} className={cn('h-8 text-xs', className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NOT_SET}>{unsetLabel}</SelectItem>
        {levels.map((level) => (
          <SelectItem key={level} value={level}>
            {label(level)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

type FieldProps<K extends keyof TreatmentFields> = {
  id: string;
  value: TreatmentFields[K];
  onChange: (next: TreatmentFields[K]) => void;
};

export const GrainSelect = (props: FieldProps<'grain'> & { unsetLabel?: string; className?: string }) => (
  <LevelSelect {...props} levels={GRAIN_LEVELS} />
);

export const HazeSelect = (props: FieldProps<'haze'> & { unsetLabel?: string; className?: string }) => (
  <LevelSelect {...props} levels={HAZE_LEVELS} />
);

export function PaletteInput({ id, value, onChange }: FieldProps<'palette'>) {
  const colours = Array.isArray(value) ? value : [];
  const set = (next: string[]) => onChange(next.length ? next : undefined);
  return (
    <div id={id} role="group" aria-label="Palette" className="flex flex-wrap items-center gap-2">
      {colours.map((colour, index) => (
        <span key={index} className="flex items-center gap-1">
          <input
            type="color"
            aria-label={`Colour ${index + 1}`}
            value={colour}
            className="h-7 w-7 shrink-0 cursor-pointer rounded-md border border-subtle bg-card p-0.5"
            onChange={(e) =>
              set(colours.map((old, i) => (i === index ? e.target.value : old)))
            }
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={`Remove colour ${index + 1}`}
            onClick={() => set(colours.filter((_, i) => i !== index))}
          >
            Remove
          </Button>
        </span>
      ))}
      {value !== BLACK_AND_WHITE && colours.length < 3 && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => set([...colours, '#888888'])}
        >
          Add colour
        </Button>
      )}
      <Button
        type="button"
        variant={value === BLACK_AND_WHITE ? 'primary' : 'ghost'}
        size="sm"
        aria-pressed={value === BLACK_AND_WHITE}
        onClick={() => onChange(value === BLACK_AND_WHITE ? undefined : BLACK_AND_WHITE)}
      >
        Black and white
      </Button>
    </div>
  );
}
