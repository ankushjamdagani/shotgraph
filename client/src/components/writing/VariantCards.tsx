import { useEffect, useRef, useState } from 'react';
import { Check, Plus, Columns2, GitBranch, X } from 'lucide-react';
import type { FilmProject } from '../../types';
import { draftSections, type WritingVariant } from './writingBranches';
import { toast } from '../../services/toastService';

export function VariantCards({
  stage,
  onCreate,
  project,
  drafts,
  current,
  onPick,
  onBranch,
  onActivate,
  onFlush,
}: {
  stage: 'story' | 'script';
  onCreate: (name: string) => Promise<void>;
  project: FilmProject;
  drafts: WritingVariant[];
  current: WritingVariant;
  onPick: (draft: WritingVariant) => void;
  onBranch?: (name: string) => Promise<unknown>;
  onActivate: () => Promise<void>;
  onFlush: () => Promise<boolean>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<'create' | 'branch' | 'compare'>('create');
  const [otherId, setOther] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const others = drafts.filter((d) => d.id !== current.id);
  const other = others.find((d) => d.id === otherId) ?? others[0];
  const duplicate = drafts.some((d) => d.name.toLowerCase() === name.trim().toLowerCase());
  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await task();
      dialog.current?.close();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update draft');
    } finally {
      setBusy(false);
    }
  };
  const row =
    'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-hover disabled:opacity-40';
  const story = stage === 'story';
  const kind = story ? 'story' : 'screenplay';
  const selected = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const card = selected.current;
    const strip = card?.parentElement;
    if (!strip || !card) return;
    const x = card.offsetLeft;
    if (x < strip.scrollLeft || x + card.offsetWidth > strip.scrollLeft + strip.clientWidth)
      strip.scrollLeft = Math.max(0, x - 8);
  }, [current.id]);
  const show = async (next: typeof mode) => {
    if (!(await onFlush())) return;
    setMode(next);
    setName('');
    setOther('');
    dialog.current?.showModal();
  };
  const action =
    'inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-text-muted hover:bg-hover hover:text-text-primary disabled:opacity-50';
  return (
    <div data-art-exclusion className="mx-auto mb-3 max-w-[840px] space-y-2 max-[900px]:mx-6">
      <div
        role="group"
        aria-label={story ? 'Story variants' : 'Screenplay variants'}
        className="relative flex snap-x gap-3 overflow-x-auto pb-2"
      >
        {drafts.map((item) => {
          const chosen = item.id === current.id;
          return (
            <button
              key={item.id}
              ref={chosen ? selected : undefined}
              aria-label={'Open ' + kind + ' ' + item.name}
              aria-pressed={chosen}
              disabled={busy}
              onClick={() => {
                if (!chosen) onPick(item);
              }}
              className={
                'flex w-[min(78%,272px)] grow shrink-0 snap-start flex-col gap-2 rounded-xl border p-4 text-left transition focus-visible:outline-offset-[-3px] ' +
                (chosen ? 'border-text-primary/60 bg-card' : 'border-subtle hover:bg-card')
              }
            >
              <span className="flex w-full items-center justify-between gap-2 text-sm font-semibold">
                <span className="truncate">{item.name}</span>
                {chosen && <Check size={15} />}
              </span>
              <span className="line-clamp-2 [overflow-wrap:anywhere] text-sm leading-5 text-text-muted">
                {item.summary}
              </span>
              <span className="mt-auto flex w-full items-center justify-between pt-1 text-xs text-text-muted">
                {item.detail}
                {(item.active || chosen) && (
                  <span className="font-medium text-text-primary">{item.active ? 'Active' : 'Preview'}</span>
                )}
              </span>
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <button className={action + ' border border-control'} onClick={() => void show('create')}>
          <Plus size={15} />
          {story ? 'New direction' : 'New screenplay'}
        </button>
        {drafts.length > 1 && (
          <button className={action} onClick={() => void show('compare')}>
            <Columns2 size={14} />
            {story ? 'Compare stories' : 'Compare screenplays'}
          </button>
        )}
        {onBranch && (
          <button className={action} onClick={() => void show('branch')}>
            <GitBranch size={14} />
            Branch story
          </button>
        )}
        {!current.active && (
          <button
            className={action + ' ml-auto border border-control'}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                if (await onFlush()) await onActivate();
              })
            }
          >
            {story && current.scriptId ? 'Activate story & screenplay' : 'Make active'}
          </button>
        )}
      </div>
      <dialog
        ref={dialog}
        aria-label={mode === 'compare' ? 'Compare variants' : 'Name variant'}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        className={
          'm-auto max-h-[85vh] rounded-dialog border border-subtle bg-surface p-5 text-sm text-text-primary backdrop:bg-black/60 ' +
          (mode === 'compare' ? 'w-[1040px]' : 'w-[430px]')
        }
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">
            {mode === 'create'
              ? 'New ' + kind
              : mode === 'branch'
                ? 'Branch this story'
                : 'Compare ' + (story ? 'stories' : 'screenplays')}
          </h2>
          <button
            aria-label="Close drafts"
            disabled={busy}
            onClick={() => dialog.current?.close()}
            className="rounded p-1 hover:bg-hover"
          >
            <X size={18} />
          </button>
        </div>
        <fieldset disabled={busy}>
          {mode !== 'compare' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim() && !duplicate)
                  void run(() =>
                    mode === 'branch' && onBranch ? onBranch(name.trim()) : onCreate(name.trim()),
                  );
              }}
            >
              <p className="mb-4 leading-6 text-text-muted">
                {mode === 'branch'
                  ? 'Copy the current story and selected screenplay. Production stays with the original.'
                  : story
                    ? 'Start a blank story from this idea.'
                    : 'Start a blank screenplay for the selected story.'}
              </p>
              <label className="block">
                {mode === 'branch' ? 'Draft name' : story ? 'Story name' : 'Screenplay name'}
                <input
                  autoFocus
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-2 block w-full rounded-lg border border-control bg-card p-3"
                  placeholder="A different ending"
                />
              </label>
              {duplicate && <p role="alert">Choose a different name.</p>}
              <button
                disabled={!name.trim() || duplicate}
                className="mt-5 rounded-full bg-text-primary px-4 py-2 font-medium text-app disabled:opacity-40"
              >
                {mode === 'branch' ? 'Create branch' : 'Create ' + kind}
              </button>
            </form>
          )}
          {mode === 'compare' && other && (
            <>
              <div className="mb-4 grid grid-cols-2 items-center gap-6">
                <strong className="truncate">{current.name}</strong>
                <select
                  aria-label="Compare with"
                  value={other.id}
                  onChange={(e) => setOther(e.target.value)}
                  className="rounded-lg bg-card p-2"
                >
                  {others.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="max-h-[55vh] overflow-auto">
                {draftSections(project, current).map((left, i) => {
                  if (!story && i !== 2) return null;
                  const right = draftSections(project, other)[i];
                  return (
                    <section key={i} className="border-t border-subtle py-5">
                      <h3 className="mb-3 font-semibold">
                        {['Idea', 'Story', 'Screenplay'][i]}{' '}
                        <span className="ml-2 text-xs font-normal text-text-muted">
                          {left === right ? 'Unchanged' : 'Different'}
                        </span>
                      </h3>
                      <div className="grid grid-cols-2 gap-6 whitespace-pre-wrap leading-6 [overflow-wrap:anywhere]">
                        <div>{left || '—'}</div>
                        <div>{right || '—'}</div>
                      </div>
                    </section>
                  );
                })}
              </div>
              <button className={row} onClick={() => void run(async () => onPick(other))}>
                Open {other.name}
              </button>
            </>
          )}
        </fieldset>
      </dialog>
    </div>
  );
}
