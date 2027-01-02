import { updateWorkingCut } from './components/canvas/workingCuts';
import { ProjectUndo } from './components/project/UndoButtons';
import { ProjectHistoryPanel } from './components/project/ProjectHistoryPanel';
import { SaveProjectAsDialog } from './components/project/SaveProjectAsDialog';
import { DeleteProjectDialog } from './components/project/DeleteProjectDialog';
import { ProjectSaveControls } from './components/ui/project-save-controls';
import { ChecksChip } from './components/project/ChecksChip';
import { ProjectSizeChip } from './components/generations/ProjectSizeChip';
import { SystemStatusChip } from './components/observability/SystemStatusChip';
import type { HeaderPanel } from './components/project/HeaderMore';
import { isActiveProjectJob } from './components/activity/projectJobs';
import { ActivityChip } from './components/activity/ActivityChip';
import { useProjectJobs } from './components/activity/useProjectJobs';
import { detectJobTransitions, jobTitle, type ProjectJob } from './components/activity/projectJobs';
import { toast as sonnerToast } from 'sonner';
import { backendLabel, type BackendStatus } from './services/systemStatus';
import { notifyProjectFilesChanged, onOpenGenerationsGallery } from './services/generations';
import { useCalmSaveState } from './services/calmSaveState';
import { ProjectEditingContext, useProjectSaveState } from './services/projectEditing';
import { projectSaveState } from './services/projectSaveState';
import type { TimelineRequest } from './components/canvas/workingCuts';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './components/ui/dialog';
import { Button } from './components/ui/button';
import { AIProvidersDialog } from './components/settings/AIProvidersDialog';
import { ProjectReview } from './components/project/ProjectReview';
import { toast } from './services/toastService';
import { ApiError, apiFetch, forgetSessionToken, sessionToken, projectRevision, rememberProjectRevision } from './services/api';
import { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { FilmProject } from './types.js';
import {
  isCreateProjectRoute,
  navigateToCreateProject,
  navigateToProjectsHub,
  navigateToProject,
} from './utils/routes';
import { SpatialDirectorCanvas } from './components/canvas/SpatialDirectorCanvas.js';
import { ExportPopover } from './components/export/ExportPopover';
import { WorkspaceHeader, workspaceFromUrl, type WorkspaceHeaderShared, type WorkspaceTab } from './components/project/WorkspaceHeader';
import { ProductionAssemblyWorkspace } from './components/timeline/ProductionAssemblyWorkspace';

import { CommandPalette } from './components/palette/CommandPalette.js';
import type { FindItem } from './components/palette/findItems.js';
import { Cpu, Crop, Download, Folder, GitBranch, Images, Save, Settings, Waypoints, type LucideIcon } from 'lucide-react';
import { ProjectHubModal } from './components/project/ProjectHubModal.js';
import { StudioTheme } from './components/ui-ux/ThemeCustomizer.js';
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
const GenerationsGallery = lazy(() => import('./components/generations/GenerationsGallery'));
const ProjectSettingsModal = lazy(() =>
  import('./components/project/ProjectSettingsModal.js').then((m) => ({ default: m.ProjectSettingsModal }))
);
import {
  Video,
} from 'lucide-react';

/** Sent by the server when the open project was deleted or taken off the list. */
const PROJECT_REMOVED_CLOSE_CODE = 4004;

function App() {
  const [project, setProject] = useState<FilmProject | null>(null);
  const projectRef = useRef(project);
  projectRef.current = project;
  const editor = projectSaveState(project?.id ?? '');
  const saveState = useProjectSaveState(project?.id ?? '');
  /** Only for labels. Anything that decides asks `saveState`. */
  const shownSaveState = useCalmSaveState(saveState);
  const navigationBypass = useRef(false);
  const historyTransition = useRef(false);
  const removingProject = useRef(false);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyEpoch, setHistoryEpoch] = useState(0);
  const [undoBusy, setUndoBusy] = useState(false);
  const [headerPanel, setHeaderPanel] = useState<HeaderPanel>();
  const [projectSize, setProjectSize] = useState<string>();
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
      if (action === 'copy') { setHeaderPanel(undefined); handleSelectProject(result.project, { workspace: activeWorkspace }); }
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
  const [backend, setBackend] = useState<BackendStatus>({ state: 'connecting', attempt: 0 });
  const retryBackend = useRef<() => void>(() => {});
    const [safeAreas, setSafeAreas] = useState(false);
  const [timelineRequest, setTimelineRequest] = useState<TimelineRequest>();
  const [timelineSource, setTimelineSource] = useState<{ nodeId: string; beatId?: string }>();
  const [focusNodeRequest, setFocusNodeRequest] = useState<{ projectId: string; nodeId: string; seq: number }>();
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspaceTab>(workspaceFromUrl);
  const pendingFocus = useRef<{ projectId: string; nodeId: string } | undefined>(undefined);
  const focusNode = useCallback((target: { projectId: string; nodeId: string }) => {
    setFocusNodeRequest(prev => ({ ...target, seq: (prev?.seq ?? 0) + 1 }));
  }, []);
  /** Nodes live on the canvas, so opening one from Linear goes there first. */
  const openActivityNode = useCallback((projectId: string, nodeId: string) => {
    if (activeWorkspace === 'nodes') focusNode({ projectId, nodeId });
    else void requestNavigation(() => { pendingFocus.current = { projectId, nodeId }; setActiveWorkspace('nodes'); });
  }, [activeWorkspace, focusNode, requestNavigation]);
  useEffect(() => {
    // The canvas ignores a request that was there when it mounted, so this waits for the mount.
    if (activeWorkspace !== 'nodes' || !pendingFocus.current) return;
    focusNode(pendingFocus.current);
    pendingFocus.current = undefined;
  }, [activeWorkspace, focusNode]);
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
      // In Linear the line itself shows its voice, or says what went wrong.
      if (job.registry === 'voice' && activeWorkspace !== 'nodes') continue;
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
  }, [project, projectJobs, openActivityNode, activeWorkspace]);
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
  const [isCmdPaletteOpen, setIsCmdPaletteOpen] = useState(false);
  /** What the open page adds to Find. */
  const filmItems = useRef<(() => FindItem[]) | null>(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [trimmerData, setTrimmerData] = useState<{
    isOpen: boolean;
    file: File;
    targetDurationSec: number;
    nodeId: string;
  } | null>(null);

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

  // The workspace lives in the URL, so a reload comes back to the same one.
  const openProjectId = project?.id;
  useEffect(() => {
    if (!openProjectId) return;
    const url = new URL(window.location.href);
    url.searchParams.set('workspace', activeWorkspace);
    window.history.replaceState(window.history.state, '', url);
  }, [openProjectId, activeWorkspace]);

  // Support browser Back/Forward navigation
  useEffect(() => {
    const handlePopState = () => {
      const requested = window.location.pathname + window.location.search;
      const current = projectRef.current;
      if (current) window.history.replaceState({}, '', `/?projectId=${encodeURIComponent(current.id)}`);
      void requestNavigation(() => {
        window.history.replaceState({}, '', requested);
        setActiveWorkspace(workspaceFromUrl());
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
    // The server is only told about changes once, so one that arrives while this page is saving waits its turn.
    const saveState = projectSaveState(project.id);
    let held: FilmProject | undefined;
    const applyHeld = () => {
      if (disposed || !held || historyTransition.current || saveState.hasUnsavedChanges()) return;
      const next = held;
      held = undefined;
      if ((projectRef.current?.revision ?? 0) > (next.revision ?? 0)) return;
      rememberProjectRevision(next);
      setProject(prev => prev?.id === next.id && (prev?.revision ?? 0) <= (next.revision ?? 0) ? next : prev);
    };
    const unsubscribe = saveState.subscribe(() => { if (held) queueMicrotask(applyHeld); });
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
          if (msg.event === 'project:updated' && msg.data.id === project.id) {
            held = msg.data;
            applyHeld();
          }
        };
        ws.onclose = (event) => {
          if (disposed) return;
          if (event.code === PROJECT_REMOVED_CLOSE_CODE && !removingProject.current) {
            handleExitToProjects();
            toast.info(project.name, 'Project deleted in another window', 6500);
            return;
          }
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
    return () => { disposed=true;unsubscribe();clearTimeout(timer);ws?.close();retryBackend.current = () => {}; };
  }, [project?.id]);

  useEffect(() => {
    const saved = (event: Event) => { if (historyTransition.current) return; const next = (event as CustomEvent<FilmProject>).detail; setProject(prev => prev?.id===next.id && (prev?.revision||0)<=(next.revision||0)?next:prev); };
    window.addEventListener('studio:project-saved',saved);
    return () => window.removeEventListener('studio:project-saved',saved);
  }, []);
  useEffect(() => {
    setSaveAsOpen(false);setHeaderPanel(undefined);
    setTrimmerData(null);setIsProjectSettingsOpen(false);
    setIsExportOpen(false);setIsCmdPaletteOpen(false);setIsDeleteModalOpen(false);setGalleryRequest(null);
  }, [project?.id]);
  const updateProject = useCallback((updated: FilmProject) => setProject(prev => prev?.id === updated.id && (prev?.revision||0) > (updated.revision||0) ? prev : updated), []);

  const handleSelectProject = (newProject: FilmProject, options?: { workspace?: WorkspaceTab }) => {
    void requestNavigation(() => {
    ++loadSequence.current;
    projectRef.current = newProject;
    setProject(newProject);
    setActiveWorkspace(options?.workspace ?? 'linear');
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
      <div className="flex flex-col items-center justify-center h-dvh w-screen bg-app text-text-muted font-mono text-xs gap-3">
        <div className="w-8 h-8 rounded bg-accent-primary/10 border border-accent-primary/20 flex items-center justify-center text-accent-primary">
          <Video className="w-4 h-4 animate-pulse" />
        </div>
        <span>Loading project...</span>
      </div>
    );
  }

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
  const header: WorkspaceHeaderShared = {
    project,
    saveState: shownSaveState,
    onExitToProjects: () => void requestNavigation(handleExitToProjects),
    onUpdateProject: updateProject,
    onSelectProject: (next) => handleSelectProject(next, { workspace: activeWorkspace }),
    onSaveAs: () => setSaveAsOpen(true),
    onOpenProjectSettings: () => setIsProjectSettingsOpen(true),
    onOpenExport: () => setIsExportOpen(true),
    onDeleteProject: () => setIsDeleteModalOpen(true),
    onOpenNewProject: () => {
      void requestNavigation(() => { navigateToCreateProject(); setIsNewProjectOpen(true); });
    },
    panel: headerPanel,
    onPanelChange: (panel) => { if (!historyBusy) setHeaderPanel(panel); },
    historyContent: (
      <ProjectHistoryPanel
        key={project.id}
        projectId={project.id}
        revision={project.revision ?? 0}
        busy={historyBusy}
        onClose={() => { if (!historyBusy) setHeaderPanel(undefined); }}
        onRestore={(id) => applyHistory(id, 'restore')}
        onCopy={(id) => applyHistory(id, 'copy')}
      />
    ),
    exportControl: (fixes) => <ExportPopover fixes={fixes} project={project} open={isExportOpen} onOpenChange={setIsExportOpen} onUpdateProject={updateProject} />,
    theme,
    onThemeChange: setTheme,
    onOpenCommands: () => setIsCmdPaletteOpen(true),
    onRetrySave: () => { void saveProject(); },
    onReviewLatest: () => setReviewLatest(true),
  };
  const activity = {
    project, jobs: projectJobs, error: projectJobsError, onCancel: cancelProjectJob, onRefreshJobs: () => void refreshProjectJobs(),
    onOpenNode: (nodeId: string) => openActivityNode(project.id, nodeId), onOpenGenerations: () => setGalleryRequest({}),
  };
  /** A box that opens from the header's menu. */
  const box = (panel: HeaderPanel) => ({ quiet: true, open: headerPanel === panel, onOpenChange: (open: boolean) => setHeaderPanel(open ? panel : undefined) });
  const running = projectJobs.filter(isActiveProjectJob).length;
  const failed = projectJobs.filter((job) => job.status === 'failed').length;
  const linearStatus = {
    activity: running ? `${running} running` : failed ? `${failed} failed` : 'Nothing running',
    size: projectSize,
    system: backendLabel(backend.state),
    boxes: <>
      <ActivityChip {...activity} {...box('activity')} />
      <ProjectSizeChip projectId={project.id} folder={project.projectRoot} onMeasured={setProjectSize} {...box('size')} />
      <SystemStatusChip backend={backend} onRetryBackend={() => retryBackend.current()} {...box('system')} />
    </>,
  };
  const selectModel = async (engine: string) => {
    if (!selectedNodeId) return toast.warning('Select a node first');
    try {
      const response=await apiFetch(`/api/projects/${project.id}/nodes/${selectedNodeId}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({modelEngine:engine})});
      const data=await response.json();updateProject(data.project);toast.success('Selected node model saved');
    } catch(error) {toast.error((error as Error).message);}
  };
  const act = (id: string, title: string, run: () => void, more: { icon: LucideIcon; words?: string }): FindItem =>
    ({ id: `app:${id}`, group: 'Do', title, run, words: more.words, picture: { icon: more.icon }, suggested: true });
  const statusBar = (
      <ProjectSaveControls state={shownSaveState} projectRoot={project.projectRoot}
        checksControl={<ChecksChip project={project} onOpenNode={nodeId => openActivityNode(project.id, nodeId)} />}
        activityControl={<ActivityChip {...activity} />}
        storageControl={<ProjectSizeChip projectId={project.id} />} statusControl={<SystemStatusChip backend={backend} onRetryBackend={() => retryBackend.current()} />}
        onReviewLatest={() => setReviewLatest(true)} onRetry={() => { void saveProject(); }} />
  );
  return (
    <ProjectEditingContext.Provider value={editor}>
    {activeWorkspace === 'linear' ? (
      <div inert={historyBusy || undefined} className={`flex flex-col h-dvh w-screen bg-[#0a0a0a] text-[#f5f5f5] overflow-hidden theme-${theme}`}>
        <Suspense fallback={null}>
          <WritingWorkspace
            key={project.id}
            project={project}
            onUpdateProject={updateProject}
            header={{ ...header, status: linearStatus }}
            onSwitchWorkspace={setActiveWorkspace}
            onOpenNode={(nodeId) => openActivityNode(project.id, nodeId)}
            onMediaDrop={handleMediaDrop}
            projectJobs={projectJobs}
            findRef={filmItems}
          />
        </Suspense>
      </div>
    ) : (
    <div inert={historyBusy || undoBusy || undefined} className={`flex flex-col h-dvh w-screen bg-app text-text-primary overflow-hidden theme-${theme}`}>

      <WorkspaceHeader
        {...header}
        activeTab="nodes"
        undoControl={<ProjectUndo project={project} flush={() => editor.save(async () => {})} onUpdate={updateProject} onBusy={setUndoBusy} />}
        onSwitchWorkspace={(tab) => {
          if (tab !== 'nodes') void requestNavigation(() => setActiveWorkspace(tab));
        }}
      />

      {/* Main Spatial Director Workspace */}
      <ProjectReview key={project.id} project={project}/>
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
      <main className="studio-main relative flex min-w-0 flex-1 flex-col overflow-hidden">
        <ProductionAssemblyWorkspace key={project.id} project={project} onUpdateProject={updateProject} onSelectNode={selectEditorNode} selectedNodeId={selectedNodeId} timelineRequest={timelineRequest} onInspectSource={(nodeId, beatId) => setTimelineSource({ nodeId, beatId })} safeAreas={safeAreas} onToggleSafeAreas={() => setSafeAreas((enabled) => !enabled)}>
          <SpatialDirectorCanvas
            key={`${project.id}:${historyEpoch}`}
            project={project}
            selectedNodeId={selectedNodeId}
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
      {statusBar}
    </div>
    )}

      {saveAsOpen && <SaveProjectAsDialog project={project} saveProject={saveProject} onClose={() => setSaveAsOpen(false)}
        onSaved={copy => { setSaveAsOpen(false); handleSelectProject(copy, { workspace: activeWorkspace }); }} />}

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

      <CommandPalette
        project={project}
        isOpen={isCmdPaletteOpen}
        onClose={() => setIsCmdPaletteOpen(false)}
        items={() => [
          ...(activeWorkspace === 'linear' ? filmItems.current?.() ?? [] : []),
          act('export', 'Export', () => setIsExportOpen(true), { icon: Download, words: 'render video file' }),
          act('generations', 'Open generations', () => setGalleryRequest({}), { icon: Images, words: 'gallery pictures takes' }),
          act('settings', 'Project settings', () => setIsProjectSettingsOpen(true), { icon: Settings, words: 'format style fps' }),
          act('save', 'Save now', () => void saveProject(), { icon: Save }),
          act('projects', 'All projects', () => void requestNavigation(handleExitToProjects), { icon: Folder, words: 'close leave' }),
          ...(activeWorkspace === 'linear' ? [act('nodes', 'Switch to Nodes', () => void requestNavigation(() => setActiveWorkspace('nodes')), { icon: Waypoints, words: 'canvas graph' })] : [
            act('linear', 'Switch to Linear', () => void requestNavigation(() => setActiveWorkspace('linear')), { icon: Waypoints, words: 'write page' }),
            act('branch', 'Branch the selected node', () => { if (selectedNodeId) void handleBranchNode(selectedNodeId); }, { icon: GitBranch }),
            act('safe-areas', safeAreas ? 'Hide the 9:16 safe area' : 'Show the 9:16 safe area', () => setSafeAreas((shown) => !shown), { icon: Crop }),
            ...([['antigravity-cli', 'Antigravity CLI'], ['claude-cli', 'Claude Code CLI'], ['ollama', 'local Ollama']] as const).map(([engine, name]) =>
              act(`model-${engine}`, `Use ${name} for the selected node`, () => void selectModel(engine), { icon: Cpu, words: 'model switch' })),
          ]),
        ]}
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
          {saveState.status === 'conflict' ? <>
            <DialogTitle>Project changed elsewhere</DialogTitle>
            <DialogDescription>Your edits remain open. Open the latest saved project in another tab to compare before reapplying them. Reloading this tab discards its unsaved drafts.</DialogDescription>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => setReviewLatest(false)}>Keep editing drafts</Button>
              <Button onClick={() => window.open(`/?projectId=${encodeURIComponent(project.id)}`, '_blank', 'noopener')}>Open latest in new tab</Button>
            </div>
          </> : <>
            <DialogTitle>One change was not saved</DialogTitle>
            <DialogDescription>{saveState.error} Check whether that change is missing, and make it again if it is. Saving goes on as usual.</DialogDescription>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <Button onClick={() => { editor.clearFailure(); setReviewLatest(false); }}>Go on</Button>
            </div>
          </>}
        </DialogContent>
      </Dialog>

      <DeleteProjectDialog
        project={isDeleteModalOpen ? { id: project.id, name: project.name, path: project.projectRoot } : null}
        onClose={() => setIsDeleteModalOpen(false)}
        onPendingChange={pending => { removingProject.current = pending; }}
        beforeRemove={async removal => {
          if (!projectSaveState(project.id).hasUnsavedChanges()) return;
          const saved = await saveProject() && !projectSaveState(project.id).hasUnsavedChanges();
          // The files stay when only leaving the list, so edits that cannot be saved must not vanish with it.
          if (!saved && removal === 'list') throw new Error('Some edits could not be saved, so the project was kept in the list. Review them, then try again.');
        }}
        onRemoved={handleExitToProjects}
      />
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
