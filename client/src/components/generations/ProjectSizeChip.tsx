import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HardDrive, Images } from 'lucide-react';
import { Button } from '../ui/button';
import { Popover, PopoverContent } from '../ui/popover';
import { backToMore, StatusTrigger } from '../project/HeaderMore';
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
import { createUsageLoader, describeUsage, type ProjectUsage, type UsageState } from '../../services/usage';

const REFRESH_DEBOUNCE_MS = 1000;

/** Status-bar project size with a breakdown popover and a way into the generations gallery. */
export function ProjectSizeChip({ projectId, folder, quiet, open: shown, onOpenChange, onMeasured }: {
  projectId: string;
  folder?: string;
  /** In the header: only the menu opens it. */
  quiet?: boolean;
  open?: boolean;
  onOpenChange?(open: boolean): void;
  onMeasured?(size: string): void;
}) {
  const [storage, setStorage] = useState<ProjectStorage>();
  const [storageFailed, setStorageFailed] = useState(false);
  const [usage, setUsage] = useState<UsageState>({ status: 'loading' });
  const [ownOpen, setOwnOpen] = useState(false);
  const open = shown ?? ownOpen;
  const setOpen = onOpenChange ?? setOwnOpen;
  const request = useRef(0);
  const usageLoader = useMemo(
    () => createUsageLoader(id => apiJson<{ usage: ProjectUsage }>(`/api/projects/${id}/usage`, { errorToast: false }).then(data => data.usage), setUsage),
    [],
  );

  const refresh = useCallback(() => {
    const sequence = ++request.current;
    void apiJson<{ storage: ProjectStorage }>(`/api/projects/${projectId}/storage`, { errorToast: false })
      .then((data) => { if (sequence === request.current) { setStorage(data.storage); setStorageFailed(false); } })
      .catch(() => { if (sequence === request.current) setStorageFailed(true); });
  }, [projectId]);

  useEffect(() => {
    setStorage(undefined);
    setStorageFailed(false);
    refresh();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = onProjectFilesChanged(projectId, () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, REFRESH_DEBOUNCE_MS);
    });
    return () => { clearTimeout(timer); unsubscribe(); };
  }, [projectId, refresh]);

  // Usage is only fetched while the popover is open, and again if the project changes under it.
  useEffect(() => { usageLoader.setProject(projectId); }, [projectId, usageLoader]);
  useEffect(() => {
    if (!open) { usageLoader.cancel(); return; }
    usageLoader.load(projectId);
    return () => usageLoader.cancel();
  }, [open, projectId, usageLoader]);

  const measured = storage && formatBytes(storage.total);
  useEffect(() => { if (measured) onMeasured?.(measured); }, [measured, onMeasured]);

  return <ProjectSizeView folder={folder} quiet={quiet} storage={storage} storageFailed={storageFailed} usage={usage} open={open} onOpenChange={next => { setOpen(next); if (next) refresh(); }}
    onOpenGallery={() => { setOpen(false); openGenerationsGallery(); }} />;
}

/** Neutral ramp: each category steps down in weight, so the bar reads without adding colour to the status bar. */
const RAMP: Record<StorageSegment['id'], number> = { generated: 1, imported: 0.7, caches: 0.52, traces: 0.4, history: 0.3, other: 0.22 };

export function ProjectSizeView({ storage, storageFailed, usage, open, defaultOpen, onOpenChange, onOpenGallery, quiet = false, folder, now }: {
  /** Undefined while measuring. */
  storage?: ProjectStorage;
  /** The size could not be measured. Usage below is independent of this. */
  storageFailed?: boolean;
  /** Observed model usage; loads independently of storage. */
  usage?: UsageState;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?(open: boolean): void;
  onOpenGallery(): void;
  quiet?: boolean;
  /** Where the project lies on disk. */
  folder?: string;
  /** Fixed clock for stories. */
  now?: number;
}) {
  const segments = storage ? storageSegments(storage) : [];
  return (
    <Popover open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange}>
      <StatusTrigger shown={!quiet}>
        <Button size="sm" variant="quiet" className="h-full rounded-none px-1 text-xs tabular-nums" aria-label={storage ? `Project size ${formatBytes(storage.total)}` : 'Project size'}>
          <HardDrive aria-hidden="true" />{storage ? formatBytes(storage.total) : '…'}
        </Button>
      </StatusTrigger>
      <PopoverContent data-preserve-canvas-draft aria-label="Project size" onCloseAutoFocus={quiet ? backToMore : undefined} className="w-[22rem] text-xs">
        <header className="flex items-baseline justify-between gap-3 px-3 pt-3">
          <h2 className="text-sm font-medium">Project size</h2>
          <span className="font-mono text-sm tabular-nums">{storage ? formatBytes(storage.total) : '…'}</span>
        </header>
        {folder && <p aria-label="Project path" className="select-text break-all px-3 pt-1 text-text-muted">{folder}</p>}

        <div className="px-3 pb-3 pt-2.5">
          {!storage && storageFailed ? (
            <p role="status" className="text-text-muted">Couldn't measure project size.</p>
          ) : !storage ? <>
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

        <UsageSection usage={usage} />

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

function UsageSection({ usage }: { usage?: UsageState }) {
  const view = usage?.status === 'ready' ? describeUsage(usage.usage) : undefined;
  return (
    <section aria-label="Model usage" className="border-t border-subtle px-3 py-2.5">
      <h3 className="text-text-muted">Model usage</h3>
      {!usage || usage.status === 'loading' ? <p role="status" className="mt-1.5 text-text-muted">Loading usage…</p>
        : usage.status === 'error' ? <p role="status" className="mt-1.5 text-text-muted">Couldn't load usage.</p>
        : !view?.collecting ? <p className="mt-1.5 text-text-muted">{view?.message}</p>
        : usage.usage.calls === 0 ? <p className="mt-1.5 text-text-muted">No model calls recorded yet.</p>
        : <>
          <dl className="mt-1.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
            <dt className="text-text-muted">Spend (estimate)</dt><dd className="text-right tabular-nums">{view.estimate}</dd>
            <dt className="text-text-muted">Calls</dt><dd className="text-right tabular-nums">{view.calls}</dd>
            <dt className="text-text-muted">Tokens</dt><dd className="text-right tabular-nums">{view.tokens}</dd>
            {view.local && <><dt className="text-text-muted">Local</dt><dd className="text-right tabular-nums">{view.local}</dd></>}
          </dl>
          {view.subscription && <p className="mt-1.5 tabular-nums text-text-muted">{view.subscription}</p>}
          {view.since && <p className="mt-1.5 text-text-muted">{view.since}</p>}
        </>}
    </section>
  );
}
