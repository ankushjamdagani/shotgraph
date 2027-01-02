import { AlertCircle, Check, CircleDot, Loader2, type LucideIcon } from 'lucide-react';
import type { ProjectSaveSnapshot } from '../../services/projectSaveState';
import { canSaveAgain, SAVE_LABELS } from '../ui/project-save-controls';
import type { ScriptDraftNoticeSummary } from './WorkspaceHeader';

export interface ProjectSaveView {
  label: string;
  detail?: string;
  icon: LucideIcon;
  tone: string;
  busy?: boolean;
  action: 'retry' | 'review' | 'failed' | 'script' | 'none';
}

const MUTED = 'text-text-muted';

/** How the project menu shows the save state. A screenplay draft only shows once the project itself is saved. */
export function projectSaveView(state: ProjectSaveSnapshot, notice?: ScriptDraftNoticeSummary | null): ProjectSaveView {
  switch (state.status) {
    case 'saving':
      return { label: SAVE_LABELS.saving, icon: Loader2, tone: MUTED, busy: true, action: 'none' };
    case 'dirty':
      return { label: SAVE_LABELS.dirty, icon: CircleDot, tone: MUTED, action: 'none' };
    case 'invalid':
      return { label: SAVE_LABELS.invalid, detail: 'A field has a value that can’t be saved.', icon: AlertCircle, tone: 'text-warning', action: 'none' };
    case 'error':
      return { label: SAVE_LABELS.error, detail: state.error, icon: AlertCircle, tone: 'text-danger', action: canSaveAgain(state) ? 'retry' : 'failed' };
    case 'conflict':
      return { label: SAVE_LABELS.conflict, detail: state.error, icon: AlertCircle, tone: 'text-danger', action: 'review' };
    case 'saved':
      if (notice) {
        return {
          label: `Screenplay: ${notice.label}`, detail: notice.detail, action: 'script',
          ...(notice.tone === 'warning' ? { icon: AlertCircle, tone: 'text-warning' } : { icon: CircleDot, tone: MUTED }),
        };
      }
      return {
        label: SAVE_LABELS.saved,
        detail: state.lastSavedAt && `Last saved ${new Date(state.lastSavedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`,
        icon: Check, tone: MUTED, action: 'none',
      };
  }
}

export function ProjectSaveIcon({ view, className = '' }: { view: ProjectSaveView; className?: string }) {
  const Icon = view.icon;
  return <Icon aria-hidden="true"
    className={`size-3.5 shrink-0 ${view.tone} ${view.busy ? 'animate-spin motion-reduce:animate-none' : ''} ${className}`} />;
}
