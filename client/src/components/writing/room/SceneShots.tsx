import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { FilmProject } from '../../../types';
import { Button } from '../../ui/button';
import { cn } from '../../ui/cn';
import { Popover, PopoverContent, PopoverTrigger, SheetTitle } from '../../ui/popover';
import type { SceneFlowEntry, SceneShotEntry } from '../pipelineFlowModel';
import { waitsForYou } from '../shotFilter';
import { ShotPicture } from '../ShotFrame';
import { shotStatus } from '../shotStatus';

/** The open shot's name on a phone. Behind it are the shots of its scene, and the next one of the film that asks for something. */
export function SceneShots({ project, scene, number, label, planId, disabled, next, onOpen }: {
  project: FilmProject; scene: SceneFlowEntry; number: number; label: string; planId: string | null; disabled: boolean;
  next?: { shot: SceneShotEntry; number: number; /** Only when it is in another scene. */ scene?: number; go: () => void };
  onOpen: (planId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (open) requestAnimationFrame(() => list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }));
  }, [open]);
  const heading = scene.scriptScene.slugline || 'Untitled';
  const pick = (run: () => void) => { setOpen(false); run(); };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger disabled={disabled} aria-label={`${number} ${label}, shots of the scene`}
        className="min-w-0 rounded px-2 py-0.5 text-center focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus">
        <span className="flex items-center justify-center gap-1.5 text-heading font-semibold leading-6"><span>{number}</span><span className="truncate">{label}</span><ChevronDown aria-hidden className="size-4 shrink-0 text-text-muted" /></span>
        <span className="block truncate font-screenplay text-xs font-bold uppercase text-text-secondary">{scene.index + 1} {heading}</span>
      </PopoverTrigger>
      <PopoverContent sheet side="bottom" align="center" aria-label="Shots of the scene">
        <SheetTitle always>{scene.index + 1} {heading}</SheetTitle>
        {next && <div className="mb-2 flex items-center gap-3 border-b border-subtle px-1 pb-3">
          <span className="min-w-0 flex-1 text-sm"><span className="block text-xs text-text-secondary">Next waiting{next.scene ? `, scene ${next.scene}` : ''}</span><span className="block truncate font-medium">{next.number} {next.shot.label}</span></span>
          <Button className="h-11 px-4 text-sm" onClick={() => pick(next.go)}>Go there</Button>
        </div>}
        <ul ref={list}>
          {scene.shots.map((shot, i) => {
            const plan = shot.plan;
            if (!plan) return null;
            const here = plan.id === planId;
            return (
              <li key={plan.id}>
                <button type="button" aria-current={here ? 'true' : undefined} onClick={() => pick(() => { if (!here) onOpen(plan.id); })}
                  className="flex w-full items-center gap-3 rounded-lg p-1 text-left focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus">
                  <span className={cn('block h-[54px] w-24 shrink-0 overflow-hidden rounded bg-black', here && 'outline outline-2 outline-text-primary')}>
                    <ShotPicture project={project} shot={shot} className="size-full object-cover" />
                  </span>
                  <span className="min-w-0 text-sm"><span className="block truncate font-medium">{i + 1} {shot.label}</span>
                    <span className={cn('block text-xs', waitsForYou(shot) ? 'text-warning' : 'text-text-secondary')}>{shotStatus(shot).label}</span></span>
                </button>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
