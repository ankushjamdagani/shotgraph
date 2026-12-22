import { useEffect, useRef, useState } from 'react';
import { Check, Loader2, MoreHorizontal, Redo2, Undo2, X } from 'lucide-react';
import { apiJson } from '../../services/api';
import { Button, IconButton } from '../ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { formatHistoryTime } from './historyTime';
export interface ProjectHistoryEntry {
  id: string;
  revision: number;
  savedAt: string;
  label: string;
  detail?: string;
  kind: 'automatic' | 'manual';
  restoredFromId?: string;
}
function labelFor(entry: ProjectHistoryEntry) {
  if (/^Restored revision \d+$/.test(entry.label)) return 'Returned to a saved edit';
  if (/^Before restoring revision \d+$/.test(entry.label)) return 'Saved before returning to an edit';
  return entry.label;
}
export function ProjectHistoryList({ entries, revision, currentId, busy = false, busyId, onSelect, onCopy }: {
  entries: ProjectHistoryEntry[];
  revision: number;
  currentId?: string;
  busy?: boolean;
  busyId?: string;
  onSelect?: (entry: ProjectHistoryEntry) => void;
  onCopy?: (entry: ProjectHistoryEntry) => void;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(timer); }, []);
  const visible = entries.filter(entry => !entry.restoredFromId);
  if (!visible.length) return <p className="px-4 py-6 text-sm text-text-muted">No saved history yet. Edit the project or press ⌘S / Ctrl+S to save a starting point.</p>;
  return <ol aria-label="Saved project history" className="divide-y divide-subtle">
    {visible.map(entry => {
      const current = currentId ? entry.id === currentId : entry.revision === revision;
      return <li key={entry.id} className={`flex items-start ${current ? 'bg-card' : ''}`}>
        <button type="button" data-history-id={entry.id} disabled={busy || !onSelect}
          aria-label={`Move to ${labelFor(entry)}`} aria-current={current ? 'step' : undefined}
          onClick={() => { if (!current) onSelect?.(entry); }}
          className="block min-w-0 flex-1 px-4 py-3 text-left outline-none hover:bg-hover focus-visible:bg-hover focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-focus disabled:cursor-default">
          <span className="flex items-start justify-between gap-3">
            <span className="min-w-0 break-words text-sm font-medium">{labelFor(entry)}</span>
            <span className="flex shrink-0 items-center gap-1 text-xs text-text-muted">
              {busy && busyId === entry.id ? <Loader2 aria-hidden="true" className="size-3.5 animate-spin motion-reduce:animate-none" />
                : current && <><Check aria-hidden="true" className="size-3.5" />Current</>}
            </span>
          </span>
          {entry.detail && <span className="mt-1 block break-words text-xs leading-relaxed text-text-muted">{entry.detail}</span>}
          <span className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-muted">
            <time dateTime={entry.savedAt} title={new Date(entry.savedAt).toLocaleString()}>{formatHistoryTime(entry.savedAt, now)}</time>
            <span aria-hidden="true">·</span><span>{entry.kind === 'manual' ? 'Manual save' : 'Auto-save'}</span>
          </span>
        </button>
        {onCopy && <DropdownMenu><DropdownMenuTrigger asChild>
          <IconButton className="mr-2 mt-2" size="icon-sm" label={`More actions for ${labelFor(entry)}`} disabled={busy}><MoreHorizontal /></IconButton>
        </DropdownMenuTrigger><DropdownMenuContent side="left" align="start">
          <DropdownMenuItem onSelect={() => onCopy(entry)}>Open as new project</DropdownMenuItem>
        </DropdownMenuContent></DropdownMenu>}
      </li>;
    })}
  </ol>;
}
/** Auto-arrange steps on the canvas, kept apart from the project's saved edits. */
export interface LayoutHistory {
  canUndo: boolean;
  canRedo: boolean;
  undo(): void;
  redo(): void;
}
export function ProjectHistoryPanel({ projectId, revision, busy = false, layout, onClose, onRestore, onCopy }: {
  projectId: string;
  revision: number;
  busy?: boolean;
  layout?: LayoutHistory | null;
  onClose(): void;
  onRestore(historyId: string): Promise<void>;
  onCopy(historyId: string): Promise<void>;
}) {
  const [entries, setEntries] = useState<ProjectHistoryEntry[]>();
  const [currentId, setCurrentId] = useState<string>();
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busyId, setBusyId] = useState<string>();
  const [refresh, setRefresh] = useState(0);
  const inFlight = useRef(false);
  useEffect(() => {
    let active = true;
    setError('');
    void apiJson<{ entries: ProjectHistoryEntry[]; currentEntryId?: string }>(`/api/projects/${projectId}/history`)
      .then(result => { if (active) { setEntries(result.entries); setCurrentId(result.currentEntryId); } })
      .catch(cause => { if (active) setError(cause instanceof Error ? cause.message : 'History could not be loaded.'); });
    return () => { active = false; };
  }, [projectId, revision, refresh]);
  useEffect(() => {
    const update = (event: Event) => {
      if ((event as CustomEvent).detail?.id === projectId) setRefresh(value => value + 1);
    };
    window.addEventListener('studio:project-saved', update);
    return () => window.removeEventListener('studio:project-saved', update);
  }, [projectId]);
  const move = async (entry: ProjectHistoryEntry, copy = false) => {
    if (busy || inFlight.current) return;
    inFlight.current = true;
    setBusyId(entry.id); setActionError('');
    try {
      await (copy ? onCopy(entry.id) : onRestore(entry.id));
      if (!copy) setCurrentId(entry.id);
      setRefresh(value => value + 1);
    } catch (cause) { setActionError(cause instanceof Error ? cause.message : 'Could not move to this edit. Your current project was kept.'); }
    finally { inFlight.current = false; setBusyId(undefined); }
  };
  return <div className="flex max-h-[min(28rem,70vh)] min-h-0 flex-col text-text-primary" aria-busy={busy || Boolean(busyId) || undefined}>
    <div className="flex items-center justify-between border-b border-subtle px-4 py-2">
      <h2 className="text-sm font-semibold">History</h2>
      <IconButton size="icon-sm" label="Close history" disabled={busy || Boolean(busyId)} onClick={onClose}><X /></IconButton>
    </div>
    {layout && <div role="group" aria-label="Layout history" className="flex items-center gap-1 border-b border-subtle py-1.5 pl-4 pr-2">
      <span className="flex-1 text-xs">Canvas layout</span>
      <IconButton size="icon-sm" label="Undo auto-arrange" title="Undo auto-arrange" disabled={busy || !layout.canUndo} onClick={layout.undo}><Undo2 /></IconButton>
      <IconButton size="icon-sm" label="Redo auto-arrange" title="Redo auto-arrange" disabled={busy || !layout.canRedo} onClick={layout.redo}><Redo2 /></IconButton>
    </div>}
    <p className="border-b border-subtle px-4 py-3 text-xs text-text-muted">Select an edit to return to that point. Newer edits stay available.</p>
    <div className="min-h-0 flex-1 overflow-y-auto">
      {error ? <div className="space-y-2 p-4"><p role="alert" className="text-sm">{error}</p><Button size="sm" variant="secondary" onClick={() => setRefresh(value => value + 1)}>Retry history</Button></div>
        : entries ? <ProjectHistoryList entries={entries} revision={revision} currentId={currentId} busy={busy || Boolean(busyId)} busyId={busyId}
          onSelect={entry => { void move(entry); }} onCopy={entry => { void move(entry, true); }} /> : <p role="status" className="p-4 text-sm text-text-muted">Loading history…</p>}
    </div>
    {actionError && <p role="alert" className="border-t border-subtle p-4 text-xs text-text-muted">{actionError}</p>}
  </div>;
}
