import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  Box, Camera, ChevronDown, ChevronRight, Eye, EyeOff, Lightbulb,
  PanelLeftClose, Plus, Sun, User,
} from 'lucide-react';
import type { PlacePlan } from '../../../../../../server/src/domain/placePlan';
import { isPerformer } from '../../../../../../server/src/domain/shotSet';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import type { PrevisLayout, PrevisObject } from '../../../../../../server/src/services/previsLayout';
import type { FilmProject } from '../../../../types';
import { IconButton } from '../../../ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../../../ui/dropdown-menu';
import { partName } from './partName';
import { selectionIdForObject, type StageSelectionId } from './stage/stageLogic';

export function SceneList({
  project,
  panel,
  layout,
  setPlan,
  selected,
  lightName,
  hasSun,
  hasSet,
  disabled,
  onSelect,
  onGoTo,
  onHideList,
  onToggleObject,
  onRestoreSubject,
  onAddNew,
  onExtendSet,
}: {
  project: FilmProject;
  panel: ShotPlan;
  layout: PrevisLayout | undefined;
  setPlan?: PlacePlan;
  selected: StageSelectionId;
  lightName?: string;
  hasSun: boolean;
  hasSet: boolean;
  disabled?: boolean;
  onSelect: (id: StageSelectionId) => void;
  onGoTo: (id: StageSelectionId) => void;
  onHideList: () => void;
  onToggleObject: (obj: PrevisObject) => void;
  onRestoreSubject: (assetId: string) => void;
  onAddNew: (kind: 'actor' | 'prop', assetId?: string) => void;
  onExtendSet: () => void;
}) {
  const [query, setQuery] = useState('');
  const [openParts, setOpenParts] = useState<Set<string>>(() => new Set());
  const listRef = useRef<HTMLDivElement>(null);

  const q = query.trim().toLowerCase();
  const objects = useMemo(() => layout?.objects ?? [], [layout]);
  const people = objects.filter(isPerformer);
  const things = objects.filter((o) => !isPerformer(o));

  // People in the shot's plan who are currently left out of the layout stay listed with eye closed.
  const hiddenPlanSubjects = useMemo(() => {
    const presentIds = new Set(objects.map((o) => o.subjectId).filter(Boolean));
    const presentNames = new Set(objects.map((o) => o.name.toLowerCase()));
    return (panel.subjectAssetIds ?? [])
      .map((id) => project.assets?.[id])
      .filter((asset): asset is NonNullable<typeof asset> =>
        Boolean(asset && asset.category === 'character' && !presentIds.has(asset.id) && !presentNames.has(asset.name.toLowerCase())),
      );
  }, [objects, panel.subjectAssetIds, project.assets]);

  // Film cast/props not yet in this shot
  const addableAssets = useMemo(() => {
    const presentIds = new Set(objects.map((o) => o.subjectId).filter(Boolean));
    return Object.values(project.assets ?? {}).filter(
      (a) => (a.category === 'character' || a.category === 'prop') && !presentIds.has(a.id),
    );
  }, [objects, project.assets]);

  const partGroups = useMemo(() => {
    if (!setPlan?.objects.length) return [];
    const groups = new Map<string, typeof setPlan.objects>();
    for (const obj of setPlan.objects) {
      const group = obj.part || 'Set';
      const list = groups.get(group) ?? [];
      list.push(obj);
      groups.set(group, list);
    }
    return [...groups.entries()];
  }, [setPlan]);

  const matches = (label: string) => !q || label.toLowerCase().includes(q);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const buttons = [...(listRef.current?.querySelectorAll<HTMLButtonElement>('button[data-scene-row]') ?? [])];
    if (!buttons.length) return;
    const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (idx < 0) return;
    event.preventDefault();
    const next = buttons[(idx + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length];
    next?.focus();
  };

  const rowClass = (isSelected: boolean, dim = false) =>
    `flex flex-1 min-w-0 items-center gap-2 rounded px-2 py-1 text-left text-xs transition-colors ${
      isSelected ? 'bg-card font-semibold text-text-primary' : dim ? 'text-text-muted hover:bg-hover' : 'text-text-secondary hover:bg-hover hover:text-text-primary'
    }`;

  const toggleGroup = (name: string) => {
    setOpenParts((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  return (
    <div ref={listRef} onKeyDown={onKeyDown} className="flex h-full min-h-0 flex-col gap-2 text-xs">
      <div className="flex items-center justify-between gap-1 px-1">
        <h2 className="font-semibold text-text-primary">In the scene</h2>
        <div className="flex items-center gap-0.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton size="icon-sm" variant="quiet" label="Add to the scene" disabled={disabled}>
                <Plus />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {addableAssets.length > 0 && (
                <>
                  {addableAssets.map((asset) => (
                    <DropdownMenuItem
                      key={asset.id}
                      onSelect={() => onAddNew(asset.category === 'character' ? 'actor' : 'prop', asset.id)}
                    >
                      {asset.name}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                </>
              )}
              <DropdownMenuItem onSelect={() => onAddNew('actor')}>A person (only this shot)</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onAddNew('prop')}>A thing (only this shot)</DropdownMenuItem>
              {hasSet && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={onExtendSet}>Add something to the set…</DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <IconButton size="icon-sm" variant="quiet" label="Hide the scene list" onClick={onHideList}>
            <PanelLeftClose />
          </IconButton>
        </div>
      </div>

      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Find"
        aria-label="Find in the scene"
        className="h-7 rounded-md border border-control bg-surface px-2 text-xs text-text-primary placeholder:text-text-muted focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus"
      />

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
        {matches('Camera') && (
          <div className="flex items-center">
            <button
              type="button"
              data-scene-row
              aria-pressed={selected === 'camera'}
              onClick={() => onSelect('camera')}
              onDoubleClick={() => onGoTo('camera')}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onGoTo('camera'); } }}
              className={rowClass(selected === 'camera')}
            >
              <Camera aria-hidden className="size-3.5 shrink-0" />
              <span className="truncate">Camera</span>
            </button>
          </div>
        )}

        {(people.length > 0 || hiddenPlanSubjects.length > 0) && (
          <section className="space-y-0.5">
            <h3 className="px-2 text-xs font-medium text-text-muted">People</h3>
            {people.filter((p) => matches(p.name)).map((person) => {
              const id = selectionIdForObject(person);
              return (
                <div key={id} className="group flex items-center">
                  <button
                    type="button"
                    data-scene-row
                    aria-pressed={selected === id}
                    onClick={() => onSelect(id)}
                    onDoubleClick={() => onGoTo(id)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onGoTo(id); } }}
                    className={rowClass(selected === id)}
                  >
                    <User aria-hidden className="size-3.5 shrink-0" />
                    <span className="truncate">{person.name}</span>
                  </button>
                  <IconButton
                    size="icon-sm"
                    variant="quiet"
                    label={`Hide ${person.name} in this shot`}
                    disabled={disabled}
                    onClick={() => onToggleObject(person)}
                    className="opacity-0 phone:opacity-100 group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <Eye className="size-3.5" />
                  </IconButton>
                </div>
              );
            })}
            {hiddenPlanSubjects.filter((a) => matches(a.name)).map((asset) => (
              <div key={asset.id} className="flex items-center">
                <span className="flex flex-1 min-w-0 items-center gap-2 px-2 py-1 text-xs text-text-muted line-through">
                  <User aria-hidden className="size-3.5 shrink-0" />
                  <span className="truncate">{asset.name}</span>
                </span>
                <IconButton
                  size="icon-sm"
                  variant="quiet"
                  label={`Show ${asset.name} in this shot`}
                  disabled={disabled}
                  onClick={() => onRestoreSubject(asset.id)}
                >
                  <EyeOff className="size-3.5" />
                </IconButton>
              </div>
            ))}
          </section>
        )}

        {things.length > 0 && (
          <section className="space-y-0.5">
            <h3 className="px-2 text-xs font-medium text-text-muted">Things</h3>
            {things.filter((t) => matches(partName(t.name))).map((thing) => {
              const id = selectionIdForObject(thing);
              const label = partName(thing.name);
              return (
                <div key={id} className="group flex items-center">
                  <button
                    type="button"
                    data-scene-row
                    aria-pressed={selected === id}
                    onClick={() => onSelect(id)}
                    onDoubleClick={() => onGoTo(id)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onGoTo(id); } }}
                    className={rowClass(selected === id)}
                  >
                    <Box aria-hidden className="size-3.5 shrink-0" />
                    <span className="truncate">{label}</span>
                  </button>
                  <IconButton
                    size="icon-sm"
                    variant="quiet"
                    label={`Hide ${label} in this shot`}
                    disabled={disabled}
                    onClick={() => onToggleObject(thing)}
                    className="opacity-0 phone:opacity-100 group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <Eye className="size-3.5" />
                  </IconButton>
                </div>
              );
            })}
          </section>
        )}

        {(matches('Mood') || (hasSun && matches('Sun'))) && (
          <section className="space-y-0.5">
            <h3 className="px-2 text-xs font-medium text-text-muted">Light</h3>
            {matches('Mood') && (
              <div className="flex items-center">
                <button
                  type="button"
                  data-scene-row
                  aria-pressed={selected === 'mood'}
                  onClick={() => onSelect('mood')}
                  className={rowClass(selected === 'mood')}
                >
                  <Lightbulb aria-hidden className="size-3.5 shrink-0" />
                  <span className="truncate">Mood</span>
                  {lightName && <span className="ml-auto truncate text-xs text-text-muted">{lightName}</span>}
                </button>
              </div>
            )}
            {hasSun && matches('Sun') && (
              <div className="flex items-center">
                <button
                  type="button"
                  data-scene-row
                  aria-pressed={selected === 'sun'}
                  onClick={() => onSelect('sun')}
                  className={rowClass(selected === 'sun')}
                >
                  <Sun aria-hidden className="size-3.5 shrink-0" />
                  <span className="truncate">Sun</span>
                </button>
              </div>
            )}
          </section>
        )}

        {partGroups.map(([group, items]) => {
          const visible = items.filter((item) => matches(partName(item.id)));
          if (!visible.length) return null;
          const expanded = Boolean(q) || openParts.has(group);
          const groupLabel = group.charAt(0).toUpperCase() + partName(group).slice(1);
          return (
            <section key={group} className="space-y-0.5">
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => toggleGroup(group)}
                className="flex w-full items-center gap-1 px-2 py-1 text-left text-xs font-medium text-text-muted hover:text-text-primary"
              >
                {expanded ? <ChevronDown className="size-3 shrink-0" /> : <ChevronRight className="size-3 shrink-0" />}
                <span className="truncate">{groupLabel}</span>
                <span className="ml-auto">{visible.length}</span>
              </button>
              {expanded && visible.map((part) => {
                const id: StageSelectionId = `part:${part.id}`;
                return (
                  <div key={id} className="flex items-center pl-3">
                    <button
                      type="button"
                      data-scene-row
                      aria-pressed={selected === id}
                      onClick={() => onSelect(id)}
                      onDoubleClick={() => onGoTo(id)}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onGoTo(id); } }}
                      className={rowClass(selected === id)}
                    >
                      <span className="truncate">{partName(part.id)}</span>
                    </button>
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>
    </div>
  );
}
