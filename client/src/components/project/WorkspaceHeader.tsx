import React from 'react';
import { Command, Film, History, Images, Users } from 'lucide-react';
import type { FilmProject } from '../../types';
import type { ProjectSaveSnapshot } from '../../services/projectSaveState';
import { openGenerationsGallery } from '../../services/generations';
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
  /** Undo and redo, in a workspace without side tools. */
  undoControl?: React.ReactNode;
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
  onOpenCommands: () => void;
  onRetrySave: () => void;
  /** Opens the explanation for a project that changed elsewhere. */
  onReviewLatest: () => void;
}

/** What the header shows in every workspace. */
export type WorkspaceHeaderShared = Omit<
  WorkspaceHeaderProps,
  'activeTab' | 'onSwitchWorkspace' | 'onOpenCast' | 'undoControl' | 'scriptDraftNotice' | 'onJumpToScriptNotice'
>;

export const workspaceFromUrl = (): WorkspaceTab =>
  new URLSearchParams(window.location.search).get('workspace') === 'nodes' ? 'nodes' : 'linear';

const TOOL =
  'flex size-8 shrink-0 items-center justify-center rounded-lg border-0 bg-transparent p-0 text-text-muted transition hover:bg-white/[0.06] hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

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
  undoControl,
  historyOpen,
  onHistoryChange,
  historyContent,
  exportControl,
  theme,
  onThemeChange,
  onOpenCommands,
  onRetrySave,
  onReviewLatest,
}) => {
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
            saveState={saveState}
            scriptDraftNotice={scriptDraftNotice}
            onJumpToScriptNotice={onJumpToScriptNotice}
            onRetrySave={onRetrySave}
            onReviewLatest={onReviewLatest}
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
      <nav aria-label="Primary workspaces" className="flex items-center gap-1">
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
              className={`relative flex h-8 items-center rounded-md px-3.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-white ${
                isActive
                  ? 'bg-hover text-text-primary'
                  : 'text-text-muted hover:text-text-primary'
              }`}
            >
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right: History and the project's tools */}
      <div className="flex flex-1 items-center justify-end gap-2">
        {onOpenCast && (
          <button
            type="button"
            aria-label="Cast and places"
            title="People, places and props"
            onClick={onOpenCast}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium text-text-muted transition hover:bg-white/[0.06] hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <Users aria-hidden="true" className="size-3.5" />
            <span className="hidden min-[1440px]:inline">Cast and places</span>
            {assetCount > 0 && <span className="font-mono text-xs tabular-nums">{assetCount}</span>}
          </button>
        )}
        <div className="flex items-center">
          {undoControl}
          <Popover open={historyOpen} onOpenChange={onHistoryChange}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label="History"
                title="History"
                className={TOOL}
              >
                <History aria-hidden="true" className="size-3.5" />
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
          <button type="button" aria-label="All generations" title="All generations" onClick={() => openGenerationsGallery()} className={TOOL}>
            <Images aria-hidden="true" className="size-3.5" />
          </button>
          <ThemeToggle currentTheme={theme} onThemeChange={onThemeChange} className={TOOL} />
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
