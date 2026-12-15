import type { ReactNode } from 'react';
import { AlertCircle, Check, History, Loader2 } from 'lucide-react';
import { Button } from './button';
import { Popover, PopoverContent, PopoverTrigger } from './popover';
import type { ProjectSaveSnapshot } from '../../services/projectSaveState';

const labels = {
  saved: 'All changes saved', saving: 'Saving…', dirty: 'Unsaved changes',
  invalid: 'Needs attention', error: 'Couldn’t save', conflict: 'Project changed elsewhere',
} as const;
export function ProjectSaveControls({ state, projectRoot, historyOpen = false, onHistoryChange, historyContent, activityControl, storageControl, statusControl, onReviewLatest, onRetry }: {
  state: ProjectSaveSnapshot;
  projectRoot: string;
  historyOpen?: boolean;
  onHistoryChange(open: boolean): void;
  historyContent?: ReactNode;
  /** Running jobs and recent generations chip (see `ActivityChip`). */
  activityControl?: ReactNode;
  /** Project size chip (see `ProjectSizeChip`). */
  storageControl?: ReactNode;
  /** Studio connection + monitoring chip (see `SystemStatusChip`). */
  statusControl?: ReactNode;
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
      {state.status === 'error' && (state.retryable
        ? <button type="button" onClick={onRetry} className="shrink-0 underline underline-offset-2 focus-visible:outline focus-visible:outline-1">Retry</button>
        : <button type="button" onClick={onReviewLatest} className="shrink-0 underline underline-offset-2 focus-visible:outline focus-visible:outline-1">Review latest</button>)}
    </div>
    <span aria-label="Project path" className="min-w-0 flex-1 truncate" title={projectRoot}>{projectRoot}</span>
    <div className="flex h-full shrink-0 items-center gap-3">
      {activityControl}
      {storageControl}
      {statusControl}
      <Popover open={historyOpen} onOpenChange={onHistoryChange}>
        <PopoverTrigger asChild>
          <Button size="sm" variant="quiet" className="h-full rounded-none px-1 text-xs"><History aria-hidden="true" />History</Button>
        </PopoverTrigger>
        <PopoverContent data-preserve-canvas-draft aria-label="Project history" className="w-96 overflow-hidden">
          {historyContent ?? <p className="p-4 text-sm text-text-muted">No saved history yet.</p>}
        </PopoverContent>
      </Popover>
    </div>
  </footer>;
}
