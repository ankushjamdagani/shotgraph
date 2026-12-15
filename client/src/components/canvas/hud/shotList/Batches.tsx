import { useEffect, useState } from 'react';
import type { FilmProject, VersionNode } from '../../../../types';
import { apiJson } from '../../../../services/api';
import { toast } from '../../../../services/toastService';
import { Button } from '../../../ui/button';
import { DropdownMenuItem, DropdownMenuTrigger } from '../../../ui/dropdown-menu';
import { StoryboardMenu, StoryboardMenuContent } from '../StoryboardGenerationSettings';

type Preview = { planId: string; willCreateShot: boolean; ends: string[] };
type Job = {
  id: string; nodeId: string; status: string; error?: string;
  counts?: { completed: number; skipped: number; stale: number; failed: number };
  completedPlanIds?: string[]; failed?: {planId: string; error: string}[];
};

export function Batches({ project, scene, selected, sketches, previs, disabled, onPrevis, onProject }: {
  project: FilmProject; scene: VersionNode; selected?: string; sketches: string[]; previs: number;
  disabled: boolean; onPrevis: () => void; onProject: (project: FilmProject) => void;
}) {
  const [scope, setScope] = useState('default');
  const [preview, setPreview] = useState<Preview[]>();
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState('');
  const base = `/api/projects/${encodeURIComponent(project.id)}`;
  const url = `${base}/nodes/${encodeURIComponent(scene.id)}`;
  const selection = scope === 'selected' ? selected : undefined;
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ scope, onlyMissing: 'true' });
    if (selection) query.set('planIds', selection);
    setPreview(undefined);
    void apiJson<{panels: Preview[]}>(`${url}/keyframes/batch-preview?${query}`, {
      signal: controller.signal, errorToast: false,
    }).then(data => {
      if (!controller.signal.aborted) setPreview(data.panels);
    }).catch(() => {
      if (!controller.signal.aborted) setReport('Could not preview keyframes.');
    });
    return () => controller.abort();
  }, [url, scope, selection, project.revision]);

  async function run(sketch: boolean) {
    setBusy(true);
    setReport('Queued…');
    try {
      const { job } = await apiJson<{job: Job}>(url + (sketch ? '/plan-frames/batch' : '/keyframes/batch'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sketch ? { planIds: sketches.slice(0, 64), onlyMissing: false }
          : { scope, planIds: selection ? [selection] : undefined, onlyMissing: true }),
      });
      const poll = `${base}/nodes/${encodeURIComponent(job.nodeId)}/plan-jobs/${encodeURIComponent(job.id)}`;
      for (;;) {
        await new Promise(resolve => setTimeout(resolve, 1500));
        const data = await apiJson<{job: Job; project?: FilmProject}>(poll);
        const { counts, status, failed, completedPlanIds } = data.job;
        setReport(counts ? `${counts.completed} complete · ${counts.skipped} skipped · ${counts.stale} stale · ${counts.failed} failed`
          : `${completedPlanIds?.length ?? 0} sketches · ${failed?.length ?? 0} failed`);
        if (['complete','failed','cancelled'].includes(status)) {
          onProject(data.project ?? await apiJson<FilmProject>(base));
          if (data.job.error) toast.error(data.job.error);
          break;
        }
      }
    } catch (error) {
      setReport(error instanceof Error ? error.message : 'Batch failed.');
    } finally {
      setBusy(false);
    }
  }
  const count = preview?.filter(item => item.ends.length).length;
  return <StoryboardMenu id="batches">
    <DropdownMenuTrigger asChild><Button size="sm" variant="quiet" disabled={busy}>Batches</Button></DropdownMenuTrigger>
    <StoryboardMenuContent id="batches">
      <DropdownMenuItem disabled={disabled || !sketches.length} onSelect={() => void run(true)}>Sketches for {Math.min(64, sketches.length)}</DropdownMenuItem>
      <DropdownMenuItem disabled={disabled || !previs} onSelect={onPrevis}>Previs for {previs}</DropdownMenuItem>
      {(['default', 'selected', 'all'] as const).map((value, index) =>
        <DropdownMenuItem key={value} onSelect={event => { event.preventDefault(); setScope(value); }}>
          {scope === value ? '✓ ' : ''}{['Default angles','Selected plan','All coverage'][index]}
        </DropdownMenuItem>)}
      <DropdownMenuItem disabled={disabled || !count} onSelect={() => void run(false)}>Keyframes for {count ?? '…'}</DropdownMenuItem>
      {preview && <p className="px-2 text-xs">{preview.filter(item => item.willCreateShot).length} new Shots · {preview.flatMap(item => item.ends).length} frames</p>}
      {report && <p role="status" className="max-w-56 px-2 text-xs">{report}</p>}
    </StoryboardMenuContent>
  </StoryboardMenu>;
}
