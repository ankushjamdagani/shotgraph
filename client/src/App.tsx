import { evaluateProjectReadiness } from '../../server/src/domain/readiness';
import { updateWorkingCut } from './components/canvas/workingCuts';
import { ProjectHistoryPanel } from './components/project/ProjectHistoryPanel';
import { SaveProjectAsDialog } from './components/project/SaveProjectAsDialog';
import { ProjectSaveControls } from './components/ui/project-save-controls';
import { ReadinessReport } from './components/project/ReadinessReport';
import { ProjectSizeChip } from './components/generations/ProjectSizeChip';
import { SystemStatusChip } from './components/observability/SystemStatusChip';
import { ActivityChip } from './components/activity/ActivityChip';
import { useProjectJobs } from './components/activity/useProjectJobs';
import { detectJobTransitions, jobTitle, type ProjectJob } from './components/activity/projectJobs';
import { toast as sonnerToast } from 'sonner';
import type { BackendStatus } from './services/systemStatus';
import { notifyProjectFilesChanged, onOpenGenerationsGallery } from './services/generations';
import { ProjectEditingContext, useProjectSaveState } from './services/projectEditing';
import { projectSaveState } from './services/projectSaveState';
import type { TimelineRequest } from './components/canvas/workingCuts';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './components/ui/dialog';
import { Button } from './components/ui/button';
import { AIProvidersDialog } from './components/settings/AIProvidersDialog';
import { useDialog } from './components/common/useDialog';
import { ProjectReview } from './components/project/ProjectReview';
import { toast } from './services/toastService';
import { ApiError, apiFetch, forgetSessionToken, sessionToken, projectRevision, rememberProjectRevision } from './services/api';
import { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { FilmProject, WorkspaceFocusMode } from './types.js';
import {
  isCreateProjectRoute,
  navigateToCreateProject,
  navigateToProjectsHub,
  navigateToProject,
} from './utils/routes';
import { SpatialDirectorCanvas } from './components/canvas/SpatialDirectorCanvas.js';
import { ExportPopover } from './components/export/ExportPopover';
import { ProductionAssemblyWorkspace } from './components/timeline/ProductionAssemblyWorkspace';

import { CommandPalette } from './components/palette/CommandPalette.js';
import { ProjectHubModal } from './components/project/ProjectHubModal.js';
import { ProjectNameMenu } from './components/project/ProjectNameMenu.js';
import { StudioTheme, ThemeToggle } from './components/ui-ux/ThemeCustomizer.js';
import { StudioErrorBoundary } from './components/common/StudioErrorBoundary.js';

// Lazy-loaded on-demand modals (Vercel rule: bundle-dynamic-imports)
const MediaTrimmerModal = lazy(() =>
  import('./components/trimmer/MediaTrimmerModal.js').then((m) => ({ default: m.MediaTrimmerModal }))
);

const NewProjectWizard = lazy(() =>
  import('./components/project/NewProjectWizard.js').then((m) => ({ default: m.NewProjectWizard }))
);
const WritingWorkspace = lazy(() =>
  import('./components/writing/WritingWorkspace.js').then((m) => ({ default: m.WritingWorkspace }))
);
const ScrollPipelineWorkspace = lazy(() =>
  import('./components/scroll/ScrollPipelineWorkspace.js').then((m) => ({
    default: m.ScrollPipelineWorkspace,
  }))
);
const GenerationsGallery = lazy(() => import('./components/generations/GenerationsGallery'));
const ProjectSettingsModal = lazy(() =>
  import('./components/project/ProjectSettingsModal.js').then((m) => ({ default: m.ProjectSettingsModal }))
);
import {
  Command as CmdIcon,
  Video,
  LayoutGrid,
  PenLine,
  Rows3,
  Settings,
  Trash2,
} from 'lucide-react';

function App() {
  const [project, setProject] = useState<FilmProject | null>(null);
  const projectRef = useRef(project);
  projectRef.current = project;
  const editor = projectSaveState(project?.id ?? '');
  const saveState = useProjectSaveState(project?.id ?? '');
  const navigationBypass = useRef(false);
  const historyTransition = useRef(false);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyEpoch, setHistoryEpoch] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [saveAsOpen, setSaveAsOpen] = useState(false);
  const [reviewLatest, setReviewLatest] = useState(false);
  const [blockedNavigation, setBlockedNavigation] = useState<(() => void) | null>(null);
  const saveProject = useCallback(async () => {
    const current = projectRef.current;
    if (!current) return false;
    return projectSaveState(current.id).save(async () => {
      await apiFetch(`/api/projects/${current.id}/save`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, errorToast: false,
        body: JSON.stringify({ revision: projectRevision(current.id) }),
      });
    });
  }, []);
  const applyHistory = async (historyId: string, action: 'restore' | 'copy') => {
    const current = projectRef.current;
    if (!current || historyBusy) return;
    setHistoryBusy(true);
    try {
      if (!await saveProject() || projectSaveState(current.id).hasUnsavedChanges()) {
        throw new Error('Some current edits could not be saved. Review them before using this version.');
      }
      // Apply the historical state and reset editors together, rather than rebasing old HUD drafts onto it.
      historyTransition.current = true;
      const response = await apiFetch(`/api/projects/${current.id}/history/${historyId}/${action}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, errorToast: false,
        body: JSON.stringify({ revision: projectRevision(current.id) }),
      });
      const result = await response.json();
      if (action === 'copy') { setHistoryOpen(false); handleSelectProject(result.project); }
      else {
        projectRef.current = result.project;
        setProject(result.project);
        setSelectedNodeId(null);
        setHistoryEpoch(value => value + 1);
        setIsProjectSettingsOpen(false);setTrimmerData(null);
      }
      if (action === 'copy') toast.success('Opened saved version as a new project');
    } finally { historyTransition.current = false; setHistoryBusy(false); }
  };
  const requestNavigation = useCallback(async (proceed: () => void) => {
    const current = projectRef.current;
    if (navigationBypass.current || !current || !projectSaveState(current.id).hasUnsavedChanges()) { proceed(); return; }
    if (await saveProject() && !projectSaveState(current.id).hasUnsavedChanges()) proceed();
    else setBlockedNavigation(() => proceed);
  }, [saveProject]);
  const [isLoadingProject, setIsLoadingProject] = useState<boolean>(false);
  const loadSequence = useRef(0);
  const [canvasHistoryHost, setCanvasHistoryHost] = useState<HTMLDivElement | null>(null);
  const [backend, setBackend] = useState<BackendStatus>({ state: 'connecting', attempt: 0 });
  const retryBackend = useRef<() => void>(() => {});
    const [safeAreas, setSafeAreas] = useState(false);
  const [timelineRequest, setTimelineRequest] = useState<TimelineRequest>();
  const [timelineSource, setTimelineSource] = useState<{ nodeId: string; beatId?: string }>();
  const [focusNodeRequest, setFocusNodeRequest] = useState<{ projectId: string; nodeId: string; seq: number }>();
  const openActivityNode = useCallback((projectId: string, nodeId: string) => {
    setFocusNodeRequest(prev => ({ projectId, nodeId, seq: (prev?.seq ?? 0) + 1 }));
  }, []);
  const { jobs: projectJobs, error: projectJobsError, cancel: cancelProjectJob, refresh: refreshProjectJobs } = useProjectJobs(project?.id);
  const prevJobStatusesRef = useRef<Map<string, ProjectJob['status']> | null>(null);
  const prevJobProjectIdRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (prevJobProjectIdRef.current !== project?.id) {
      prevJobProjectIdRef.current = project?.id;
      prevJobStatusesRef.current = null;
    }
    if (!project) return;
    const { transitions, nextStatuses } = detectJobTransitions(prevJobStatusesRef.current, projectJobs);
    prevJobStatusesRef.current = nextStatuses;
    for (const { type, job } of transitions) {
      const title = jobTitle(job, project);
      const action = job.nodeId && project.nodes[job.nodeId]
        ? { label: 'Open', onClick: () => openActivityNode(project.id, job.nodeId) }
        : undefined;
      if (type === 'complete') {
        sonnerToast(`${title} is ready`, { action });
      } else {
        sonnerToast.error(`${title} failed`, { description: job.error, action });
      }
    }
  }, [project, projectJobs, openActivityNode]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [autoArrangeProjectId, setAutoArrangeProjectId] = useState<string | null>(null);

  // Modals
  const [isNewProjectOpen, setIsNewProjectOpen] = useState(() => isCreateProjectRoute());
  const [aiProvidersOpen, setAIProvidersOpen] = useState(false);
  const openAIProviders = () => setAIProvidersOpen(true);
  const aiProvidersDialog = <AIProvidersDialog open={aiProvidersOpen} projectId={project?.id} onClose={() => setAIProvidersOpen(false)} />;
  const [isProjectSettingsOpen, setIsProjectSettingsOpen] = useState(false);
  const [galleryRequest, setGalleryRequest] = useState<{ nodeId?: string } | null>(null);
  useEffect(() => onOpenGenerationsGallery((options) => setGalleryRequest(options)), []);
  useEffect(() => { const open = () => setIsProjectSettingsOpen(true); window.addEventListener('studio:open-settings', open); return () => window.removeEventListener('studio:open-settings', open); }, []);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isReadinessOpen, setIsReadinessOpen] = useState(false);
  const [activeWorkspace, setActiveWorkspace] = useState<'write' | 'scroll' | 'canvas'>('canvas');
  const [workspaceFocus, setWorkspaceFocus] = useState<WorkspaceFocusMode>('all');
  const [isCmdPaletteOpen, setIsCmdPaletteOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isDeletingActiveProject, setIsDeletingActiveProject] = useState(false);
  const [trimmerData, setTrimmerData] = useState<{
    isOpen: boolean;
    file: File;
    targetDurationSec: number;
    nodeId: string;
  } | null>(null);

  const deleteDialog = useDialog(isDeleteModalOpen,()=>{if(!isDeletingActiveProject)setIsDeleteModalOpen(false);});
  // Meta UI/UX (Only 'film-lab-mono' dark and 'paper-ink' light)
  const [theme, setTheme] = useState<StudioTheme>(() => {
    try {
      const saved = localStorage.getItem('studio_theme');
      if (saved === 'paper-ink' || saved === 'film-lab-mono') {
        return saved;
      }
    } catch {}
    return 'film-lab-mono';
  });

  // Apply theme to documentElement
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove(
      'theme-studio-dark',
      'theme-film-lab-mono',
      'theme-midnight-navy',
      'theme-cinema-tungsten',
      'theme-paper-ink',
      'theme-studio-daylight',
      'theme-nordic-light'
    );
    root.classList.add(`theme-${theme}`);
    try {
      localStorage.setItem('studio_theme', theme);
    } catch {}
  }, [theme]);

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!projectRef.current || !projectSaveState(projectRef.current.id).hasUnsavedChanges()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    const saveKey = (event: KeyboardEvent) => {
      if (projectRef.current && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's' && !event.altKey) {
        event.preventDefault();
        void saveProject();
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('keydown', saveKey);
    return () => { window.removeEventListener('beforeunload', beforeUnload); window.removeEventListener('keydown', saveKey); };
  }, [saveProject]);

  // Load project by ID (only when requested via query param or user selection)
  const loadProjectById = useCallback(async (projectId: string) => {
    const sequence = ++loadSequence.current;
    setIsLoadingProject(true);
    try {
      // A server restart or a network blip is not a missing project: retry those (no answer, or a 5xx), and leave the
      // project in the URL unless the server answers that it does not exist.
      const transient = (error: unknown) => !(error instanceof ApiError) || error.status >= 500;
      let res: Response | undefined;
      for (let attempt = 0; !res; attempt++) {
        try {
          res = await apiFetch(`/api/projects/${projectId}`);
        } catch (error) {
          if (!transient(error) || attempt >= 4 || sequence !== loadSequence.current) throw error;
          await new Promise(resolve => setTimeout(resolve, 750 * (attempt + 1)));
        }
      }
      const data: FilmProject = await res.json();
      if (sequence !== loadSequence.current) return;
      if (data && data.id) {
        setProject(data);
        const firstNodeId = data.timelines[data.activeSinkNodeId??'']?data.activeSinkNodeId:Object.keys(data.nodes)[0];
        if (firstNodeId) setSelectedNodeId(firstNodeId);

        // Synchronize URL query parameter without full reload
        const newUrl = new URL(window.location.href);
        newUrl.searchParams.set('projectId', data.id);
        window.history.replaceState({}, '', newUrl.toString());
      } else {
        // If project ID is invalid, clear query and return to projects hub
        setProject(null);
        const newUrl = new URL(window.location.href);
        newUrl.searchParams.delete('projectId');
        window.history.replaceState({}, '', newUrl.pathname);
      }
    } catch (err) {
      if (sequence !== loadSequence.current) return;
      toast.error((err as Error).message);
      setProject(null);
      if (err instanceof ApiError && err.status === 404) {
        const url = new URL(window.location.href); url.searchParams.delete('projectId'); window.history.replaceState({}, '', url);
      }
    } finally {
      if (sequence === loadSequence.current) setIsLoadingProject(false);
    }
  }, []);

  // Mount logic: check if ?projectId= or create route is provided
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const initialProjectId = urlParams.get('projectId');
    if (isCreateProjectRoute()) {
      setIsNewProjectOpen(true);
    } else if (initialProjectId) {
      loadProjectById(initialProjectId);
    }
    // If no initialProjectId or create route, stay on root Projects Hub page (project = null)
  }, [loadProjectById]);

  // Support browser Back/Forward navigation
  useEffect(() => {
    const handlePopState = () => {
      const requested = window.location.pathname + window.location.search;
      const current = projectRef.current;
      if (current) window.history.replaceState({}, '', `/?projectId=${encodeURIComponent(current.id)}`);
      void requestNavigation(() => {
        window.history.replaceState({}, '', requested);
        const pid = new URLSearchParams(window.location.search).get('projectId');
        if (isCreateProjectRoute()) {
          setIsNewProjectOpen(true);
        } else {
          setIsNewProjectOpen(false);
          if (pid) void loadProjectById(pid);
          else { ++loadSequence.current; setSelectedNodeId(null); setProject(null); }
        }
      });
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [loadProjectById, requestNavigation]);

  // Custom route change events (e.g. from studio navigation)
  useEffect(() => {
    const handleRouteChange = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      void requestNavigation(() => {
        if (detail?.route === 'create') {
          setIsNewProjectOpen(true);
        } else if (detail?.route === 'hub') {
          setIsNewProjectOpen(false);
          setProject(null);
          setSelectedNodeId(null);
        } else if (detail?.route === 'editor' && detail?.projectId) {
          setIsNewProjectOpen(false);
          void loadProjectById(detail.projectId);
        }
      });
    };
    window.addEventListener('studio:route-change', handleRouteChange);
    return () => window.removeEventListener('studio:route-change', handleRouteChange);
  }, [loadProjectById, requestNavigation]);

  // Global Keyboard Shortcuts (Cmd+N for New Project, Cmd+O for Project Hub, Cmd+K for Command Palette, Cmd+, for Settings, Cmd+E for DaVinci Export)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('[aria-modal=true]')) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        void requestNavigation(() => { navigateToCreateProject(); setIsNewProjectOpen(true); });
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        if (project?.id) void requestNavigation(handleExitToProjects);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCmdPaletteOpen((prev) => !prev);
      }
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        setIsProjectSettingsOpen(true);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        setIsExportOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [project?.id, requestNavigation]);

  // Connect to Scoped AG-UI WebSocket
  useEffect(() => {
    if (!project?.id) return;

    let disposed = false;
    let ws: WebSocket | undefined;
    let timer: ReturnType<typeof setTimeout>;
    let attempts = 0;
    let opening = false; // fetching a token or waiting for the socket to open; a manual retry must not start a second socket
    const update = (next: Partial<BackendStatus>) => setBackend(previous => ({ ...previous, ...next }));
    // The socket only carries changes; after (re)connecting, load the project so changes missed while away are picked up.
    const sync = async () => {
      try {
        const res = await apiFetch(`/api/projects/${project.id}`); const fresh = await res.json();
        if (disposed) return;
        if (!historyTransition.current && fresh.id) setProject(previous => previous?.id === fresh.id && (previous?.revision ?? 0) <= (fresh.revision ?? 0) ? fresh : previous);
        if (ws?.readyState === WebSocket.OPEN) update({ state: 'connected' });
      } catch { if (!disposed && ws?.readyState === WebSocket.OPEN) update({ state: 'sync-failed' }); }
    };
    const connect = async () => {
      update(attempts === 0 ? { state: 'connecting' } : { state: 'reconnecting', attempt: attempts });
      opening = true;
      try {
        const token = await sessionToken();
        if (disposed) return;
        ws = new WebSocket(`${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws/ag-ui?projectId=${encodeURIComponent(project.id)}&token=${encodeURIComponent(token)}`);
        ws.onopen = () => {
          opening = false; attempts = 0; update({ state: 'connected', attempt: 0, lastConnectedAt: new Date().toISOString() });
          void sync();
        };
        ws.onmessage = (event) => {
          if (disposed) return;
          let msg; try {msg=JSON.parse(event.data);}catch{return;}
          if (historyTransition.current && msg.event === 'project:updated') return;
          if (msg.event === 'project:file_changed' || msg.event === 'project:updated') notifyProjectFilesChanged(project.id);
          if (msg.event === 'project:updated' && msg.data.id === project.id && !projectSaveState(project.id).hasUnsavedChanges()) {
            rememberProjectRevision(msg.data);
            setProject(prev => prev?.id === msg.data.id && (prev?.revision ?? 0) <= (msg.data.revision ?? 0) ? msg.data : prev);
          }
        };
        ws.onclose = (event) => {
          if (disposed) return;
          if (event.code === 1008) forgetSessionToken(); // stale token after a server restart
          opening = false; ws = undefined; attempts++;
          update({ state: 'reconnecting', attempt: attempts });
          timer = setTimeout(connect, Math.min(15000, 1000 * 2 ** (attempts - 1)));
        };
        ws.onerror = () => ws?.close();
      } catch { opening = false; if (!disposed) { attempts++; update({ state: 'offline', attempt: attempts }); timer = setTimeout(connect, 3000); } }
    };
    retryBackend.current = () => {
      if (disposed) return;
      if (ws?.readyState === WebSocket.OPEN) { void sync(); return; }
      if (opening) return;
      clearTimeout(timer);
      void connect();
    };
    setBackend({ state: 'connecting', attempt: 0 });
    connect();
    return () => { disposed=true;clearTimeout(timer);ws?.close();retryBackend.current = () => {}; };
  }, [project?.id]);

  useEffect(() => {
    const saved = (event: Event) => { if (historyTransition.current) return; const next = (event as CustomEvent<FilmProject>).detail; setProject(prev => prev?.id===next.id && (prev?.revision||0)<=(next.revision||0)?next:prev); };
    window.addEventListener('studio:project-saved',saved);
    return () => window.removeEventListener('studio:project-saved',saved);
  }, []);
  useEffect(() => {
    setSaveAsOpen(false);setHistoryOpen(false);
    setTrimmerData(null);setIsProjectSettingsOpen(false);
    setIsExportOpen(false);setIsCmdPaletteOpen(false);setIsDeleteModalOpen(false);setGalleryRequest(null);
  }, [project?.id]);
  const updateProject = useCallback((updated: FilmProject) => setProject(prev => prev?.id === updated.id && (prev?.revision||0) > (updated.revision||0) ? prev : updated), []);

  const handleSelectProject = (newProject: FilmProject, options?: { workspace?: 'write' | 'canvas' }) => {
    void requestNavigation(() => {
    ++loadSequence.current;
    projectRef.current = newProject;
    setProject(newProject);
    setActiveWorkspace(options?.workspace ?? 'canvas');
    const firstNode = Object.keys(newProject.nodes)[0] || null;
    setSelectedNodeId(firstNode);
    setIsNewProjectOpen(false);
    navigateToProject(newProject.id);
    });
  };

  const handleExitToProjects = () => {
    projectRef.current = null;
    ++loadSequence.current;
    setSelectedNodeId(null);
    setProject(null);
    setIsNewProjectOpen(false);
    navigateToProjectsHub();
  };

  const handleCloseNewProject = () => {
    setIsNewProjectOpen(false);
    if (project?.id) {
      navigateToProject(project.id);
    } else {
      navigateToProjectsHub();
    }
  };

  const handleBranchNode = async (parentNodeId: string) => {
    if (!project) return;
    const parent = project.nodes[parentNodeId];
    if (!parent || parent.stage === 'ideation') return;
    if (!await projectSaveState(project.id).save(async () => {})) return;
    const versionLabel = `v${Object.keys(project.nodes).length + 1}.0 Alternate`;

    try {
      const res = await apiFetch('/api/tree/branch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          parentNodeId,
          versionLabel,
          prompt: `Iterate on: ${parent.prompt}`,
          modelEngine: parent.modelEngine,
          projectId: project.id,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setProject(data.project);
      } else toast.error(data.error || 'Could not create variant');
    } catch (err: any) {
      toast.error(`Branching failed: ${err.message}`);
    }
  };



  const handleMediaDrop = (nodeId: string, file: File) => {
    const node = project?.nodes[nodeId];
    const scene = project?.scenes.find(scene=>scene.id===node?.sceneId);
    setTrimmerData({isOpen:true,file,targetDurationSec:scene?.targetDurationSec || 5,nodeId});
  };

  // If loading a specific project from query param
  if (isLoadingProject) {
    return (
      <div className="flex flex-col items-center justify-center h-screen w-screen bg-app text-text-muted font-mono text-xs gap-3">
        <div className="w-8 h-8 rounded bg-accent-primary/10 border border-accent-primary/20 flex items-center justify-center text-accent-primary">
          <Video className="w-4 h-4 animate-pulse" />
        </div>
        <span>Loading project...</span>
      </div>
    );
  }

  const handleConfirmDeleteActiveProject = async (moveToTrash: boolean) => {
    if (!project) return;
    setIsDeletingActiveProject(true);
    try {
      const res = await apiFetch(`/api/projects/${project.id}/remove`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ moveToTrash }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        handleExitToProjects();
        setIsDeleteModalOpen(false);
      }
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setIsDeletingActiveProject(false);
    }
  };

  // Root view: When on root (no project loaded), show Projects Page or Genesis Wizard directly!
  if (!project) {
    return (
      <>
        <ProjectHubModal
          isOpen={!isNewProjectOpen}
          isStandalonePage={true}
          onOpenAIProviders={openAIProviders}
          onSelectProject={handleSelectProject}
          currentTheme={theme}
          onThemeChange={setTheme}
        />
        {aiProvidersDialog}
        {isNewProjectOpen && (
          <Suspense fallback={null}>
            <NewProjectWizard
              isOpen={isNewProjectOpen}
              onClose={handleCloseNewProject}
              onProjectCreated={(newProj, options) => {
                setAutoArrangeProjectId(newProj.id);
                handleSelectProject(newProj, options);
                setIsNewProjectOpen(false);
              }}
            />
          </Suspense>
        )}
      </>
    );
  }

  const selectEditorNode = (id: string | null) => {
    if (id === selectedNodeId) return;
    if (id && project.timelines[id] && (project.activeSinkNodeId !== id || project.activeWorkingCutId !== id)) {
      void editor.save(async () => {}).then(async saved => { if (!saved) return; const current = await updateWorkingCut(project, id, { activate: true }); updateProject(current); setSelectedNodeId(id); }).catch(() => {});
    } else if (project.nodes[selectedNodeId ?? '']?.type === 'source.motion' || project.nodes[id ?? '']?.type === 'source.motion') {
      void editor.save(async () => {}).then(saved => { if (saved) setSelectedNodeId(id); }).catch(() => {});
    } else setSelectedNodeId(id);
  };
  return (
    <ProjectEditingContext.Provider value={editor}>
    {activeWorkspace === 'write' ? (
      <div inert={historyBusy || undefined} className={`flex flex-col h-screen w-screen bg-[#0a0a0a] text-[#f5f5f5] overflow-hidden theme-${theme}`}>
        <Suspense fallback={null}>
          <WritingWorkspace
            key={project.id}
            project={project}
            saveState={saveState}
            onUpdateProject={updateProject}
            onSwitchWorkspace={(tab) => {
              if (tab === 'scroll') {
                setActiveWorkspace('scroll');
              } else if (tab === 'canvas') {
                setActiveWorkspace('canvas');
              } else if (tab === 'edit') {
                setActiveWorkspace('canvas');
                setWorkspaceFocus('edit');
              }
            }}
            onExitToProjects={() => void requestNavigation(handleExitToProjects)}
            onSelectProject={(newProj) => handleSelectProject(newProj, { workspace: 'write' })}
            onSaveAs={() => setSaveAsOpen(true)}
            onOpenProjectSettings={() => setIsProjectSettingsOpen(true)}
            onOpenExport={() => setIsExportOpen(true)}
            onDeleteProject={() => setIsDeleteModalOpen(true)}
            onOpenNewProject={() => {
              void requestNavigation(() => { navigateToCreateProject(); setIsNewProjectOpen(true); });
            }}
            historyOpen={historyOpen}
            onHistoryChange={(open) => { if (!historyBusy) setHistoryOpen(open); }}
            historyContent={
              <ProjectHistoryPanel
                key={project.id}
                projectId={project.id}
                revision={project.revision ?? 0}
                busy={historyBusy}
                onClose={() => { if (!historyBusy) setHistoryOpen(false); }}
                onRestore={(id) => applyHistory(id, 'restore')}
                onCopy={(id) => applyHistory(id, 'copy')}
              />
            }
            onSaveProject={saveProject}
          />
        </Suspense>
      </div>
    ) : activeWorkspace === 'scroll' ? (
      <div inert={historyBusy || undefined} className={`flex flex-col h-screen w-screen bg-[#0a0a0a] text-[#f5f5f5] overflow-hidden theme-${theme}`}>
        <Suspense fallback={null}>
          <ScrollPipelineWorkspace
            key={project.id}
            project={project}
            saveState={saveState}
            projectJobs={projectJobs}
            onUpdateProject={updateProject}
            onSwitchWorkspace={(tab) => {
              if (tab === 'write') {
                setActiveWorkspace('write');
              } else if (tab === 'canvas') {
                setActiveWorkspace('canvas');
              } else if (tab === 'edit') {
                setActiveWorkspace('canvas');
                setWorkspaceFocus('edit');
              }
            }}
            onOpenNodeInCanvas={(nodeId) => {
              setSelectedNodeId(nodeId);
              setFocusNodeRequest({ projectId: project.id, nodeId, seq: Date.now() });
              setActiveWorkspace('canvas');
            }}
            onExitToProjects={() => void requestNavigation(handleExitToProjects)}
            onSelectProject={(newProj) => handleSelectProject(newProj)}
            onSaveAs={() => setSaveAsOpen(true)}
            onOpenProjectSettings={() => setIsProjectSettingsOpen(true)}
            onOpenExport={() => setIsExportOpen(true)}
            onDeleteProject={() => setIsDeleteModalOpen(true)}
            onOpenNewProject={() => {
              void requestNavigation(() => { navigateToCreateProject(); setIsNewProjectOpen(true); });
            }}
            historyOpen={historyOpen}
            onHistoryChange={(open) => { if (!historyBusy) setHistoryOpen(open); }}
            historyContent={
              <ProjectHistoryPanel
                key={project.id}
                projectId={project.id}
                revision={project.revision ?? 0}
                busy={historyBusy}
                onClose={() => { if (!historyBusy) setHistoryOpen(false); }}
                onRestore={(id) => applyHistory(id, 'restore')}
                onCopy={(id) => applyHistory(id, 'copy')}
              />
            }
            onRetrySave={() => void saveProject()}
          />
        </Suspense>
      </div>
    ) : (
    <div inert={historyBusy || undefined} className={`flex flex-col h-screen w-screen bg-app text-text-primary overflow-hidden theme-${theme}`}>

      {/* Top Studio Navbar */}
      <header data-preserve-canvas-draft className="studio-header flex items-center justify-between px-4 h-12 bg-surface border-b border-subtle shrink-0 z-40 select-none">
        <div className="flex items-center gap-3">
          {/* Logo & Return to Projects Page button */}
          <button
            onClick={() => void requestNavigation(handleExitToProjects)}
            className="flex items-center gap-2 px-2 py-1 -ml-1 rounded hover:bg-card/70 transition group active:scale-[0.98]"
            title="Shotgraph — Return to Projects (⌘O)"
          >
            <div className="w-5 h-5 rounded bg-text-primary text-app font-black text-[10px] flex items-center justify-center font-mono tracking-tight shadow-xs">
              SG
            </div>
            <span className="font-extrabold text-xs tracking-wider text-text-primary group-hover:text-text-primary/90 transition">
              SHOTGRAPH
            </span>
          </button>

          <div className="h-4 w-[1px] bg-subtle" />

          {/* All Projects Hub Link */}
          <button
            onClick={() => void requestNavigation(handleExitToProjects)}
            className="flex items-center gap-1.5 px-2.5 h-7 rounded text-xs font-medium text-text-muted hover:text-text-primary hover:bg-card border border-transparent hover:border-subtle transition active:scale-[0.98]"
            title="Go to Projects (⌘O)"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-text-muted" />
            <span>Projects</span>
          </button>

          {/* Active Project Switcher Menu Dropdown */}
          <ProjectNameMenu
            project={project}
            onUpdateProject={updateProject}
            onSelectProject={(newProj) => handleSelectProject(newProj)}
            onSaveAs={() => setSaveAsOpen(true)}
            onOpenProjectSettings={() => setIsProjectSettingsOpen(true)}
            onOpenExport={() => setIsExportOpen(true)}
            onOpenProjectsHub={() => void requestNavigation(handleExitToProjects)}
            onDeleteProject={() => setIsDeleteModalOpen(true)}
            onOpenNewProject={() => {
              void requestNavigation(() => { navigateToCreateProject(); setIsNewProjectOpen(true); });
            }}
          />
        </div>

        {/* Center / Right Control Strip */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void requestNavigation(() => setActiveWorkspace('write'))}
            className="flex items-center gap-1.5 px-2.5 h-7 rounded text-xs font-medium bg-card border border-subtle hover:bg-subtle text-text-primary transition active:scale-[0.98]"
            title="Switch to Write workspace"
          >
            <PenLine className="w-3.5 h-3.5 text-text-muted" />
            <span>Write</span>
          </button>

          <button
            type="button"
            onClick={() => void requestNavigation(() => setActiveWorkspace('scroll'))}
            className="flex items-center gap-1.5 px-2.5 h-7 rounded text-xs font-medium bg-card border border-subtle hover:bg-subtle text-text-primary transition active:scale-[0.98]"
            title="Switch to Scroll pipeline view"
          >
            <Rows3 className="w-3.5 h-3.5 text-text-muted" />
            <span>Scroll</span>
          </button>

          <div role="group" aria-label="Workspace focus" className="hidden md:flex items-center rounded border border-subtle bg-card p-0.5 text-[11px]">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'story', label: 'Story' },
                { id: 'shots', label: 'Shots' },
                { id: 'edit', label: 'Edit' },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                aria-pressed={workspaceFocus === mode.id}
                onClick={() => setWorkspaceFocus(mode.id)}
                className={`px-2 h-6 rounded-sm transition ${
                  workspaceFocus === mode.id
                    ? 'bg-accent-primary text-app font-semibold'
                    : 'text-text-muted hover:text-text-primary'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>

          {/* Theme Icon-Toggle: Light (Paper) & Dark (Film Lab) */}
          <ThemeToggle currentTheme={theme} onThemeChange={setTheme} className="w-7 h-7" />

          <div ref={setCanvasHistoryHost} />

          <button
            onClick={() => setIsReadinessOpen(true)}
            className="flex items-center gap-1.5 px-2.5 h-7 rounded text-xs font-medium bg-card border border-subtle hover:bg-subtle text-text-primary transition active:scale-[0.98]"
            title="Inspect production readiness & blockers"
          >
            <span>
              {(() => {
                const r = evaluateProjectReadiness(project as any);
                if (r.blockerCount > 0) return `Checks (${r.blockerCount})`;
                if (r.warningCount > 0) return `Checks · ${r.warningCount}w`;
                return 'Checks ✓';
              })()}
            </span>
          </button>

          <button
            onClick={() => setIsProjectSettingsOpen(true)}
            className="flex items-center gap-1.5 px-2.5 h-7 rounded text-xs font-medium bg-card border border-subtle hover:bg-subtle text-text-primary transition active:scale-[0.98]"
            title="Settings (⌘,)"
          >
            <Settings className="w-3.5 h-3.5 text-text-muted" />
            <span>Settings</span>
          </button>

          <ExportPopover project={project} open={isExportOpen} onOpenChange={setIsExportOpen} onUpdateProject={updateProject} />

          <button
            onClick={() => setIsCmdPaletteOpen(true)}
            className="w-7 h-7 flex items-center justify-center rounded bg-card border border-subtle text-text-muted hover:text-text-primary hover:bg-subtle transition active:scale-[0.98]"
            data-canvas-overlay
            title="Command Palette (⌘K)"
          >
            <CmdIcon className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Main Spatial Director Workspace */}
      <ProjectReview key={project.id} project={project}/>
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
      <main className="studio-main relative flex min-w-0 flex-1 flex-col overflow-hidden">
        <ProductionAssemblyWorkspace key={project.id} project={project} onUpdateProject={updateProject} onSelectNode={selectEditorNode} selectedNodeId={selectedNodeId} timelineRequest={timelineRequest} onInspectSource={(nodeId, beatId) => setTimelineSource({ nodeId, beatId })} safeAreas={safeAreas} onToggleSafeAreas={() => setSafeAreas((enabled) => !enabled)}>
          <SpatialDirectorCanvas
            key={`${project.id}:${historyEpoch}`}
            historyHost={canvasHistoryHost}
            project={project}
            selectedNodeId={selectedNodeId}
            workspaceFocus={workspaceFocus}
            autoArrangeOnOpen={autoArrangeProjectId === project.id}
            onAutoArranged={() =>
              setAutoArrangeProjectId((current) =>
                current === project.id ? null : current,
              )
            }
            onSelectNode={selectEditorNode}
            onBranchNode={handleBranchNode}
            onTimelineRequest={setTimelineRequest}
            timelineSource={timelineSource}
            focusNodeRequest={focusNodeRequest}
            projectJobs={projectJobs}
            onUpdateProject={updateProject}
            onMediaDrop={handleMediaDrop}
           
            onOpenProjectSettings={() => setIsProjectSettingsOpen(true)}
          />
        </ProductionAssemblyWorkspace>

      </main>
      </div>
      <ProjectSaveControls state={saveState} projectRoot={project.projectRoot}
        activityControl={<ActivityChip project={project} jobs={projectJobs} error={projectJobsError} onCancel={cancelProjectJob} onRefreshJobs={() => void refreshProjectJobs()} onOpenNode={nodeId => openActivityNode(project.id, nodeId)} onOpenGenerations={() => setGalleryRequest({})} />}
        storageControl={<ProjectSizeChip projectId={project.id} />} statusControl={<SystemStatusChip backend={backend} onRetryBackend={() => retryBackend.current()} />}
        historyOpen={historyOpen} onHistoryChange={open => { if (!historyBusy) setHistoryOpen(open); }}
        historyContent={<ProjectHistoryPanel key={project.id} projectId={project.id} revision={project.revision ?? 0} busy={historyBusy} onClose={() => { if (!historyBusy) setHistoryOpen(false); }}
          onRestore={id => applyHistory(id, 'restore')} onCopy={id => applyHistory(id, 'copy')} />}
        onReviewLatest={() => setReviewLatest(true)} onRetry={() => { void saveProject(); }} />
    </div>
    )}

      {saveAsOpen && <SaveProjectAsDialog project={project} saveProject={saveProject} onClose={() => setSaveAsOpen(false)}
        onSaved={copy => { setSaveAsOpen(false); handleSelectProject(copy); }} />}

      {/* Lazy Suspense Boundary for On-Demand Modals */}
      <Suspense fallback={null}>
        {/* Genesis Room Wizard (Cmd+N) */}
        {isNewProjectOpen && (
          <NewProjectWizard
            isOpen={isNewProjectOpen}
            onClose={handleCloseNewProject}
            onProjectCreated={(newProj, options) => {
              setAutoArrangeProjectId(newProj.id);
              handleSelectProject(newProj, options);
              setIsNewProjectOpen(false);
            }}
          />
        )}

        {galleryRequest && (
          <GenerationsGallery
            key={`${project.id}:${galleryRequest.nodeId ?? ''}`}
            project={project}
            initialNodeId={galleryRequest.nodeId}
            onClose={() => setGalleryRequest(null)}
            onUpdateProject={updateProject}
          />
        )}

        {/* Project Settings Modal (Aspect Ratio, Duration, FPS, Typography, Theme) */}
        {isProjectSettingsOpen && (
          <ProjectSettingsModal
            isOpen={isProjectSettingsOpen}
            onClose={() => { void requestNavigation(() => setIsProjectSettingsOpen(false)); }}
            project={project}
            onUpdateProject={updateProject}
            currentTheme={theme}
            onThemeChange={setTheme}
          />
        )}


        {/* Media Trimmer Modal */}
        {trimmerData && (
          <MediaTrimmerModal
            isOpen={trimmerData.isOpen}
            onClose={() => setTrimmerData(null)}
            file={trimmerData.file}
            targetDurationSec={trimmerData.targetDurationSec}
            onConfirmTrim={async (start, dur) => {
              const query = new URLSearchParams({filename:trimmerData.file.name,start:String(start),duration:String(dur)});
              const response = await apiFetch(`/api/projects/${project.id}/nodes/${trimmerData.nodeId}/media?${query}`,{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:trimmerData.file});
              const result = await response.json(); updateProject(result.project);toast.success('Media imported and attached');
            }}
          />
        )}
      </Suspense>

        {/* Command Palette */}
      <Dialog open={isReadinessOpen} onOpenChange={setIsReadinessOpen}>
        <DialogContent>
          <DialogTitle>Project Delivery Readiness</DialogTitle>
          <DialogDescription>
            Deterministic checks across format, timing, footage/voice assets, stale renders, and workflow bindings.
          </DialogDescription>
          <ReadinessReport project={project} />
        </DialogContent>
      </Dialog>

      <CommandPalette
        onSaveProject={() => { void saveProject(); }}
        isOpen={isCmdPaletteOpen}
        onClose={() => setIsCmdPaletteOpen(false)}
        onOpenProjectSettings={() => setIsProjectSettingsOpen(true)}
        onOpenExport={() => setIsExportOpen(true)}
        onOpenGenerations={() => setGalleryRequest({})}
        onBranchSelected={() => selectedNodeId && handleBranchNode(selectedNodeId)}
        onSelectModel={async (engine) => {
          if (!selectedNodeId) return toast.warning('Select a node first');
          try {
            const response=await apiFetch(`/api/projects/${project.id}/nodes/${selectedNodeId}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({modelEngine:engine})});
            const data=await response.json();updateProject(data.project);toast.success('Selected node model saved');
          } catch(error) {toast.error((error as Error).message);}
        }}
        onToggleSafeAreas={() => setSafeAreas(prev=>!prev)}
      />

      <Dialog open={Boolean(blockedNavigation)} onOpenChange={open => { if (!open) setBlockedNavigation(null); }}>
        <DialogContent>
          <DialogTitle>Unsaved project changes</DialogTitle>
          <DialogDescription>Some changes could not be saved. Return to the editor to fix them, or discard unsaved changes and leave. Changes already saved remain in the project.</DialogDescription>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={() => setBlockedNavigation(null)}>Return to editor</Button>
            <Button variant="destructive" disabled={saveState.pending > 0} onClick={() => {
              const proceed = blockedNavigation;
              editor.clearFailure();
              setBlockedNavigation(null);
              navigationBypass.current = true;
              try { proceed?.(); } finally { navigationBypass.current = false; }
            }}>Discard unsaved changes and leave</Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={reviewLatest} onOpenChange={setReviewLatest}>
        <DialogContent>
          <DialogTitle>Project changed elsewhere</DialogTitle>
          <DialogDescription>Your edits remain open. Open the latest saved project in another tab to compare before reapplying them. Reloading this tab discards its unsaved drafts.</DialogDescription>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={() => setReviewLatest(false)}>Keep editing drafts</Button>
            <Button onClick={() => window.open(`/?projectId=${encodeURIComponent(project.id)}`, '_blank', 'noopener')}>Open latest in new tab</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Active Project Delete / Remove Confirmation Modal */}
      {isDeleteModalOpen && (
        <div ref={deleteDialog} aria-label="Remove project" className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-in fade-in duration-150 select-none">
          <div className="relative w-full max-w-sm bg-surface border border-subtle rounded-lg shadow-2xl p-5 text-text-primary space-y-3.5">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded bg-red-500/10 text-red-400 border border-red-500/20">
                <Trash2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-text-primary">Delete Project</h3>
                <p className="text-[11px] text-text-muted truncate max-w-[240px]">{project.name}</p>
              </div>
            </div>

            <p className="text-xs text-text-muted leading-relaxed">
              Permanently delete project files from disk or only remove from the studio project list?
            </p>

            <div className="space-y-2 pt-1">
              <button
                onClick={() => handleConfirmDeleteActiveProject(true)}
                disabled={isDeletingActiveProject}
                className="w-full p-2.5 rounded bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-left transition flex items-center justify-between group disabled:opacity-50 active:scale-[0.99]"
              >
                <div>
                  <div className="text-xs font-bold text-red-400 flex items-center gap-1.5">
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Move to Trash</span>
                  </div>
                  <div className="text-[10px] text-text-muted mt-0.5">
                    Deletes project directory and files from disk.
                  </div>
                </div>
              </button>

              <button
                onClick={() => handleConfirmDeleteActiveProject(false)}
                disabled={isDeletingActiveProject}
                className="w-full p-2.5 rounded bg-card hover:bg-subtle border border-subtle text-left transition flex items-center justify-between group disabled:opacity-50 active:scale-[0.99]"
              >
                <div>
                  <div className="text-xs font-bold text-text-primary">
                    Remove from List
                  </div>
                  <div className="text-[10px] text-text-muted mt-0.5">
                    Keeps files on disk, removes from studio recents.
                  </div>
                </div>
              </button>
            </div>

            <div className="flex justify-end pt-2 border-t border-subtle">
              <button
                onClick={() => setIsDeleteModalOpen(false)}
                disabled={isDeletingActiveProject}
                className="px-3 py-1.5 rounded text-xs font-semibold text-text-muted hover:text-text-primary transition active:scale-[0.98]"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </ProjectEditingContext.Provider>
  );
}

export default function RootApp() {
  return (
    <StudioErrorBoundary>
      <App />
    </StudioErrorBoundary>
  );
}
