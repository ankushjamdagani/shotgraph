import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, FileQuestion, Folder, RefreshCw, Trash2, TriangleAlert, X } from 'lucide-react';
import { useDialog } from '../common/useDialog';
import { Button, IconButton } from '../ui/button';
import { cn } from '../ui/cn';
import { SegmentedControl } from '../ui/segmented-control';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle,
} from '../ui/alert-dialog';
import { OutputRating, TraceLink } from '../ui/generation-feedback';
import { formatHistoryTime } from '../project/historyTime';
import { apiJson } from '../../services/api';
import { toast } from '../../services/toastService';
import {
  DEFAULT_GALLERY_FILTERS,
  GENERATION_KIND_LABELS,
  filterGenerations,
  formatBytes,
  groupGenerations,
  isInUse,
  isMediaRow,
  onProjectFilesChanged,
  partitionForDelete,
  previewKind,
  sortGenerations,
  type GalleryFilters,
  type GalleryGrouping,
  type GallerySort,
  type GenerationKind,
  type GenerationRow,
} from '../../services/generations';
import { resolveMediaPreviewSrc } from '../../utils/storyboardPreview';
import type { FilmProject } from '../../types';

const AGE_OPTIONS = [0, 7, 30, 90];

function Preview({ row, projectId }: { row: GenerationRow; projectId: string }) {
  const kind = previewKind(row);
  if (kind === 'none' || !row.path) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-1 p-3 text-center text-danger">
        <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
        <span className="font-medium">Failed attempt</span>
        {row.error && <span className="line-clamp-2 text-[11px] text-text-muted" title={row.error}>{row.error}</span>}
      </div>
    );
  }
  const src = resolveMediaPreviewSrc(projectId, row.path);
  if (!row.exists) return <div className="flex h-full items-center justify-center gap-1.5 text-text-muted"><FileQuestion className="size-4" />File missing</div>;
  if (kind === 'image') return <img src={src} alt="" loading="lazy" className="h-full w-full object-contain" />;
  if (kind === 'video') return <video src={src} preload="metadata" controls className="h-full w-full object-contain" />;
  if (kind === 'audio') return <div className="flex h-full items-center px-2"><audio src={src} preload="none" controls className="w-full" /></div>;
  return <div className="flex h-full items-center justify-center gap-1.5 text-text-muted"><Folder className="size-4" />{kind === 'folder' ? 'Source folder' : 'File'}</div>;
}

