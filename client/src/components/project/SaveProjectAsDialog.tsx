import { useState } from 'react';
import { apiJson, projectRevision } from '../../services/api';
import type { FilmProject } from '../../types';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
export function SaveProjectAsDialog({ project, saveProject, onClose, onSaved }: {
  project: FilmProject;
  saveProject(): Promise<boolean>;
  onClose(): void;
  onSaved(project: FilmProject): void;
}) {
  const [name, setName] = useState(`${project.name} copy`);
  const [destination, setDestination] = useState(`${project.projectRoot}-copy`);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState('');
  const pick = async () => {
    setPicking(true); setError('');
    try {
      const result = await apiJson<{ path: string | null }>('/api/projects/pick-directory', { method: 'POST', errorToast: false });
      if (result.path) {
        const folderName = name.trim().replace(/[\\/:*?"<>|]/g, '-').replace(/^\.+$/, 'project') || 'project';
        setDestination(`${result.path.replace(/[\\/]+$/, '')}/${folderName}`);
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not choose a folder. Enter the path below.'); }
    finally { setPicking(false); }
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || picking) return;
    setBusy(true); setError('');
    try {
      if (!await saveProject()) throw new Error('The current project has changes that could not be saved. Close this dialog and review them before saving a copy.');
      const result = await apiJson<{ project: FilmProject }>(`/api/projects/${project.id}/save-as`, {
        method: 'POST', errorToast: false, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), path: destination.trim(), revision: projectRevision(project.id) }),
      });
      onSaved(result.project);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The copy could not be saved. Your original project is unchanged.'); }
    finally { setBusy(false); }
  };
  return <Dialog open onOpenChange={open => { if (!open && !busy && !picking) onClose(); }}>
    <DialogContent onEscapeKeyDown={event => { if (busy || picking) event.preventDefault(); }} onPointerDownOutside={event => { if (busy || picking) event.preventDefault(); }}>
      <DialogTitle>Save project as</DialogTitle>
      <DialogDescription>Create an independent copy with its own media, then open it. The current project stays in its original folder.</DialogDescription>
      <form onSubmit={event => { void submit(event); }} className="mt-5 space-y-4">
        <label className="grid gap-1.5 text-sm">Project name<Input required maxLength={200} value={name} onChange={event => setName(event.target.value)} disabled={busy} /></label>
        <label className="grid gap-1.5 text-sm">New project folder<Input required value={destination} onChange={event => setDestination(event.target.value)} disabled={busy || picking} /></label>
        <Button size="sm" variant="secondary" loading={picking} disabled={busy} onClick={() => { void pick(); }}>Choose parent folder…</Button>
        {error && <p role="alert" className="text-sm text-text-muted">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" disabled={busy || picking} onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy} disabled={picking || !name.trim() || !destination.trim()}>Save as</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}
