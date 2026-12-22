import { StoryDirections, type StoryDirectionsProps } from './StoryDirections';
import { BriefFields } from './CreativeBriefEditor';
import { effectiveBrief, type CreativeBrief } from '../../../../server/src/domain/creativeBrief';
import { resolveAncestorIdea } from '../../../../server/src/domain/idea';
import { briefChanges } from './briefChanges';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, Compass, Copy, FilePenLine, Plus, X } from 'lucide-react';
import type { FilmProject } from '../../types';
import { type WritingVariant } from './writingBranches';
import { toast } from '../../services/toastService';

export function VariantCards({
  stage,
  onCreate,
  project,
  drafts,
  current,
  onPick,
  onBranch,
  directions,
  onActivate,
  onFlush,
  compact = false,
}: {
  stage: 'story' | 'script';
  onCreate: (name: string) => Promise<void>;
  project: FilmProject;
  drafts: WritingVariant[];
  current?: WritingVariant;
  directions?: Omit<StoryDirectionsProps, 'project'>;
  onPick: (draft: WritingVariant) => void;
  onBranch?: (name: string, brief: CreativeBrief) => Promise<unknown>;
  onActivate: () => Promise<void>;
  onFlush: () => Promise<boolean>;
  compact?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<'choose' | 'directions' | 'create' | 'branch'>('choose');
  const [name, setName] = useState('');
  const [brief, setBrief] = useState<CreativeBrief>({});
  const [busy, setBusy] = useState(false);
  const duplicate = drafts.some((d) => d.name.toLowerCase() === name.trim().toLowerCase());

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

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

  const show = async (next: typeof mode) => {
    if (!dialog.current?.open && !(await onFlush())) return;
    if (next === 'branch' && current) {
      const source = project.nodes[current.id];
      setBrief(effectiveBrief(project, source));
    }
    setMode(next);
    setName('');
    if (!dialog.current?.open) dialog.current?.showModal();
  };

  return (
    <div data-art-exclusion className={compact ? 'relative flex flex-col gap-2' : 'relative flex items-center gap-2'}>
      {compact ? (
        <div
          role="group"
          aria-label={story ? 'Story variants' : 'Screenplay variants'}
          className="flex flex-col gap-1.5"
        >
          <div className="max-h-56 space-y-0.5 overflow-y-auto">
            <button
              type="button"
              disabled={busy}
              onClick={() => void show(story ? 'choose' : 'create')}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs font-medium text-text-muted transition-colors duration-fast ease-studio hover:bg-row-hover hover:text-text-primary disabled:opacity-50 focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus"
            >
              <Plus size={13} aria-hidden="true" className="shrink-0" />
              <span>New {kind}</span>
            </button>
            {drafts.map((item) => {
              const chosen = item.id === current?.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={chosen}
                  aria-label={'Open ' + kind + ' ' + item.name}
                  disabled={busy}
                  onClick={() => {
                    if (!chosen) onPick(item);
                  }}
                  className={
                    'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors duration-fast ease-studio focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus ' +
                    (chosen
                      ? 'bg-card font-medium text-text-primary'
                      : 'text-text-muted hover:bg-row-hover hover:text-text-primary')
                  }
                >
                  <span className="flex w-3 shrink-0 items-center justify-center">
                    {item.active ? (
                      <span
                        className="size-1.5 rounded-full bg-success"
                        title="Active"
                        aria-hidden="true"
                      />
                    ) : chosen ? (
                      <Check size={12} className="text-text-primary" aria-hidden="true" />
                    ) : null}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{item.name}</span>
                  {item.detail && (
                    <span className="shrink-0 font-mono tabular-nums text-[11px] font-normal text-text-muted">
                      {item.detail}
                    </span>
                  )}
                  {chosen && !item.active && (
                    <span className="shrink-0 rounded bg-hover px-1.5 py-0.5 text-[10px] font-medium text-text-primary">
                      Preview
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {current && !current.active && (
            <button
              type="button"
              className="h-control-sm w-full rounded-md border border-success/30 bg-success/12 px-2.5 text-center text-xs font-medium text-success transition-colors duration-fast ease-studio hover:bg-success/20 disabled:opacity-50 focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus"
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
      ) : (
        <div
          ref={menuRef}
          role="group"
          aria-label={story ? 'Story variants' : 'Screenplay variants'}
          className="relative flex items-center gap-1.5"
        >
          <button
            type="button"
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            disabled={busy}
            onClick={() => setMenuOpen((v) => !v)}
            className="inline-flex max-w-[260px] items-center gap-2 rounded-full border border-control bg-card/80 px-3 py-1.5 text-xs font-medium text-text-primary transition hover:border-text-primary/40 hover:bg-hover disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-focus"
          >
            <span className="flex min-w-0 items-center gap-1.5">
              {current?.active ? (
                <span
                  className="size-1.5 shrink-0 rounded-full bg-success"
                  title="Active"
                  aria-hidden="true"
                />
              ) : (
                <span className="shrink-0 rounded bg-hover px-1.5 py-0.5 text-[10px] font-medium text-text-primary">
                  Preview
                </span>
              )}
              <span className="truncate">{current?.name ?? (story ? 'Story' : 'Screenplay')}</span>
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              {current?.detail && (
                <span className="font-mono tabular-nums text-[11px] font-normal text-text-muted">
                  {current.detail}
                </span>
              )}
              <ChevronDown size={13} aria-hidden="true" className="text-text-muted" />
            </span>
          </button>

          {current && !current.active && (
            <button
              type="button"
              className="shrink-0 rounded-full border border-success/30 bg-success/12 px-2.5 py-1.5 text-xs font-medium text-success transition hover:bg-success/20 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-focus"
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

          {menuOpen && (
            <div
              role="menu"
              aria-label={story ? 'Story drafts' : 'Screenplay drafts'}
              className="absolute right-0 top-full z-30 mt-2 w-72 rounded-lg border border-subtle bg-surface p-1.5 text-xs shadow-dialog"
            >
              <button
                type="button"
                role="menuitem"
                disabled={busy}
                onClick={() => {
                  setMenuOpen(false);
                  void show(story ? 'choose' : 'create');
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-text-muted transition hover:bg-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus"
              >
                <Plus size={13} aria-hidden="true" />
                <span>New {kind}</span>
              </button>
              <div className="my-1 border-t border-subtle" />
              <div className="max-h-64 space-y-0.5 overflow-y-auto">
                {drafts.map((item) => {
                  const chosen = item.id === current?.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={chosen}
                      aria-label={'Open ' + kind + ' ' + item.name}
                      disabled={busy}
                      onClick={() => {
                        setMenuOpen(false);
                        if (!chosen) onPick(item);
                      }}
                      className={
                        'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition focus-visible:outline-2 focus-visible:outline-focus ' +
                        (chosen
                          ? 'bg-card font-medium text-text-primary'
                          : 'text-text-muted hover:bg-hover hover:text-text-primary')
                      }
                    >
                      <span className="flex w-3.5 shrink-0 items-center justify-center">
                        {item.active ? (
                          <span
                            className="size-1.5 rounded-full bg-success"
                            title="Active"
                            aria-hidden="true"
                          />
                        ) : chosen ? (
                          <Check size={12} className="text-text-primary" aria-hidden="true" />
                        ) : null}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{item.name}</span>
                      {item.detail && (
                        <span className="shrink-0 font-mono tabular-nums text-[11px] font-normal text-text-muted">
                          {item.detail}
                        </span>
                      )}
                      {chosen && !item.active && (
                        <span className="shrink-0 rounded bg-hover px-1.5 py-0.5 text-[10px] font-medium text-text-primary">
                          Preview
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      <dialog
        ref={dialog}
        aria-label={mode === 'choose' ? 'New story' : mode === 'directions' ? 'Explore story directions' : 'Name variant'}
        onClose={() => setMode('choose')}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        className={
          'm-auto max-h-[85vh] rounded-dialog border border-subtle bg-surface p-5 text-sm text-text-primary backdrop:bg-black/60 ' +
          (mode === 'branch' || mode === 'directions' ? 'w-[min(92vw,680px)]' : 'w-[430px]')
        }
      >
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            {story && mode !== 'choose' && (
              <button aria-label="Back to new story" disabled={busy} onClick={() => setMode('choose')} className="rounded p-1 hover:bg-hover">
                <ArrowLeft size={16} />
              </button>
            )}
            <h2 className="text-lg font-semibold">
              {mode === 'directions' ? 'Explore story directions'
                : mode === 'branch' ? 'Duplicate current story'
                : mode === 'create' && story ? 'Write from scratch' : 'New ' + kind}
            </h2>
          </div>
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
          {story && mode === 'choose' && (
            <div className="space-y-1">
              <button className={row} onClick={() => setMode('create')}>
                <FilePenLine size={16} /> Write from scratch
              </button>
              {directions && (
                <button className={row} onClick={() => setMode('directions')}>
                  <Compass size={16} /> Explore story directions
                </button>
              )}
              <button className={row} disabled={!current || !onBranch} onClick={() => void show('branch')}>
                <Copy size={16} /> Duplicate current story
              </button>
            </div>
          )}
          {mode === 'directions' && directions && (
            <StoryDirections
              {...directions}
              project={project}
              onChoose={async (direction) => {
                setBusy(true);
                try {
                  await directions.onChoose(direction);
                  dialog.current?.close();
                } finally {
                  setBusy(false);
                }
              }}
            />
          )}
          {(mode === 'create' || mode === 'branch') && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim() && !duplicate) {
                  const idea = resolveAncestorIdea(project, current ? project.nodes[current.id] : undefined);
                  const changes = briefChanges(effectiveBrief(project, idea), brief);
                  void run(() =>
                    mode === 'branch' && onBranch ? onBranch(name.trim(), changes) : onCreate(name.trim()),
                  );
                }
              }}
            >
              <p className="mb-4 leading-6 text-text-muted">
                {mode === 'branch'
                  ? current?.scriptId ? 'Copy this story and its selected screenplay. You can adjust the brief below.' : 'Copy this story. You can adjust the brief below.'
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
              {mode === 'branch' && <BriefFields value={brief} change={setBrief} />}
              {duplicate && <p role="alert">Choose a different name.</p>}
              <button
                disabled={!name.trim() || duplicate}
                className="mt-5 rounded-full bg-text-primary px-4 py-2 font-medium text-app disabled:opacity-40"
              >
                {mode === 'branch' ? 'Save variation' : 'Create ' + kind}
              </button>
            </form>
          )}
        </fieldset>
      </dialog>
    </div>
  );
}
