import { useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import type { AssetCategory, FilmProject, ProjectAsset } from '../../types';
import { Button, Input, SegmentedControl, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, cn } from '../ui';
import type { PipelineFlowModel } from '../writing/pipelineFlowModel';
import { AssetFace } from './AssetFace';
import type { CastActions } from './castApi';
import {
  allTags,
  assetUses,
  castFor,
  searchCast,
  whereUsed,
  type CastQuery,
  type CastScope,
  type KindFilter,
} from './castModel';
import { DeleteAssetDialog } from './DeleteAssetDialog';
import { TagInput } from './TagInput';

export const EMPTY_QUERY: CastQuery = { text: '', kind: 'all', tags: [], sort: 'name' };

const KINDS: Array<{ value: KindFilter; label: string; category?: AssetCategory; one?: string }> = [
  { value: 'all', label: 'All' },
  { value: 'people', label: 'People', category: 'character', one: 'Person' },
  { value: 'places', label: 'Places', category: 'environment', one: 'Place' },
  { value: 'props', label: 'Props', category: 'prop', one: 'Prop' },
];

const shotShown = (project: FilmProject, flow: PipelineFlowModel, pick: { sceneNodeId: string; planId: string }, assetId: string) =>
  assetUses(project, flow, assetId).some((use) => use.sceneNodeId === pick.sceneNodeId && use.planIds.includes(pick.planId));

/** Everyone, everywhere and everything in the project: find, tag, add to the scene, delete. */
export function CastFinder({
  project,
  flow,
  scope,
  actions,
  query,
  onQuery,
  onOpen,
  onClose,
  onOpenShot,
  onHover,
  pick,
  draggable = false,
}: {
  project: FilmProject;
  flow: PipelineFlowModel;
  scope: CastScope;
  actions: CastActions & { busy: boolean };
  query: CastQuery;
  onQuery: (query: CastQuery) => void;
  onOpen: (assetId: string) => void;
  onClose: () => void;
  onOpenShot?: (sceneIndex: number, planId: string | null) => void;
  onHover?: (assetId: string | null) => void;
  /** Choosing someone adds them to this shot. */
  pick?: { sceneNodeId: string; planId: string };
  /** Only Nodes has somewhere to drop them. */
  draggable?: boolean;
}) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [adding, setAdding] = useState<{ name: string; category: AssetCategory; here: boolean } | null>(null);
  const [deleting, setDeleting] = useState<string[]>([]);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);

  const assets = Object.values(project.assets ?? {});
  const tags = allTags(assets);
  const shotCount = (id: string) => assetUses(project, flow, id).reduce((count, use) => count + use.planIds.length, 0);
  const found = searchCast(assets, query, shotCount).filter((asset) => !pick || asset.category !== 'environment');
  const chosen = found.filter((asset) => selected.has(asset.id));
  const filtered = Boolean(query.text.trim() || query.kind !== 'all' || query.tags.length);

  const scene = scope.kind === 'scene' ? flow.scenes.find((entry) => entry.index === scope.sceneIndex) : undefined;
  const sceneNodeId = scene?.sceneNode?.id;
  const sceneName = scene ? `scene ${scene.index + 1}` : '';

  const toggle = (id: string) => setSelected((now) => {
    const next = new Set(now);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  const askAgain = async (words: string) => {
    const result = await actions.chooseName({ kind: 'ask', words });
    if (!result.ok) setMessage({ text: result.message, bad: true });
  };
  const addToScene = async (list: ProjectAsset[]) => {
    if (!sceneNodeId) return;
    const there = new Set(castFor(project, flow, scope).map((entry) => entry.asset.id));
    const fresh = list.filter((asset) => !there.has(asset.id));
    if (!fresh.length) return setMessage({ text: `All of them are already in ${sceneName}.` });
    const result = await actions.change(fresh.map((asset) => ({ kind: 'scene', sceneNodeId, assetId: asset.id, present: true })));
    setMessage(result.ok ? { text: `Added ${fresh.length} to ${sceneName}.` } : { text: result.message, bad: true });
    if (result.ok) setSelected(new Set());
  };

  const tagAll = async (tag: string) => {
    let done = 0;
    for (const asset of chosen) {
      const has = asset.tags ?? [];
      if (!has.some((entry) => entry.toLocaleLowerCase() === tag.toLocaleLowerCase())) {
        const result = await actions.patchAsset(asset.id, { tags: [...has, tag] });
        if (!result.ok) {
          setMessage({ text: `Tagged ${done} of ${chosen.length}. ${asset.name}: ${result.message}`, bad: true });
          return false;
        }
      }
      done += 1;
    }
    setMessage({ text: `Tagged ${done} with ${tag}.` });
    return true;
  };

  const choose = async (asset: ProjectAsset) => {
    if (!pick) return onOpen(asset.id);
    const result = await actions.change([{ kind: 'shot', ...pick, assetId: asset.id, present: true }]);
    if (result.ok) onClose();
    else setMessage({ text: result.message, bad: true });
  };

  const create = async () => {
    if (!adding?.name.trim()) return;
    const result = await actions.createAsset({
      name: adding.name.trim(),
      category: adding.category,
      ...(adding.here && sceneNodeId ? { bindToNodeId: sceneNodeId } : {}),
    });
    if (!result.ok) return setMessage({ text: result.message, bad: true });
    setAdding(null);
    if (!pick) return onOpen(result.value);
    const added = await actions.change([{ kind: 'shot', ...pick, assetId: result.value, present: true }]);
    if (added.ok) onClose();
    else setMessage({ text: added.message, bad: true });
  };

  const removing = deleting[0] ? project.assets?.[deleting[0]] : undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col border border-subtle bg-surface [border-radius:inherit]">
      <div className="space-y-3 border-b border-subtle p-4">
        <div className="flex items-center gap-2">
          <Input
            type="search"
            aria-label={pick ? 'Add someone else to this shot' : 'Search cast and places'}
            placeholder="Name, other name or tag"
            value={query.text}
            onChange={(event) => onQuery({ ...query, text: event.target.value })}
          />
          <Button
            variant="secondary"
            aria-expanded={Boolean(adding)}
            onClick={() => setAdding(adding ? null : {
              name: found.length ? '' : query.text.trim(),
              category: KINDS.find((kind) => kind.value === query.kind)?.category ?? 'character',
              here: Boolean(sceneNodeId) && !pick,
            })}
          >
            <Plus aria-hidden="true" /> Add
          </Button>
          <Button variant="quiet" size="icon" aria-label="Close cast and places" onClick={onClose}><X /></Button>
        </div>

        {adding && (
          <form className="space-y-2 rounded-lg bg-card p-3" onSubmit={(event) => { event.preventDefault(); void create(); }}>
            <div className="flex gap-2">
              <Input autoFocus aria-label="Name" placeholder="Name" maxLength={80} value={adding.name} onChange={(event) => setAdding({ ...adding, name: event.target.value })} />
              <Select value={adding.category} onValueChange={(category) => setAdding({ ...adding, category: category as AssetCategory })}>
                <SelectTrigger aria-label="Kind" className="w-28 shrink-0"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {KINDS.filter((kind) => kind.category && !(pick && kind.value === 'places')).map((kind) => (
                    <SelectItem key={kind.value} value={kind.category!}>{kind.one}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button type="submit" disabled={!adding.name.trim()} loading={actions.busy}>Create</Button>
            </div>
            {sceneNodeId && !pick && adding.category !== 'environment' && (
              <label className="flex items-center gap-2 text-xs text-text-secondary">
                <input type="checkbox" checked={adding.here} onChange={(event) => setAdding({ ...adding, here: event.target.checked })} />
                Also in {sceneName}
              </label>
            )}
          </form>
        )}

        <div className="flex items-center justify-between gap-2">
          <SegmentedControl
            label="Kind"
            value={query.kind}
            onValueChange={(kind) => onQuery({ ...query, kind: kind as KindFilter })}
            options={KINDS.filter((kind) => !(pick && kind.value === 'places')).map(({ value, label }) => ({ value, label }))}
          />
          <Select value={query.sort} onValueChange={(sort) => onQuery({ ...query, sort: sort as CastQuery['sort'] })}>
            <SelectTrigger aria-label="Sort" className="w-32 shrink-0"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="name">By name</SelectItem>
              <SelectItem value="used">Most used</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {tags.length > 0 && (
          <div role="group" aria-label="Tags" className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
            {tags.map(({ tag, count }) => {
              const on = query.tags.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  aria-pressed={on}
                  title={`${count} tagged`}
                  onClick={() => onQuery({ ...query, tags: on ? query.tags.filter((entry) => entry !== tag) : [...query.tags, tag] })}
                  className={cn(
                    'h-7 rounded-md px-2.5 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus',
                    on ? 'bg-text-primary text-app' : 'bg-card text-text-primary hover:bg-hover',
                  )}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex min-h-12 flex-wrap items-center gap-2 px-4 pt-3">
        {chosen.length > 0 && !pick ? (
          <>
            <span className="mr-auto text-xs font-medium">{chosen.length} selected</span>
            <TagInput
              label={`Tag ${chosen.length} selected`}
              addLabel="Add tag"
              values={[]}
              suggestions={tags.map((entry) => entry.tag)}
              disabled={actions.busy}
              onChange={async ([tag]) => (tag ? tagAll(tag) : true)}
            />
            {sceneNodeId && <Button variant="secondary" size="sm" disabled={actions.busy} onClick={() => void addToScene(chosen)}>Add to {sceneName}</Button>}
            <Button variant="secondary" size="sm" disabled={actions.busy} onClick={() => setDeleting(chosen.map((asset) => asset.id))}>Delete</Button>
            <Button variant="quiet" size="icon-sm" aria-label="Clear selection" onClick={() => setSelected(new Set())}><X /></Button>
          </>
        ) : (
          <>
            <span className="mr-auto text-xs font-medium">{found.length} {filtered ? (found.length === 1 ? 'result' : 'results') : 'in the project'}</span>
            {filtered && sceneNodeId && !pick && found.length > 0 && (
              <Button variant="secondary" size="sm" disabled={actions.busy} onClick={() => void addToScene(found)}>Add all to {sceneName}</Button>
            )}
          </>
        )}
      </div>
      {message && <p role={message.bad ? 'alert' : 'status'} className={cn('px-4 pt-2 text-xs', message.bad ? 'text-danger' : 'text-text-secondary')}>{message.text}</p>}

      <ul aria-label="Cast and places" className="grid min-h-0 flex-1 auto-rows-max grid-cols-[repeat(auto-fill,minmax(100px,1fr))] gap-x-2.5 gap-y-4 overflow-y-auto p-4">
        {found.map((asset) => {
          const checked = selected.has(asset.id);
          const there = pick ? shotShown(project, flow, pick, asset.id) : false;
          return (
            <li key={asset.id} className="group relative min-w-0" onMouseEnter={() => onHover?.(asset.id)} onMouseLeave={() => onHover?.(null)}>
              <button
                type="button"
                disabled={there || (Boolean(pick) && actions.busy)}
                draggable={draggable}
                onDragStart={(event) => {
                  const ids = checked ? chosen.map((entry) => entry.id) : [asset.id];
                  event.dataTransfer.setData('application/x-shotgraph-assets', JSON.stringify(ids));
                  if (ids.length === 1) event.dataTransfer.setData('application/x-shotgraph-asset', ids[0]);
                  event.dataTransfer.effectAllowed = 'copyMove';
                }}
                onClick={(event) => {
                  if (!pick && (event.metaKey || event.ctrlKey || event.shiftKey)) toggle(asset.id);
                  else void choose(asset);
                }}
                className="block w-full rounded-md text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50"
              >
                <AssetFace project={project} asset={asset} className={cn('aspect-[1.1] w-full text-base', checked ? 'ring-2 ring-text-primary' : 'group-hover:border-control')} />
                <span className="mt-1.5 block truncate text-xs font-medium text-text-primary" title={asset.name}>{asset.name}</span>
                <span className="block truncate text-xs text-text-secondary">{there ? 'In this shot' : whereUsed(assetUses(project, flow, asset.id), flow.scenes.length)}</span>
              </button>
              {!pick && (
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  aria-label={`Select ${asset.name}`}
                  onClick={() => toggle(asset.id)}
                  className={cn(
                    'absolute left-1 top-1 grid size-6 place-items-center rounded-md border focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus',
                    checked ? 'border-text-primary bg-text-primary text-app' : 'border-control bg-surface text-transparent opacity-0 group-hover:opacity-100',
                    selected.size > 0 && 'opacity-100',
                  )}
                >
                  <Check className="size-3.5" aria-hidden="true" />
                </button>
              )}
            </li>
          );
        })}
        {found.length === 0 && (
          <li className="col-span-full py-8 text-center text-sm text-text-secondary">
            {assets.length ? 'Nothing matches.' : 'People, places and props appear here as you write. Add one to start.'}
          </li>
        )}
      </ul>

      {Boolean(project.ignoredNames?.length) && !pick && (
        <div role="group" aria-label="Not names" className="flex max-h-24 flex-wrap items-center gap-1.5 overflow-y-auto border-t border-subtle px-4 py-2 text-xs text-text-secondary">
          <span>Not names:</span>
          {project.ignoredNames!.map((words) => (
            <Button key={words} variant="quiet" size="sm" disabled={actions.busy} aria-label={`Ask about ${words} again`} title="Ask again" onClick={() => void askAgain(words)}>
              {words}<X aria-hidden="true" />
            </Button>
          ))}
        </div>
      )}

      {removing && (
        <DeleteAssetDialog
          key={removing.id}
          project={project}
          flow={flow}
          asset={removing}
          actions={actions}
          onOpenShot={onOpenShot}
          onDeleted={() => {
            const rest = deleting.slice(1);
            setDeleting(rest);
            setMessage({ text: `Deleted ${removing.name}.` });
            if (!rest.length) setSelected(new Set());
          }}
          onClose={() => setDeleting([])}
        />
      )}
    </div>
  );
}
