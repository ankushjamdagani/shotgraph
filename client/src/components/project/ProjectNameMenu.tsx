import { useHudDraft } from '../canvas/graph/HudDraftContext';
import { apiFetch } from '../../services/api';
import React, { useState, useRef, useEffect } from 'react';
import {
  Folder,
  ChevronDown,
  Edit2,
  Copy,
  Save,
  Film,
  Settings,
  FolderOpen,
  Trash2,
  Check,
  ChevronRight,
  LayoutGrid,
  Plus,
} from 'lucide-react';
import { FilmProject, ProjectRegistryEntry } from '../../types.js';
import { toast } from '../../services/toastService.js';
import type { ShownSaveState } from '../../services/calmSaveState';
import type { ScriptDraftNoticeSummary } from './WorkspaceHeader';
import { ProjectSaveIcon, projectSaveView } from './projectSaveView';

interface ProjectNameMenuProps {
  project: FilmProject;
  saveState: ShownSaveState;
  scriptDraftNotice?: ScriptDraftNoticeSummary | null;
  onJumpToScriptNotice?: () => void;
  onRetrySave: () => void;
  onReviewLatest: () => void;
  onSaveAs: () => void;
  onUpdateProject: (updated: FilmProject) => void;
  onSelectProject: (newProject: FilmProject) => void;
  onOpenProjectSettings: () => void;
  onOpenExport: () => void;
  onOpenProjectsHub: () => void;
  onDeleteProject: () => void;
  onOpenNewProject?: () => void;
}

