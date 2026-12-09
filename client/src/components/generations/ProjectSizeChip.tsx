import { useCallback, useEffect, useRef, useState } from 'react';
import { HardDrive, Images } from 'lucide-react';
import { Popover } from 'radix-ui';
import { Button } from '../ui/button';
import { apiJson } from '../../services/api';
import {
  GENERATION_KIND_LABELS,
  formatBytes,
  onProjectFilesChanged,
  openGenerationsGallery,
  type GenerationKind,
  type ProjectStorage,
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

  const rows: Array<[string, number]> = storage ? [
    ['Imported media', storage.imported],
    ['Caches (pruned automatically)', storage.caches],
    ['Traces', storage.traces],
    ['Project history', storage.history],
    ['Other', storage.other],
  ] : [];

  return (
    <Popover.Root open={open} onOpenChange={(next) => { setOpen(next); if (next) refresh(); }}>
      <Popover.Trigger asChild>
        <Button size="sm" variant="quiet" className="h-full rounded-none px-1 text-xs" aria-label={storage ? `Project size ${formatBytes(storage.total)}` : 'Project size'}>
          <HardDrive aria-hidden="true" />{storage ? formatBytes(storage.total) : '…'}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content data-preserve-canvas-draft side="top" align="end" sideOffset={8} collisionPadding={12} aria-label="Project size"
          className="z-50 w-80 max-w-[calc(100vw-24px)] rounded-lg bg-surface p-3 text-xs text-text-primary shadow-dialog outline-none data-[state=open]:animate-enter motion-reduce:animate-none">
          {!storage ? <p className="text-text-muted">Measuring project…</p> : <>
            <div className="mb-2 flex items-baseline justify-between">
              <span className="text-sm font-medium">Project size</span>
              <span className="font-mono text-sm tabular-nums">{formatBytes(storage.total)}</span>
            </div>
            <dl className="space-y-1">
              <div className="flex justify-between font-medium"><dt>Generations</dt><dd className="font-mono tabular-nums">{formatBytes(storage.generated.total)}</dd></div>
              {Object.entries(storage.generated.byKind).map(([kind, bytes]) => (
                <div key={kind} className="flex justify-between pl-3 text-text-muted">
                  <dt>{GENERATION_KIND_LABELS[kind as GenerationKind] ?? kind}</dt><dd className="font-mono tabular-nums">{formatBytes(bytes ?? 0)}</dd>
                </div>
              ))}
              {rows.map(([label, bytes]) => (
                <div key={label} className="flex justify-between"><dt>{label}</dt><dd className="font-mono tabular-nums">{formatBytes(bytes)}</dd></div>
              ))}
            </dl>
            <Button size="sm" variant="secondary" className="mt-3 w-full" onClick={() => { setOpen(false); openGenerationsGallery(); }}>
              <Images aria-hidden="true" />Open gallery
            </Button>
          </>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
