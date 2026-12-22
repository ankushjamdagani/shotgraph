import React, { useMemo } from 'react';
import { AlertCircle, Check, Command, Film, History, Loader2, Settings, Users } from 'lucide-react';
import type { FilmProject } from '../../types';
import type { ProjectSaveSnapshot } from '../../services/projectSaveState';
import { evaluateProjectReadiness } from '../../../../server/src/domain/readiness';
import { ThemeToggle, type StudioTheme } from '../ui-ux/ThemeCustomizer';
import { ProjectNameMenu } from './ProjectNameMenu';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';

export type WorkspaceTab = 'linear' | 'nodes';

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

interface WorkspaceHeaderProps {
  project: FilmProject;
  saveState: ProjectSaveSnapshot;
  scriptDraftNotice?: ScriptDraftNoticeSummary | null;
  onJumpToScriptNotice?: () => void;
  activeTab: WorkspaceTab;
  onSwitchWorkspace: (tab: WorkspaceTab) => void;
  /** Opens characters, locations and props, in a workspace that shows them beside the page. */
  onOpenCast?: () => void;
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
  exportControl: React.ReactNode;
  theme: StudioTheme;
  onThemeChange: (theme: StudioTheme) => void;
  onOpenChecks: () => void;
  onOpenCommands: () => void;
  onRetrySave: () => void;
}

/** What the header shows in every workspace. */
export type WorkspaceHeaderShared = Omit<
  WorkspaceHeaderProps,
  'activeTab' | 'onSwitchWorkspace' | 'onOpenCast' | 'scriptDraftNotice' | 'onJumpToScriptNotice'
>;

export const workspaceFromUrl = (): WorkspaceTab =>
  new URLSearchParams(window.location.search).get('workspace') === 'linear' ? 'linear' : 'nodes';

const TOOL =
  'flex size-8 shrink-0 items-center justify-center rounded-lg border-0 bg-transparent p-0 text-text-muted transition hover:bg-white/[0.06] hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

const SAVE_LABELS: Record<ProjectSaveSnapshot['status'], string> = {
  saved: 'Saved',
  saving: 'Saving…',
  dirty: 'Unsaved',
  invalid: 'Needs review',
  error: 'Save failed',
  conflict: 'Conflict',
};

/** The one header above every workspace. */
export const WorkspaceHeader: React.FC<WorkspaceHeaderProps> = ({
  project,
  saveState,
  scriptDraftNotice,
  onJumpToScriptNotice,
  activeTab,
  onSwitchWorkspace,
  onOpenCast,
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
  exportControl,
  theme,
  onThemeChange,
  onOpenChecks,
  onOpenCommands,
  onRetrySave,
}) => {
  const StatusIcon =
    saveState.status === 'saving'
      ? Loader2
      : saveState.status === 'saved'
        ? Check
        : AlertCircle;

  const readiness = useMemo(() => evaluateProjectReadiness(project as any), [project]);
  const checks =
    readiness.blockerCount > 0
      ? `Checks (${readiness.blockerCount})`
      : readiness.warningCount > 0
        ? `Checks · ${readiness.warningCount}w`
        : 'Checks ✓';

  const assetCount = Object.keys(project.assets ?? {}).length;

  return (
    <header
      data-preserve-canvas-draft
      data-art-exclusion
      className="studio-header relative z-40 flex h-14 shrink-0 items-center justify-between border-b border-subtle bg-transparent px-4 sm:px-6 text-text-primary select-none"
    >
      {/* Left: Logo + Project Dropdown */}
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <button
          type="button"
          onClick={onExitToProjects}
          className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition hover:bg-white/[0.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          aria-label="Projects"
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

      {/* Center: Linear | Nodes */}
      <nav aria-label="Primary workspaces" className="flex h-full items-stretch gap-1 sm:gap-2">
        {(
          [
            { id: 'linear', label: 'Linear' },
            { id: 'nodes', label: 'Nodes' },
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

      {/* Right: Saved status, History and the project's tools */}
      <div className="flex flex-1 items-center justify-end gap-2">
        {scriptDraftNotice && saveState.status === 'saved' ? (
          <button
            type="button"
            onClick={onJumpToScriptNotice}
            title="Jump to screenplay draft notice"
            role="status"
            aria-live="polite"
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-white ${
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

        {onOpenCast && (
          <button
            type="button"
            aria-label="Cast & Locations"
            title="Characters, locations and props"
            onClick={onOpenCast}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium text-text-muted transition hover:bg-white/[0.06] hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <Users aria-hidden="true" className="size-3.5" />
            <span className="hidden min-[1440px]:inline">Cast & Locations</span>
            {assetCount > 0 && <span className="font-mono text-[11px] tabular-nums">{assetCount}</span>}
          </button>
        )}
        <Popover open={historyOpen} onOpenChange={onHistoryChange}>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="History"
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
        <button
          type="button"
          onClick={onOpenChecks}
          title="Inspect production readiness & blockers"
          className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-lg px-2.5 text-xs font-medium text-text-muted transition hover:bg-white/[0.06] hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          {checks}
        </button>
        <div className="flex items-center">
          <ThemeToggle currentTheme={theme} onThemeChange={onThemeChange} className={TOOL} />
          <button type="button" aria-label="Settings" title="Settings (⌘,)" onClick={onOpenProjectSettings} className={TOOL}>
            <Settings aria-hidden="true" className="size-3.5" />
          </button>
          <button
            type="button"
            aria-label="Command Palette"
            title="Command Palette (⌘K)"
            data-canvas-overlay
            onClick={onOpenCommands}
            className={TOOL}
          >
            <Command aria-hidden="true" className="size-3.5" />
          </button>
        </div>
        {exportControl}
      </div>
    </header>
  );
};