function GenerationCard({ row, projectId, selected, onToggle, onUse, onDelete, onDismissFailed, busy }: {
  row: GenerationRow; projectId: string; selected: boolean; busy: boolean;
  onToggle(): void; onUse(): void; onDelete(): void; onDismissFailed(): void;
}) {
  const mediaRow = isMediaRow(row);
  const inUse = isInUse(row);
  const usedBy = inUse ? `In use: ${row.inUse.map(ref => ref.field).slice(0, 3).join(', ')}${row.inUse.length > 3 ? '…' : ''}` : undefined;
  return (
    <li data-testid="generation-card" data-generation-id={row.id}
      className={cn('flex flex-col overflow-hidden rounded-lg border bg-surface text-xs', selected ? 'border-focus' : 'border-subtle')}>
      <div className="relative aspect-video bg-canvas">
        <Preview row={row} projectId={projectId} />
        {mediaRow && (
          <label className="absolute left-1.5 top-1.5 flex size-6 cursor-pointer items-center justify-center rounded bg-surface/90">
            <input type="checkbox" checked={selected} onChange={onToggle} aria-label={`Select ${row.path}`} className="size-3.5" />
          </label>
        )}
        {(row.current || inUse) && (
          <span title={usedBy} className="absolute right-1.5 top-1.5 flex items-center gap-1 rounded bg-surface/90 px-1.5 py-0.5 text-[10px] font-medium">
            {row.current && <Check className="size-3" aria-hidden="true" />}{row.current ? 'Current' : 'In use'}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-2">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate font-medium" title={row.owner?.title ?? row.target ?? row.path}>{row.owner?.title ?? row.target ?? GENERATION_KIND_LABELS[row.kind]}</span>
          <span className="shrink-0 font-mono tabular-nums text-text-muted">{mediaRow ? formatBytes(row.bytes) : 'Failed'}</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-text-muted">
          <span className="truncate">{GENERATION_KIND_LABELS[row.kind]}{row.provider ? ` · ${row.provider}` : ''}{row.recorded ? '' : ' · unrecorded'}</span>
          <time dateTime={row.createdAt} title={new Date(row.createdAt).toLocaleString()} className="shrink-0">{formatHistoryTime(row.createdAt)}</time>
        </div>
        <div className="mt-auto flex items-center justify-between gap-1 pt-1">
          <div className="flex min-w-0 items-center gap-1.5">
            {row.rating && <OutputRating projectId={projectId} output={row.rating.output} compact />}
            <TraceLink traceId={row.traceId} projectId={projectId} label="Trace" />
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {mediaRow && row.canUse && <Button size="sm" variant="secondary" disabled={busy} onClick={onUse}>Use this</Button>}
            <IconButton label={mediaRow ? (inUse ? `${usedBy}. Switch away from it before deleting.` : 'Move to Trash') : 'Dismiss failed attempt'} size="icon-sm" variant="quiet"
              disabled={(mediaRow && inUse) || busy} onClick={mediaRow ? onDelete : onDismissFailed}><Trash2 /></IconButton>
          </div>
        </div>
      </div>
    </li>
  );
}

/** Full-screen gallery of every generated file in the project, grouped by scene → node, kind or date. */
export default function GenerationsGallery({ project, initialNodeId, onClose, onUpdateProject }: {
  project: FilmProject;
  initialNodeId?: string;
  onClose(): void;
  onUpdateProject(project: FilmProject): void;
}) {
  const dialogRef = useDialog(true, onClose);
  const [rows, setRows] = useState<GenerationRow[]>();
  const [listedRevision, setListedRevision] = useState(project.revision ?? 0);
  const [error, setError] = useState<string>();
  const [grouping, setGrouping] = useState<GalleryGrouping>('scene');
  const [sort, setSort] = useState<GallerySort>('date');
  const [filters, setFilters] = useState<GalleryFilters>({ ...DEFAULT_GALLERY_FILTERS, nodeId: initialNodeId });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pendingDelete, setPendingDelete] = useState<GenerationRow[]>();
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    void apiJson<{ generations: GenerationRow[]; revision: number }>(`/api/projects/${project.id}/generations`, { errorToast: false })
      .then((data) => { setRows(data.generations); setListedRevision(data.revision); setError(undefined); })
      .catch((cause: Error) => setError(cause.message));
  }, [project.id]);
  useEffect(() => { load(); return onProjectFilesChanged(project.id, load); }, [project.id, load]);

  const visible = useMemo(() => rows ? sortGenerations(filterGenerations(rows, filters), sort) : [], [rows, filters, sort]);
  const groups = useMemo(() => groupGenerations(visible, grouping), [visible, grouping]);
  const kinds = useMemo(() => [...new Set((rows ?? []).map(row => row.kind))], [rows]);
  const selectableVisible = useMemo(() => visible.filter(isMediaRow), [visible]);
  const selectedRows = selectableVisible.filter(row => selected.has(row.id));
  const filterNode = filters.nodeId ? project.nodes[filters.nodeId] : undefined;
  const totalBytes = visible.reduce((sum, row) => sum + row.bytes, 0);

  const toggle = (id: string) => setSelected(previous => {
    const next = new Set(previous);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const use = async (row: GenerationRow) => {
    setBusy(true);
    try {
      const result = await apiJson<{ project: FilmProject }>(`/api/projects/${project.id}/generations/use`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-project-revision': String(listedRevision) },
        body: JSON.stringify({ id: row.id, revision: listedRevision }),
      });
      onUpdateProject(result.project);
      toast.success(`Now using this ${GENERATION_KIND_LABELS[row.kind].toLowerCase().replace(/s$/, '')}.`);
    } catch { /* apiJson already shows the error. */ } finally {
      setBusy(false);
      load();
    }
  };

  const dismissFailed = async (row: GenerationRow) => {
    setBusy(true);
    try {
      await apiJson(`/api/projects/${project.id}/generations`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: [row.id] }),
      });
      toast.success('Dismissed failed attempt.');
    } catch { /* apiJson already shows the error. */ } finally {
      setBusy(false);
      load();
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    const { deletable } = partitionForDelete(pendingDelete);
    setPendingDelete(undefined);
    if (!deletable.length) return;
    setBusy(true);
    try {
      const result = await apiJson<{ deleted: string[]; failed: Array<{ id: string; error: string }>; project: FilmProject }>(
        `/api/projects/${project.id}/generations`,
        { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: deletable.map(row => row.id) }) },
      );
      onUpdateProject(result.project);
      if (result.failed.length) toast.error(`${result.failed.length} could not be moved to Trash: ${result.failed[0]!.error}`);
      else toast.success(`Moved ${result.deleted.length} ${result.deleted.length === 1 ? 'generation' : 'generations'} to Trash.`);
      setSelected(previous => new Set([...previous].filter(id => !result.deleted.includes(id))));
    } catch { /* apiJson already shows the error. */ } finally {
      setBusy(false);
      load();
    }
  };

  const deletePlan = pendingDelete ? partitionForDelete(pendingDelete) : undefined;

  return (
    <div ref={dialogRef} aria-label="Generations" data-preserve-canvas-draft
      className="fixed inset-0 z-50 flex flex-col bg-app text-text-primary">
      <header className="flex flex-wrap items-center gap-3 border-b border-subtle bg-surface px-4 py-2.5">
        <h2 className="text-sm font-semibold">Generations</h2>
        <span className="text-xs text-text-muted" aria-live="polite">
          {rows ? `${visible.length} of ${rows.length} · ${formatBytes(totalBytes)}` : 'Loading…'}
        </span>
        {filterNode && (
          <Button size="sm" variant="soft" onClick={() => setFilters(previous => ({ ...previous, nodeId: undefined }))}>
            {filterNode.title}<X aria-hidden="true" /><span className="sr-only">Show all nodes</span>
          </Button>
        )}
        <div className="ml-auto flex items-center gap-1">
          <IconButton label="Refresh" size="icon-sm" variant="quiet" onClick={load}><RefreshCw /></IconButton>
          <IconButton label="Close gallery" size="icon-sm" variant="quiet" onClick={onClose}><X /></IconButton>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2 border-b border-subtle bg-surface px-4 py-2 text-xs">
        <SegmentedControl label="Group by" variant="inset" value={grouping} onValueChange={value => setGrouping(value as GalleryGrouping)}
          options={[{ value: 'scene', label: 'Scene' }, { value: 'kind', label: 'Kind' }, { value: 'date', label: 'Date' }]} />
        <SegmentedControl label="Usage" variant="inset" value={filters.usage} onValueChange={value => setFilters(previous => ({ ...previous, usage: value as GalleryFilters['usage'] }))}
          options={[{ value: 'all', label: 'All' }, { value: 'inUse', label: 'In use' }, { value: 'unused', label: 'Unused' }]} />
        <Select value={filters.kind} onValueChange={value => setFilters(previous => ({ ...previous, kind: value as GenerationKind | 'all' }))}>
          <SelectTrigger aria-label="Kind" className="h-control-sm min-w-32 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All kinds</SelectItem>
            {kinds.map(kind => <SelectItem key={kind} value={kind}>{GENERATION_KIND_LABELS[kind]}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filters.rating} onValueChange={value => setFilters(previous => ({ ...previous, rating: value as GalleryFilters['rating'] }))}>
          <SelectTrigger aria-label="Rating" className="h-control-sm min-w-28 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Any rating</SelectItem>
            <SelectItem value="up">Good</SelectItem>
            <SelectItem value="down">Needs work</SelectItem>
            <SelectItem value="unrated">Unrated</SelectItem>
          </SelectContent>
        </Select>
        <Select value={String(filters.olderThanDays)} onValueChange={value => setFilters(previous => ({ ...previous, olderThanDays: Number(value) }))}>
          <SelectTrigger aria-label="Age" className="h-control-sm min-w-32 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            {AGE_OPTIONS.map(days => <SelectItem key={days} value={String(days)}>{days ? `Older than ${days} days` : 'Any age'}</SelectItem>)}
          </SelectContent>
        </Select>
        <SegmentedControl label="Sort by" variant="inset" value={sort} onValueChange={value => setSort(value as GallerySort)}
          options={[{ value: 'date', label: 'Newest' }, { value: 'size', label: 'Largest' }]} />
        <div className="ml-auto flex items-center gap-2">
          <Button size="sm" variant="quiet" disabled={!selectableVisible.length}
            onClick={() => setSelected(selectedRows.length === selectableVisible.length ? new Set() : new Set(selectableVisible.map(row => row.id)))}>
            {selectedRows.length === selectableVisible.length && selectableVisible.length ? 'Clear selection' : `Select ${selectableVisible.length} shown`}
          </Button>
          <Button size="sm" variant="destructive" disabled={!selectedRows.length || busy} onClick={() => setPendingDelete(selectedRows)}>
            <Trash2 aria-hidden="true" />Move to Trash{selectedRows.length ? ` (${selectedRows.length})` : ''}
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        {rows && !visible.length && !error && <p className="py-12 text-center text-sm text-text-muted">{rows.length ? 'No generations match these filters.' : 'Nothing has been generated in this project yet.'}</p>}
        {groups.map(group => (
          <section key={group.key} aria-label={group.label} className="mb-6">
            <h3 className="sticky top-0 z-10 -mx-4 mb-2 flex items-baseline gap-2 bg-app/95 px-4 py-1 text-sm font-semibold backdrop-blur">
              {group.label}<span className="text-xs font-normal text-text-muted">{group.count} · {formatBytes(group.bytes)}</span>
            </h3>
            {group.sections.map(section => (
              <div key={section.key} className="mb-3">
                {section.label && <h4 className="mb-1.5 text-xs font-medium text-text-secondary">{section.label}</h4>}
                <ul className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
                  {section.rows.map(row => (
                    <GenerationCard key={row.id} row={row} projectId={project.id} busy={busy} selected={selected.has(row.id)}
                      onToggle={() => toggle(row.id)} onUse={() => void use(row)} onDelete={() => setPendingDelete([row])} onDismissFailed={() => void dismissFailed(row)} />
                  ))}
                </ul>
              </div>
            ))}
          </section>
        ))}
      </div>

      <AlertDialog open={Boolean(pendingDelete)} onOpenChange={open => { if (!open) setPendingDelete(undefined); }}>
        <AlertDialogContent>
          <div className="space-y-2 px-7 pb-4 pt-6">
            <AlertDialogTitle>Move {deletePlan?.deletable.length ?? 0} {deletePlan?.deletable.length === 1 ? 'generation' : 'generations'} to Trash?</AlertDialogTitle>
            <AlertDialogDescription>
              {deletePlan?.deletable.length ? `${formatBytes(deletePlan.bytes)} will move to the system Trash. You can restore files from there.` : 'Nothing selected can be deleted.'}
              {deletePlan?.skipped.length ? ` ${deletePlan.skipped.length} in use ${deletePlan.skipped.length === 1 ? 'is' : 'are'} skipped.` : ''}
            </AlertDialogDescription>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={!deletePlan?.deletable.length} onClick={() => void confirmDelete()}>Move to Trash</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
