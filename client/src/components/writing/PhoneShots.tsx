import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '../ui/cn';
import { Popover, PopoverContent, PopoverTrigger, SheetTitle } from '../ui/popover';
import { sceneColor } from './filmMapModel';
import type { SceneFlowEntry } from './pipelineFlowModel';
import { SCREENPLAY_FONT } from './sceneCard';
import { waitsForYou, type ShotFilter } from './shotFilter';
import { STAGES } from './shotStages';

const FOCUS = 'focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus';
const PILL = cn('flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-md bg-card px-2 text-sm font-semibold text-text-secondary disabled:opacity-50 aria-pressed:bg-text-primary aria-pressed:text-app', FOCUS);
const ROW = cn('flex min-h-12 w-full items-center gap-3 rounded-md px-2 text-left text-sm disabled:opacity-50', FOCUS);

const NAMES: Record<ShotFilter, string> = { all: 'All', waiting: 'Waiting for you', camera: 'Needs camera', frame: 'Needs frame', take: 'Needs take' };

/** Which shots the board shows: the two that are asked for most, and the rest in a sheet. */
export function PhoneFilter({ filter, counts, onFilter }: { filter: ShotFilter; counts: Record<ShotFilter, number>; onFilter: (filter: ShotFilter) => void }) {
  const [open, setOpen] = useState(false);
  const other = filter !== 'all' && filter !== 'waiting';
  return (
    <div role="group" aria-label="Show shots" className="grid w-full grid-cols-3 gap-1.5">
      <button type="button" aria-pressed={filter === 'all'} onClick={() => onFilter('all')} className={PILL}>All <span className="font-mono">{counts.all}</span></button>
      <button type="button" aria-pressed={filter === 'waiting'} disabled={!counts.waiting} onClick={() => onFilter('waiting')} className={PILL}>Waiting <span className="font-mono">{counts.waiting}</span></button>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger aria-label={other ? `Filter: ${NAMES[filter]}` : 'Filter'} className={cn(PILL, other && 'bg-text-primary text-app')}>
          <span className="truncate">{other ? NAMES[filter] : 'Filter'}</span><ChevronDown aria-hidden className="size-4 shrink-0" />
        </PopoverTrigger>
        <PopoverContent sheet aria-label="Show">
          <SheetTitle always>Show</SheetTitle>
          {(['all', 'waiting', ...STAGES] as const).map((value) => (
            <button key={value} type="button" aria-pressed={filter === value} disabled={value !== 'all' && !counts[value]} onClick={() => { setOpen(false); onFilter(value); }} className={ROW}>
              <Check aria-hidden className={cn('size-4 shrink-0', filter !== value && 'invisible')} /><span className="flex-1">{NAMES[value]}</span><span className="font-mono text-text-secondary">{counts[value]}</span>
            </button>
          ))}
        </PopoverContent>
      </Popover>
    </div>
  );
}

/** The scene being looked at, and the way to all the others: the bars of the map are thin for a finger. */
export function PhoneScenes({ scenes, current, onScene }: { scenes: SceneFlowEntry[]; current: number; onScene: (index: number) => void }) {
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const chosen = useRef<number>(undefined);
  useEffect(() => {
    if (open) requestAnimationFrame(() => list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' }));
  }, [open]);
  if (!scenes.length) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={cn('flex h-11 items-center gap-1.5 rounded-md text-sm font-semibold', FOCUS)}>
        Scene {current + 1} of {scenes.length}<ChevronDown aria-hidden className="size-4 text-text-muted" />
      </PopoverTrigger>
      <PopoverContent sheet aria-label="Scenes" onCloseAutoFocus={(event) => {
        if (chosen.current === undefined) return;
        // The button the focus would go back to does not scroll with the board, but the board has to move first.
        event.preventDefault();
        onScene(chosen.current);
        chosen.current = undefined;
      }}>
        <SheetTitle always>Scenes</SheetTitle>
        <ol ref={list}>
          {scenes.map((scene, i) => {
            const waiting = scene.shots.filter(waitsForYou).length;
            const done = scene.shots.length > 0 && scene.shots.every((shot) => shot.bestLayer === 'take' && !waitsForYou(shot));
            return (
              <li key={scene.scriptScene.id}>
                <button type="button" aria-current={i === current ? 'true' : undefined} onClick={() => { chosen.current = i; setOpen(false); }} className={cn(ROW, i === current && 'bg-hover')}>
                  <span aria-hidden className="h-7 w-1 shrink-0 rounded-full" style={{ backgroundColor: sceneColor(scene) }} />
                  <span className="w-5 shrink-0 text-right tabular-nums text-text-muted">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate font-bold uppercase" style={{ fontFamily: SCREENPLAY_FONT }}>{scene.scriptScene.slugline || 'Untitled'}</span>
                  <span className={cn('shrink-0 text-xs', waiting ? 'text-warning' : 'text-text-secondary')}>{waiting ? `${waiting} waiting` : done ? 'Done' : scene.shots.length ? '' : 'No shots yet'}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </PopoverContent>
    </Popover>
  );
}
