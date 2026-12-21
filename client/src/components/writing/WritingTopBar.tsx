import React from 'react';
import { Check, Film, History, Loader2, AlertCircle } from 'lucide-react';
import type { FilmProject } from '../../types';
import type { ProjectSaveSnapshot } from '../../services/projectSaveState';
import { ProjectNameMenu } from '../project/ProjectNameMenu';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';

export type TopWorkspaceTab = 'write' | 'scroll' | 'canvas' | 'edit';

export interface ScriptDraftNoticeAction {
  label: string;
  primary?: boolean;
  onClick: () => void;
}

export interface ScriptDraftNoticeSummary {
  label: string;
  tone: 'warning' | 'muted';
  count?: number;
  statusKey?: string;
  detail?: string;
  actions?: ScriptDraftNoticeAction[];
}

interface WritingTopBarProps {
  project: FilmProject;
  saveState: ProjectSaveSnapshot;
  scriptDraftNotice?: ScriptDraftNoticeSummary | null;
  onJumpToScriptNotice?: () => void;
  activeTab: TopWorkspaceTab;
  onSwitchWorkspace: (tab: TopWorkspaceTab) => void;
  onExitToProjects: () => void;
  onUpdateProject: (updated: FilmProject) => void;
  onSelectProject: (project: FilmProject) => void;
  onSaveAs: () => void;
  onOpenProjectSettings: () => void;
  onOpenExport: () => void;
  onDeleteProject: () => void;
  onOpenNewProject: () => void;
  historyOpen: boolean;
  onHistoryChange: (open: boolean) => void;
  historyContent: React.ReactNode;
  onRetrySave: () => void;
}

const SAVE_LABELS: Record<ProjectSaveSnapshot['status'], string> = {
  saved: 'Saved',
  saving: 'Saving…',
  dirty: 'Unsaved',
  invalid: 'Needs review',
  error: 'Save failed',
  conflict: 'Conflict',
};

export const WritingTopBar: React.FC<WritingTopBarProps> = ({
  project,
  saveState,
  scriptDraftNotice,
  onJumpToScriptNotice,
  activeTab,
  onSwitchWorkspace,
  onExitToProjects,
  onUpdateProject,
  onSelectProject,
  onSaveAs,
  onOpenProjectSettings,
  onOpenExport,
  onDeleteProject,
  onOpenNewProject,
  historyOpen,
  onHistoryChange,
  historyContent,
  onRetrySave,
}) => {
  const StatusIcon =
    saveState.status === 'saving'
      ? Loader2
      : saveState.status === 'saved'
        ? Check
        : AlertCircle;

  return (
    <header
      data-preserve-canvas-draft
      data-art-exclusion
      className="relative z-20 flex h-14 shrink-0 items-center justify-between border-b border-subtle bg-transparent px-4 sm:px-6 text-text-primary select-none"
    >
      {/* Left: Logo + Project Dropdown */}
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          onClick={onExitToProjects}
          className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition hover:bg-white/[0.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          title="Return to Projects (⌘O)"
        >
          <Film className="size-4.5 text-text-primary" aria-hidden="true" />
          <span className="hidden text-sm font-semibold tracking-tight text-text-primary sm:inline">
            Shotgraph
          </span>
        </button>

        <div className="h-4 w-px bg-subtle" aria-hidden="true" />

        <div className="min-w-0">
          <ProjectNameMenu
            project={project}
            onUpdateProject={onUpdateProject}
            onSelectProject={onSelectProject}
            onSaveAs={onSaveAs}
            onOpenProjectSettings={onOpenProjectSettings}
            onOpenExport={onOpenExport}
            onOpenProjectsHub={onExitToProjects}
            onDeleteProject={onDeleteProject}
            onOpenNewProject={onOpenNewProject}
          />
        </div>
      </div>

      {/* Center: Write | Scroll | Canvas | Edit */}
      <nav aria-label="Primary workspaces" className="flex h-full items-stretch gap-1 sm:gap-2">
        {(
          [
            { id: 'write', label: 'Write' },
            { id: 'scroll', label: 'Scroll' },
            { id: 'canvas', label: 'Canvas' },
            { id: 'edit', label: 'Edit' },
          ] as const
        ).map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onSwitchWorkspace(item.id)}
              className={`relative flex items-center px-3.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-white ${
                isActive
                  ? 'text-text-primary'
                  : 'text-text-muted hover:text-text-primary'
              }`}
            >
              <span>{item.label}</span>
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-text-primary"
                />
              )}
            </button>
          );
        })}
      </nav>

      {/* Right: Saved status + History */}
      <div className="flex items-center gap-2.5">
        {scriptDraftNotice && saveState.status === 'saved' ? (
          <button
            type="button"
            onClick={onJumpToScriptNotice}
            title="Jump to screenplay draft notice"
            role="status"
            aria-live="polite"
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-white ${
              scriptDraftNotice.tone === 'warning'
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                : 'border-subtle bg-white/[0.04] text-text-muted hover:text-text-primary'
            }`}
          >
            <AlertCircle aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="hidden sm:inline">{scriptDraftNotice.label}</span>
          </button>
        ) : (
          <div className="flex items-center gap-1.5 text-xs text-text-muted" role="status" aria-live="polite">
            <StatusIcon
              aria-hidden="true"
              className={`size-3.5 shrink-0 ${
                saveState.status === 'saving' ? 'animate-spin motion-reduce:animate-none' : ''
              }`}
            />
            <span className="hidden sm:inline">{SAVE_LABELS[saveState.status]}</span>
            {saveState.status === 'error' && saveState.retryable && (
              <button
                type="button"
                onClick={onRetrySave}
                className="ml-1 underline underline-offset-2 text-text-primary focus-visible:outline-2 focus-visible:outline-white"
              >
                Retry
              </button>
            )}
          </div>
        )}

        <Popover open={historyOpen} onOpenChange={onHistoryChange}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-text-muted transition hover:bg-white/[0.06] hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <History aria-hidden="true" className="size-3.5" />
              <span className="hidden sm:inline">History</span>
            </button>
          </PopoverTrigger>
          <PopoverContent
            data-preserve-canvas-draft
            aria-label="Project history"
            className="w-96 overflow-hidden"
          >
            {historyContent}
          </PopoverContent>
        </Popover>
      </div>
    </header>
  );
};
