import { useEffect, useRef, useState } from 'react';
import { Download, FolderSearch } from 'lucide-react';
import type { FilmProject } from '../../types';
import { apiJson, projectRevision } from '../../services/api';
import { useProjectEditor } from '../../services/projectEditing';
import { toast } from '../../services/toastService';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { SegmentedControl } from '../ui/segmented-control';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Switch } from '../ui/switch';
import { FilmMapBar } from './FilmMapBar';
import { filmMap, inSeconds } from './filmMap';

/** Something the film still needs, and the way to it. */
export interface ExportFix { id: string; text: string; label: string; go: () => void }

type Format = 'video' | 'davinci' | 'source';
type Readiness = { blocker?: string; warnings: string[] };
type HistoryEntry = { id: string; at: string; format: Format; detail: string; cutId: string; cutTitle: string; path: string; stale: boolean };
type Status = {
  cutId: string;
  output?: { width: number; height: number; fps: number };
  readiness: { offline: Readiness; master: Readiness };
  history: HistoryEntry[];
};
type Job = { status: 'running' | 'complete' | 'failed' | 'cancelled'; action: string; progress?: number; message?: string; error?: string };

const formats: { value: Format; label: string; action: string; description: string }[] = [
  { value: 'video', label: 'Video file', action: 'Export video', description: 'One rendered file to watch or share.' },
  { value: 'davinci', label: 'DaVinci Resolve', action: 'Export for DaVinci', description: 'FCPXML, EDL, copied media and subtitles.' },
  { value: 'source', label: 'Source package', action: 'Export source package', description: 'Media, code sources and the timeline manifest.' },
];