export const ProjectNameMenu: React.FC<ProjectNameMenuProps> = ({
  project,
  saveState,
  scriptDraftNotice,
  onJumpToScriptNotice,
  onRetrySave,
  onReviewLatest,
  onSaveAs,
  onUpdateProject,
  onSelectProject,
  onOpenProjectSettings,
  onOpenExport,
  onOpenProjectsHub,
  onDeleteProject,
  onOpenNewProject,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isRenaming, setIsRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(project.name);
  const [recentProjects, setRecentProjects] = useState<ProjectRegistryEntry[]>([]);
  const [isSubmenuOpen, setIsSubmenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  /** The menu item is gone by the time a dialog closes, so focus waits on the menu's button instead. */
  const leaveMenu = (action: () => void) => {
    setIsOpen(false);
    setIsSubmenuOpen(false);
    triggerRef.current?.focus();
    action();
  };

  // Load recent projects when dropdown opens
  useEffect(() => {
    if (isOpen) {
      apiFetch('/api/projects')
        .then((res) => res.json())
        .then((list: ProjectRegistryEntry[]) => {
          if (Array.isArray(list)) {
            setRecentProjects(list.filter((p) => p.id !== project.id).slice(0, 5));
          }
        })
        .catch(() => {});
    }
  }, [isOpen, project.id]);

  // Sync draft when project.name changes
  useEffect(() => {
    if (!isRenaming) setNameDraft(project.name);
  }, [project.name]);

  // Focus input when renaming
  useEffect(() => {
    if (isRenaming) {
      setTimeout(() => renameInputRef.current?.focus(), 50);
    }
  }, [isRenaming]);

  // Click outside listener
  useEffect(() => {
    const handleOutside = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setIsSubmenuOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('pointerdown', handleOutside);
    }
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [isOpen]);

  // Global & In-Menu Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        setIsSubmenuOpen(false);
        setIsRenaming(false);
        return;
      }

      if (isOpen && !isRenaming) {
        if (e.key === 'F2') {
          e.preventDefault();
          setIsOpen(false);
          setIsRenaming(true);
        } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
          e.preventDefault();
          handleDuplicate();
        } else if ((e.metaKey || e.ctrlKey) && e.key === 'Backspace') {
          e.preventDefault();
          leaveMenu(onDeleteProject);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isRenaming]);

  const saveView = projectSaveView(saveState, scriptDraftNotice);
  const saveAction = {
    retry: { label: 'Save again', run: onRetrySave },
    review: { label: 'Review latest', run: onReviewLatest },
    failed: { label: 'What happened?', run: onReviewLatest },
    script: onJumpToScriptNotice && { label: 'Go to screenplay', run: onJumpToScriptNotice },
    none: undefined,
  }[saveView.action];

  const totalDuration = project.scenes.reduce((acc, s) => acc + s.targetDurationSec, 0);

  const handleCommitRename = async () => {
    const trimmed = nameDraft.trim();
    if (!trimmed) return false;
    if (trimmed === project.name) { setIsRenaming(false); return true; }
    try {
      const res = await apiFetch(`/api/projects/${project.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = await res.json();
      if (data.success && data.project) {
        onUpdateProject(data.project);
        toast.success(`Project renamed to "${trimmed}"`);
      }
      setIsRenaming(false);
      return true;
    } catch {
      // Keep the entered title available for correction and retry.
      return false;
    }
  };
  useHudDraft(isRenaming && nameDraft !== project.name, handleCommitRename, { valid: Boolean(nameDraft.trim()) });

  const handleDuplicate = async () => {
    setIsOpen(false);
    toast.info('Duplicating project...');
    try {
      const res = await apiFetch(`/api/projects/${project.id}/duplicate`, { method: 'POST' });
      const data = await res.json();
      if (data.success && data.project) {
        toast.success(`Created duplicate: "${data.project.name}"`);
        onSelectProject(data.project);
      } else {
        toast.error('Failed to duplicate project');
      }
    } catch (err: any) {
      toast.error(err.message || 'Error duplicating project');
    }
  };

  const handleOpenRecentProject = async (projId: string) => {
    setIsOpen(false);
    setIsSubmenuOpen(false);
    try {
      const res = await apiFetch(`/api/projects/${projId}`);
      const data = await res.json();
      if (data && data.id) {
        onSelectProject(data);
        toast.success(`Opened project: ${data.name}`);
      }
    } catch {
      toast.error('Failed to open project');
    }
  };

  return (
    <div ref={containerRef} className="relative min-w-0 select-none">
      {/* Active Project Switcher Pill */}
      {isRenaming ? (
        <div className="flex items-center gap-1.5 px-2.5 h-8 rounded-lg bg-card border border-accent-primary shadow-xs">
          <Folder className="w-3.5 h-3.5 text-text-muted shrink-0" />
          <input
            ref={renameInputRef}
            aria-label="Project name"
            required
            aria-invalid={!nameDraft.trim() || undefined}
            type="text"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleCommitRename();
              if (e.key === 'Escape') setIsRenaming(false);
            }}
            onBlur={handleCommitRename}
            className="w-40 bg-transparent text-sm font-medium text-text-primary focus:outline-none"
          />
          <button
            onClick={handleCommitRename}
            className="p-1 rounded text-text-muted hover:text-text-primary transition active:scale-95"
            title="Save Name (Enter)"
          >
            <Check className="w-3 h-3 text-emerald-400" />
          </button>
        </div>
      ) : (
        <button
          ref={triggerRef}
          onClick={() => setIsOpen(!isOpen)}
          className="group flex h-8 w-full items-center gap-2 rounded-lg bg-card px-3 text-text-primary transition-colors duration-fast hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus max-md:h-11 max-md:bg-transparent max-md:px-1"
          title={`${saveView.label} · Project options`}
          aria-expanded={isOpen}
        >
          <span className="min-w-0 flex-1 truncate text-left text-sm font-semibold">
            {project.name}
          </span>
          {/* Beside it stands the project’s save state, which knows nothing of the screenplay’s draft. */}
          {saveView.action === 'script' && <ProjectSaveIcon view={saveView} />}
          <ChevronDown
            className={`w-3 h-3 text-text-muted group-hover:text-text-primary transition-transform duration-150 ${
              isOpen ? 'rotate-180' : ''
            }`}
          />
        </button>
      )}

      {/* DaVinci Resolve / macOS Style Dropdown Menu */}
      {isOpen && (
        <div data-testid="project-title-menu" className="absolute left-0 mt-1 w-64 bg-surface border border-subtle rounded-lg shadow-dialog p-1 z-50 animate-in fade-in zoom-in-95 duration-100">
          {/* Header Info Banner */}
          <div className="px-3 pb-2.5 pt-2 border-b border-subtle">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-text-primary truncate">{project.name}</span>
              <span className="shrink-0 text-xs tabular-nums text-text-muted">
                {project.aspectRatio}
              </span>
            </div>
            <div className="text-xs tabular-nums text-text-muted mt-0.5 flex items-center gap-1.5">
              <span>{totalDuration}s</span>
              <span aria-hidden="true">·</span>
              <span>{project.scenes.length} scenes</span>
              <span aria-hidden="true">·</span>
              <span>{Object.keys(project.nodes).length} nodes</span>
            </div>
          </div>

          <div data-testid="project-save-status" className="mb-1 flex items-start gap-2 border-b border-subtle px-3 py-2.5 text-sm">
            <ProjectSaveIcon view={saveView} className="mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="text-text-primary">{saveView.label}</div>
              {saveView.detail && <div className="mt-0.5 break-words text-xs text-text-muted">{saveView.detail}</div>}
              {saveAction && (
                <button
                  type="button"
                  onClick={() => leaveMenu(saveAction.run)}
                  className="mt-1 text-xs font-medium text-text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-focus"
                >
                  {saveAction.label}
                </button>
              )}
            </div>
          </div>

          {/* Action 1: Inline Rename */}
          <button
            onClick={() => {
              setIsOpen(false);
              setIsRenaming(true);
            }}
            className="w-full flex items-center justify-between px-3 py-2 rounded-md text-sm text-text-primary hover:bg-hover transition-colors group text-left"
          >
            <div className="flex items-center gap-2">
              <Edit2 className="size-4 text-text-muted group-hover:text-text-primary transition-colors" />
              <span>Rename Project</span>
            </div>
            <span className="text-xs tabular-nums text-text-muted">F2</span>
          </button>

          {/* Action: New Project (Genesis) */}
          {onOpenNewProject && (
            <button
              onClick={() => leaveMenu(onOpenNewProject)}
              className="w-full flex items-center justify-between px-3 py-2 rounded-md text-sm text-text-primary hover:bg-hover transition-colors group text-left"
            >
              <div className="flex items-center gap-2">
                <Plus className="size-4 text-text-muted group-hover:text-text-primary transition-colors" />
                <span>New Project</span>
              </div>
              <span className="text-xs tabular-nums text-text-muted">⌘N</span>
            </button>
          )}

          {/* Action 2: Duplicate Project */}
          <button
            onClick={handleDuplicate}
            className="w-full flex items-center justify-between px-3 py-2 rounded-md text-sm text-text-primary hover:bg-hover transition-colors group text-left"
          >
            <div className="flex items-center gap-2">
              <Copy className="size-4 text-text-muted group-hover:text-text-primary transition-colors" />
              <span>Duplicate Project</span>
            </div>
            <span className="text-xs tabular-nums text-text-muted">⌘D</span>
          </button>

          <button type="button" onClick={() => leaveMenu(onSaveAs)}
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-text-primary hover:bg-hover">
            <Save aria-hidden="true" className="size-4 text-text-muted" /><span>Save as…</span>
          </button>

          {/* Action 3: Export */}
          <button
            onClick={() => leaveMenu(onOpenExport)}
            className="w-full flex items-center justify-between px-3 py-2 rounded-md text-sm text-text-primary hover:bg-hover transition-colors group text-left"
          >
            <div className="flex items-center gap-2">
              <Film className="size-4 text-text-muted group-hover:text-text-primary transition-colors" />
              <span>Export…</span>
            </div>
            <span className="text-xs tabular-nums text-text-muted">⌘E</span>
          </button>

          {/* Action 4: Project Settings */}
          <button
            onClick={() => leaveMenu(onOpenProjectSettings)}
            className="w-full flex items-center justify-between px-3 py-2 rounded-md text-sm text-text-primary hover:bg-hover transition-colors group text-left"
          >
            <div className="flex items-center gap-2">
              <Settings className="size-4 text-text-muted group-hover:text-text-primary transition-colors" />
              <span>Settings</span>
            </div>
            <span className="text-xs tabular-nums text-text-muted">⌘,</span>
          </button>

          <div className="w-full h-[1px] bg-subtle my-1" />

          {/* Action 5: Open Projects Submenu */}
          <div
            className="relative"
            onMouseEnter={() => setIsSubmenuOpen(true)}
            onMouseLeave={() => setIsSubmenuOpen(false)}
          >
            <button
              onClick={() => setIsSubmenuOpen(!isSubmenuOpen)}
              className="w-full flex items-center justify-between px-3 py-2 rounded-md text-sm text-text-primary hover:bg-hover transition-colors group text-left"
            >
              <div className="flex items-center gap-2">
                <FolderOpen className="size-4 text-text-muted group-hover:text-text-primary transition-colors shrink-0" />
                <span>Open Recent</span>
              </div>
              <ChevronRight className="w-3 h-3 text-text-muted group-hover:text-text-primary transition-colors" />
            </button>

            {/* Submenu for Recent Projects */}
            {isSubmenuOpen && (
              <div className="absolute left-full top-0 ml-1 w-64 bg-surface border border-subtle rounded-lg shadow-dialog p-1 z-50 animate-in fade-in zoom-in-95 duration-100">
                <div className="px-3 py-2 text-xs text-text-muted">
                  Recent Projects
                </div>
                {recentProjects.length > 0 ? (
                  recentProjects.map((rec) => (
                    <button
                      key={rec.id}
                      onClick={() => handleOpenRecentProject(rec.id)}
                      className="w-full text-left px-3 py-2 rounded-md text-sm text-text-primary hover:bg-hover transition-colors group flex flex-col"
                    >
                      <span className="max-w-full truncate">
                        {rec.name}
                      </span>
                      <span className="text-xs tabular-nums text-text-muted">
                        {rec.aspectRatio} · {rec.targetDurationSec}s
                      </span>
                    </button>
                  ))
                ) : (
                  <div className="px-3 py-2 text-sm text-text-muted">No recent projects</div>
                )}

                <div className="w-full h-[1px] bg-subtle my-1" />

                <button
                  onClick={() => leaveMenu(onOpenProjectsHub)}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-md text-sm text-text-primary hover:bg-hover transition-colors text-left group"
                >
                  <div className="flex items-center gap-2">
                    <LayoutGrid className="size-4 text-text-muted group-hover:text-text-primary transition-colors" />
                    <span>View All Projects</span>
                  </div>
                  <span className="text-xs tabular-nums text-text-muted">⌘O</span>
                </button>
              </div>
            )}
          </div>

          <div className="w-full h-[1px] bg-subtle my-1" />

          {/* Action 6: Delete Project */}
          <button
            onClick={() => leaveMenu(onDeleteProject)}
            className="w-full flex items-center justify-between px-3 py-2 rounded-md text-sm text-danger hover:bg-danger/10 transition-colors text-left"
          >
            <div className="flex items-center gap-2">
              <Trash2 className="size-4" />
              <span>Delete Project…</span>
            </div>
            <span className="text-xs tabular-nums text-danger">⌘⌫</span>
          </button>
        </div>
      )}
    </div>
  );
};
