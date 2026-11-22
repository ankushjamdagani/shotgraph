import { createPortal } from 'react-dom';
import { IconButton } from '../ui/button';
import { Tooltip } from '../ui/tooltip';
import { Search, Undo2, Redo2 } from 'lucide-react';
import { DraggableGraphMinimap } from './graph/DraggableGraphMinimap';
import { graphPorts, isGraphConnectionValid } from './graph/graphPorts';
import { nodeLanguageEngines } from './graph/GraphNodeControls';
import { TimelinePreview } from '../timeline/TimelinePreview';
import { HudDraftContext, type HudDraft } from './graph/HudDraftContext';
import { graphChildren, rootGraphTypes } from './graph/graphCreation';
import { DirectionChoiceHud, type DirectionOption } from './hud/DirectionChoiceHud';
import { describeJob, ProjectJobs, type ProjectJob } from './ProjectJobs';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { arrangeGraphNodes, type GraphPosition } from './graph/arrangeGraphNodes';
import { GraphLayoutActions } from './graph/GraphLayoutActions';
import { Input } from '../ui/input';
import { activeWorkingCutId, updateWorkingCut, workingCutScenes, type TimelineRequest } from './workingCuts';
import { OverlayRenderPanel } from './hud/OverlayRenderPanel';
import { DirectionPanel } from './hud/DirectionPanel';
import { WorkingCutHud } from './hud/WorkingCutHud';
import { ComfyGenerationPanel } from './hud/ComfyGenerationPanel';
import { StoryboardFloatingHud } from './hud/StoryboardFloatingHud';
import { SceneFloatingHud } from './hud/SceneFloatingHud';
import { apiFetch, apiJson } from '../../services/api';
import React, { useMemo, useState, useCallback, useEffect, useRef, lazy, Suspense } from 'react';
import {
  ReactFlow,
  Background,
  Node,
  Edge,
  Connection,
  BackgroundVariant,
  MarkerType,
  useReactFlow,
  useViewport,
  ReactFlowProvider,
  useNodesState,
  useEdgesState,
} from '@xyflow/react';
import { CustomVersionNode } from '../tree/CustomVersionNode.js';
import { StickyNoteNode, StickyColor } from '../tree/StickyNoteNode.js';
import { AssetGroupFrame } from './frames/AssetGroupFrame.js';
const LazyPrevis = lazy(()=>import('./nodes/PrevisThreeJsNode.js').then(module=>({default:module.PrevisThreeJsNode})));
const PrevisThreeJsNode = (props:any)=><Suspense fallback={<div className="p-8 bg-card text-text-muted">Loading 3D editor…</div>}><LazyPrevis {...props}/></Suspense>;
import { FloatingCanvasToolbar, CanvasToolMode } from './FloatingCanvasToolbar.js';
import { AgentCursorOverlay } from '../tree/AgentCursorOverlay.js';
import { FilmProject, AgentPresence, VersionNode, GraphEdge } from '../../types.js';
import {
  wouldCreateCycle,
  getActiveLineageNodeIds,
} from '../../utils/graphTopology.js';
import { IdeaFloatingHud } from './hud/IdeaFloatingHud.js';
import { TasteFloatingHud } from './hud/TasteFloatingHud.js';
import { AssetFloatingHud } from './hud/AssetFloatingHud.js';
import { ScriptFloatingHud } from './hud/ScriptFloatingHud.js';
import { ShotFloatingHud } from './hud/ShotFloatingHud.js';
import { TakeFloatingHud } from './hud/TakeFloatingHud.js';
import { CompositionFloatingHud } from './hud/CompositionFloatingHud.js';
import {
  Sparkles,
  Sliders,
  Trash2,
  Layers,
  Video,
  Image as ImageIcon,
  FileAudio,
  Loader2,
  X,
  GitBranch,
  Star,
  StickyNote,
  RotateCw,
} from 'lucide-react';
import { toast } from '../../services/toastService.js';

interface SpatialDirectorCanvasProps {
  project: FilmProject;
  agents: AgentPresence[];
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string | null) => void;
  onBranchNode: (nodeId: string) => void;
  onTimelineRequest?: (request: TimelineRequest) => void;
  onUpdateProject: (updated: FilmProject) => void;
  onSetActiveCut: (sceneId: string, nodeId: string) => void;
  onMediaDrop: (nodeId: string, file: File) => void;
  onOpenDaVinciExport?: () => void;
  historyHost?: HTMLElement | null;
  onOpenProjectSettings?: () => void;
}

const nodeTypes: Record<string, React.ComponentType<any>> = {
  customVersion: CustomVersionNode,
  stickyNote: StickyNoteNode,
  assetGroupFrame: AssetGroupFrame,
  previsThreeJs: PrevisThreeJsNode,
};

const STAGE_DEFAULT_X: Record<string, number> = {
  ideation: 60,
  taste: 60,
  script: 420,
  assets: 780,
  shot: 1140,
  storyboard: 1140,
  footage: 1500,
  motion: 1500,
  vfx: 1860,
  assembly: 2220,
  render: 2220,
};

