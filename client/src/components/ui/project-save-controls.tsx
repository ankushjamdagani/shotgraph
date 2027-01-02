import type { ReactNode } from 'react';
import { AlertCircle, Check, Loader2 } from 'lucide-react';
import type { ShownSaveState } from '../../services/calmSaveState';
import type { ProjectSaveSnapshot } from '../../services/projectSaveState';

/** The words for each save state, shared with the project menu. */
export const SAVE_LABELS = {
  saved: 'All changes saved', saving: 'Saving…', dirty: 'Unsaved changes',
  invalid: 'Needs attention', error: 'Couldn’t save', conflict: 'Project changed elsewhere',
} as const;

/** Save again helps while something is left to send. Otherwise the change is gone, and the box says so. */
export const canSaveAgain = (state: ProjectSaveSnapshot) => state.status === 'error' && (state.retryable || state.dirty > 0);

type Shown = ProjectSaveSnapshot & Partial<Pick<ShownSaveState, 'actual'>>;

/** The save state in words, with what to do when saving failed. `short` is for the header. */
export function SaveState({ state, projectRoot, short, onReviewLatest, onRetry }: {
  state: Shown;
  projectRoot: string;
  short?: boolean;
  onReviewLatest(): void;
  onRetry(): void;
}) {
  const Icon = state.status === 'saving' ? Loader2 : state.status === 'saved' ? Check : AlertCircle;
  const label = SAVE_LABELS[state.status];
  const detail = [label, projectRoot, state.lastSavedAt && `Last saved ${new Date(state.lastSavedAt).toLocaleString()}`, state.error].filter(Boolean).join('\n');
  const wide = short ? 'hidden xl:inline' : 'hidden sm:inline';
  const action = state.status === 'conflict' ? { label: 'Review latest', run: onReviewLatest }
    : canSaveAgain(state) ? { label: 'Save again', run: onRetry }
    : state.status === 'error' ? { label: 'What happened?', run: onReviewLatest } : undefined;
  return <div className="flex shrink-0 items-center gap-2 whitespace-nowrap text-xs text-text-muted">
    <span role="status" aria-live="polite" data-save-status={state.actual ?? state.status} title={detail} className="flex items-center gap-1.5">
      <Icon aria-hidden="true" className={state.status === 'saving' ? 'size-3 shrink-0 animate-spin motion-reduce:animate-none' : 'size-3 shrink-0'} />
      {short && state.status === 'saved'
        ? <><span className="sr-only">{label}</span><span aria-hidden="true" className={wide}>Saved</span></>
        : <><span className={wide}>{label}</span><span className={short ? 'sr-only xl:hidden' : 'sr-only sm:hidden'}>{label}</span></>}
    </span>
    {action && <button type="button" onClick={action.run} className="shrink-0 underline underline-offset-2 focus-visible:outline focus-visible:outline-1">{action.label}</button>}
  </div>;
}

/** The status bar of the node workspace. */
export function ProjectSaveControls({ state, projectRoot, checksControl, activityControl, storageControl, statusControl, onReviewLatest, onRetry }: {
  state: Shown;
  projectRoot: string;
  /** Delivery checks chip (see `ChecksChip`). */
  checksControl?: ReactNode;
  /** Running jobs and recent generations chip (see `ActivityChip`). */
  activityControl?: ReactNode;
  /** Project size chip (see `ProjectSizeChip`). */
  storageControl?: ReactNode;
  /** Studio connection + monitoring chip (see `SystemStatusChip`). */
  statusControl?: ReactNode;
  onReviewLatest(): void;
  onRetry(): void;
}) {
  return <footer aria-label="Project status" className="flex h-6 shrink-0 items-center justify-between gap-3 border-t border-subtle bg-surface px-3 text-xs text-text-muted" data-preserve-canvas-draft>
    <SaveState state={state} projectRoot={projectRoot} onReviewLatest={onReviewLatest} onRetry={onRetry} />
    <span aria-label="Project path" className="min-w-0 flex-1 truncate" title={projectRoot}>{projectRoot}</span>
    <div className="flex h-full shrink-0 items-center gap-3">
      {checksControl}
      {activityControl}
      {storageControl}
      {statusControl}
    </div>
  </footer>;
}
