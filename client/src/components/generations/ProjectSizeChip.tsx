import { useCallback, useEffect, useRef, useState } from 'react';
import { HardDrive, Images } from 'lucide-react';
import { Button } from '../ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { formatHistoryTime } from '../project/historyTime';
import { apiJson } from '../../services/api';
import {
  formatBytes,
  formatShare,
  storageSegments,
  onProjectFilesChanged,
  openGenerationsGallery,
  type ProjectStorage,
  type StorageSegment,
} from '../../services/generations';

const REFRESH_DEBOUNCE_MS = 1000;

/** Status-bar project size with a breakdown popover and a way into the generations gallery. */
export function ProjectSizeChip({ projectId }: { projectId: string }) {
  const [storage, setStorage] = useState<ProjectStorage>();
  const [open, setOpen] = useState(false);
  const request = useRef(0);

  const refresh = useCallback(() => {
    const sequence = ++request.current;
    void apiJson<{ storage: ProjectStorage }>(`/api/projects/${projectId}/storage`, { errorToast: false })
      .then((data) => { if (sequence === request.current) setStorage(data.storage); })
      .catch(() => { /* Size is informational; keep the last value. */ });
  }, [projectId]);

  useEffect(() => {
    setStorage(undefined);
    refresh();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = onProjectFilesChanged(projectId, () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, REFRESH_DEBOUNCE_MS);
    });
    return () => { clearTimeout(timer); unsubscribe(); };
  }, [projectId, refresh]);

  return <ProjectSizeView storage={storage} open={open} onOpenChange={next => { setOpen(next); if (next) refresh(); }}
    onOpenGallery={() => { setOpen(false); openGenerationsGallery(); }} />;
}

/** Neutral ramp: each category steps down in weight, so the bar reads without adding colour to the status bar. */
const RAMP: Record<StorageSegment['id'], number> = { generated: 1, imported: 0.7, caches: 0.52, traces: 0.4, history: 0.3, other: 0.22 };

export function ProjectSizeView({ storage, open, defaultOpen, onOpenChange, onOpenGallery, now }: {
  /** Undefined while measuring. */
  storage?: ProjectStorage;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?(open: boolean): void;
  onOpenGallery(): void;
  /** Fixed clock for stories. */
  now?: number;
}) {
  const segments = storage ? storageSegments(storage) : [];
  return (
    <Popover open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="quiet" className="h-full rounded-none px-1 text-xs tabular-nums" aria-label={storage ? `Project size ${formatBytes(storage.total)}` : 'Project size'}>
          <HardDrive aria-hidden="true" />{storage ? formatBytes(storage.total) : '…'}
        </Button>
      </PopoverTrigger>
      <PopoverContent data-preserve-canvas-draft aria-label="Project size" className="w-[22rem] text-xs">
        <header className="flex items-baseline justify-between gap-3 px-3 pt-3">
          <h2 className="text-sm font-medium">Project size</h2>
          <span className="font-mono text-sm tabular-nums">{storage ? formatBytes(storage.total) : '…'}</span>
        </header>

        <div className="px-3 pb-3 pt-2.5">
          {!storage ? <>
            <div aria-hidden="true" className="h-1.5 animate-pulse rounded-full bg-card motion-reduce:animate-none" />
            <p role="status" className="mt-2.5 text-text-muted">Measuring project…</p>
          </> : segments.length === 0 ? <>
            <div aria-hidden="true" className="h-1.5 rounded-full bg-card" />
            <p className="mt-2.5 text-text-muted">Nothing stored yet. Generated and imported media will show up here.</p>
          </> : <>
            <div role="img" aria-label={segments.map(segment => `${segment.label} ${formatShare(segment.share)}`).join(', ')}
              className="flex h-1.5 gap-px overflow-hidden rounded-full bg-card">
              {segments.map(segment => (
                <span key={segment.id} title={`${segment.label} · ${formatBytes(segment.bytes)}`}
                  className="h-full min-w-[2px] bg-text-primary" style={{ flexGrow: segment.share, flexBasis: 0, opacity: RAMP[segment.id] }} />
              ))}
            </div>
            <ul className="mt-3 space-y-px">
              {segments.map(segment => <li key={segment.id}>
                <div className="grid grid-cols-[8px_minmax(0,1fr)_auto_4.5rem] items-center gap-x-2 py-1">
                  <span aria-hidden="true" className="size-2 rounded-[2px] bg-text-primary" style={{ opacity: RAMP[segment.id] }} />
                  <span className="truncate">{segment.label}{segment.detail && <span className="text-text-muted"> · {segment.detail}</span>}</span>
                  <span className="text-right tabular-nums text-text-muted">{formatShare(segment.share)}</span>
                  <span className="text-right font-mono tabular-nums">{formatBytes(segment.bytes)}</span>
                </div>
                {segment.kinds && segment.kinds.length > 0 && (
                  <ul aria-label={`${segment.label} by kind`} className="mb-1 ml-1 border-l border-subtle pl-3">
                    {segment.kinds.map(kind => (
                      <li key={kind.kind} className="grid grid-cols-[minmax(0,1fr)_4.5rem] gap-x-2 py-0.5 text-text-muted">
                        <span className="truncate">{kind.label}</span>
                        <span className="text-right font-mono tabular-nums">{formatBytes(kind.bytes)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>)}
            </ul>
          </>}
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-subtle px-3 py-2">
          <span className="truncate text-text-muted">
            {storage && <>Measured <time dateTime={storage.computedAt} title={new Date(storage.computedAt).toLocaleString()}>{formatHistoryTime(storage.computedAt, now).toLowerCase()}</time></>}
          </span>
          <Button size="sm" variant="secondary" borderTone="subtle" onClick={onOpenGallery}>
            <Images aria-hidden="true" />Open gallery
          </Button>
        </footer>
      </PopoverContent>
    </Popover>
  );
}