function SpatialDirectorCanvasInner({
  project,
  agents,
  selectedNodeId,
  onSelectNode,
  onBranchNode,
  onTimelineRequest,
  onUpdateProject,
  onSetActiveCut,
  onMediaDrop,
  onOpenDaVinciExport,
  onOpenProjectSettings,
  historyHost,
}: SpatialDirectorCanvasProps) {
  const viewport = useViewport();
  const { fitView, zoomIn, zoomOut, zoomTo, screenToFlowPosition, setCenter, getViewport, getNode, getNodes } = useReactFlow();

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  // Canvas tool mode (Select / Marquee / Pan)
  const [toolMode, setToolMode] = useState<CanvasToolMode>('select');

  // Active in-place floating HUD node ID
  const [activeHudId, setActiveHudId] = useState<string | null>(null);

  const hudDrafts = useRef(new Map<string, Map<string, HudDraft>>());
  const hudRegisters = useRef(new Map<string, (key: string, draft: HudDraft | undefined) => void>());
  const registerFor = (id: string) => {
    if (!hudRegisters.current.has(id)) {
      hudRegisters.current.set(id, (key, draft) => {
        const fields = hudDrafts.current.get(id) ?? new Map<string, HudDraft>();
        if (draft) fields.set(key, draft);
        else fields.delete(key);
        if (fields.size) hudDrafts.current.set(id, fields);
        else hudDrafts.current.delete(id);
      });
    }
    return hudRegisters.current.get(id)!;
  };
  const [closeHudReview, setCloseHudReview] = useState<{ id: string; proceed: () => void }>();
  const [savingHud, setSavingHud] = useState(false);
  const guardHudClose = useCallback((id: string, proceed: () => void) => {
    if (![...hudDrafts.current.get(id)?.values() ?? []].some(draft => draft.dirty())) proceed();
    else {
      void (async () => {
        const dirty = [...hudDrafts.current.get(id)?.values() ?? []].filter(draft => draft.dirty());
        try {
          for (const draft of dirty) {
            if (!await draft.save()) { setCloseHudReview({ id, proceed }); return; }
          }
          // Let draft baselines and refs reflect their acknowledged saves before closing.
          await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
          if ([...hudDrafts.current.get(id)?.values() ?? []].some(draft => draft.dirty())) setCloseHudReview({ id, proceed });
          else proceed();
        } catch { setCloseHudReview({ id, proceed }); }
      })();
    }
  }, []);
  const openHud = useCallback((id: string) => {
    const show = () => setActiveHudId(id);
    if (activeHudId && activeHudId !== id) guardHudClose(activeHudId, show);
    else show();
  }, [activeHudId, guardHudClose]);
  // Node deletion confirmation state
  const [deleteImpact, setDeleteImpact] = useState<{
    roots: string[]; revision: number; nodes: { id: string; title: string }[];
    cuts: string[]; retained: { file: string; usedBy: string[] }[]; eligible: string[]; edgeCount: number; blocker?: string;
  }>();
  const [deleteError, setDeleteError] = useState('');
  const [selectedGraphIds, setSelectedGraphIds] = useState<string[]>([]);
  const reviewDeletion = async (roots: string[]) => {
    const revision = project.revision ?? 0;
    const response = await apiFetch(`/api/projects/${project.id}/graph-deletion`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nodeIds: roots, revision, action: 'preview' }),
    });
    if (!response.ok) return;
    setDeleteError('');
    setDeleteImpact({ ...(await response.json()).impact, roots, revision });
  };
  const [nodeToDelete, setNodeToDelete] = useState<VersionNode | null>(null);
  const [isDeletingNode, setIsDeletingNode] = useState(false);

  // Context Menu State
  const [contextMenu, setContextMenu] = useState<{
    type: 'canvas' | 'node';
    screenX: number;
    screenY: number;
    flowX: number;
    flowY: number;
    nodeId?: string;
  } | null>(null);

  // Handle Growth Quick-Picker State (spawning downstream node on handle drag)
  const reconnectingShot = useRef<string | undefined>(undefined);
  const [developStory, setDevelopStory] = useState<{ nodeId: string; point?: { x: number; y: number } }>();
  const [generateStory, setGenerateStory] = useState(false);
  const [storyEngine, setStoryEngine] = useState<(typeof nodeLanguageEngines)[number][0]>('antigravity-cli');
  const [storyIdeas, setStoryIdeas] = useState<{ title: string; story: string }[]>([]);
  const [generatingStory, setGeneratingStory] = useState(false);
  const [storyError, setStoryError] = useState('');
  const storyDraft = useRef(crypto.randomUUID());
  const closeDevelopStory = () => {
    setDevelopStory(undefined); setGenerateStory(false); setStoryIdeas([]); setStoryError('');
  };
  const [growthPicker, setGrowthPicker] = useState<{
    sourceNodeId: string;
    screenX: number;
    screenY: number;
    flowX: number;
    flowY: number;
  } | null>(null);

  const handleToggleHud = useCallback((id: string) => {
    if (activeHudId === id) guardHudClose(id, () => setActiveHudId(null));
    else openHud(id);
  }, [activeHudId, guardHudClose, openHud]);

  // Escape key closes menus or active floating HUD or delete modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        if (contextMenu) {
          setContextMenu(null);
        } else if (growthPicker) {
          setGrowthPicker(null);
        } else if (nodeToDelete) {
          setNodeToDelete(null);
        } else if (activeHudId && !closeHudReview) {
          guardHudClose(activeHudId, () => setActiveHudId(null));
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeHudId, nodeToDelete, contextMenu, growthPicker, closeHudReview, guardHudClose]);

  // Prompt node deletion modal
  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      const target = project.nodes[nodeId];
      if (target) {
        setNodeToDelete(target);
      }
    },
    [project.nodes]
  );

  // Confirm node deletion with optional file cleanup
  const handleConfirmDeleteNode = useCallback(
    async (deleteFilesFromSystem: boolean) => {
      if (!nodeToDelete) return;
      setIsDeletingNode(true);
      try {
        const res = await apiFetch(
          `/api/projects/${project.id}/nodes/${nodeToDelete.id}?deleteFiles=${deleteFilesFromSystem}`,
          {
            method: 'DELETE',
          }
        );
        const data = await res.json();
        if (data.success && data.project) {
          onUpdateProject(data.project);
          if (activeHudId === nodeToDelete.id) setActiveHudId(null);
          setNodeToDelete(null);
          toast.success(
            deleteFilesFromSystem ? 'Node deleted and files moved to Trash' : 'Node removed from DAG'
          );
        }
      } catch (err) {
        console.error('Failed to delete node:', err);
        toast.error('Failed to delete node');
      } finally {
        setIsDeletingNode(false);
      }
    },
    [project.id, nodeToDelete, onUpdateProject, activeHudId]
  );

  // Inline rename node
  const handleRenameNode = useCallback(
    async (nodeId: string, newTitle: string) => {
      try {
        const res = await apiFetch(`/api/projects/${project.id}/nodes/${nodeId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: newTitle }),
        });
        const data = await res.json();
        if (data.success && data.node) {
          onUpdateProject({
            ...project,
            nodes: {
              ...project.nodes,
              [nodeId]: data.node,
            },
          });
          toast.success('Renamed node');
        }
      } catch (err) {
        console.error('Failed to rename node:', err);
      }
    },
    [project, onUpdateProject]
  );

  // Color tag node
  const handleColorTagNode = useCallback(
    async (nodeId: string, colorTag: VersionNode['colorTag']) => {
      try {
        const res = await apiFetch(`/api/projects/${project.id}/nodes/${nodeId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ colorTag }),
        });
        const data = await res.json();
        if (res.ok && data.project) {
          onUpdateProject(data.project);
          toast.success('Color tag updated');
        }
      } catch (err) {
        console.error('Failed to tag color:', err);
      }
    },
    [project.id, onUpdateProject]
  );

  const [upstreamReview, setUpstreamReview] = useState<{ nodeId: string; shotId: string; changes: { field: string; previous?: unknown; current?: unknown }[] }>();
  const handleResyncStale = useCallback(async (nodeId: string) => {
    const response = await apiFetch(`/api/projects/${project.id}/nodes/${nodeId}/upstream-review`);
    if (response.ok) {
      const { shotId, changes } = await response.json();
      setUpstreamReview({ nodeId, shotId, changes });
    }
  }, [project.id]);

  const handleNodeDragStop = useCallback(
    async (_event: any, node: Node) => {
      // Check if it's a sticky note
      if (node.type === 'stickyNote') {
        const updatedNotes = (project.stickyNotes || []).map((n) =>
          n.id === node.id ? { ...n, position: node.position } : n
        );
        onUpdateProject({ ...project, stickyNotes: updatedNotes });
        try {
          await apiFetch(`/api/projects/${project.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ stickyNotes: updatedNotes }),
          });
        } catch {}
        return;
      }

      const versionNode = project.nodes[node.id];
      if (!versionNode) return;

      const updatedNode = {
        ...versionNode,
        position: node.position,
      };

      onUpdateProject({
        ...project,
        nodes: {
          ...project.nodes,
          [node.id]: updatedNode,
        },
      });

      try {
        const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ position: node.position }),
        });
        if (response.ok) onUpdateProject((await response.json()).project);
      } catch (err) {
        console.error('Failed to persist node position:', err);
      }
    },
    [project, onUpdateProject]
  );

  const availablePosition = useCallback((point: { x: number; y: number }) => {
    const { x } = point;
    const occupied = getNodes();
    const free = (y: number) => occupied.every(node =>
      x >= node.position.x + (node.measured?.width ?? 265) + 18 ||
      x + 340 <= node.position.x ||
      y >= node.position.y + (node.measured?.height ?? 160) + 18 ||
      y + 184 <= node.position.y
    );
    if (free(point.y)) return point;
    for (let offset = 200; ; offset += 200) {
      if (free(point.y + offset)) return { x, y: point.y + offset };
      if (free(point.y - offset)) return { x, y: point.y - offset };
    }
  }, [getNodes]);

  const justCreatedNode = useRef<string | undefined>(undefined);

  // Handle adding a new node to canvas
  const handleAddNode = useCallback(
    async (stage: string, customPos?: { x: number; y: number }, parentId?: string, story?: { title: string; story: string }) => {
      const directionType = stage === 'direction.mood' || stage === 'direction.look' ? stage : undefined;
      const nodeStage = directionType ? 'taste' : stage;
      const center = customPos ?? availablePosition(screenToFlowPosition({
        x: window.innerWidth / 2,
        y: window.innerHeight / 2,
      }));

      const parent = parentId ? project.nodes[parentId] : undefined;
      const newId = `node_${stage}_${Math.random().toString(36).slice(2, 7)}`;
      const title = story?.title ?? (directionType ? (directionType === 'direction.mood' ? 'Mood' : 'Visual Look') :
        stage === 'script'
          ? 'New Screenplay Beat'
          : stage === 'shot'
          ? 'New Shot Optics'
          : stage === 'assets'
          ? 'New Subject Anchor'
          : stage === 'footage'
          ? 'New Video Take'
          : `New ${stage.charAt(0).toUpperCase() + stage.slice(1)}`);

      const newNode: VersionNode = {
        id: newId,
        parentId: parentId || null,
        sceneId: parent?.sceneId ?? project.scenes[0]?.id,
        shotId: parent?.stage === 'shot' ? parent.id : parent?.shotId,
        stage: nodeStage as VersionNode['stage'],
        ...(directionType ? { type: directionType } : {}),
        versionLabel: 'v1.0',
        title,
        modelEngine: parent?.modelEngine ?? 'antigravity-cli',
        modelName: parent?.modelName,
        prompt: story?.story ?? '',
        position: center,
        artifacts: story ? { textContent: story.story } : {},
        metadata: {
          createdAt: new Date().toISOString(),
          status: 'idle',
        },
      };

      try {
        const response = await apiFetch(`/api/projects/${project.id}/nodes`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(newNode),
        });
        const result = await response.json();
        if (response.ok && result.project) {
          onUpdateProject(result.project);
          justCreatedNode.current = newId;
          onSelectNode(newId);
          toast.success(`Created ${title}`);
        }
      } catch {
        // apiFetch reports the server error.
      }
    },
    [project, onUpdateProject, onSelectNode, screenToFlowPosition, availablePosition]
  );

  // Handle resizing node width
  const handleResizeNode = useCallback(
    async (nodeId: string, width: number) => {
      const vNode = project.nodes[nodeId];
      if (!vNode) return;
      onUpdateProject({
        ...project,
        nodes: {
          ...project.nodes,
          [nodeId]: { ...vNode, width },
        },
      });
      try {
        const response = await apiFetch(`/api/projects/${project.id}/nodes/${nodeId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ width }),
        });
        if (response.ok) onUpdateProject((await response.json()).project);
      } catch {}
    },
    [project, onUpdateProject]
  );

  const configureNode = useCallback(async (nodeId: string, patch: Partial<VersionNode>) => {
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${nodeId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch),
      });
      if (response.ok) onUpdateProject((await response.json()).project);
    } catch {}
  }, [project.id, onUpdateProject]);

  const duplicateNode = useCallback(async (parentNodeId: string) => {
    const node = project.nodes[parentNodeId];
    if (!node) return;
    try {
      const response = await apiFetch('/api/tree/branch', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parentNodeId, projectId: project.id, versionLabel: 'v1.0',
          prompt: node.prompt, modelEngine: node.modelEngine, duplicate: true, scriptStart: 'script' }),
      });
      if (response.ok) onUpdateProject((await response.json()).project);
    } catch {}
  }, [project, onUpdateProject]);

  // Handle auto-adding next stage node
  const handleAutoAddNextStage = useCallback(
    async (sourceNodeId: string, nextStage: string) => {
      const sourceNode = project.nodes[sourceNodeId];
      if (!sourceNode) return;
      const card = getNode(sourceNodeId);
      const origin = card?.position ?? sourceNode.position ?? { x: 100, y: 120 };
      const point = availablePosition({ x: origin.x + (card?.measured?.width ?? sourceNode.width ?? 265) + 56, y: origin.y });
      if (nextStage === 'story') {
        setStoryEngine(nodeLanguageEngines.find(([id]) => id === sourceNode.modelEngine)?.[0] ?? 'antigravity-cli');
        setDevelopStory({ nodeId: sourceNodeId, point });
      }
      else await handleAddNode(nextStage, point, sourceNodeId);
    },
    [project.nodes, handleAddNode, getNode, availablePosition]
  );

  // Sticky Note Operations
  const handleAddStickyNote = useCallback((position?: { x: number; y: number }) => {
    const center = position ?? screenToFlowPosition({
      x: window.innerWidth / 2,
      y: window.innerHeight / 2,
    });
    const newNote = {
      id: `note_${Math.random().toString(36).slice(2, 7)}`,
      text: '## Note',
      color: 'yellow' as StickyColor,
      isPinned: false,
      position: position ?? availablePosition({ x: center.x - 120, y: center.y - 80 }),
    };
    const updatedNotes = [...(project.stickyNotes || []), newNote];
    onUpdateProject({ ...project, stickyNotes: updatedNotes });
    toast.success('Dropped sticky note on canvas');

    apiFetch(`/api/projects/${project.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stickyNotes: updatedNotes }),
    }).catch(() => {});
  }, [project, onUpdateProject, screenToFlowPosition, availablePosition]);

  const handleUpdateStickyNote = useCallback(
    async (noteId: string, text: string, color: StickyColor) => {
      const current = projectRef.current;
      const updatedNotes = (current.stickyNotes || []).map(note =>
        note.id === noteId ? { ...note, text, color } : note);
      const response = await apiFetch(`/api/projects/${current.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stickyNotes: updatedNotes }),
      });
      const result = await response.json();
      projectRef.current = result.project;
      onUpdateProject(result.project);
      return true;
    }, [onUpdateProject]
  );

  const handleDeleteStickyNote = useCallback(
    (noteId: string) => {
      const updatedNotes = (project.stickyNotes || []).filter((n) => n.id !== noteId);
      onUpdateProject({ ...project, stickyNotes: updatedNotes });
      toast.info('Sticky note deleted');

      apiFetch(`/api/projects/${project.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stickyNotes: updatedNotes }),
      }).catch(() => {});
    },
    [project, onUpdateProject]
  );

  // Beautify Flow Auto-Layout
  const [directionLink, setDirectionLink] = useState<{ sourceId: string; scriptId: string; remove?: boolean }>();
  const saveDirectionLink = async (change: { sourceId: string; scriptId: string; remove?: boolean; replace?: boolean }) => {
    const latest = projectRef.current;
    const response = await apiFetch(`/api/projects/${latest.id}/direction-links`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...change, revision: latest.revision ?? 0 }),
    });
    if (response.ok) {
      onUpdateProject((await response.json()).project);
      setDirectionLink(undefined);
      setEdgeInfo(undefined);
    }
  };
  type LayoutChange = { before: Record<string, GraphPosition>; after: Record<string, GraphPosition> };
  const [layoutHistory, setLayoutHistory] = useState<{ undo: LayoutChange[]; redo: LayoutChange[] }>({ undo: [], redo: [] });
  const [searchOpen, setSearchOpen] = useState(false);
  const [nodeQuery, setNodeQuery] = useState('');
  const query = nodeQuery.trim().toLowerCase();
  const matchingNodeIds = useMemo(() => new Set(query ? Object.values(project.nodes)
    .filter(node => (node.title + ' ' + node.stage).toLowerCase().includes(query)).map(node => node.id) : []), [project.nodes, query]);

  const [layoutBusy, setLayoutBusy] = useState(false);
  const saveLayout = async (positions: Record<string, GraphPosition>) => {
    const updated = Object.fromEntries(Object.entries(project.nodes).map(([id, item]) =>
      [id, positions[id] ? { ...item, position: positions[id] } : item]));
    const response = await apiFetch(`/api/projects/${project.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nodes: updated, revision: project.revision ?? 0 }),
    });
    const result = await response.json();
    if (!response.ok || !result.project) return false;
    onUpdateProject(result.project);
    return true;
  };
  const handleBeautifyFlow = async () => {
    if (layoutBusy) return;
    const graphNodes = nodes.filter(node => project.nodes[node.id]);
    const selected = graphNodes.filter(node => node.selected);
    const moving = selected.length ? selected : graphNodes;
    if (!moving.length) return;
    const size = (node: Node) => ({ width: node.measured?.width ?? project.nodes[node.id]?.width ?? 280,
      height: node.measured?.height ?? 170 });
    const orderByScene = new Map(workingCutScenes(project).map((scene, index) => [scene.id, index]));
    const storedOrder = new Map(project.scenes.map(scene => [scene.id, scene.order]));
    const placements = workingCutScenes(project).flatMap(scene => scene.shots ?? []);
    const orderByShot = new Map(workingCutScenes(project).flatMap(scene =>
      scene.shots?.map((shot, index) => [shot.shotId, index] as const) ?? []));
    const chosenTakes = new Set(placements.flatMap(shot => [shot.videoTakeId, shot.threeDTakeId]));
    const order = (node: VersionNode) => node.stage === 'scene'
      ? orderByScene.get(node.sceneId ?? '') ?? 1000 + (storedOrder.get(node.sceneId ?? '') ?? 0)
      : node.stage === 'shot' ? orderByShot.get(node.id) ?? 1000
        : node.stage === 'footage' || node.stage === 'motion' ? (chosenTakes.has(node.id) ? 0 : 1000)
          : node.stage === 'assembly' || node.stage === 'render' ? 2000 : 0;
    const ranks: Record<string, number> = {
      ideation: 0, story: 1, taste: 1, script: 2, scene: 3, assets: 3, storyboard: 4,
      shot: 5, previs: 6, motion: 7, footage: 7, voice: 7, vfx: 8, assembly: 9, render: 10,
    };
    const ordered = [...moving].sort((a, b) => order(project.nodes[a.id]) - order(project.nodes[b.id]));
    const movingIds = new Set(moving.map(node => node.id));
    const fixed = nodes.filter(node => !movingIds.has(node.id)).map(node => ({ ...node.position, ...size(node) }));
    const origin = selected.length ? {
      x: Math.min(...selected.map(node => node.position.x)),
      y: Math.min(...selected.map(node => node.position.y)),
    } : { x: 0, y: 0 };
    const positions = arrangeGraphNodes(ordered.map(node => {
      const version = project.nodes[node.id];
      return { id: node.id, parentId: version.parentId, column: ranks[version.stage] ?? 8,
        order: ['ideation', 'story', 'script'].includes(version.stage) ? -1 : order(version), ...size(node) };
    }), fixed, origin);
    const moved = Object.fromEntries(Object.entries(positions).filter(([id, position]) => {
      const current = graphNodes.find(node => node.id === id)?.position;
      return !current || current.x !== position.x || current.y !== position.y;
    }));
    if (!Object.keys(moved).length) return;
    setLayoutBusy(true);
    try {
      if (await saveLayout(moved)) {
        const before = Object.fromEntries(moving.filter(node => moved[node.id]).map(node => [node.id, node.position]));
        setLayoutHistory(history => ({ undo: [...history.undo.slice(-19), { before, after: moved }], redo: [] }));
        toast.success('Graph arranged');
      }
    } finally { setLayoutBusy(false); }
  };
  const replayLayout = async (direction: 'undo' | 'redo') => {
    if (layoutBusy) return;
    const change = layoutHistory[direction].at(-1);
    if (!change) return;
    const expected = direction === 'undo' ? change.after : change.before;
    if (Object.entries(expected).some(([id, position]) => {
      const current = project.nodes[id]?.position;
      return !current || current.x !== position.x || current.y !== position.y;
    })) {
      toast.warning('This layout changed after it was saved.');
      return;
    }
    setLayoutBusy(true);
    try {
      if (await saveLayout(direction === 'undo' ? change.before : change.after)) {
        setLayoutHistory(history => direction === 'undo'
          ? { undo: history.undo.slice(0, -1), redo: [...history.redo, change] }
          : { undo: [...history.undo, change], redo: history.redo.slice(0, -1) });
      }
    } finally { setLayoutBusy(false); }
  };
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey ||
          document.querySelector('[aria-modal="true"]') ||
          (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, button, [contenteditable]'))) return;
      switch (event.key.toLowerCase()) {
        case 'v': setToolMode('select'); break;
        case 's': setToolMode('marquee'); break;
        case 'h': setToolMode('pan'); break;
        case 'n': handleAddStickyNote(); break;
        case 'b': void handleBeautifyFlow().catch(() => {}); break;
      }
    };
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  });
  const jumpToNode = (id: string) => {
    const node = getNode(id);
    const saved = project.nodes[id];
    if (!node && !saved) return;
    const position = node?.position ?? saved.position ?? { x: STAGE_DEFAULT_X[saved.stage] ?? 60, y: 120 };
    void setCenter(position.x + (node?.measured?.width ?? saved?.width ?? 240) / 2,
      position.y + (node?.measured?.height ?? 140) / 2, { zoom: Math.max(.65, getViewport().zoom), duration: 220 });
    onSelectNode(id);
  };

  // Handle direct typed wire connections
  const handleConnect = useCallback(
    (connection: Connection) => {
      if (!connection.source || !connection.target || !isGraphConnectionValid(project, connection)) return;
      if (connection.source === connection.target) {
        toast.error('Cannot connect node to itself');
        return;
      }

      const source = project.nodes[connection.source];
      const target = project.nodes[connection.target];
      if (source?.type === 'direction.mood' || source?.type === 'direction.look') {
        if (target?.stage !== 'script') {
          toast.warning('Connect Mood or Visual Look to a Script.');
          return;
        }
        const kind = source.type === 'direction.mood' ? 'direction_mood' : 'direction_look';
        const existing = Object.values(project.edges ?? {}).find(edge => edge.targetNodeId === target.id && edge.type === kind);
        const change = { sourceId: source.id, scriptId: target.id };
        if (existing?.sourceNodeId === source.id) return;
        if (existing) setDirectionLink(change);
        else void saveDirectionLink(change).catch(() => {});
        return;
      }

      // 1. Cycle detection
      if (wouldCreateCycle(connection.source, connection.target, project.edges || {})) {
        toast.error('Connection rejected: would create a circular dependency loop');
        return;
      }

      // 3. Create explicit typed edge
      const edgeId = `edge_${connection.source}_${connection.target}_${Date.now()}`;
      const newEdge: GraphEdge = {
        id: edgeId,
        sourceNodeId: connection.source,
        sourcePortId: connection.sourceHandle || 'out_primary',
        targetNodeId: connection.target,
        targetPortId: connection.targetHandle || 'in_primary',
        type: 'primary',
      };

      const updatedEdges = {
        ...(project.edges || {}),
        [edgeId]: newEdge,
      };

      void apiFetch(`/api/projects/${project.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ edges: updatedEdges, revision: project.revision ?? 0 }),
      }).then(async (response) => {
        const result = await response.json();
        if (response.ok && result.project) onUpdateProject(result.project);
      }).catch(() => {});
    },
    [project, onUpdateProject]
  );

  // Connect End Handle Growth Spawning (when handle is dropped on empty canvas)
  const handleConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, connectionState: any) => {
      if (!connectionState.isValid && !connectionState.toNode && connectionState.fromNode && connectionState.fromHandle?.type === 'source' && graphChildren[project.nodes[connectionState.fromNode.id]?.stage]?.length) {
        const pointer = 'changedTouches' in event ? event.changedTouches[0] : event;
        if (!pointer) return;
        const flowPos = screenToFlowPosition({ x: pointer.clientX, y: pointer.clientY });
        setGrowthPicker({
          sourceNodeId: connectionState.fromNode.id,
          screenX: pointer.clientX,
          screenY: pointer.clientY,
          flowX: flowPos.x,
          flowY: flowPos.y,
        });
      }
    },
    [screenToFlowPosition, project.nodes]
  );

  const [previewTakeId, setPreviewTakeId] = useState<string>();
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [projectJobs, setProjectJobs] = useState<ProjectJob[]>([]);
  const [cutVariantSource, setCutVariantSource] = useState<string>();
  const [cutVariantTitle, setCutVariantTitle] = useState('');
  const [chooseTakeFor, setChooseTakeFor] = useState<string>();
  const [reuseTake, setReuseTake] = useState<string>();
  const [edgeInfo, setEdgeInfo] = useState<{ source: string; target: string; label: string; sceneNodeId?: string; sourceId?: string; targetId?: string; asset?: { sourceId: string; shotId: string }; direction?: { sourceId: string; scriptId: string } }>();
  const [shotMove, setShotMove] = useState<{ shotId: string; sceneId: string }>();
  const [edgeError, setEdgeError] = useState('');
  const [relationBusy, setRelationBusy] = useState(false);
  const [pendingTake, setPendingTake] = useState<{ nodeId: string; shotId: string; takeId: string }>();
  const projectRef = useRef(project);
  projectRef.current = project;
  const applyTake = async (take: VersionNode) => {
    const current = projectRef.current;
    const cutId = activeWorkingCutId(current);
    const cut = current.workingCutSequence?.cuts[cutId ?? ''];
    const scene = cut?.scenes.find(item => item.sceneId === take.sceneId);
    const placement = scene?.shots.find(item => item.shotId === take.shotId);
    if (!cutId || !cut || !scene || !placement) {
      toast.warning('Place this Shot in the active Working Cut first.');
      return;
    }
    const field = take.type === 'take.threejs' ? 'threeDTakeId' : 'videoTakeId';
    const duration = take.artifacts.metadata?.durationSec;
    if (typeof duration === 'number' && placement.trimStartSec + placement.durationSec > duration + 0.00001) {
      const node = Object.values(current.nodes).find(item => item.stage === 'scene' && item.sceneId === scene.sceneId);
      if (node) {
        setChooseTakeFor(undefined);
        setPendingTake({ nodeId: node.id, shotId: placement.shotId, takeId: take.id });
        openHud(node.id);
        onSelectNode(node.id);
      }
      return;
    }
    const prior = placement[field];
    if (prior === take.id) return;
    const update = (source: NonNullable<FilmProject['workingCutSequence']>['cuts'][string], value?: string) => ({
      ...source, scenes: source.scenes.map(item => item.sceneId === scene.sceneId ? {
        ...item, legacyVideoTakeId: undefined,
        shots: item.shots.map(shot => shot.shotId === placement.shotId ? { ...shot, [field]: value } : shot),
      } : item),
    });
    const saved = await updateWorkingCut(current, cutId, { cut: update(cut, take.id) });
    projectRef.current = saved;
    onUpdateProject(saved);
    setChooseTakeFor(undefined);
    toast.success('Take placed in ' + (current.nodes[cutId]?.title ?? 'the cut'), undefined, 6000, {
      label: 'Undo',
      onClick: async () => {
        const latest = projectRef.current;
        const latestCut = latest.workingCutSequence?.cuts[cutId];
        const selected = latestCut?.scenes.find(item => item.sceneId === scene.sceneId)?.shots.find(shot => shot.shotId === placement.shotId);
        if (!latestCut || selected?.[field] !== take.id) throw new Error('This placement changed after the take was selected.');
        onUpdateProject(await updateWorkingCut(latest, cutId, { cut: update(latestCut, prior) }));
      },
    });
  };

  // Build ReactFlow Nodes and Edges
  const computedFlow = useMemo(() => {
    const activeCutId = activeWorkingCutId(project);
    const cutScenes = workingCutScenes(project);
    const activeScenePlacement = new Map(cutScenes.map(scene => [scene.id, scene]));
    const focusedScene = project.nodes[selectedNodeId ?? '']?.sceneId;
    const flowNodes: Node[] = [];
    const flowEdges: Edge[] = [];

    // Calculate active lineage
    const activeSinkId =
      project.activeSinkNodeId ||
      Object.keys(project.nodes).find((id) => project.nodes[id].stage === 'assembly') ||
      '';
    const activeLineageList = getActiveLineageNodeIds(
      activeSinkId,
      project.nodes,
      project.edges || {}
    );
    const activeLineageSet = new Set(activeLineageList);

    const activeSceneIds = new Set(cutScenes.map(scene => scene.id));
    const selectedTakeIds = new Set(cutScenes
      .flatMap(scene => scene.shots?.flatMap(shot => [shot.videoTakeId, shot.threeDTakeId]) ?? []));
    if (project.activeScriptId) {
      const script = project.nodes[project.activeScriptId];
      activeLineageSet.add(project.activeScriptId);
      if (script?.parentId) {
        activeLineageSet.add(script.parentId);
        const ideaId = project.nodes[script.parentId]?.parentId;
        if (ideaId) activeLineageSet.add(ideaId);
      }
      for (const node of Object.values(project.nodes)) {
        if ((node.sceneId && activeSceneIds.has(node.sceneId)) || selectedTakeIds.has(node.id) ||
          (node.type === 'director.working_cut' && node.parentId === script?.id)) activeLineageSet.add(node.id);
      }
    }

    // 1. Version Nodes
    Object.values(project.nodes).forEach((node) => {
      const isActiveCut = Boolean(
        selectedTakeIds.has(node.id) || cutScenes.some(scene => scene.legacyVideoTakeId === node.id)
      );

      const stageKey = node.stage || 'ideation';
      const defaultX = STAGE_DEFAULT_X[stageKey] || 60;
      const defaultY = 120;
      const position = node.position || { x: defaultX, y: defaultY };
      const isNodeActiveLineage = activeLineageSet.size === 0 || activeLineageSet.has(node.id);
      const isPrevis =
        node.type === 'previs.threejs' ||
        node.stage === ('previs' as any) ||
        node.id.includes('previs');

      flowNodes.push({
        id: node.id,
        type: isPrevis ? 'previsThreeJs' : 'customVersion',
        position,
        draggable: toolMode !== 'pan',
        className: query ? (matchingNodeIds.has(node.id) ? 'graph-search-match' : 'graph-search-muted') : undefined,
        data: isPrevis
          ? {
              id: node.id,
              title: node.title,
              durationSec: node.plannedDurationSec ?? 3,
              modelEngine: node.modelEngine,
              modelName: node.modelName,
              onChangeEngine: (modelEngine: VersionNode['modelEngine']) => configureNode(node.id, { modelEngine, modelName: '' }),
              onGenerateLayout: async () => {
                const result = await apiJson<{ layout: unknown }>(`/api/projects/${project.id}/nodes/${node.id}/previs-layout`, { method: 'POST' });
                return result.layout;
              },
              sceneCode: (() => {
                const scene = project.scenes.find(item => item.id === node.sceneId);
                if (!scene) return undefined;
                const index = project.scenes.filter(item => item.scriptId === scene.scriptId).findIndex(item => item.id === scene.id);
                return (project.nodes[scene.scriptId ?? '']?.title.split(/\s+/).slice(0, 3).map(word => word[0]).join('').toUpperCase() || 'SC')
                  + ' · ' + String(index + 1).padStart(2, '0');
              })(),
              onEdit: () => handleToggleHud(node.id),
              onBranch: () => onBranchNode(node.id),
              onDuplicate: () => void duplicateNode(node.id),
              onDelete: () => project.workingCutSequence ? void reviewDeletion([node.id]).catch(() => {}) : handleDeleteNode(node.id),
              colorTag: node.colorTag,
              onColorTag: (color: VersionNode['colorTag']) => void handleColorTagNode(node.id, color),
              onVersion: jumpToNode,
              versions: Object.values(project.nodes).filter(item => item.id === node.id || item.versionOfId === node.id || item.id === node.versionOfId)
                .map(item => ({ id: item.id, label: item.title })),
              onSaveThreeTake: node.shotId ? async (take: unknown) => {
                const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.shotId}/three-takes`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(take),
                });
                const result = await response.json();
                if (response.ok && result.project) {
                  onUpdateProject(result.project);
                  toast.success('Editable 3D take saved');
                }
              } : undefined,
              initialMoveType:
                node.shotContextOverrides?.cameraMovement?.toLowerCase().includes('orbit')
                  ? 'orbit'
                  : node.shotContextOverrides?.cameraMovement?.toLowerCase().includes('crane')
                  ? 'crane'
                  : 'push_in',
              isSelected: selectedNodeId === node.id,
              onSelect: onSelectNode,
              onAnimaticRendered: (nodeId: string, videoUrl: string) => {
                const updatedNodes = {
                  ...project.nodes,
                  [nodeId]: {
                    ...project.nodes[nodeId],
                    artifacts: {
                      ...project.nodes[nodeId]?.artifacts,
                      mediaUrl: videoUrl,
                    },
                  },
                };
                onUpdateProject({ ...project, nodes: updatedNodes });
              },
            }
          : {
              node,
              onChangeEngine: ['ideation', 'script'].includes(node.stage)
                ? (modelEngine: VersionNode['modelEngine']) => configureNode(node.id, { modelEngine, modelName: '' }) : undefined,
              onChangeWorkflow: ['shot', 'assets'].includes(node.stage)
                ? (comfyWorkflowId: string) => configureNode(node.id, { comfyWorkflowId }) : undefined,
              projectId: project.id,
              isActiveCut,
              isSelected: selectedNodeId === node.id || edgeInfo?.sourceId === node.id || edgeInfo?.targetId === node.id,
              isHudOpen: activeHudId === node.id,
              isDimmed: focusedScene ? node.sceneId !== focusedScene : !isNodeActiveLineage,
              sceneCode: node.sceneId ? (() => {
                const scene = project.scenes.find(item => item.id === node.sceneId);
                if (!scene) return undefined;
                const branch = project.nodes[scene.scriptId ?? '']?.title ?? 'Scene';
                const code = branch.split(/\s+/).filter(Boolean).slice(0, 3).map(word => word[0].toUpperCase()).join('');
                const index = project.scenes.filter(item => item.scriptId === scene.scriptId).findIndex(item => item.id === scene.id);
                return code + ' · ' + String(index + 1).padStart(2, '0');
              })() : undefined,
              versions: node.type === 'direction.mood' || node.type === 'direction.look'
                ? ((node.artifacts.metadata?.options ?? []) as DirectionOption[]).map(option => ({
                  id: option.title, label: option.title, status: option.title === node.artifacts.metadata?.selected ? 'Selected' : undefined,
                }))
                : Object.values(project.nodes).filter(candidate => {
                const root = (item: VersionNode) => {
                  let current = item;
                  const seen = new Set<string>();
                  while (current.versionOfId && project.nodes[current.versionOfId] && !seen.has(current.id)) {
                    seen.add(current.id);
                    current = project.nodes[current.versionOfId];
                  }
                  return current.id;
                };
                return candidate.id === node.id || (candidate.stage === node.stage &&
                  (root(candidate) === root(node) || ((node.stage === 'story' || node.stage === 'script') && candidate.parentId === node.parentId)));
              }).map(candidate => ({ id: candidate.id, label: candidate.title, status: candidate.id === activeCutId || candidate.id === project.activeScriptId ? 'Active' : selectedTakeIds.has(candidate.id) ? 'In cut' : undefined })),
              onSelectVersion: async (id: string) => {
                if (node.type === 'direction.mood' || node.type === 'direction.look') {
                  const selected = node.artifacts.metadata?.selected;
                  if (selected === id) return;
                  const select = async (value: string) => {
                    const current = projectRef.current;
                    const response = await apiFetch(`/api/projects/${current.id}/direction/${node.id}`, {
                      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ revision: current.revision ?? 0, selected: value }),
                    });
                    if (!response.ok) return false;
                    const next = (await response.json()).project;
                    projectRef.current = next;
                    onUpdateProject(next);
                    return true;
                  };
                  if (await select(id)) toast.success('Direction updated', undefined, 6000, {
                    label: 'Undo', onClick: async () => {
                      if (selected && projectRef.current.nodes[node.id]?.artifacts.metadata?.selected === id) await select(selected);
                    },
                  });
                  return;
                }
                const candidate = project.nodes[id];
                if (project.workingCutSequence?.cuts[id]) {
                  onUpdateProject(await updateWorkingCut(project, id, { activate: true }));
                } else if (candidate.stage === 'story' || candidate.stage === 'script') {
                  const response = await apiFetch(`/api/projects/${project.id}`, {
                    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ revision: project.revision ?? 0, ...(candidate.stage === 'story' ? { activeStoryId: id } : { activeScriptId: id }) }),
                  });
                  const result = await response.json();
                  if (response.ok) {
                    const beforeStory = project.activeStoryId;
                    const beforeScript = project.activeScriptId;
                    const beforeCut = activeWorkingCutId(project);
                    onUpdateProject(result.project);
                    if (beforeCut || beforeStory || beforeScript) toast.success('Selection changed', undefined, 6000, {
                      label: 'Undo', onClick: async () => {
                        const latest = projectRef.current;
                        if (latest.activeScriptId !== result.project.activeScriptId || latest.activeStoryId !== result.project.activeStoryId ||
                            activeWorkingCutId(latest) !== activeWorkingCutId(result.project)) return;
                        if (beforeCut && latest.workingCutSequence?.cuts[beforeCut]) {
                          onUpdateProject(await updateWorkingCut(latest, beforeCut, { activate: true }));
                          return;
                        }
                        const restore = await apiFetch(`/api/projects/${latest.id}`, {
                          method: 'PATCH', headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ revision: latest.revision ?? 0, ...(beforeScript ? { activeScriptId: beforeScript } : { activeStoryId: beforeStory }) }),
                        });
                        if (restore.ok) onUpdateProject((await restore.json()).project);
                      },
                    });
                  }
                }
                jumpToNode(id);
              },
              onSelect: onSelectNode,
              onToggleHud: handleToggleHud,
              onBranch: (id: string) => {
                if (project.workingCutSequence?.cuts[id]) {
                  setCutVariantSource(id); setCutVariantTitle(''); setEdgeError('');
                } else onBranchNode(id);
              },
              onDelete: project.workingCutSequence ? (id: string) => void reviewDeletion([id]).catch(() => {}) : handleDeleteNode,
              onDuplicate: node.type === 'director.working_cut' ? undefined : () => void duplicateNode(node.id),
              onRename: handleRenameNode,
              onColorTag: handleColorTagNode,
              onSetActiveCut,
              allowLegacyCut: !project.workingCutSequence,
              fps: project.fps,
              onFocusShot: jumpToNode,
              shotRows: node.stage === 'scene' ? (activeScenePlacement.get(node.sceneId ?? '')?.shots ?? []).map(shot => ({
                id: shot.shotId, title: project.nodes[shot.shotId]?.title ?? 'Shot', duration: shot.durationSec,
                covered: Boolean(shot.videoTakeId || shot.threeDTakeId),
                outdated: Boolean(project.nodes[shot.videoTakeId ?? '']?.isStale || project.nodes[shot.threeDTakeId ?? '']?.isStale),
              })) : undefined,
              onPreview: node.stage === 'scene' && node.sceneId && activeScenePlacement.get(node.sceneId)?.shots?.some(shot => shot.videoTakeId || shot.threeDTakeId)
                ? () => onTimelineRequest?.({ sceneId: node.sceneId, play: true })
                : (node.stage === 'footage' || node.stage === 'motion') && (node.artifacts.mediaUrl || node.type === 'take.threejs')
                  ? () => { setPreviewTakeId(node.id); setPreviewPlaying(false); }
                  : node.stage === 'shot' ? () => {
                    const shot = activeScenePlacement.get(node.sceneId ?? '')?.shots?.find(item => item.shotId === node.id);
                    const preferred = localStorage.getItem('shotgraph-preview:' + project.id) === 'three' ? shot?.threeDTakeId : shot?.videoTakeId;
                    const takeId = preferred ?? shot?.videoTakeId ?? shot?.threeDTakeId;
                    if (takeId) { setPreviewTakeId(takeId); setPreviewPlaying(false); }
                    else toast.info('Choose a Take for this Shot first.');
                  } : undefined,
              jobLabel: (() => {
                const job = projectJobs.find(item => item.nodeId === node.id);
                return job && !project.nodes['node_comfy_' + job.id] ? describeJob(job) : undefined;
              })(),
              onReuseTake: node.shotId && (node.stage === 'footage' || node.stage === 'motion') &&
                (node.artifacts.mediaUrl || node.type === 'take.threejs') ? () => { setEdgeError(''); setReuseTake(node.id); } : undefined,
              onChooseTake: project.workingCutSequence && node.stage === 'shot' ? () => setChooseTakeFor(node.id) : undefined,
              onUseTake: project.workingCutSequence && node.shotId && (node.type === 'take.threejs' || node.artifacts.mediaUrl) &&
                  (node.stage === 'footage' || node.stage === 'motion') ? () => void applyTake(node).catch(() => {}) : undefined,
              onMediaDrop,
              onResyncStale: handleResyncStale,
              onResize: handleResizeNode,
              onAutoAddNextStage: handleAutoAddNextStage,
            },
      });
    });

    // 2. Edges
    if (project.edges && Object.keys(project.edges).length > 0) {
      Object.values(project.edges).forEach((edge) => {
        const sourceNode = project.nodes[edge.sourceNodeId];
        const targetNode = project.nodes[edge.targetNodeId];
        if (!sourceNode || !targetNode) return;

        const isBothActive = focusedScene ? sourceNode.sceneId === focusedScene || targetNode.sceneId === focusedScene :
          activeLineageSet.has(edge.sourceNodeId) && activeLineageSet.has(edge.targetNodeId);

        const strokeColor = isBothActive ? 'var(--text-muted)' : 'var(--border-control)';
        const strokeWidth = isBothActive ? 2.5 : 1.5;
        const opacity = isBothActive ? 1 : 0.35;

        flowEdges.push({
          id: edge.id,
          source: edge.sourceNodeId,
          ...(edge.type === 'direction_mood' || edge.type === 'direction_look' ? {
            label: edge.type === 'direction_mood' ? 'Mood' : 'Visual Look',
            labelBgPadding: [5, 3], labelBgBorderRadius: 3,
            labelStyle: { fill: 'var(--text-primary)' },
            labelBgStyle: { fill: 'var(--bg-surface)' },
            data: { relationship: edge.type === 'direction_mood' ? 'Mood reference' : 'Visual Look reference' },
            reconnectable: false,
          } : {}),
          sourceHandle: edge.sourcePortId,
          target: edge.targetNodeId,
          targetHandle: edge.targetPortId,
          animated: isBothActive,
          style: {
            stroke: strokeColor,
            strokeWidth,
            opacity,
            ...(edge.type === 'asset_binding' || edge.type?.startsWith('direction_') ? { strokeDasharray: '5 4' } : {}),
          },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: strokeColor,
          },
        });
      });
    }
    {
      // Ownership links and shared references may coexist with explicit dependencies.
      Object.values(project.nodes).forEach((node) => {
        if (node.parentId && project.nodes[node.parentId] &&
          !Object.values(project.edges ?? {}).some((edge) => edge.sourceNodeId === node.parentId && edge.targetNodeId === node.id)) {
          const isBothActive = focusedScene ? node.sceneId === focusedScene :
            activeLineageSet.has(node.parentId) && activeLineageSet.has(node.id);
          flowEdges.push({
            id: `e-${node.parentId}-${node.id}`,
            reconnectable: Boolean(project.workingCutSequence && node.stage === 'shot') ? 'source' : false,
            data: { relationship: 'Ownership', shotId: node.stage === 'shot' ? node.id : undefined },
            source: node.parentId,
            target: node.id,
            animated: isBothActive,
            style: {
              stroke: isBothActive ? '#38BDF8' : 'var(--border-subtle)',
              strokeDasharray: node.versionOfId === node.parentId ? '5 4' : undefined,
              strokeWidth: isBothActive ? 2.5 : 1.5,
              opacity: isBothActive ? 1 : 0.35,
            },
            markerEnd: {
              type: MarkerType.ArrowClosed,
              color: isBothActive ? '#38BDF8' : 'var(--border-subtle)',
            },
          });
        }

        // Bound Subject Anchor edges (Violet)
        if (node.boundSubjectAnchorIds && node.boundSubjectAnchorIds.length > 0) {
          for (const anchorId of node.boundSubjectAnchorIds) {
            const anchorNode = Object.values(project.nodes).find(
              (n) => n.stage === 'assets' && (n.subjectAnchorId === anchorId || n.id === anchorId)
            );
            if (anchorNode && anchorNode.id !== node.id) {
              flowEdges.push({
                id: `edge-anchor-${anchorNode.id}-${node.id}`,
                source: anchorNode.id,
                target: node.id,
                style: {
                  stroke: '#8B5CF6',
                  strokeWidth: 1.5,
                  strokeDasharray: '4 4',
                },
              });
            }
          }
        }
      });
    }

    for (const cut of Object.values(project.nodes).filter((node) => node.type === 'director.working_cut')) {
      for (const scene of Object.values(project.nodes).filter((node) =>
        node.stage === 'scene' && (project.workingCutSequence
          ? project.workingCutSequence.cuts[cut.id]?.scenes.some(item => item.sceneId === node.sceneId)
          : node.parentId === cut.parentId))) {
        flowEdges.push({
          id: `scene-in-${cut.id}-${scene.id}`,
          source: cut.id, target: scene.id,
          reconnectable: false,
          data: { relationship: 'Cut membership' },
          style: { stroke: focusedScene === scene.sceneId ? 'var(--text-primary)' : 'var(--border-control)', strokeDasharray: '2 4' },
        });
      }
    }

    // 2. Sticky Notes Nodes
    (project.stickyNotes || []).forEach((note) => {
      flowNodes.push({
        id: note.id,
        type: 'stickyNote',
        position: note.position,
        draggable: toolMode !== 'pan',
        data: {
          id: note.id,
          text: note.text,
          color: note.color,
          onUpdateNote: handleUpdateStickyNote,
          onDeleteNote: handleDeleteStickyNote,
        },
      });
    });

    // 3. Asset Group Frame (if project has subject anchors)
    const subjectAnchors = project.subjectAnchors || [];
    if (subjectAnchors.length > 0) {
      const charCount = subjectAnchors.filter((a) => a.category === 'character').length;
      const prodCount = subjectAnchors.filter((a) => a.category === 'product' || a.category === 'prop').length;

      flowNodes.push({
        id: 'frame_asset_group_main',
        type: 'assetGroupFrame',
        position: { x: 780, y: 20 },
        draggable: toolMode !== 'pan',
        data: {
          id: 'frame_asset_group_main',
          title: 'Hero Cast & Props Frame',
          assetCount: subjectAnchors.length,
          characterCount: charCount,
          productCount: prodCount,
          isSelected: selectedNodeId === 'frame_asset_group_main',
          onSelect: onSelectNode,
        },
      });
    }

    const ports = graphPorts(project, flowEdges);
    for (const node of flowNodes) if (ports.has(node.id)) node.data.ports = ports.get(node.id);
    return { nodes: flowNodes, edges: flowEdges };
  }, [
    project,
    selectedNodeId,
    edgeInfo,
    matchingNodeIds,
    query,
    projectJobs,
    activeHudId,
    toolMode,
    onSelectNode,
    handleToggleHud,
    onBranchNode,
    handleDeleteNode,
    handleRenameNode,
    handleColorTagNode,
    handleResyncStale,
    onSetActiveCut,
    onMediaDrop,
    handleResizeNode,
    handleAutoAddNextStage,
    configureNode,
    duplicateNode,
    handleUpdateStickyNote,
    handleDeleteStickyNote,
  ]);

  useEffect(() => {
    setNodes(previous => {
      const byId = new Map(previous.map(node => [node.id, node]));
      return computedFlow.nodes.map(node => {
        const existing = byId.get(node.id);
        return existing ? { ...node, selected: existing.selected, measured: existing.measured } : node;
      });
    });
    setEdges(computedFlow.edges);
  }, [computedFlow, setNodes, setEdges]);

  const canvasArea = useRef<HTMLDivElement>(null);

  const hudPosition = (nodeId: string) => {
    const area = canvasArea.current?.getBoundingClientRect();
    const active = nodes.find((node) => node.id === nodeId);
    if (!area || !active) return null;
    const width = Math.max(100, Math.min(370, area.width - 24));
    const height = Math.min(480, area.height - 64);
    const x = active.position.x * viewport.zoom + viewport.x;
    const y = active.position.y * viewport.zoom + viewport.y;
    const right = x + (active.measured?.width ?? 320) * viewport.zoom + 52;
    const desiredLeft = right + width <= area.width - 12 ? right : x - width - 12;
    return {
      width, maxHeight: Math.max(100, height),
      left: Math.max(12, Math.min(desiredLeft, area.width - width - 12)),
      top: Math.max(52, Math.min(y, area.height - height - 12)),
    };
  };

  useEffect(() => {
    if (!selectedNodeId) return;
    if (justCreatedNode.current === selectedNodeId) {
      justCreatedNode.current = undefined;
      return;
    }
    const node = project.nodes[selectedNodeId];
    if (!node) return;
    if (node.stage !== 'scene' || !node.position) return;
    const area = canvasArea.current?.getBoundingClientRect();
    const { x, y, zoom } = getViewport();
    if (!area) return;
    const left = node.position.x * zoom + x;
    const top = node.position.y * zoom + y;
    if (zoom < 0.5 || left < 48 || top < 45 || left + 280 * zoom > area.width || top + 160 * zoom > area.height) {
      void setCenter(node.position.x + 230, node.position.y + 95, { zoom: 0.74, duration: 320 });
    }
  }, [selectedNodeId, getViewport, setCenter]);

  // Render HUD for a given node
  const renderFloatingHudForNode = (nodeId: string) => {
    const node = project.nodes[nodeId];
    if (!node) return null;

    const commonProps = {
      node,
      project,
      onUpdateProject,
      onMediaDrop,
      onClose: () => guardHudClose(nodeId, () => {
        setPendingTake(current => current?.nodeId === nodeId ? undefined : current);
        if (activeHudId === nodeId) setActiveHudId(null);
      }),
    };

    if (node.type === 'previs.threejs' || node.stage === 'previs') {
      const flow = nodes.find(item => item.id === nodeId);
      return flow ? <div key={node.id} className="p-2">
        <div className="flex justify-end"><Button size="sm" variant="quiet" onClick={commonProps.onClose}>Close</Button></div>
        <PrevisThreeJsNode data={{ ...flow.data, inspector: true, onSelect: undefined }} />
      </div> : null;
    }
    if (node.type === 'director.working_cut') return <WorkingCutHud key={node.id} {...commonProps} />;
    switch (node.stage) {
      case 'scene': {
        const scene = project.scenes.find((item) => item.id === node.sceneId);
        return scene ? <SceneFloatingHud key={project.workingCutSequence ? scene.id : scene.id + ':' + JSON.stringify(scene.shots)} {...commonProps} scene={scene} pendingTake={pendingTake?.nodeId === node.id ? pendingTake : undefined} /> : null;
      }
      case 'story':
      case 'ideation':
        return <IdeaFloatingHud key={node.id} {...commonProps} />;
      case 'taste':
        if (node.type === 'direction.mood' || node.type === 'direction.look') return <DirectionChoiceHud key={node.id} {...commonProps} />;
        return <TasteFloatingHud key={node.id} {...commonProps} />;
      case 'assets':
        return <div key={node.id}><AssetFloatingHud {...commonProps} /><DirectionPanel {...commonProps} /><ComfyGenerationPanel {...commonProps} /></div>;
      case 'script':
        return <div key={node.id}><ScriptFloatingHud {...commonProps} /><DirectionPanel {...commonProps} /></div>;
      case 'storyboard':
        return <StoryboardFloatingHud key={node.id} {...commonProps} />;
      case 'shot':
        return <div key={node.id}><ShotFloatingHud {...commonProps} /><DirectionPanel {...commonProps} /><ComfyGenerationPanel {...commonProps} /></div>;
      case 'footage':
      case 'motion':
        return <TakeFloatingHud key={node.id} {...commonProps} />;
      case 'vfx':
        return <div key={node.id}><CompositionFloatingHud {...commonProps} onOpenDaVinciExport={onOpenDaVinciExport} /><OverlayRenderPanel {...commonProps} /></div>;
      case 'assembly':
      case 'render':
        return (
          <CompositionFloatingHud
            key={node.id}
            {...commonProps}
            onOpenDaVinciExport={onOpenDaVinciExport}
          />
        );
      default:
        return <IdeaFloatingHud key={node.id} {...commonProps} />;
    }
  };

  useEffect(() => {
    const dismissOnOutside = (event: PointerEvent) => {
      if (event.button !== 0 || !(event.target instanceof Element)) return;
      const target = event.target;
      if (!target.closest('[data-canvas-actions]') && searchOpen && !nodeQuery.trim()) {
        setSearchOpen(false);
        setNodeQuery('');
      }
      if (target.closest('[role="dialog"], [role="alertdialog"], [role="menu"], [data-canvas-overlay], .studio-inspector')) return;
      const id = target.closest('.react-flow__node[data-id]')?.getAttribute('data-id');
      const isNodeAction = id && project.nodes[id] && target.closest('button, select, input, [role="button"]');
      if (isNodeAction) {
        if (selectedNodeId !== id) onSelectNode(id);
        return;
      }
      if (target.closest('[data-canvas-actions], [role="toolbar"], .react-flow__minimap, .react-flow__edge')) return;
      setContextMenu(null);
      setGrowthPicker(null);
      const finish = () => {
        if (activeHudId && activeHudId !== id) setActiveHudId(null);
        if (!id) {
          if (selectedNodeId) onSelectNode(null);
          setNodes(previous => previous.some(node => node.selected)
            ? previous.map(node => node.selected ? { ...node, selected: false } : node) : previous);
        } else if (project.nodes[id]) onSelectNode(id);
      };
      if (activeHudId && activeHudId !== id) {
        // Header dialogs manage their own confirmation. Keep a dirty editor intact behind them.
        if (target.closest('[data-preserve-canvas-draft]') &&
            [...hudDrafts.current.get(activeHudId)?.values() ?? []].some(draft => draft.dirty())) return;
        guardHudClose(activeHudId, finish);
      }
      else finish();
    };
    document.addEventListener('pointerdown', dismissOnOutside, true);
    return () => document.removeEventListener('pointerdown', dismissOnOutside, true);
  }, [activeHudId, guardHudClose, nodeQuery, onSelectNode, project.nodes, searchOpen, selectedNodeId, setNodes]);

  const activeHudPosition = activeHudId ? hudPosition(activeHudId) : undefined;

  return (
    <div className="relative w-full h-full bg-app overflow-hidden select-none flex flex-col">
      {historyHost && createPortal(
        <div className="flex items-center gap-0.5" aria-label="Layout history" role="group">
          <Tooltip label="Undo auto-arrange"><IconButton size="icon-sm" label="Undo auto-arrange"
            disabled={layoutBusy || !layoutHistory.undo.length} onClick={() => void replayLayout('undo').catch(() => {})}><Undo2 /></IconButton></Tooltip>
          <Tooltip label="Redo auto-arrange"><IconButton size="icon-sm" label="Redo auto-arrange"
            disabled={layoutBusy || !layoutHistory.redo.length} onClick={() => void replayLayout('redo').catch(() => {})}><Redo2 /></IconButton></Tooltip>
        </div>, historyHost)}
      {/* FLOATING LEFT-SIDE VERTICAL TOOLBAR */}
      <FloatingCanvasToolbar
        toolMode={toolMode}
        onSetToolMode={setToolMode}
        onAddStickyNote={() => handleAddStickyNote()}
        onAddNode={(stage) => handleAddNode(stage)}
        onZoomIn={zoomIn}
        onZoomOut={zoomOut}
        onResetZoom={() => { void zoomTo(1, { duration: 180 }); }}
        onFitView={() => { void fitView({ duration: 600, padding: 0.16 }); }}
      />

      {/* Canvas Area */}
      <Dialog open={!!closeHudReview} onOpenChange={open => { if (!open && !savingHud) setCloseHudReview(undefined); }}>
        <DialogContent>
          <DialogTitle>Save editor changes?</DialogTitle>
          <DialogDescription>{project.nodes[closeHudReview?.id ?? '']?.title} has unsaved changes.</DialogDescription>
          <div className="flex flex-wrap gap-2">
            <Button loading={savingHud} onClick={async () => {
              if (!closeHudReview) return;
              setSavingHud(true);
              try {
                const dirty = [...hudDrafts.current.get(closeHudReview.id)?.values() ?? []].filter(draft => draft.dirty());
                for (const draft of dirty) if (!await draft.save()) return;
                closeHudReview.proceed();
                setCloseHudReview(undefined);
              } catch {} finally { setSavingHud(false); }
            }}>Save</Button>
            <Button variant="secondary" disabled={savingHud} onClick={() => { closeHudReview?.proceed(); setCloseHudReview(undefined); }}>Discard</Button>
            <Button variant="quiet" disabled={savingHud} onClick={() => setCloseHudReview(undefined)}>Stay</Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={!!developStory} onOpenChange={open => { if (!open && !generatingStory) closeDevelopStory(); }}>
        <DialogContent>
          <DialogTitle>Develop story</DialogTitle>
          <DialogDescription>Write a story or generate alternatives from the Idea brief.</DialogDescription>
          {generateStory ? <>
            <label className="grid gap-1 text-sm">Language engine
              <select value={storyEngine} onChange={event => setStoryEngine(event.target.value as typeof storyEngine)}
                className="rounded-md border border-control bg-card p-2">
                <option value="antigravity-cli">Antigravity</option>
                <option value="codex-cli">Codex CLI</option><option value="claude-cli">Claude Code</option><option value="ollama">Ollama</option>
              </select>
            </label>
            {storyError && <p role="alert" className="text-sm text-danger">{storyError}</p>}
            <div className="max-h-56 space-y-2 overflow-auto">
              {storyIdeas.map(option => <div key={option.title} className="space-y-1 rounded-md border border-subtle p-2">
                <strong>{option.title}</strong><p className="text-xs text-text-muted">{option.story}</p>
                <Button size="sm" variant="secondary" onClick={async () => {
                  if (!developStory) return;
                  await handleAddNode('story', developStory.point, developStory.nodeId, option);
                  closeDevelopStory();
                }}>Add story</Button>
              </div>)}
            </div>
            <Button loading={generatingStory} onClick={async () => {
              if (!developStory) return;
              const prompt = project.nodes[developStory.nodeId]?.prompt?.trim();
              if (!prompt) { setStoryError('Edit the Idea first and add a brief.'); return; }
              setGeneratingStory(true); setStoryError('');
              try {
                const response = await apiFetch('/api/ai/story-directions', {
                  method: 'POST', headers: { 'Content-Type': 'application/json' }, errorToast: false,
                  body: JSON.stringify({ prompt, duration: project.targetDurationSec, modelEngine: storyEngine, draftId: storyDraft.current }),
                });
                const data = await response.json();
                if (!response.ok) throw new Error(data.error);
                setStoryIdeas(data.directions);
              } catch (error) { setStoryError((error as Error).message); }
              finally { setGeneratingStory(false); }
            }}>{generatingStory ? 'Generating story ideas…' : 'Generate alternatives'}</Button>
          </> : <div className="flex gap-2">
            <Button onClick={() => { if (developStory) void handleAddNode('story', developStory.point, developStory.nodeId); closeDevelopStory(); }}>Write story</Button>
            <Button variant="secondary" onClick={() => setGenerateStory(true)}>Generate story</Button>
          </div>}
        </DialogContent>
      </Dialog>
      <Dialog open={!!deleteImpact} onOpenChange={open => { if (!open && !relationBusy) setDeleteImpact(undefined); }}>
        <DialogContent>
          <DialogTitle>Review graph deletion</DialogTitle>
          <DialogDescription>{deleteImpact?.nodes.length ?? 0} graph items and {deleteImpact?.edgeCount ?? 0} connections will be removed.</DialogDescription>
          <div className="max-h-56 space-y-2 overflow-auto text-sm">
            {deleteImpact?.nodes.map(node => <p key={node.id}>{node.title}</p>)}
            {deleteImpact?.cuts.length ? <p>Affected cuts: {deleteImpact.cuts.join(', ')}</p> : null}
            {deleteImpact?.retained.map(file => <p key={file.file}>Keep {file.file}{file.usedBy.length ? ' · Used by ' + file.usedBy.join(', ') : ''}</p>)}
          </div>
          {(deleteImpact?.blocker || deleteError) && <p role="alert" className="text-danger">{deleteImpact?.blocker || deleteError}</p>}
          <div className="flex flex-wrap gap-2">
            {(['remove', 'trash'] as const).map(action => <Button key={action} variant={action === 'trash' ? 'destructive' : 'secondary'}
              disabled={relationBusy || !!deleteImpact?.blocker || (action === 'trash' && !deleteImpact?.eligible.length)}
              onClick={async () => {
                if (!deleteImpact) return;
                setRelationBusy(true);
                try {
                  const response = await apiFetch(`/api/projects/${project.id}/graph-deletion`, {
                    method: 'POST', headers: { 'Content-Type': 'application/json' }, errorToast: false,
                    body: JSON.stringify({ nodeIds: deleteImpact.roots, revision: deleteImpact.revision, action }),
                  });
                  const result = await response.json();
                  if (!response.ok) throw new Error(result.error);
                  onUpdateProject(result.project);
                  setDeleteImpact(undefined);
                  if (result.failed?.length) toast.warning('Some media could not move to Trash: ' + result.failed.join(', '));
                } catch (error) { setDeleteError((error as Error).message); }
                finally { setRelationBusy(false); }
              }}>{action === 'trash' ? 'Remove and Trash eligible media' : 'Remove graph items only'}</Button>)}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={!!directionLink} onOpenChange={open => { if (!open) setDirectionLink(undefined); }}>
        <DialogContent>
          <DialogTitle>Replace direction connection?</DialogTitle>
          <DialogDescription>{project.nodes[directionLink?.sourceId ?? '']?.title} will supply direction to {project.nodes[directionLink?.scriptId ?? '']?.title}.</DialogDescription>
          <Button onClick={() => directionLink && void saveDirectionLink({ ...directionLink, replace: true }).catch(() => {})}>Replace connection</Button>
        </DialogContent>
      </Dialog>
      <Dialog open={!!upstreamReview} onOpenChange={open => { if (!open && !relationBusy) setUpstreamReview(undefined); }}>
        <DialogContent>
          <DialogTitle>Review upstream changes</DialogTitle>
          <DialogDescription>{project.nodes[upstreamReview?.nodeId ?? '']?.staleReason ?? 'Compare the saved generation inputs with the current plan.'}</DialogDescription>
          <div className="max-h-56 space-y-2 overflow-y-auto text-xs">
            {upstreamReview?.changes.map(change => <div key={change.field} className="rounded-md border border-subtle p-2">
              <strong>{change.field}</strong>
              <p className="break-words text-text-muted">Previously: {change.previous === undefined ? 'Not recorded' : JSON.stringify(change.previous)}</p>
              <p className="break-words">Now: {change.current === undefined ? 'None' : JSON.stringify(change.current)}</p>
            </div>)}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button loading={relationBusy} onClick={async () => {
              if (!upstreamReview) return;
              setRelationBusy(true);
              try {
                const response = await apiFetch(`/api/projects/${project.id}/nodes/${upstreamReview.shotId}/synthesize-prompt`, { method: 'POST' });
                if (response.ok) { onUpdateProject((await response.json()).project); setUpstreamReview(undefined); }
              } finally { setRelationBusy(false); }
            }}>Update planned prompt</Button>
            <Button variant="secondary" onClick={() => {
              if (!upstreamReview) return;
              jumpToNode(upstreamReview.shotId); openHud(upstreamReview.shotId); setUpstreamReview(undefined);
            }}>Open generation settings</Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={!!edgeInfo} onOpenChange={open => { if (!open) setEdgeInfo(undefined); }}>
        <DialogContent>
          <DialogTitle>{edgeInfo?.label}</DialogTitle>
          <DialogDescription>{edgeInfo?.source} → {edgeInfo?.target}</DialogDescription>
          {edgeInfo?.sceneNodeId && <Button onClick={() => {
            jumpToNode(edgeInfo.sceneNodeId!);
            document.querySelector<HTMLElement>('[aria-label="Timeline playhead"]')?.focus();
            setEdgeInfo(undefined);
          }}>Open in timeline</Button>}
          {edgeInfo?.asset && <Button variant="secondary" onClick={async () => {
            const response = await apiFetch(`/api/projects/${project.id}/asset-references/remove`, {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ...edgeInfo.asset, revision: project.revision ?? 0 }),
            });
            if (response.ok) { onUpdateProject((await response.json()).project); setEdgeInfo(undefined); }
          }}>Remove Asset reference</Button>}
          {edgeInfo?.direction && <Button variant="secondary" onClick={() => {
            if (edgeInfo.direction) void saveDirectionLink({ ...edgeInfo.direction, remove: true }).catch(() => {});
          }}>Remove reference</Button>}
          {edgeError && <p role="alert" className="text-danger">{edgeError}</p>}
        </DialogContent>
      </Dialog>
      <Dialog open={!!shotMove} onOpenChange={open => { if (!open && !relationBusy) setShotMove(undefined); }}>
        <DialogContent>
          <DialogTitle>Move Shot to another Scene</DialogTitle>
          <DialogDescription>{project.nodes[shotMove?.shotId ?? '']?.title} will move to {project.scenes.find(item => item.id === shotMove?.sceneId)?.name}. Its Takes stay with it. Remove the old placements and leave it unplaced.</DialogDescription>
          <ul className="text-sm">
            {Object.entries(project.workingCutSequence?.cuts ?? {}).filter(([, cut]) =>
              cut.scenes.some(item => item.shots.some(shot => shot.shotId === shotMove?.shotId)))
              .map(([id]) => <li key={id}>{project.nodes[id]?.title}</li>)}
          </ul>
          {edgeError && <p role="alert" className="text-danger">{edgeError}</p>}
          <Button loading={relationBusy} onClick={async () => {
            if (!shotMove) return;
            setRelationBusy(true);
            try {
              const result = await apiFetch(`/api/projects/${project.id}/shots/${shotMove.shotId}/move`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, errorToast: false,
                body: JSON.stringify({ sceneId: shotMove.sceneId, revision: project.revision ?? 0 }),
              });
              const data = await result.json();
              if (!result.ok) throw new Error(data.error);
              onUpdateProject(data.project);
              setShotMove(undefined);
            } catch (error) { setEdgeError((error as Error).message); }
            finally { setRelationBusy(false); }
          }}>Move Shot</Button>
        </DialogContent>
      </Dialog>
      <Dialog open={!!reuseTake} onOpenChange={open => { if (!open && !relationBusy) setReuseTake(undefined); }}>
        <DialogContent>
          <DialogTitle>Reuse Take in another Shot</DialogTitle>
          <DialogDescription>The destination gets its own Take and shares the existing media file.</DialogDescription>
          <div className="grid max-h-56 gap-1 overflow-y-auto">
            {Object.values(project.nodes).filter(node => node.stage === 'shot' && node.id !== project.nodes[reuseTake ?? '']?.shotId)
              .map(node => <Button key={node.id} variant="secondary" disabled={relationBusy} onClick={async () => {
                setRelationBusy(true);
                try {
                  const result = await apiFetch(`/api/projects/${project.id}/nodes/${reuseTake}/reuse-take`, {
                    method: 'POST', headers: { 'Content-Type': 'application/json' }, errorToast: false,
                    body: JSON.stringify({ shotId: node.id, revision: project.revision ?? 0 }),
                  });
                  const data = await result.json();
                  if (!result.ok) throw new Error(data.error);
                  onUpdateProject(data.project);
                  setReuseTake(undefined);
                } catch (error) { setEdgeError((error as Error).message); }
                finally { setRelationBusy(false); }
              }}>{node.title}</Button>)}
          </div>
          {edgeError && <p role="alert" className="text-danger">{edgeError}</p>}
        </DialogContent>
      </Dialog>
      <Dialog open={!!previewTakeId} onOpenChange={open => { if (!open) { setPreviewTakeId(undefined); setPreviewPlaying(false); } }}>
        <DialogContent>
          <DialogTitle>{project.nodes[previewTakeId ?? '']?.title}</DialogTitle>
          <DialogDescription>Source Take preview</DialogDescription>
          {previewTakeId && <TimelinePreview project={project} node={project.nodes[previewTakeId]} time={0}
            mode={project.nodes[previewTakeId]?.type === 'take.threejs' ? 'three' : 'video'}
            playing={previewPlaying} onPause={() => setPreviewPlaying(false)} safeAreas={false} />}
          {project.nodes[previewTakeId ?? '']?.type !== 'take.threejs' && <Button onClick={() => setPreviewPlaying(value => !value)}>
            {previewPlaying ? 'Pause' : 'Play'}
          </Button>}
        </DialogContent>
      </Dialog>
      <Dialog open={!!cutVariantSource} onOpenChange={open => { if (!open && !relationBusy) setCutVariantSource(undefined); }}>
        <DialogContent>
          <DialogTitle>Create Working Cut variant</DialogTitle>
          <DialogDescription>{project.nodes[cutVariantSource ?? '']?.title}</DialogDescription>
          <label className="grid gap-1 text-sm">Cut name<Input value={cutVariantTitle} onChange={event => setCutVariantTitle(event.target.value)} /></label>
          {edgeError && <p role="alert" className="text-danger">{edgeError}</p>}
          <div className="flex gap-2">{(['copy', 'empty'] as const).map(start => <Button key={start}
            variant={start === 'copy' ? 'primary' : 'secondary'} disabled={relationBusy || !cutVariantTitle.trim()} onClick={async () => {
              setRelationBusy(true);
              try {
                const response = await apiFetch(`/api/projects/${project.id}/working-cuts`, {
                  method: 'POST', headers: { 'Content-Type': 'application/json' }, errorToast: false,
                  body: JSON.stringify({ sourceId: cutVariantSource, revision: project.revision ?? 0, start, title: cutVariantTitle.trim() }),
                });
                const data = await response.json();
                if (!response.ok) throw new Error(data.error);
                onUpdateProject(data.project); setCutVariantSource(undefined);
              } catch (error) { setEdgeError((error as Error).message); }
              finally { setRelationBusy(false); }
            }}>{start === 'copy' ? 'Copy current cut' : 'Start empty'}</Button>)}</div>
        </DialogContent>
      </Dialog>
      <Dialog open={!!chooseTakeFor} onOpenChange={open => { if (!open) setChooseTakeFor(undefined); }}>
        <DialogContent>
          <DialogTitle>Choose take</DialogTitle>
          <DialogDescription>{project.nodes[activeWorkingCutId(project) ?? '']?.title ?? 'Active Working Cut'}</DialogDescription>
          <div className="grid gap-2">
            {Object.values(project.nodes).filter(take => take.shotId === chooseTakeFor &&
              (take.stage === 'footage' || take.stage === 'motion') && (take.artifacts.mediaUrl || take.type === 'take.threejs'))
              .map(take => <Button key={take.id} variant="secondary" onClick={() => void applyTake(take).catch(() => {})}>
                {take.title} · {take.type === 'take.threejs' ? 'Editable 3D' : 'Video'}{take.isStale ? ' · Out of date' : ''}
              </Button>)}
          </div>
        </DialogContent>
      </Dialog>
      <div ref={canvasArea} className="relative min-h-0 flex-1"
        onDragOverCapture={event => {
          if (event.dataTransfer.types.includes('application/x-shotgraph-note')) {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
          }
        }}
        onDropCapture={event => {
          if (!event.dataTransfer.types.includes('application/x-shotgraph-note')) return;
          event.preventDefault();
          event.stopPropagation();
          handleAddStickyNote(screenToFlowPosition({ x: event.clientX, y: event.clientY }));
        }}>
        <AgentCursorOverlay agents={agents} />
        <div data-canvas-actions aria-label="Canvas actions" role="group" className="absolute right-4 top-3 z-30 flex max-w-[calc(100%-5rem)] items-center gap-1">
          {searchOpen && <Input autoFocus aria-label="Find node" placeholder="Find node" value={nodeQuery}
            className="h-8 w-32 sm:w-44" onChange={event => setNodeQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Escape') { event.stopPropagation(); setNodeQuery(''); setSearchOpen(false); }
              if (event.key === 'Enter' && matchingNodeIds.size) jumpToNode(matchingNodeIds.values().next().value!);
            }} />}
          <Tooltip label={searchOpen ? 'Close search' : 'Find node'}><IconButton size="icon-sm"
            label={searchOpen ? 'Close search' : 'Find node'} aria-expanded={searchOpen}
            onClick={() => { if (searchOpen) setNodeQuery(''); setSearchOpen(!searchOpen); }}><Search /></IconButton></Tooltip>
          <ProjectJobs key={project.id} project={project} onJobs={setProjectJobs} onOpenNode={id => { jumpToNode(id); openHud(id); }} />
          {selectedGraphIds.length > 1 && <Button size="sm" variant="secondary" onClick={() => void reviewDeletion(selectedGraphIds).catch(() => {})}>Delete selected</Button>}
          <GraphLayoutActions onArrange={() => void handleBeautifyFlow().catch(() => {})} />
        </div>
        <ReactFlow
          onFocusCapture={event => {
            if (!(event.target instanceof Element && event.target.closest('button, input, select'))) return;
            const id = event.target.closest('.react-flow__node[data-id]')?.getAttribute('data-id');
            if (id && project.nodes[id] && selectedNodeId !== id) onSelectNode(id);
          }}
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onSelectionChange={({ nodes: selected }) => {
            const ids = selected.filter(node => project.nodes[node.id]).map(node => node.id);
            setSelectedGraphIds(previous => previous.length === ids.length && previous.every((id, i) => id === ids[i]) ? previous : ids);
          }}
          onEdgesChange={onEdgesChange}
          onNodeDragStop={handleNodeDragStop}
          onNodeDoubleClick={(event, node) => {
            if (project.nodes[node.id] && !(event.target instanceof Element && event.target.closest('button,input,select,.react-flow__handle,[role="menuitem"]'))) openHud(node.id);
          }}
          zoomOnDoubleClick={false}
          onPaneClick={() => { setContextMenu(null); setGrowthPicker(null); }}
          isValidConnection={connection => reconnectingShot.current
            ? connection.target === reconnectingShot.current && project.nodes[connection.source]?.stage === 'scene'
              && project.nodes[connection.source]?.sceneId !== project.nodes[connection.target]?.sceneId
            : isGraphConnectionValid(project, connection)}
          onReconnectStart={(_event, edge) => { reconnectingShot.current = edge.target; }}
          onReconnectEnd={() => { reconnectingShot.current = undefined; }}
          onConnect={handleConnect}
          onConnectEnd={handleConnectEnd}
          onEdgeClick={(_event, edge) => {
            setEdgeError('');
            const source = project.nodes[edge.source], target = project.nodes[edge.target];
            if (!source || !target) return;
            const cut = edge.data?.relationship === 'Cut membership';
            const membership = cut ? project.workingCutSequence?.cuts[source.id]?.scenes.findIndex(item => item.sceneId === target.sceneId) : undefined;
            setEdgeInfo({
              source: source.title, target: target.title,
              label: cut && membership !== undefined && membership >= 0 ? 'Cut membership · Scene ' + (membership + 1) :
                typeof edge.data?.relationship === 'string' ? edge.data.relationship : 'Reference',
              sceneNodeId: cut ? target.id : undefined,
              sourceId: source.id, targetId: target.id,
              asset: source.stage === 'assets' && target.stage === 'shot' ? { sourceId: source.id, shotId: target.id } : undefined,
              direction: project.edges?.[edge.id]?.type?.startsWith('direction_') ? { sourceId: source.id, scriptId: target.id } : undefined,
            });
          }}
          onReconnect={(edge, connection) => {
            const source = project.nodes[connection.source ?? ''], shot = project.nodes[edge.target];
            if (!project.workingCutSequence || source?.stage !== 'scene' || !source.sceneId ||
                shot?.stage !== 'shot' || source.sceneId === shot.sceneId || connection.target !== edge.target) {
              toast.warning('Reconnect the Shot to a different Scene.');
              return;
            }
            setEdgeError('');
            setShotMove({ shotId: shot.id, sceneId: source.sceneId });
          }}
          onPaneContextMenu={(event) => {
            event.preventDefault();
            const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });
            setContextMenu({ type: 'canvas', screenX: event.clientX, screenY: event.clientY, flowX: point.x, flowY: point.y });
          }}
          onNodeContextMenu={(event, node) => {
            event.preventDefault();
            event.stopPropagation();
            if (project.nodes[node.id]) onSelectNode(node.id);
            setContextMenu({ type: 'node', screenX: event.clientX, screenY: event.clientY, flowX: node.position.x, flowY: node.position.y, nodeId: node.id });
          }}
          fitView
          fitViewOptions={{ padding: .18, maxZoom: .85 }}
          style={{ position: 'absolute', inset: 0 }}
          minZoom={.35}
          maxZoom={1.75}
          panOnDrag={toolMode !== 'marquee'}
          selectionOnDrag={toolMode === 'marquee'}
          selectNodesOnDrag={toolMode === 'marquee'}
          className="bg-app canvas-dots"
        >
          <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="var(--dot-color)" />
          <DraggableGraphMinimap />
        </ReactFlow>
        {activeHudId && activeHudPosition && (
          <div key={activeHudId} role="region" aria-label="Selected node inspector" style={activeHudPosition}
            className="studio-inspector absolute z-40 overflow-y-auto pointer-events-auto bg-surface border border-subtle rounded-lg">
            <HudDraftContext.Provider value={registerFor(activeHudId)}>{renderFloatingHudForNode(activeHudId)}</HudDraftContext.Provider>
          </div>
        )}

        {/* CONTEXT MENUS (Canvas & Node) */}
        {contextMenu && (
          <div
            data-canvas-overlay
            style={{ left: Math.min(contextMenu.screenX, window.innerWidth - 232), top: Math.min(contextMenu.screenY, window.innerHeight - 230) }}
            onClick={(e) => e.stopPropagation()}
            className="fixed z-50 w-56 bg-surface border border-subtle rounded-2xl shadow-2xl p-1.5 space-y-1 animate-scale-in text-xs font-medium"
          >
            {contextMenu.type === 'canvas' ? (
              <>
                <div className="group/add relative">
                  <button type="button" className="w-full rounded p-2 text-left hover:bg-hover focus:bg-hover">Add node <span aria-hidden className="float-right">›</span></button>
                  <div className={`absolute top-0 hidden w-44 group-hover/add:block group-focus-within/add:block ${contextMenu.screenX > window.innerWidth - 435 ? 'right-full pr-1' : 'left-full pl-1'}`}>
                    <div className="rounded-lg border border-subtle bg-surface p-1">
                      {rootGraphTypes.map(item => <Button key={item.stage} variant="quiet" className="w-full justify-start"
                        onClick={() => {
                          void handleAddNode(item.stage, { x: contextMenu.flowX, y: contextMenu.flowY });
                          setContextMenu(null);
                        }}>{item.label}</Button>)}
                    </div>
                  </div>
                </div>
                <div className="h-[1px] bg-subtle my-1" />
                <button
                  onClick={() => {
                    handleAddStickyNote({ x: contextMenu.flowX, y: contextMenu.flowY });
                    setContextMenu(null);
                  }}
                  className="w-full flex items-center gap-2 p-2 rounded-xl text-text-primary hover:bg-card hover:text-accent-primary transition text-left"
                >
                  <StickyNote className="w-3.5 h-3.5 text-amber-400" />
                  <span>Add Sticky Note (N)</span>
                </button>
                <button
                  onClick={() => {
                    void handleBeautifyFlow().catch(() => {});
                    setContextMenu(null);
                  }}
                  className="w-full flex items-center gap-2 p-2 rounded-xl text-text-primary hover:bg-card hover:text-accent-primary transition text-left"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  <span>Auto-arrange</span>
                </button>
                {onOpenProjectSettings && (
                  <button
                    onClick={() => {
                      onOpenProjectSettings();
                      setContextMenu(null);
                    }}
                    className="w-full flex items-center gap-2 p-2 rounded-xl text-text-primary hover:bg-card hover:text-accent-primary transition text-left"
                  >
                    <Sliders className="w-3.5 h-3.5 text-text-muted" />
                    <span>Project Settings</span>
                  </button>
                )}
              </>
            ) : (
              <>
                <div className="text-[10px] font-bold text-text-muted px-2 py-1 uppercase truncate">
                  {project.nodes[contextMenu.nodeId ?? '']?.title ?? 'Node'}
                </div>
                {contextMenu.nodeId && (
                  <>
                    <button
                      onClick={() => {
                        const id = contextMenu.nodeId!;
                        if (project.workingCutSequence?.cuts[id]) {
                          setCutVariantSource(id); setCutVariantTitle(''); setEdgeError('');
                        } else onBranchNode(id);
                        setContextMenu(null);
                      }}
                      className="w-full flex items-center gap-2 p-2 rounded-xl text-text-primary hover:bg-card transition text-left"
                    >
                      <GitBranch className="w-3.5 h-3.5 text-sky-400" />
                      <span>Create variant</span>
                    </button>
                    {project.nodes[contextMenu.nodeId]?.type !== 'director.working_cut' && <Button variant="quiet" className="w-full justify-start"
                      onClick={() => { void duplicateNode(contextMenu.nodeId!); setContextMenu(null); }}>Duplicate node</Button>}
                    {!project.workingCutSequence && project.nodes[contextMenu.nodeId]?.sceneId && (
                      <button
                        onClick={() => {
                          const n = project.nodes[contextMenu.nodeId!];
                          if (n?.sceneId) onSetActiveCut(n.sceneId, n.id);
                          setContextMenu(null);
                        }}
                        className="w-full flex items-center gap-2 p-2 rounded-xl text-text-primary hover:bg-card transition text-left"
                      >
                        <Star className="w-3.5 h-3.5 text-amber-400" />
                        <span>Star as Active Cut</span>
                      </button>
                    )}
                    <button
                      onClick={() => {
                        handleResyncStale(contextMenu.nodeId!);
                        setContextMenu(null);
                      }}
                      className="w-full flex items-center gap-2 p-2 rounded-xl text-text-primary hover:bg-card transition text-left"
                    >
                      <RotateCw className="w-3.5 h-3.5 text-amber-400" />
                      <span>Review upstream changes</span>
                    </button>
                    <div className="h-[1px] bg-subtle my-1" />
                    <button
                      onClick={() => {
                        if (selectedGraphIds.length > 1 && selectedGraphIds.includes(contextMenu.nodeId!)) {
                          void reviewDeletion(selectedGraphIds).catch(() => {});
                        } else if (project.workingCutSequence) {
                          void reviewDeletion([contextMenu.nodeId!]).catch(() => {});
                        } else {
                          handleDeleteNode(contextMenu.nodeId!);
                        }
                        setContextMenu(null);
                      }}
                      className="w-full flex items-center gap-2 p-2 rounded-xl text-red-400 hover:bg-red-500/10 transition text-left"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete Version...</span>
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        )}

        {/* HANDLE-BASED TREE GROWTH PICKER (Triggered when dragging handle to empty canvas) */}
        {growthPicker && (
          <div data-canvas-overlay data-testid="canvas-node-drop-menu" style={{ left: Math.min(growthPicker.screenX, window.innerWidth - 184), top: Math.min(growthPicker.screenY, window.innerHeight - 96) }}
            className="fixed z-50 w-44 space-y-1 rounded-md border border-subtle bg-surface p-1">
            {(graphChildren[project.nodes[growthPicker.sourceNodeId]?.stage] ?? []).map(option => <Button key={option.stage}
              variant="quiet" className="w-full justify-start" onClick={() => {
                const point = { x: growthPicker.flowX, y: growthPicker.flowY };
                if (option.stage === 'story') {
                  setStoryEngine(nodeLanguageEngines.find(([id]) => id === project.nodes[growthPicker.sourceNodeId]?.modelEngine)?.[0] ?? 'antigravity-cli');
                  setDevelopStory({ nodeId: growthPicker.sourceNodeId, point });
                }
                else void handleAddNode(option.stage, point, growthPicker.sourceNodeId);
                setGrowthPicker(null);
              }}>{option.label}</Button>)}
          </div>
        )}
      </div>

      {/* NODE DELETION CONFIRMATION DIALOG (Studio / System Trash) */}
      {nodeToDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in"
          onClick={() => !isDeletingNode && setNodeToDelete(null)}
        >
          <div
            className="w-full max-w-md bg-surface border border-subtle rounded-2xl p-6 shadow-2xl space-y-4 animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-red-500/10 border border-red-500/20 flex items-center justify-center text-red-400">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-text-primary">Delete Node Version</h3>
                  <p className="text-xs text-text-muted">Choose removal method for DAG & local files</p>
                </div>
              </div>
              <button
                onClick={() => !isDeletingNode && setNodeToDelete(null)}
                className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-card transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Target Node Details Card */}
            <div className="p-3.5 rounded-xl bg-card border border-subtle space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-surface border border-subtle text-accent-primary">
                  {nodeToDelete.stage}
                </span>
                <span className="text-[11px] font-mono text-text-muted">
                  {nodeToDelete.versionLabel}
                </span>
              </div>
              <div className="text-xs font-bold text-text-primary truncate">
                {nodeToDelete.title}
              </div>

              {/* Media / File info if present */}
              {(nodeToDelete.artifacts?.mediaUrl ||
                nodeToDelete.artifacts?.audioUrl ||
                nodeToDelete.assetMetadata?.styleReferenceAssetUrl) && (
                <div className="pt-2 border-t border-subtle/60 text-[11px] font-mono text-text-muted space-y-1.5">
                  {nodeToDelete.artifacts?.mediaUrl && (
                    <div className="flex items-center gap-1.5 truncate text-amber-400/90">
                      <Video className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{nodeToDelete.artifacts.mediaUrl}</span>
                    </div>
                  )}
                  {nodeToDelete.artifacts?.audioUrl && (
                    <div className="flex items-center gap-1.5 truncate text-cyan-400/90">
                      <FileAudio className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{nodeToDelete.artifacts.audioUrl}</span>
                    </div>
                  )}
                  {nodeToDelete.assetMetadata?.styleReferenceAssetUrl && (
                    <div className="flex items-center gap-1.5 truncate text-purple-400/90">
                      <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{nodeToDelete.assetMetadata.styleReferenceAssetUrl}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Re-parenting notice */}
            <p className="text-xs text-text-muted leading-relaxed">
              Downstream child nodes in the DAG will be re-connected to this node's parent version automatically.
            </p>

            {/* Action Choices */}
            <div className="space-y-2 pt-1">
              <button
                onClick={() => handleConfirmDeleteNode(true)}
                disabled={isDeletingNode}
                className="w-full p-3 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-left transition flex items-center justify-between group disabled:opacity-50"
              >
                <div>
                  <div className="text-xs font-bold text-red-400 flex items-center gap-1.5">
                    {isDeletingNode ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    <span>Delete from System as Well (Move to Trash)</span>
                  </div>
                  <div className="text-[10px] text-text-muted mt-0.5">
                    Unlinks node and moves associated media/audio files to your Mac Trash.
                  </div>
                </div>
              </button>

              <button
                onClick={() => handleConfirmDeleteNode(false)}
                disabled={isDeletingNode}
                className="w-full p-3 rounded-xl bg-card hover:bg-subtle/50 border border-subtle text-left transition flex items-center justify-between group disabled:opacity-50"
              >
                <div>
                  <div className="text-xs font-bold text-text-primary flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-text-muted" />
                    <span>Remove Node from DAG Only</span>
                  </div>
                  <div className="text-[10px] text-text-muted mt-0.5">
                    Unlinks node and reconnects children. Generated media remains stored on disk.
                  </div>
                </div>
              </button>
            </div>

            {/* Footer Cancel */}
            <div className="flex justify-end pt-2 border-t border-subtle">
              <button
                onClick={() => setNodeToDelete(null)}
                disabled={isDeletingNode}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-text-muted hover:text-text-primary transition"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export const SpatialDirectorCanvas: React.FC<SpatialDirectorCanvasProps> = (props) => {
  return (
    <ReactFlowProvider>
      <SpatialDirectorCanvasInner {...props} />
    </ReactFlowProvider>
  );
};
