import { useState } from 'react';
import { apiJson } from '../../services/api';
import type { FilmProject } from '../../types';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { activeWorkingCutId, updateWorkingCut } from './workingCuts';

export function WorkingCutControls({ project, onChange }: { project: FilmProject; onChange: (project: FilmProject) => void }) {
  const [dialog, setDialog] = useState<'enable' | 'variant'>();
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const cutId = activeWorkingCutId(project);
  const variants = Object.entries(project.workingCutSequence?.cuts ?? {}).filter(([, cut]) => cut.scriptId === project.activeScriptId);

  const run = async (operation: () => Promise<FilmProject>) => {
    setBusy(true);
    setError(undefined);
    try {
      onChange(await operation());
      setDialog(undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the Working Cut.');
    } finally {
      setBusy(false);
    }
  };

  const create = (start?: 'copy' | 'empty') => run(async () => {
    const route = `/api/projects/${project.id}/working-cuts`;
    const result = await apiJson<{ project: FilmProject }>(start ? route : route + '/enable', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, errorToast: false,
      body: JSON.stringify({ revision: project.revision ?? 0, ...(start ? { sourceId: cutId, title: title.trim(), start } : {}) }),
    });
    return result.project;
  });

  return <>
    {project.workingCutSequence ? <>
      {variants.length > 0 && <Select value={cutId ?? ''} onValueChange={value => void run(() => updateWorkingCut(project, value, { activate: true }))} disabled={busy}>
        <SelectTrigger aria-label="Active Working Cut" className="h-8 max-w-60"><SelectValue placeholder="Choose a cut" /></SelectTrigger>
        <SelectContent>{variants.map(([id]) => <SelectItem key={id} value={id}>{project.nodes[id]?.title ?? id}</SelectItem>)}</SelectContent>
      </Select>}
      {cutId && <Button size="sm" variant="secondary" onClick={() => { setError(undefined); setTitle(''); setDialog('variant'); }}>New cut variant</Button>}
    </> : project.activeScriptId && <Button size="sm" variant="secondary" onClick={() => { setError(undefined); setDialog('enable'); }}>Enable Working Cut variants</Button>}
    {error && !dialog && <span role="alert">{error}</span>}
    <Dialog open={!!dialog} onOpenChange={open => { if (!open && !busy) setDialog(undefined); }}>
      <DialogContent>
        <DialogTitle>{dialog === 'enable' ? 'Enable Working Cut variants' : 'Create a Working Cut variant'}</DialogTitle>
        <DialogDescription>{dialog === 'enable'
          ? 'Copy your saved scene order, takes, and trims into the original cuts. This preserves the source media and creates a project backup.'
          : 'Choose what to copy. The current cut stays active.'}</DialogDescription>
        {dialog === 'variant' && <label className="grid gap-1 text-sm">Cut name<Input value={title} onChange={event => setTitle(event.target.value)} /></label>}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex flex-wrap gap-2">
          {dialog === 'enable' ? <Button loading={busy} onClick={() => void create()}>Enable variants</Button> : <>
            <Button disabled={busy || !title.trim()} onClick={() => void create('copy')}>Copy current cut</Button>
            <Button disabled={busy || !title.trim()} variant="secondary" onClick={() => void create('empty')}>Start empty</Button>
          </>}
        </div>
      </DialogContent>
    </Dialog>
  </>;
}
