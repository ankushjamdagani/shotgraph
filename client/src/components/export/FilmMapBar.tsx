import { cn } from '../ui/cn';
import { FILM_PARTS, inSeconds, type FilmMap, type FilmPart } from './filmMap';

const FILL: Record<FilmPart, string> = {
  take: 'bg-text-primary',
  frame: 'bg-text-primary opacity-55',
  sketch: 'bg-text-primary opacity-25',
  empty: 'border border-dashed border-control',
};

/** Every placement by its length, in the shade of what it shows. */
export function FilmStrip({ map, className }: { map: FilmMap; className?: string }) {
  return (
    <div aria-hidden="true" className={cn('flex h-7 gap-[3px]', className)}>
      {map.clips.map((clip) => <span key={clip.id} data-part={clip.part} className={cn('min-w-0 basis-0 rounded-[3px]', FILL[clip.part])} style={{ flexGrow: clip.seconds }} />)}
    </div>
  );
}

/** The whole film as one bar, and what its shades stand for. */
export function FilmMapBar({ map }: { map: FilmMap }) {
  return (
    <div>
      <FilmStrip map={map} />
      <ul aria-label="What the film shows" className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
        {FILM_PARTS.map(({ part, name }) => (
          <li key={part} className="flex items-center gap-2">
            <span aria-hidden="true" className={cn('size-2.5 shrink-0 rounded-[2px]', FILL[part])} />
            <span>{name}</span>
            <span className="tabular-nums text-text-muted">{inSeconds(map.seconds[part])} s</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