const colorSpaces = { rec709: 'Rec.709', srgb: 'sRGB', rec2020: 'Rec.2020' };

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** The header Export: how much of the film is there, what it still needs, and the file to make of it. */
export function ExportPopover({ project, open, onOpenChange, onUpdateProject, fixes = [] }: {
  project: FilmProject;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdateProject: (project: FilmProject) => void;
  fixes?: ExportFix[];
}) {
  const editor = useProjectEditor();
  const activeCut = project.activeWorkingCutId;
  const scriptId = activeCut ? project.timelines[activeCut]?.filmScriptId : undefined;
  const cuts = Object.keys(project.timelines).filter((id) => project.timelines[id].filmScriptId === scriptId);
  const [cutId, setCutId] = useState(activeCut);
  const [format, setFormat] = useState<Format>('video');
  const [codec, setCodec] = useState<'h264_review' | 'prores_422_hq'>('h264_review');
  const [colorSpace, setColorSpace] = useState<'rec709' | 'srgb' | 'rec2020'>('rec709');
  const [allowStandIns, setAllowStandIns] = useState(true);
  const [status, setStatus] = useState<Status>();
  const [job, setJob] = useState<Job>();
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false);
  const cut = cutId && project.timelines[cutId] ? cutId : activeCut;
  const readiness = status?.readiness[allowStandIns ? 'offline' : 'master'];
  const map = open && cut ? filmMap(project, cut) : undefined;
  const chosen = formats.find((entry) => entry.value === format)!;
  const draft = format === 'video' && allowStandIns && Boolean(map && map.seconds.take < map.total);
  const exporting = busy || job?.status === 'running';

  const updateProject = useRef(onUpdateProject);
  updateProject.current = onUpdateProject;
  // Readiness and history follow every saved change while the popover is open.
  useEffect(() => {
    if (!open || !cut) return;
    let current = true;
    void apiJson<Status>(`/api/projects/${project.id}/export-status?cutId=${encodeURIComponent(cut)}`, { errorToast: false })
      .then((next) => { if (current) setStatus(next); })
      .catch(() => { if (current) setStatus(undefined); });
    return () => { current = false; };
  }, [open, cut, project.id, project.revision]);
  useEffect(() => { if (open) setCutId(activeCut); else setChanging(false); }, [open, activeCut]);
  useEffect(() => {
    if (job?.status !== 'running' || !cut) return;
    const timer = setInterval(() => {
      void apiJson<{ job?: Job }>(`/api/projects/${project.id}/timelines/${cut}/status`, { errorToast: false }).then(async ({ job: next }) => {
        if (!next) return;
        setJob(next);
        if (next.status === 'complete') {
          toast.success(next.message ?? 'Export ready.');
          updateProject.current(await apiJson<FilmProject>(`/api/projects/${project.id}`));
        }
        if (next.status === 'failed' && next.error) toast.error(next.error);
      }).catch(() => undefined);
    }, 700);
    return () => clearInterval(timer);
  }, [job?.status, cut, project.id]);

  const start = async () => {
    if (!cut || exporting) return;
    setBusy(true);
    try {
      if (editor && !(await editor.save(async () => {}))) throw new Error('Save pending edits before exporting.');
      const revision = projectRevision(project.id) || project.revision || 0;
      const intent = allowStandIns ? 'offline_edit' : 'master_conform';
      // The catch below reports failures once; apiJson's own toast is turned off.
      const json = { method: 'POST', headers: { 'Content-Type': 'application/json' }, errorToast: false } as const;
      if (format === 'video') {
        const result = await apiJson<{ job: Job }>(`/api/projects/${project.id}/timelines/${cut}/export`, {
          ...json, body: JSON.stringify({ revision, profile: codec, intent, colorSpace }) });
        setJob(result.job);
      } else if (format === 'source') {
        await apiJson(`/api/projects/${project.id}/timelines/${cut}/source-export`, { ...json, body: JSON.stringify({ revision }) });
        toast.success('Source package ready.');
        onUpdateProject(await apiJson<FilmProject>(`/api/projects/${project.id}`));
      } else {
        await apiJson('/api/export/davinci', { ...json, body: JSON.stringify({ projectId: project.id, cutId: cut, revision, bundleIntent: intent, colorSpace }) });
        toast.success('DaVinci bundle ready.');
        onUpdateProject(await apiJson<FilmProject>(`/api/projects/${project.id}`));
      }
    } catch (error) {
      if (error instanceof Error && error.message) toast.error(error.message);
    } finally {
      setBusy(false);
    }
  };

  const reveal = (entry: HistoryEntry) => apiJson(`/api/projects/${project.id}/exports/${entry.id}/reveal`, { method: 'POST' })
    .catch(() => undefined);

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          aria-label="Export"
          className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-accent-primary px-2.5 text-xs font-semibold text-app transition-opacity duration-fast hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus max-md:sr-only"
          title="Export (⌘E)"
        >
          <Download className="size-3.5" aria-hidden="true" />
          <span className="max-lg:hidden">Export</span>
        </button>
      </PopoverTrigger>
      <PopoverContent side="bottom" align="end" aria-label="Export" className="max-h-[var(--radix-popover-content-available-height)] w-[min(460px,calc(100vw-16px))] overflow-y-auto p-0">
        <div className="grid gap-4 p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-heading font-semibold">Export</h2>
            {cuts.length > 0 && cut && (
              <Select value={cut} onValueChange={setCutId}>
                <SelectTrigger aria-label="Cut version to export" className="h-7 w-auto max-w-[200px] text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {cuts.map((id) => <SelectItem key={id} value={id}>{project.nodes[id]?.title ?? 'Cut'}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          </div>
          {!cut ? (
            <p className="text-sm text-text-muted">Open Edit once to put the film together. Then it can be exported.</p>
          ) : (
            <>
              {map && map.clips.length > 0 && (
                <div className="grid gap-3">
                  <p className="text-sm font-semibold">
                    {map.seconds.take === map.total ? `All ${inSeconds(map.total)} seconds have a real take.` : `${inSeconds(map.seconds.take)} of ${inSeconds(map.total)} seconds have a real take.`}
                  </p>
                  <FilmMapBar map={map} />
                </div>
              )}
              {fixes.length > 0 && cut === activeCut && (
                <ul aria-label="What the film still needs" className="divide-y divide-subtle border-y border-subtle text-sm">
                  {fixes.map((fix) => (
                    <li key={fix.id} className="flex min-h-12 items-center justify-between gap-3 py-1.5">
                      <span className="min-w-0">{fix.text}</span>
                      <Button variant="secondary" aria-label={`${fix.label}: ${fix.text}`} onClick={() => { onOpenChange(false); fix.go(); }}>{fix.label}</Button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{chosen.label}{format === 'video' && `, ${codec === 'h264_review' ? 'MP4' : 'MOV'}`}</p>
                  <p className="text-xs tabular-nums text-text-muted" title="Change the aspect ratio and FPS in Settings">
                    {[
                      ...(status?.output ? [`${status.output.width} × ${status.output.height}`, `${status.output.fps} fps`] : []),
                      ...(format === 'source' ? [] : [colorSpaces[colorSpace]]),
                    ].join(', ')}
                  </p>
                </div>
                <Button variant="ghost" aria-expanded={changing} onClick={() => setChanging(!changing)}>{changing ? 'Done' : 'Change'}</Button>
              </div>
              {changing && <div className="grid gap-4 rounded-md border border-subtle p-3">
              <div className="grid gap-2">
                <SegmentedControl label="Export format" value={format} onValueChange={(value) => setFormat(value as Format)} variant="inset"
                  options={formats.map(({ value, label }) => ({ value, label }))} />
                <p className="text-xs text-text-muted">{formats.find((entry) => entry.value === format)!.description}</p>
              </div>
              <div className="grid gap-2 text-xs">
                {format === 'video' && (
                  <label className="flex items-center justify-between gap-3">
                    <span className="text-text-muted">Codec</span>
                    <Select value={codec} onValueChange={(value) => setCodec(value as typeof codec)}>
                      <SelectTrigger aria-label="Video codec" className="h-7 w-[170px] text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="h264_review">MP4, H.264</SelectItem>
                        <SelectItem value="prores_422_hq">MOV, ProRes 422 HQ</SelectItem>
                      </SelectContent>
                    </Select>
                  </label>
                )}
                {format !== 'source' && (
                  <label className="flex items-center justify-between gap-3">
                    <span className="text-text-muted">Color space</span>
                    <Select value={colorSpace} onValueChange={(value) => setColorSpace(value as typeof colorSpace)}>
                      <SelectTrigger aria-label="Output color space" className="h-7 w-[170px] text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {Object.entries(colorSpaces).map(([value, name]) => <SelectItem key={value} value={value}>{name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </label>
                )}
                {format !== 'source' && (
                  <label className="flex items-center justify-between gap-3">
                    <span className="text-text-muted">Allow stand-in pictures</span>
                    <Switch aria-label="Allow stand-in pictures" checked={allowStandIns} onCheckedChange={setAllowStandIns} />
                  </label>
                )}
              </div>
              </div>}
              {format !== 'source' && readiness && (readiness.blocker || (changing && readiness.warnings.length > 0)) && (
                <ul className="grid gap-1 text-xs" aria-label="Export readiness">
                  {readiness.blocker && <li className="text-danger">{readiness.blocker}</li>}
                  {changing && readiness.warnings.map((warning) => <li key={warning} className="text-text-muted">{warning}</li>)}
                </ul>
              )}
              <div className="grid gap-2">
                <Button className="h-10" disabled={exporting || (format !== 'source' && !!readiness?.blocker)} loading={exporting} onClick={() => void start()}>
                  {job?.status === 'running' ? job.message ?? 'Exporting…' : draft ? 'Export a draft' : chosen.action}
                </Button>
                {draft && <p className="text-xs text-text-muted">A draft shows still frames and sketches where takes are missing.</p>}
              </div>
            </>
          )}
        </div>
        {status && status.history.length > 0 && (
          <div className="border-t border-subtle">
            <h3 className="px-5 pb-1 pt-3 text-xs font-medium text-text-muted">Earlier exports</h3>
            <ul className="max-h-48 overflow-y-auto px-3 pb-2" aria-label="Export history">
              {status.history.map((entry) => (
                <li key={entry.id} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-row-hover">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate font-medium">{entry.detail}</span>
                      {entry.stale && <Badge className="py-0 text-warning" title="The cut changed after this export">Out of date</Badge>}
                    </div>
                    <div className="truncate text-text-muted">{entry.cutTitle} · {when(entry.at)}</div>
                  </div>
                  <Button size="sm" variant="quiet" aria-label={`Reveal ${entry.detail} in Finder`} onClick={() => void reveal(entry)}>
                    <FolderSearch />
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
