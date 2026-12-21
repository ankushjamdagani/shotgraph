import { useRef, useState } from 'react';
import { Check, ChevronDown, Columns2, GitBranch, X } from 'lucide-react';
import type { FilmProject } from '../../types';
import { draftSections, type WritingDraft } from './writingBranches';
import { toast } from '../../services/toastService';

export function DraftPicker({
  project,
  drafts,
  current,
  onPick,
  onBranch,
  onActivate,
  onFlush,
}: {
  project: FilmProject;
  drafts: WritingDraft[];
  current: WritingDraft;
  onPick: (draft: WritingDraft) => void;
  onBranch: (name: string) => Promise<unknown>;
  onActivate: () => Promise<void>;
  onFlush: () => Promise<boolean>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<'list' | 'branch' | 'compare'>('list');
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
  return (
    <>
      <button
        type="button"
        aria-label="Switch draft"
        aria-haspopup="dialog"
        className="inline-flex max-w-[46vw] items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-hover"
        onClick={async () => {
          if (!(await onFlush())) return;
          setMode('list');
          setName('');
          setOther('');
          dialog.current?.showModal();
        }}
      >
        <GitBranch size={15} />
        <span className="truncate">{current.name}</span>
        {!current.active && <span className="text-xs text-text-muted">Preview</span>}
        <ChevronDown size={14} />
      </button>
      <dialog
        ref={dialog}
        aria-label="Writing drafts"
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
            {mode === 'list' ? 'Writing drafts' : mode === 'branch' ? 'Branch this draft' : 'Compare drafts'}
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
          {mode === 'list' && (
            <>
              <div className="mb-2 max-h-[42vh] overflow-auto border-b border-subtle pb-2">
                {drafts.map((d) => (
                  <button
                    key={d.id}
                    className={row}
                    aria-pressed={current.id === d.id}
                    onClick={() => void run(async () => onPick(d))}
                  >
                    <Check size={15} className={current.id === d.id ? '' : 'invisible'} />
                    <span className="flex-1 truncate">{d.name}</span>
                    <span className="text-xs text-text-muted">
                      {d.active ? 'Active' : d.scriptId ? 'Screenplay' : 'Story'}
                    </span>
                  </button>
                ))}
              </div>
              <button className={row} onClick={() => setMode('branch')}>
                <GitBranch size={16} />
                Explore another direction
              </button>
              <button className={row} disabled={!other} onClick={() => setMode('compare')}>
                <Columns2 size={16} />
                Compare drafts
              </button>
              {!current.active && (
                <button className={row} onClick={() => void run(onActivate)}>
                  <Check size={16} />
                  Make active
                </button>
              )}
              <p className="mt-3 px-3 text-xs leading-5 text-text-muted">
                Canvas follows the active draft. Use History to recover earlier edits.
              </p>
            </>
          )}
          {mode === 'branch' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim() && !duplicate) void run(() => onBranch(name.trim()));
              }}
            >
              <p className="mb-4 leading-6 text-text-muted">
                Start with the writing from “{current.name}”. Shots, takes and cuts stay with the original.
                Project settings and assets are shared.
              </p>
              <label className="block">
                Draft name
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
                Create branch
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
    </>
  );
}
