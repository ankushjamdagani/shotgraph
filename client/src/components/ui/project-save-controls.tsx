import { Save, AlertCircle, Check, Loader2 } from 'lucide-react';
import { Button } from './button';
import type { ProjectSaveSnapshot } from '../../services/projectSaveState';

const labels = {
  saved: 'All changes saved', saving: 'Saving…', dirty: 'Unsaved changes',
  invalid: 'Needs attention', error: 'Couldn’t save', conflict: 'Project changed elsewhere',
} as const;
export function ProjectSaveControls({ state, projectRoot, onSave, onReviewLatest }: {
  state: ProjectSaveSnapshot;
  projectRoot: string;
  onSave(): void;
  onReviewLatest(): void;
}) {
  const Icon = state.status === 'saving' ? Loader2 : state.status === 'saved' ? Check : AlertCircle;
  const detail = [labels[state.status], projectRoot, state.lastSavedAt && `Last saved ${new Date(state.lastSavedAt).toLocaleString()}`, state.error].filter(Boolean).join('\n');
  return <div className="flex min-w-0 items-center gap-2" data-preserve-canvas-draft>
    <span role="status" aria-live="polite" title={detail} className="flex min-w-0 items-center gap-1.5 text-xs text-text-muted">
      <Icon aria-hidden="true" className={state.status === 'saving' ? 'size-3.5 shrink-0 animate-spin motion-reduce:animate-none' : 'size-3.5 shrink-0'} />
      <span className="hidden truncate xl:inline">{labels[state.status]}</span>
      <span className="sr-only xl:hidden">{labels[state.status]}</span>
    </span>
    {state.status === 'conflict'
      ? <Button variant="secondary" borderTone="subtle" size="sm" onClick={onReviewLatest}>Review latest project</Button>
      : <Button variant="secondary" borderTone="subtle" size="sm" onClick={onSave}
          disabled={state.status === 'saving'} title="Save project (⌘S / Ctrl+S)"><Save aria-hidden="true" />Save project</Button>}
  </div>;
}
