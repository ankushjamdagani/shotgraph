import { Popover } from 'radix-ui';
import type { ReactNode } from 'react';
import { AlertCircle, Check, History, Loader2 } from 'lucide-react';
import { Button } from './button';
import type { ProjectSaveSnapshot } from '../../services/projectSaveState';

const labels = {
  saved: 'All changes saved', saving: 'Saving…', dirty: 'Unsaved changes',
  invalid: 'Needs attention', error: 'Couldn’t save', conflict: 'Project changed elsewhere',
} as const;
export function ProjectSaveControls({ state, projectRoot, connection = 'Connected', historyOpen = false, onHistoryChange, historyContent, storageControl, monitoringControl, onReviewLatest, onRetry }: {
  state: ProjectSaveSnapshot;
  projectRoot: string;
  connection?: string;
  historyOpen?: boolean;
  onHistoryChange(open: boolean): void;
  historyContent?: ReactNode;
  /** Project size chip (see `ProjectSizeChip`). */
  storageControl?: ReactNode;
  /** Langfuse / GlitchTip chips (see `MonitoringChips`). */
  monitoringControl?: ReactNode;
  onReviewLatest(): void;
  onRetry(): void;
}) {
  const Icon = state.status === 'saving' ? Loader2 : state.status === 'saved' ? Check : AlertCircle;
  const detail = [labels[state.status], projectRoot, state.lastSavedAt && `Last saved ${new Date(state.lastSavedAt).toLocaleString()}`, state.error].filter(Boolean).join('\n');
  return <footer aria-label="Project status" className="flex h-6 shrink-0 items-center justify-between gap-3 border-t border-subtle bg-surface px-3 text-xs text-text-muted" data-preserve-canvas-draft>
    <div className="flex shrink-0 items-center gap-2">
      <span role="status" aria-live="polite" title={detail} className="flex items-center gap-1.5">
        <Icon aria-hidden="true" className={state.status === 'saving' ? 'size-3 shrink-0 animate-spin motion-reduce:animate-none' : 'size-3 shrink-0'} />
        <span className="hidden sm:inline">{labels[state.status]}</span><span className="sr-only sm:hidden">{labels[state.status]}</span>
      </span>
      {state.status === 'conflict' && <button type="button" onClick={onReviewLatest} className="shrink-0 underline underline-offset-2 focus-visible:outline focus-visible:outline-1">Review latest</button>}
      {state.status === 'error' && <button type="button" onClick={onRetry} className="shrink-0 underline underline-offset-2 focus-visible:outline focus-visible:outline-1">Retry</button>}
    </div>
    <span aria-label="Project path" className="min-w-0 flex-1 truncate" title={projectRoot}>{projectRoot}</span>
    <div className="flex h-full shrink-0 items-center gap-3">
      {monitoringControl}
      {storageControl}
      <span aria-label="Connection status" role="status" className="flex items-center gap-1.5" title={connection === 'Connected' ? 'Connected to the local studio service' : 'Connection to the local studio service: ' + connection}>
        <span aria-hidden="true" data-testid="connection-dot" className={`size-1.5 shrink-0 rounded-full ${connection === 'Connected' ? 'bg-[var(--connection-online)]' : connection === 'Offline' ? 'bg-danger-solid' : 'bg-[var(--connection-pending)]'}`} />
        {connection === 'Reconnecting' ? 'Reconnecting…' : connection}
      </span>
      <Popover.Root open={historyOpen} onOpenChange={onHistoryChange}>
        <Popover.Trigger asChild>
          <Button size="sm" variant="quiet" className="h-full rounded-none px-1 text-xs"><History aria-hidden="true" />History</Button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content data-preserve-canvas-draft side="top" align="end" sideOffset={8} collisionPadding={12} aria-label="Project history"
            className="z-50 w-96 max-w-[calc(100vw-24px)] overflow-hidden rounded-lg bg-surface text-text-primary shadow-dialog outline-none data-[state=open]:animate-enter motion-reduce:animate-none">
            {historyContent ?? <p className="p-4 text-sm text-text-muted">No saved history yet.</p>}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  </footer>;
}
