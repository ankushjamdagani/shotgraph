import React from 'react';
import { Film, Search, Users } from 'lucide-react';
import type { ExportFix } from '../export/ExportPopover';
import type { FilmProject } from '../../types';
import type { ProjectSaveSnapshot } from '../../services/projectSaveState';
import { openGenerationsGallery } from '../../services/generations';
import type { StudioTheme } from '../ui-ux/ThemeCustomizer';
import { ProjectNameMenu } from './ProjectNameMenu';
import { Popover, PopoverContent } from '../ui/popover';
import { SaveState } from '../ui/project-save-controls';
import { backToMore, HeaderMore, StatusTrigger, type HeaderPanel } from './HeaderMore';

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
  undoControl?: React.ReactNode;
  /** The steps of the film, in the middle. */
  steps?: React.ReactNode;
  onExitToProjects: () => void;
  onUpdateProject: (updated: FilmProject) => void;
  onSelectProject: (project: FilmProject) => void;
  onSaveAs: () => void;
  onOpenProjectSettings: () => void;
  onOpenExport: () => void;
  onDeleteProject: () => void;
  onOpenNewProject: () => void;
  /** The box that is open under the “More” menu. */
  panel?: HeaderPanel;
  onPanelChange: (panel: HeaderPanel | undefined) => void;
  historyContent: React.ReactNode;
  /** The save state, jobs, size and connection, in a workspace without a status bar. */
  status?: { activity: string; size?: string; system: string; boxes: React.ReactNode };
  /** The Export button and its panel, which can lead to what the film still needs. */
  exportControl: (fixes?: ExportFix[]) => React.ReactNode;
  exportFixes?: ExportFix[];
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
  'activeTab' | 'onSwitchWorkspace' | 'onOpenCast' | 'undoControl' | 'steps' | 'scriptDraftNotice' | 'onJumpToScriptNotice'
>;

export const workspaceFromUrl = (): WorkspaceTab =>
  new URLSearchParams(window.location.search).get('workspace') === 'nodes' ? 'nodes' : 'linear';

const QUIET =
  'flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-xs font-medium text-text-muted transition-colors duration-fast hover:bg-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus';

/** The one bar above every workspace. Its middle belongs to the workspace, and the right side never gives way. */
export const WorkspaceHeader: React.FC<WorkspaceHeaderProps> = ({
  project,
  saveState,
  scriptDraftNotice,
  onJumpToScriptNotice,
  activeTab,
  onSwitchWorkspace,
  onOpenCast,
  steps,
  onExitToProjects,
  onUpdateProject,
  onSelectProject,
  onSaveAs,
  onOpenProjectSettings,
  onOpenExport,
  onDeleteProject,
  onOpenNewProject,
  undoControl,
  panel,
  onPanelChange,
  historyContent,
  status,
  exportControl,
  exportFixes,
  theme,
  onThemeChange,
  onOpenCommands,
  onRetrySave,
  onReviewLatest,
}) => {
  const assetCount = Object.keys(project.assets ?? {}).length;
  const other = activeTab === 'linear' ? { id: 'nodes', label: 'Nodes' } as const : { id: 'linear', label: 'Linear' } as const;

  return (
    <header
      data-preserve-canvas-draft
      data-art-exclusion
      className="studio-header relative z-40 grid h-14 shrink-0 select-none grid-cols-[minmax(0,1fr)_auto_minmax(max-content,1fr)] max-sm:grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 border-b border-subtle bg-transparent px-2 text-text-primary sm:px-4 lg:gap-4"
    >
      <div className="flex min-w-0 items-center gap-1 lg:gap-2">
        <button
          type="button"
          onClick={onExitToProjects}
          className="grid size-8 shrink-0 place-items-center rounded-lg transition-colors duration-fast hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus max-md:size-11"
          aria-label="Projects"
          title="All projects (⌘O)"
        >
          <Film className="size-4.5" aria-hidden="true" />
        </button>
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
        {status && <SaveState short state={saveState} projectRoot={project.projectRoot} onReviewLatest={onReviewLatest} onRetry={onRetrySave} />}
      </div>

      <div className="flex h-full items-center">{steps}</div>

      <div className="flex items-center justify-end gap-1">
        {status?.boxes}
        {onOpenCast && (
          <button type="button" aria-label="Cast and places" title="People, places and props" onClick={onOpenCast} className={`${QUIET} max-sm:hidden`}>
            <Users aria-hidden="true" className="size-4" />
            {assetCount > 0 && <span className="tabular-nums max-md:hidden">{assetCount}</span>}
          </button>
        )}
        {undoControl}
        <button type="button" aria-label="Find" title="Find (⌘K)" data-canvas-overlay onClick={onOpenCommands} className={`${QUIET} max-md:size-11 max-md:justify-center max-md:px-0 [&_svg]:max-md:size-4`}>
          <Search aria-hidden="true" className="size-3.5" />
          <span className="max-lg:hidden">Find</span>
        </button>
        <button type="button" onClick={() => onSwitchWorkspace(other.id)} className={`${QUIET} max-md:hidden`}>{other.label}</button>
        <Popover open={panel === 'history'} onOpenChange={(open) => onPanelChange(open ? 'history' : undefined)}>
          <StatusTrigger shown={false}>{null}</StatusTrigger>
          <PopoverContent data-preserve-canvas-draft aria-label="Project history" onCloseAutoFocus={backToMore} className="w-96 overflow-hidden">
            {historyContent}
          </PopoverContent>
        </Popover>
        <HeaderMore
          onOpenPanel={onPanelChange}
          status={status}
          theme={theme}
          onThemeChange={onThemeChange}
          onOpenGenerations={() => openGenerationsGallery()}
          onOpenSettings={onOpenProjectSettings}
          narrow={{ openCast: onOpenCast, switchLabel: other.label, switchWorkspace: () => onSwitchWorkspace(other.id), export: onOpenExport }}
        />
        {exportControl(exportFixes)}
      </div>
    </header>
  );
};
