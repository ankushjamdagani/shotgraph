import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { FilmProject } from '../../types';
import { apiJson, projectRevision } from '../../services/api';
import { toast } from '../../services/toastService';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '../ui/dropdown-menu';

type Dialogs = { kind: 'new' } | { kind: 'rename' } | { kind: 'delete' };

/** Cut versions of the active Script: switch, add (copy or fresh assembly), rename, delete. */
export function CutVersionMenu({ project, cutId, flush, onUpdateProject }: {
  project: FilmProject;
  cutId: string;
  /** Saves pending timeline edits; resolves false when they could not be saved. */
  flush: () => Promise<boolean>;
  onUpdateProject: (project: FilmProject) => void;
}) {
  const scriptId = project.timelines[cutId]?.filmScriptId;
  const cuts = Object.keys(project.timelines).filter((id) => project.timelines[id].filmScriptId === scriptId);
  const [dialog, setDialog] = useState<Dialogs>();
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const current = project.nodes[cutId]?.title ?? 'Cut';
  const revision = () => projectRevision(project.id) || project.revision || 0;
  const base = `/api/projects/${project.id}/timelines`;

  const call = async (work: () => Promise<{ project: FilmProject }>) => {
    if (busy) return;
    setBusy(true);
    try {
      if (!(await flush())) return;
      onUpdateProject((await work()).project);
      setDialog(undefined);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const json = (method: string, url: string, body?: object) => apiJson<{ project: FilmProject }>(url, {
    method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined,
  });
  const create = (start: 'copy' | 'assembly') => {
    const name = title.trim();
    if (name) void call(() => json('POST', base, { revision: revision(), title: name, start }));
  };
  const open = (kind: Dialogs['kind']) => {
    setTitle(kind === 'new' ? `Cut ${cuts.length + 1}` : kind === 'rename' ? current : '');
    setDialog({ kind });
  };

  return <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="quiet" aria-label={`Cut version: ${current}`} disabled={busy}>
          <span className="max-w-40 truncate">{current}</span><ChevronDown aria-hidden className="size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-56">
        <DropdownMenuRadioGroup value={cutId} onValueChange={(id) => {
          if (id !== cutId) void call(() => json('PATCH', `${base}/${id}`, { revision: revision(), activate: true }));
        }}>
          {cuts.map((id) => <DropdownMenuRadioItem key={id} value={id}>{project.nodes[id]?.title ?? 'Cut'}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => open('new')}>New cut version…</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => open('rename')}>Rename…</DropdownMenuItem>
        <DropdownMenuItem disabled={cuts.length < 2} onSelect={() => open('delete')}>Delete…</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <Dialog open={!!dialog} onOpenChange={(next) => { if (!next && !busy) setDialog(undefined); }}>
      <DialogContent>
        {dialog?.kind === 'delete' ? <>
          <DialogTitle>Delete {current}?</DialogTitle>
          <DialogDescription>Its edits are removed. Takes, shots and the other cut versions stay.</DialogDescription>
          <div className="flex justify-end gap-2">
            <Button variant="quiet" onClick={() => setDialog(undefined)}>Keep</Button>
            <Button variant="destructive" disabled={busy}
              onClick={() => void call(() => json('DELETE', `${base}/${cutId}?revision=${revision()}`))}>Delete cut version</Button>
          </div>
        </> : <form className="grid gap-4" onSubmit={(event) => {
          event.preventDefault();
          const name = title.trim();
          if (!name) return;
          // Enter copies the open cut; a fresh assembly is the explicit alternative.
          if (dialog?.kind === 'rename') void call(() => json('PATCH', `${base}/${cutId}`, { revision: revision(), title: name }));
          else create('copy');
        }}>
          <DialogTitle>{dialog?.kind === 'rename' ? 'Rename cut version' : 'New cut version'}</DialogTitle>
          <DialogDescription>{dialog?.kind === 'rename'
            ? 'Cut versions belong to the active Script.'
            : `Start from ${current}, or from a fresh assembly of the shot lists.`}</DialogDescription>
          <label className="grid gap-1 text-sm">Name
            <Input autoFocus aria-label="Cut version name" value={title} maxLength={80} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <div className="flex justify-end gap-2">
            {dialog?.kind === 'rename'
              ? <Button type="submit" disabled={busy || !title.trim()}>Rename</Button>
              : <>
                <Button type="button" variant="secondary" disabled={busy || !title.trim()} onClick={() => create('assembly')}>Fresh assembly</Button>
                <Button type="submit" disabled={busy || !title.trim()}>Copy {current}</Button>
              </>}
          </div>
        </form>}
      </DialogContent>
    </Dialog>
  </>;
}
