import { useState } from 'react';
import { Check, ChevronDown, Plus } from 'lucide-react';
import { sceneLocationId } from '../../../../../../server/src/domain/assets';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import { apiJson } from '../../../../services/api';
import { rebasedWrite } from '../../../../services/rebasedWrite';
import { toast } from '../../../../services/toastService';
import type { FilmProject, VersionNode } from '../../../../types';
import { AssetFace } from '../../../cast/AssetFace';
import { Popover, PopoverContent, PopoverTrigger, SheetTitle } from '../../../ui/popover';
import { usePhone } from '../../../ui/usePhone';
import { EDITABLE_WORD } from '../../BriefSentence';
import { shotAngles } from '../../shotRoomModel';

const focus = 'focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus';

/** Where a shot happens: the scene's own place, or another of the project's places. */
export function WhereField({ project, scene, plan, plans, onPatchPlan, onUpdateProject, asWord }: {
  project: FilmProject; scene: VersionNode; plan: ShotPlan; plans: ShotPlan[];
  onPatchPlan: (planId: string, changes: Partial<ShotPlan>) => void;
  /** Lets somebody add a place here. */
  onUpdateProject?: (project: FilmProject) => void;
  /** Renders as a sand word with a dashed underline (Plan facts). */
  asWord?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const phone = usePhone();
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  const own = sceneLocationId(project, scene);
  const here = project.assets?.[plan.locationId ?? own ?? ''];
  const scenes = project.nodes[scene.parentId ?? '']?.artifacts.scenes ?? [];
  const uses = (id: string) => scenes.filter(({ locationId }) => locationId === id).length;
  const places = Object.values(project.assets ?? {}).filter(({ category }) => category === 'environment')
    .sort((a, b) => Number(b.id === own) - Number(a.id === own) || a.name.localeCompare(b.name));
  const wanted = text.trim();
  const found = places.filter(({ name }) => name.toLowerCase().includes(wanted.toLowerCase()));
  const choose = (id: string) => {
    // Every angle of a shot sees the same place.
    for (const angle of shotAngles(plans, plan.id)) onPatchPlan(angle.id, { locationId: id === own ? undefined : id });
    setOpen(false);
  };
  const add = async () => {
    setAdding(true);
    try {
      const made = await rebasedWrite(project.id, (revision, rebases) => apiJson<{ project: FilmProject; asset: { id: string } }>(`/api/projects/${project.id}/assets`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, errorToast: false, rebases, body: JSON.stringify({ revision, name: wanted, category: 'environment' }),
      }));
      onUpdateProject?.(made.project);
      choose(made.asset.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The place could not be added.');
    } finally {
      setAdding(false);
    }
  };
  const trigger = asWord ? (
    <button
      type="button"
      role="combobox"
      aria-label={`Place: ${here?.name ?? 'Choose a place'}`}
      title={here?.name ?? 'Choose a place'}
      aria-expanded={open}
      aria-haspopup="listbox"
      data-unset={!here ? true : undefined}
      className={`${EDITABLE_WORD} max-w-full truncate text-left font-medium ${focus}`}
    >
      {here?.name ?? 'Choose a place'}
    </button>
  ) : (
    <button type="button" role="combobox" aria-label="Where" aria-expanded={open} aria-haspopup="listbox"
      className={`mt-1 flex w-full items-center gap-3 rounded-md border border-control bg-surface p-1 pr-3 text-left hover:bg-hover ${focus}`}>
      {here && <AssetFace project={project} asset={here} className="h-10 w-[72px] text-xs" />}
      <span className="min-h-10 min-w-0 flex-1 truncate py-2.5 font-medium">{here?.name ?? 'Choose a place'}</span>
      <ChevronDown aria-hidden className="size-4 shrink-0 text-text-secondary" />
    </button>
  );

  return (
    <div className={asWord ? 'grid grid-cols-[64px_minmax(0,1fr)] items-baseline' : undefined}>
      <span className="text-text-secondary">{asWord ? 'Place' : 'Where'}</span>
      <div className={asWord ? 'min-w-0' : undefined}>
        <Popover open={open} onOpenChange={(next) => { setOpen(next); setText(''); }}>
          <PopoverTrigger asChild>
            {trigger}
          </PopoverTrigger>
          <PopoverContent sheet side="bottom" align={asWord ? 'start' : 'start'} className="w-[min(22rem,90vw)] min-w-72 p-2 text-sm"
          // On a phone the keyboard would cover half of the places at once.
          onOpenAutoFocus={(event) => { if (phone) event.preventDefault(); }}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
            event.preventDefault();
            const stops = [...event.currentTarget.querySelectorAll<HTMLElement>('input,[role=option]')];
            stops[stops.indexOf(document.activeElement as HTMLElement) + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
          }}>
          <SheetTitle>Where</SheetTitle>
          <input aria-label="Find a place" placeholder={onUpdateProject ? 'Find a place, or write a new one' : 'Find a place'} value={text} maxLength={80} onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter' && found.length) { event.preventDefault(); choose(found[0].id); } }}
            className={`h-9 w-full rounded-md bg-card px-3 phone:h-11 ${focus}`} />
          <div role="listbox" aria-label="Places" className="mt-2 space-y-0.5 overflow-y-auto sm:max-h-72">
            {found.map((asset) => {
              const count = uses(asset.id);
              return (
                <button key={asset.id} type="button" role="option" aria-selected={asset.id === here?.id} onClick={() => choose(asset.id)}
                  className={`flex w-full items-center gap-3 rounded-md p-1 pr-3 text-left hover:bg-hover aria-selected:bg-card ${focus}`}>
                  <AssetFace project={project} asset={asset} className="h-12 w-[86px] text-xs" />
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{asset.name}</span>
                    <span className="text-xs text-text-secondary">{asset.id === own ? 'This scene' : count ? `${count} ${count === 1 ? 'scene' : 'scenes'}` : 'Not used yet'}</span></span>
                  {asset.id === here?.id && <Check aria-hidden className="size-4" />}
                </button>
              );
            })}
          </div>
          {onUpdateProject && wanted && !places.some(({ name }) => name.toLowerCase() === wanted.toLowerCase()) ? (
            <button type="button" disabled={adding} onClick={() => void add()} className={`mt-2 flex w-full items-center gap-2 rounded-md p-2 text-left font-medium hover:bg-hover ${focus}`}>
              <Plus aria-hidden className="size-4" />New place “{wanted}”
            </button>
          ) : !found.length && <p className="p-2 text-xs text-text-secondary">{onUpdateProject ? 'Write a name to add the first place.' : 'No place found.'}</p>}
        </PopoverContent>
      </Popover>
      </div>
    </div>
  );
}
