import { canvasFitMinZoom, defaultCanvasMinZoom } from "./graph/fitZoom";
import { createPanelPrevis } from "../../services/createPanelPrevis";
import { createAllScenes } from "../../services/createAllScenes";
import { ScreenplayNavigationContext, type InspectorPosition, type ScreenplayTarget } from './hud/ScreenplayNavigation';
import { timelineSummary } from '../../../../server/src/domain/timelineSummary';
import { effectiveShotAspectRatio } from '../../../../server/src/domain/aspectRatio';
import { availableVideoSource } from '../../../../server/src/domain/videoSources';
import {
  alignedSourceStart,
  type ActionAlignment,
  type GeneratedActionMark,
} from '../../../../server/src/domain/generationTiming';
import { ActiveTimelineContext } from "../timeline/activeTimeline";
import { useContext } from "react";
import {
  variantFamily,
  variantRoot,
  variantLabel,
} from "../../../../server/src/domain/variantFamilies";
import { useProjectEditor } from "../../services/projectEditing";
import { createPortal } from "react-dom";
import { InspectorHostContext } from "./inspectorHost";
import { IconButton } from "../ui/button";
import { Tooltip } from "../ui/tooltip";
import { Loader2, Search, Undo2, Redo2 } from "lucide-react";
import { DraggableGraphMinimap } from "./graph/DraggableGraphMinimap";
import { graphPorts, isGraphConnectionValid } from "./graph/graphPorts";
import { nodeLanguageEngines } from "./graph/GraphNodeControls";
import { TimelinePreview } from "../timeline/TimelinePreview";
import { HudDraftContext, type HudDraft } from "./graph/HudDraftContext";
import { graphChildren, rootGraphTypes } from "./graph/graphCreation";
import { DirectionChoiceHud } from "./hud/DirectionChoiceHud";
import { type ProjectJob } from "../activity/projectJobs";
import { indexShotTakes, jobForNode, nodeStatus, type ShotApproval } from "./graph/nodeStatus";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../ui/dialog";
import { Button } from "../ui/button";
import {
  arrangeGraphNodes,
  type GraphPosition,
} from "./graph/arrangeGraphNodes";
import { GraphLayoutActions } from "./graph/GraphLayoutActions";
import { Input } from "../ui/input";
import {
  activeWorkingCutId,
  updateWorkingCut,
  workingCutScenes,
  type TimelineRequest,
} from "./workingCuts";

import { SceneFloatingHud } from "./hud/SceneFloatingHud";
import { apiFetch, apiJson, projectRevision } from "../../services/api";
import React, {
  useMemo,
  useState,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import {
  ReactFlow,
  Background,
  Node,
  Edge,
  Connection,
  BackgroundVariant,
  MarkerType,
  useReactFlow,
  useNodesInitialized,
  useStore,
  useStoreApi,
  ReactFlowProvider,
  useNodesState,
  useEdgesState,
} from "@xyflow/react";
import { CustomVersionNode } from "../tree/CustomVersionNode.js";
import { StickyNoteNode, StickyColor } from "../tree/StickyNoteNode.js";
import {
  FloatingCanvasToolbar,
  CanvasToolMode,
} from "./FloatingCanvasToolbar.js";
import {
  FilmProject,
  VersionNode,
  GraphEdge,
  WorkspaceFocusMode,
  isStageInWorkspaceFocus,
} from "../../types.js";
import {
  wouldCreateCycle,
  getActiveLineageNodeIds,
} from "../../utils/graphTopology.js";
import { IdeaFloatingHud } from "./hud/IdeaFloatingHud.js";
import { VoiceFloatingHud } from "./hud/VoiceFloatingHud.js";
import { SoundFloatingHud } from "./hud/SoundFloatingHud.js";
import { StoryFloatingHud } from "./hud/StoryFloatingHud";
import { AssetPanel } from "../assets/AssetPanel.js";
import { ScriptFloatingHud } from "./hud/ScriptFloatingHud.js";
import { ShotFloatingHud, type ShotHudTab } from "./hud/ShotFloatingHud.js";
import { PrevisFloatingHud } from "./hud/PrevisFloatingHud.js";
import { VfxFloatingHud } from "./hud/VfxFloatingHud.js";
import { VideoFloatingHud } from "./hud/VideoFloatingHud.js";
import { MotionFloatingHud } from "./hud/MotionFloatingHud.js";
import { ExportFloatingHud } from "./hud/ExportFloatingHud.js";
import {
  Sparkles,
  Sliders,
  Trash2,
  GitBranch,
  StickyNote,
  RotateCw,
} from "lucide-react";
import { toast } from "../../services/toastService.js";
import { GenerationsPopover } from "../ui/generation-feedback.js";
import {
  InspectorPanel,
  INSPECTOR_DEFAULT_WIDTH,
  clampInspectorWidth,
  inspectorBreadcrumb,
  inspectorScrollBody,
} from "./InspectorPanel.js";

interface SpatialDirectorCanvasProps {
  project: FilmProject;
  selectedNodeId: string | null;
  workspaceFocus?: WorkspaceFocusMode;
  autoArrangeOnOpen?: boolean;
  onAutoArranged?: () => void;
  onSelectNode: (nodeId: string | null) => void;
  onBranchNode: (nodeId: string) => void;
  onTimelineRequest?: (request: TimelineRequest) => void;
  timelineSource?: { nodeId: string; beatId?: string };
  focusNodeRequest?: { projectId: string; nodeId: string; seq: number };
  projectJobs?: ProjectJob[];
  onUpdateProject: (updated: FilmProject) => void;
  onMediaDrop: (nodeId: string, file: File) => void;
  onOpenDaVinciExport?: () => void;
  historyHost?: HTMLElement | null;
  onOpenProjectSettings?: () => void;
}

const nodeTypes: Record<string, React.ComponentType<any>> = {
  customVersion: CustomVersionNode,
  stickyNote: StickyNoteNode,
  previsThreeJs: CustomVersionNode,
};

const STAGE_DEFAULT_X: Record<string, number> = {
  ideation: 60,
  taste: 60,
  script: 420,
  assets: 780,
  shot: 1320,
  previs: 1140,
  footage: 1500,
  motion_take: 1500,
  motion: 1900,
  vfx: 1860,
  assembly: 2220,
  export: 2580,
  render: 2580,
};

function computeMinimalPanIntoBounds({
  nodeLeft,
  nodeTop,
  nodeWidth,
  nodeHeight,
  boundsLeft,
  boundsTop,
  boundsRight,
  boundsBottom,
}: {
  nodeLeft: number;
  nodeTop: number;
  nodeWidth: number;
  nodeHeight: number;
  boundsLeft: number;
  boundsTop: number;
  boundsRight: number;
  boundsBottom: number;
}): { dx: number; dy: number } | null {
  const usableWidth = boundsRight - boundsLeft;
  const usableHeight = boundsBottom - boundsTop;
  if (usableWidth <= 0 || usableHeight <= 0) return null;

  const nodeRight = nodeLeft + nodeWidth;
  const nodeBottom = nodeTop + nodeHeight;

  let dx = 0;
  if (nodeWidth <= usableWidth) {
    if (nodeLeft < boundsLeft) dx = boundsLeft - nodeLeft;
    else if (nodeRight > boundsRight) dx = boundsRight - nodeRight;
  } else {
    if (nodeLeft > boundsLeft) dx = boundsLeft - nodeLeft;
    else if (nodeRight < boundsRight) dx = boundsRight - nodeRight;
  }

  let dy = 0;
  if (nodeHeight <= usableHeight) {
    if (nodeTop < boundsTop) dy = boundsTop - nodeTop;
    else if (nodeBottom > boundsBottom) dy = boundsBottom - nodeBottom;
  } else {
    if (nodeTop > boundsTop) dy = boundsTop - nodeTop;
    else if (nodeBottom < boundsBottom) dy = boundsBottom - nodeBottom;
  }

  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return null;
  return { dx, dy };
}

function SpatialDirectorCanvasInner({
  project,
  selectedNodeId,
  workspaceFocus = "all",
  autoArrangeOnOpen = false,
  onAutoArranged,
  onSelectNode,
  onBranchNode,
  onTimelineRequest,
  timelineSource,
  focusNodeRequest,
  projectJobs = [],
  onUpdateProject,
  onMediaDrop,
  onOpenDaVinciExport,
  onOpenProjectSettings,
  historyHost,
}: SpatialDirectorCanvasProps) {
  const {
    fitView,
    zoomIn,
    zoomOut,
    zoomTo,
    screenToFlowPosition,
    setCenter,
    setViewport,
    getViewport,
    getNode,
    getNodes,
    getNodesBounds,
    viewportInitialized,
  } = useReactFlow();

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const flowStore = useStoreApi();
  const nodesInitialized = useNodesInitialized();
  const viewportReady = useStore((state) => state.width > 0 && state.height > 0);
  const fitGraph = (padding: number, maxZoom = 1.75, duration = 0) => {
    const state = flowStore.getState();
    const visible = getNodes().filter(node =>
      !node.hidden && node.measured?.width && node.measured?.height,
    );
    if (!visible.length || !state.width || !state.height) return;
    const minZoom = canvasFitMinZoom(getNodesBounds(visible), state.width, state.height, padding);
    state.setMinZoom(minZoom);
    void fitView({ padding, minZoom, maxZoom, duration });
  };
  const initiallyFitProject = useRef<string | undefined>(undefined);
  const [arrangedPositions, setArrangedPositions] = useState<Record<string, GraphPosition>>();
  useEffect(() => {
    if (!viewportInitialized || !viewportReady || !nodesInitialized) return;
    if (arrangedPositions && Object.entries(arrangedPositions).every(([id, position]) => {
      const node = getNode(id);
      return node?.position.x === position.x && node.position.y === position.y;
    })) {
      setArrangedPositions(undefined);
      initiallyFitProject.current = project.id;
      fitGraph(0.18, 0.85);
    } else if (initiallyFitProject.current !== project.id) {
      initiallyFitProject.current = project.id;
      fitGraph(0.18, 0.85);
    }
  }, [arrangedPositions, nodes, nodesInitialized, project.id, viewportInitialized, viewportReady]);

  // Canvas tool mode (Select / Box select)
  const [toolMode, setToolMode] = useState<CanvasToolMode>("select");

  // Active in-place inspector panel node ID
  const [activeHudId, setActiveHudId] = useState<string | null>(null);
  const [inspectorPinned, setInspectorPinned] = useState(false);
  const [inspectorWidth, setInspectorWidth] = useState<number>(() => {
    try {
      const raw = window.localStorage.getItem("shotgraph.inspectorWidth");
      if (raw) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) return clampInspectorWidth(parsed);
      }
    } catch {
      // ignore storage errors
    }
    return INSPECTOR_DEFAULT_WIDTH;
  });
  const handleInspectorWidthChange = useCallback((next: number) => {
    const clamped = clampInspectorWidth(next);
    setInspectorWidth(clamped);
    try {
      window.localStorage.setItem("shotgraph.inspectorWidth", String(clamped));
    } catch {
      // ignore storage errors
    }
  }, []);
  useEffect(() => {
    if (!activeHudId) setInspectorPinned(false);
  }, [activeHudId]);
  // `seq` makes asking for the same tab again (after switching tabs by hand) take effect.
  const [focusHudTab, setFocusHudTab] = useState<{ nodeId: string; tab: string; seq: number }>();
  const inspectorRef = useRef<HTMLElement>(null);
  const inspectorHost = useContext(InspectorHostContext)?.host ?? null;
  const [focusedVoiceBeat, setFocusedVoiceBeat] = useState<{ nodeId: string; beatId: string }>();
  const [screenplayVisit, setScreenplayVisit] = useState<{
    target: ScreenplayTarget;
    originId: string;
    originStage: string;
    position: InspectorPosition;
    scrollTop: number;
  }>();
  const [inspectorReturn, setInspectorReturn] = useState<{
    nodeId: string; position: InspectorPosition; scrollTop: number;
  }>();


  const hudDrafts = useRef(new Map<string, Map<string, HudDraft>>());
  const hudRegisters = useRef(
    new Map<string, (key: string, draft: HudDraft | undefined) => void>(),
  );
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
  const [closeHudReview, setCloseHudReview] = useState<{
    id: string;
    proceed: () => void;
  }>();
  const [savingHud, setSavingHud] = useState(false);
  const [assetDrawerOpen, setAssetDrawerOpen] = useState(false);
  const [activeAssetId, setActiveAssetId] = useState<string | null>(null);
  const [hoveredAssetId, setHoveredAssetId] = useState<string | null>(null);

  const handleBindDroppedAsset = useCallback(
    async (targetNodeId: string, payload: { assetId?: string; assetIds?: string[] }) => {
      const target = project.nodes[targetNodeId];
      if (!target) return;
      const idsToBind = Array.from(
        new Set([
          ...(payload.assetId ? [payload.assetId] : []),
          ...(payload.assetIds ?? []),
        ]),
      );
      if (idsToBind.length === 0) return;
      const current = target.assetBindings ?? [];
      const nextBindings = [...current];
      for (const aid of idsToBind) {
        if (!nextBindings.some((b) => b.assetId === aid)) {
          nextBindings.push({ assetId: aid });
        }
      }
      const res = await apiFetch(`/api/projects/${project.id}/nodes/${targetNodeId}/asset-bindings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          revision: project.revision ?? 0,
          assetBindings: nextBindings,
        }),
      });
      const data = await res.json();
      if (res.ok && data.project) {
        onUpdateProject(data.project);
        toast.success(
          idsToBind.length > 1
            ? `Bound ${idsToBind.length} assets to ${target.title}`
            : `Bound asset to ${target.title}`,
        );
      }
    },
    [project.id, project.nodes, project.revision, onUpdateProject],
  );
  const guardHudClose = useCallback((id: string, proceed: () => void) => {
    const dirty = [...(hudDrafts.current.get(id)?.values() ?? [])].filter(
      (draft) => draft.dirty(),
    );
    if (dirty.length === 0) proceed();
    else if (dirty.some((draft) => draft.reviewOnClose)) setCloseHudReview({ id, proceed });
    else {
      void (async () => {
        try {
          for (const draft of dirty) {
            if (!(await draft.save())) {
              setCloseHudReview({ id, proceed });
              return;
            }
          }
          // Let draft baselines and refs reflect their acknowledged saves before closing.
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => resolve()),
          );
          if (
            [...(hudDrafts.current.get(id)?.values() ?? [])].some((draft) =>
              draft.dirty(),
            )
          )
            setCloseHudReview({ id, proceed });
          else proceed();
        } catch {
          setCloseHudReview({ id, proceed });
        }
      })();
    }
  }, []);
  const openHud = useCallback(
    (id: string, beatId?: string, afterOpen?: () => void, tab?: string) => {
      const show = () => {
        setFocusedVoiceBeat(beatId ? { nodeId: id, beatId } : undefined);
        setFocusHudTab((current) => (tab ? { nodeId: id, tab, seq: (current?.seq ?? 0) + 1 } : undefined));
        if (activeHudId !== id) {
          setScreenplayVisit(undefined);
          setInspectorReturn(undefined);
        }
        setActiveHudId(id);
        afterOpen?.();
      };
      if (activeHudId && activeHudId !== id) guardHudClose(activeHudId, show);
      else show();
    },
    [activeHudId, guardHudClose],
  );
  const lastTimelineSource = useRef(timelineSource);
  useEffect(() => {
    if (!timelineSource || lastTimelineSource.current === timelineSource) return;
    lastTimelineSource.current = timelineSource;
    const source = project.nodes[timelineSource.nodeId];
    if (!source) return;
    const owner = source.stage === "footage" && source.shotId ? project.nodes[source.shotId] : undefined;
    if (owner?.stage === "shot") openHud(owner.id, source.id, () => onSelectNode(owner.id));
    else openHud(timelineSource.nodeId, timelineSource.beatId, () => onSelectNode(timelineSource.nodeId));
  }, [timelineSource, project.nodes, openHud, onSelectNode]);

  const lastFocusRequest = useRef(focusNodeRequest);
  useEffect(() => {
    if (!focusNodeRequest || lastFocusRequest.current === focusNodeRequest) return;
    lastFocusRequest.current = focusNodeRequest;
    // A toast's Open can outlive its project; never focus a same-id node elsewhere.
    if (focusNodeRequest.projectId !== project.id) return;
    // jumpToNode opens the panel unless it is pinned; an explicit Open still wins over the pin.
    jumpToNode(focusNodeRequest.nodeId);
    if (inspectorPinned) handleOpenInPanel(focusNodeRequest.nodeId);
  });

  const openScreenplay = (target: ScreenplayTarget, position: InspectorPosition = {}) => {
    const origin = project.nodes[activeHudId ?? ''];
    if (!origin || project.nodes[target.scriptNodeId]?.stage !== 'script') return;
    const scrollTop = inspectorScrollBody(inspectorRef.current)?.scrollTop ?? 0;
    guardHudClose(origin.id, () => {
      setInspectorReturn(undefined);
      setScreenplayVisit({ target, position, scrollTop, originId: origin.id, originStage: origin.stage });
      setActiveHudId(target.scriptNodeId);
    });
  };

  const returnFromScreenplay = () => {
    if (!screenplayVisit || !activeHudId || !project.nodes[screenplayVisit.originId]) return;
    const { originId, position, scrollTop } = screenplayVisit;
    guardHudClose(activeHudId, () => {
      setScreenplayVisit(undefined);
      setInspectorReturn({ nodeId: originId, position, scrollTop });
      setActiveHudId(originId);
    });
  };

  useEffect(() => {
    if (!activeHudId) {
      setFocusedVoiceBeat(undefined);
      setFocusHudTab(undefined);
      setScreenplayVisit(undefined);
      setInspectorReturn(undefined);
    }
  }, [activeHudId]);

  useLayoutEffect(() => {
    if (!inspectorReturn || inspectorReturn.nodeId !== activeHudId) return;
    const body = inspectorScrollBody(inspectorRef.current);
    if (body) body.scrollTop = inspectorReturn.scrollTop;
  }, [activeHudId, inspectorReturn]);

  // Node deletion confirmation state
  const [deleteImpact, setDeleteImpact] = useState<{
    roots: string[];
    revision: number;
    nodes: { id: string; title: string }[];
    cuts: string[];
    retained: { file: string; usedBy: string[] }[];
    eligible: string[];
    edgeCount: number;
    blocker?: string;
  }>();
  const [deleteError, setDeleteError] = useState("");
  const [selectedGraphIds, setSelectedGraphIds] = useState<string[]>([]);
  const reviewDeletion = async (roots: string[]) => {
    const revision = project.revision ?? 0;
    const response = await apiFetch(
      `/api/projects/${project.id}/graph-deletion`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nodeIds: roots, revision, action: "preview" }),
      },
    );
    if (!response.ok) return;
    setDeleteError("");
    setDeleteImpact({ ...(await response.json()).impact, roots, revision });
  };

  // Context Menu State
  const [contextMenu, setContextMenu] = useState<{
    type: "canvas" | "node";
    screenX: number;
    screenY: number;
    flowX: number;
    flowY: number;
    nodeId?: string;
  } | null>(null);

  // Handle Growth Quick-Picker State (spawning downstream node on handle drag)
  const [developStory, setDevelopStory] = useState<{
    nodeId: string;
    point?: { x: number; y: number };
  }>();
  const [generateStory, setGenerateStory] = useState(false);
  const [storyEngine, setStoryEngine] =
    useState<(typeof nodeLanguageEngines)[number][0]>("antigravity-cli");
  const [storyIdeas, setStoryIdeas] = useState<
    { title: string; story: string }[]
  >([]);
  const [generatingStory, setGeneratingStory] = useState(false);
  const [storyError, setStoryError] = useState("");
  const storyDraft = useRef(crypto.randomUUID());
  const closeDevelopStory = () => {
    setDevelopStory(undefined);
    setGenerateStory(false);
    setStoryIdeas([]);
    setStoryError("");
  };
  const [growthPicker, setGrowthPicker] = useState<{
    sourceNodeId: string;
    screenX: number;
    screenY: number;
    flowX: number;
    flowY: number;
  } | null>(null);
  const [addingAllScenes, setAddingAllScenes] = useState(false);

  /** The card's "Open in panel" action: opens the node even when the panel is pinned. */
  const handleOpenInPanel = useCallback(
    (id: string, tab?: string) => {
      if (activeHudId === id && !tab) return;
      openHud(id, undefined, inspectorPinned ? () => setInspectorPinned(false) : undefined, tab);
    },
    [activeHudId, inspectorPinned, openHud],
  );

  // Escape key closes menus or active floating HUD or delete modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === "Escape") {
        if (contextMenu) {
          setContextMenu(null);
        } else if (growthPicker) {
          setGrowthPicker(null);
        } else if (activeHudId && !closeHudReview) {
          guardHudClose(activeHudId, () => setActiveHudId(null));
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeHudId, contextMenu, growthPicker, closeHudReview, guardHudClose]);

  // Inline rename node
  const handleRenameNode = useCallback(
    async (nodeId: string, newTitle: string) => {
      try {
        const res = await apiFetch(
          `/api/projects/${project.id}/nodes/${nodeId}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title: newTitle }),
          },
        );
        const data = await res.json();
        if (data.success && data.node) {
          onUpdateProject({
            ...project,
            nodes: {
              ...project.nodes,
              [nodeId]: data.node,
            },
          });
          toast.success("Renamed node");
        }
      } catch (err) {
        console.error("Failed to rename node:", err);
      }
    },
    [project, onUpdateProject],
  );

  // Color tag node
  const handleColorTagNode = useCallback(
    async (nodeId: string, colorTag: VersionNode["colorTag"]) => {
      try {
        const res = await apiFetch(
          `/api/projects/${project.id}/nodes/${nodeId}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ colorTag }),
          },
        );
        const data = await res.json();
        if (res.ok && data.project) {
          onUpdateProject(data.project);
          toast.success("Color tag updated");
        }
      } catch (err) {
        console.error("Failed to tag color:", err);
      }
    },
    [project.id, onUpdateProject],
  );

  const [upstreamReview, setUpstreamReview] = useState<{
    nodeId: string;
    shotId: string;
    changes: { field: string; previous?: unknown; current?: unknown }[];
    /** Planning nodes (scene, previs) have no generation plan to diff; the director confirms them. */
    manual?: boolean;
  }>();
  const handleResyncStale = useCallback(
    async (nodeId: string) => {
      const stage = project.nodes[nodeId]?.stage;
      if (stage === 'scene' || stage === 'previs') {
        setUpstreamReview({ nodeId, shotId: nodeId, changes: [], manual: true });
        return;
      }
      const response = await apiFetch(
        `/api/projects/${project.id}/nodes/${nodeId}/upstream-review`,
      );
      if (response.ok) {
        const { shotId, changes } = await response.json();
        setUpstreamReview({ nodeId, shotId, changes });
      }
    },
    [project.id, project.nodes],
  );

  const handleNodeDragStop = useCallback(
    async (_event: any, node: Node) => {
      // Check if it's a sticky note
      if (node.type === "stickyNote") {
        const updatedNotes = (project.stickyNotes || []).map((n) =>
          n.id === node.id ? { ...n, position: node.position } : n,
        );
        onUpdateProject({ ...project, stickyNotes: updatedNotes });
        try {
          await apiFetch(`/api/projects/${project.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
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
        const response = await apiFetch(
          `/api/projects/${project.id}/nodes/${node.id}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ position: node.position }),
          },
        );
        if (response.ok) onUpdateProject((await response.json()).project);
      } catch (err) {
        console.error("Failed to persist node position:", err);
      }
    },
    [project, onUpdateProject],
  );

  const availablePosition = useCallback(
    (point: { x: number; y: number }) => {
      const { x } = point;
      const occupied = getNodes();
      const free = (y: number) =>
        occupied.every(
          (node) =>
            x >= node.position.x + (node.measured?.width ?? 265) + 18 ||
            x + 360 <= node.position.x ||
            y >= node.position.y + (node.measured?.height ?? 160) + 18 ||
            // Reserve a full authoring card, including coverage and actions.
            y + 520 <= node.position.y,
        );
      if (free(point.y)) return point;
      for (let offset = 200; ; offset += 200) {
        if (free(point.y + offset)) return { x, y: point.y + offset };
        if (free(point.y - offset)) return { x, y: point.y - offset };
      }
    },
    [getNodes],
  );

  const justCreatedNode = useRef<string | undefined>(undefined);

  // Handle adding a new node to canvas
  const handleAddNode = useCallback(
    async (
      stage: string,
      customPos?: { x: number; y: number },
      parentId?: string,
      story?: {
        title: string;
        story: string;
        summary?: string;
        pitch?: string;
        payoff?: string;
        distinction?: string;
        characters?: Array<{ name: string; role: string }>;
      },
      initialTab?: string,
      planId?: string,
    ) => {
      const directionType =
        stage === "direction.mood" || stage === "direction.look"
          ? stage
          : undefined;
      const nodeStage = directionType ? "taste" : stage;
      const center =
        customPos ??
        availablePosition(
          screenToFlowPosition({
            x: window.innerWidth / 2,
            y: window.innerHeight / 2,
          }),
        );

      if (nodeStage === "voice") {
        if (!parentId || project.nodes[parentId]?.stage !== "scene") {
          toast.error("Open a Scene to create Voice.");
          return;
        }
        const result = await apiJson<{ node: VersionNode; project: FilmProject }>(
          `/api/projects/${project.id}/voice-nodes/scene`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              revision: projectRevision(project.id) || project.revision || 0,
              sceneNodeId: parentId,
            }),
          },
        );
        onUpdateProject(result.project);
        openHud(result.node.id);
        return;
      }

      if (nodeStage === "sound") {
        const parentNode = parentId ? project.nodes[parentId] : undefined;
        const result = await apiJson<{ node: VersionNode; project: FilmProject }>(
          `/api/projects/${project.id}/sound-nodes`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              revision: projectRevision(project.id) || project.revision || 0,
              ...(parentNode?.stage === "scene" ? { sceneNodeId: parentId } : {}),
              position: center,
            }),
          },
        );
        onUpdateProject(result.project);
        openHud(result.node.id);
        return;
      }

      const parent = parentId ? project.nodes[parentId] : undefined;
      const newId = `node_${stage}_${Math.random().toString(36).slice(2, 7)}`;
      const title =
        story?.title ??
        (directionType
          ? directionType === "direction.mood"
            ? "Mood"
            : "Visual Look"
          : stage === "export"
            ? "New Deliverable Master"
          : stage === "assembly"
            ? "New Video"
            : stage === "motion"
              ? "New Motion"
              : stage === "motion_take"
                ? "New Motion Take"
                : stage === "script"
                  ? "New Script"
                  : stage === "shot"
                    ? "New Shot Optics"
                    : stage === "assets"
                      ? "New Asset"
                      : stage === "footage"
                        ? "New Video Take"
                        : stage === "sound"
                          ? "New Sound"
                          : `New ${stage.charAt(0).toUpperCase() + stage.slice(1)}`);

      const newNode: VersionNode = {
        id: newId,
        parentId: parentId || null,
        sceneId: parent?.sceneId,
        shotId: parent?.stage === "shot" ? parent.id : parent?.shotId,
        stage: nodeStage as VersionNode["stage"],
        ...(directionType ? { type: directionType } : {}),
        ...(nodeStage === "export" ? { type: "sink.export" } : {}),
        ...(nodeStage === "motion" ? { type: "editor.motion" } : {}),
        ...(nodeStage === "motion_take" ? { type: "source.motion" } : {}),
        ...(nodeStage === "sound" ? { type: "source.audio" } : {}),
        versionLabel: "v1.0",
        title,
        modelEngine: parent?.modelEngine ?? "antigravity-cli",
        modelName: parent?.modelName,
        prompt: story?.summary || story?.pitch || story?.story || "",
        position: center,
        artifacts: story
          ? {
              textContent: story.story,
              ...(story.payoff ? { payoff: story.payoff } : {}),
              ...(story.distinction ? { distinction: story.distinction } : {}),
              ...(story.characters?.length ? { characters: story.characters } : {}),
              structure: "three_act",
              pacing: "fast_escalation",
            }
          : nodeStage === "story"
            ? { structure: "three_act", pacing: "fast_escalation" }
            : {},
        metadata: {
          createdAt: new Date().toISOString(),
          status: "idle",
        },
      };

      try {
        const response = await apiFetch(`/api/projects/${project.id}/nodes`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(stage === "shot" ? { stage, parentId, planId, position: center } : newNode),
        });
        const result = await response.json();
        if (response.ok && result.project) {
          onUpdateProject(result.project);
          justCreatedNode.current = result.node.id;
          if (stage === "shot") {
            openHud(result.node.id, undefined, undefined, initialTab);
          } else if (activeHudId) {
            guardHudClose(activeHudId, () => setActiveHudId(null));
          }
          if (stage !== "assembly") onSelectNode(result.node.id);
          toast.success(`Created ${result.node.title}`);
        }
      } catch {
        // apiFetch reports the server error.
      }
    },
    [
      project,
      onUpdateProject,
      onSelectNode,
      screenToFlowPosition,
      availablePosition,
      openHud,
      guardHudClose,
      activeHudId,
    ],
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
        const response = await apiFetch(
          `/api/projects/${project.id}/nodes/${nodeId}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ width }),
          },
        );
        if (response.ok) onUpdateProject((await response.json()).project);
      } catch {}
    },
    [project, onUpdateProject],
  );

  const configureNode = useCallback(
    async (nodeId: string, patch: Partial<VersionNode>) => {
      try {
        const response = await apiFetch(
          `/api/projects/${project.id}/nodes/${nodeId}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(patch),
          },
        );
        if (response.ok) onUpdateProject((await response.json()).project);
      } catch {}
    },
    [project.id, onUpdateProject],
  );

  const addPanelPrevis = useCallback(async (sceneNodeId: string, planId: string, point?: { x: number; y: number }) => {
    const scene = projectRef.current.nodes[sceneNodeId];
    const panel = scene?.shotList?.find(({ id }) => id === planId);
    if (!panel) return;
    try {
      const result = await createPanelPrevis(projectRef.current, scene, panel, point);
      onUpdateProject(result.project);
      openHud(result.node.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not create Previs for this shot plan.');
    }
  }, [onUpdateProject, openHud]);

  const handleAddAllScenes = useCallback(async (scriptNodeId: string) => {
    const scriptNode = projectRef.current.nodes[scriptNodeId];
    if (!scriptNode || addingAllScenes) return;
    setAddingAllScenes(true);
    try {
      const { created } = await createAllScenes(projectRef.current, scriptNode, onUpdateProject);
      if (created > 0) toast.success(`Added ${created} scene${created === 1 ? "" : "s"}`);
      else toast.info("All script scenes already have Scene nodes.");
      setGrowthPicker(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not add all scenes.");
    } finally {
      setAddingAllScenes(false);
    }
  }, [addingAllScenes, onUpdateProject]);

  // Handle auto-adding next stage node
  const handleAutoAddNextStage = useCallback(
    async (sourceNodeId: string, nextStage: string, planId?: string, initialTab?: string) => {
      for (const draft of hudDrafts.current.get(sourceNodeId)?.values() ?? []) {
        if (draft.dirty() && !await draft.save()) return;
      }
      const sourceNode = project.nodes[sourceNodeId];
      if (!sourceNode) return;
      const card = getNode(sourceNodeId);
      const origin = card?.position ??
        sourceNode.position ?? { x: 100, y: 120 };
      const point = availablePosition({
        x: origin.x + (card?.measured?.width ?? sourceNode.width ?? 265) + 56,
        y: origin.y,
      });
      if (sourceNode.stage === "scene" && ["shot", "previs"].includes(nextStage) && !planId) {
        openHud(sourceNodeId);
        return;
      }
      if (nextStage === "previs" && planId) {
        await addPanelPrevis(sourceNodeId, planId, point);
      } else if (nextStage === "story") {
        setStoryEngine(
          nodeLanguageEngines.find(
            ([id]) => id === sourceNode.modelEngine,
          )?.[0] ?? "antigravity-cli",
        );
        setDevelopStory({ nodeId: sourceNodeId, point });
      } else await handleAddNode(nextStage, point, sourceNodeId, undefined, initialTab, planId);
    },
    [project.nodes, handleAddNode, getNode, availablePosition, addPanelPrevis],
  );

  // Sticky Note Operations
  const handleAddStickyNote = useCallback(
    (position?: { x: number; y: number }) => {
      const center =
        position ??
        screenToFlowPosition({
          x: window.innerWidth / 2,
          y: window.innerHeight / 2,
        });
      const newNote = {
        id: `note_${Math.random().toString(36).slice(2, 7)}`,
        text: "## Note",
        color: "yellow" as StickyColor,
        isPinned: false,
        position:
          position ??
          availablePosition({ x: center.x - 120, y: center.y - 80 }),
      };
      const updatedNotes = [...(project.stickyNotes || []), newNote];
      onUpdateProject({ ...project, stickyNotes: updatedNotes });
      toast.success("Dropped sticky note on canvas");

      apiFetch(`/api/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stickyNotes: updatedNotes }),
      }).catch(() => {});
    },
    [project, onUpdateProject, screenToFlowPosition, availablePosition],
  );

  const handleUpdateStickyNote = useCallback(
    async (noteId: string, text: string, color: StickyColor) => {
      const current = projectRef.current;
      const updatedNotes = (current.stickyNotes || []).map((note) =>
        note.id === noteId ? { ...note, text, color } : note,
      );
      const response = await apiFetch(`/api/projects/${current.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stickyNotes: updatedNotes }),
      });
      const result = await response.json();
      projectRef.current = result.project;
      onUpdateProject(result.project);
      return true;
    },
    [onUpdateProject],
  );

  const handleDeleteStickyNote = useCallback(
    (noteId: string) => {
      const updatedNotes = (project.stickyNotes || []).filter(
        (n) => n.id !== noteId,
      );
      onUpdateProject({ ...project, stickyNotes: updatedNotes });
      toast.info("Sticky note deleted");

      apiFetch(`/api/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stickyNotes: updatedNotes }),
      }).catch(() => {});
    },
    [project, onUpdateProject],
  );

  // Beautify Flow Auto-Layout
  const [directionLink, setDirectionLink] = useState<{
    sourceId: string;
    targetId: string;
    remove?: boolean;
  }>();
  const saveDirectionLink = async (change: {
    sourceId: string;
    targetId: string;
    remove?: boolean;
    replace?: boolean;
  }) => {
    const latest = projectRef.current;
    const response = await apiFetch(
      `/api/projects/${latest.id}/direction-links`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...change, revision: latest.revision ?? 0 }),
      },
    );
    if (response.ok) {
      onUpdateProject((await response.json()).project);
      setDirectionLink(undefined);
      setEdgeInfo(undefined);
    }
  };
  type LayoutChange = {
    before: Record<string, GraphPosition>;
    after: Record<string, GraphPosition>;
  };
  const [layoutHistory, setLayoutHistory] = useState<{
    undo: LayoutChange[];
    redo: LayoutChange[];
  }>({ undo: [], redo: [] });
  const [searchOpen, setSearchOpen] = useState(false);
  const [nodeQuery, setNodeQuery] = useState("");
  const query = nodeQuery.trim().toLowerCase();
  const matchingNodeIds = useMemo(
    () =>
      new Set(
        query
          ? Object.values(project.nodes)
              .filter((node) =>
                (node.title + " " + node.stage).toLowerCase().includes(query),
              )
              .map((node) => node.id)
          : [],
      ),
    [project.nodes, query],
  );

  const [layoutBusy, setLayoutBusy] = useState(false);
  const saveLayout = async (positions: Record<string, GraphPosition>) => {
    const response = await apiFetch(
      `/api/projects/${project.id}/node-positions`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ positions, revision: project.revision ?? 0 }),
      },
    );
    const result = await response.json();
    if (!response.ok || !result.project) return false;
    onUpdateProject(result.project);
    return true;
  };
  const handleBeautifyFlow = async (options?: {
    silent?: boolean;
    allNodes?: boolean;
  }) => {
    if (layoutBusy) return;
    const graphNodes = nodes.filter((node) => project.nodes[node.id]);
    const selected = options?.allNodes
      ? []
      : graphNodes.filter((node) => node.selected);
    const moving = selected.length ? selected : graphNodes;
    if (!moving.length) return;
    const size = (node: Node) => ({
      width: node.measured?.width ?? project.nodes[node.id]?.width ?? 280,
      height: node.measured?.height ?? 170,
    });
    const orderByScene = new Map(
      workingCutScenes(project).map((scene, index) => [scene.id, index]),
    );
    const storedOrder = new Map(
      project.scenes.map((scene) => [scene.id, scene.order]),
    );
    const placements = workingCutScenes(project).flatMap(
      (scene) => scene.shots ?? [],
    );
    const orderByShot = new Map(
      workingCutScenes(project).flatMap(
        (scene) =>
          scene.shots?.map((shot, index) => [shot.shotId, index] as const) ??
          [],
      ),
    );
    const chosenTakes = new Set(
      placements.flatMap((shot) => [shot.videoTakeId]),
    );
    const order = (node: VersionNode) =>
      node.stage === "scene"
        ? (orderByScene.get(node.sceneId ?? "") ??
          1000 + (storedOrder.get(node.sceneId ?? "") ?? 0))
        : node.stage === "shot"
          ? (orderByShot.get(node.id) ?? 1000)
          : node.stage === "footage"
            ? chosenTakes.has(node.id)
              ? 0
              : 1000
            : node.stage === "assembly"
              ? 2000
              : 0;
    const ranks: Record<string, number> = {
      ideation: 0,
      story: 1,
      taste: 1,
      script: 2,
      scene: 3,
      assets: 3,
      previs: 5,
      shot: 6,
      motion_take: 7,
      motion: 8,
      footage: 7,
      voice: 3,
      voice_take: 4,
      sound: 7,
      vfx: 8,
      assembly: 9,
      render: 10,
    };
    const ordered = [...moving].sort(
      (a, b) => order(project.nodes[a.id]) - order(project.nodes[b.id]),
    );
    const movingIds = new Set(moving.map((node) => node.id));
    const fixed = nodes
      .filter((node) => !movingIds.has(node.id))
      .map((node) => ({ ...node.position, ...size(node) }));
    const origin = selected.length
      ? {
          x: Math.min(...selected.map((node) => node.position.x)),
          y: Math.min(...selected.map((node) => node.position.y)),
        }
      : { x: 0, y: 0 };
    const positions = arrangeGraphNodes(
      ordered.map((node) => {
        const version = project.nodes[node.id];
        return {
          id: node.id,
          parentId: version.parentId,
          column: ranks[version.stage] ?? 8,
          order: ["ideation", "story", "script"].includes(version.stage)
            ? -1
            : order(version),
          ...size(node),
        };
      }),
      fixed,
      origin,
    );
    const moved = Object.fromEntries(
      Object.entries(positions).filter(([id, position]) => {
        const current = graphNodes.find((node) => node.id === id)?.position;
        return !current || current.x !== position.x || current.y !== position.y;
      }),
    );
    if (!Object.keys(moved).length) return;
    setLayoutBusy(true);
    try {
      if (await saveLayout(moved)) {
        setArrangedPositions(moved);
        if (!options?.silent) {
          const before = Object.fromEntries(
            moving
              .filter((node) => moved[node.id])
              .map((node) => [node.id, node.position]),
          );
          setLayoutHistory((history) => ({
            undo: [...history.undo.slice(-19), { before, after: moved }],
            redo: [],
          }));
          toast.success("Graph arranged");
        }
      }
    } finally {
      setLayoutBusy(false);
    }
  };
  const initialAutoArrangeDone = useRef(false);
  useEffect(() => {
    if (!autoArrangeOnOpen || initialAutoArrangeDone.current || layoutBusy) {
      return;
    }
    const graphNodes = nodes.filter((node) => project.nodes[node.id]);
    if (!graphNodes.length) return;
    if (
      !graphNodes.every((node) => node.measured?.width && node.measured?.height)
    ) {
      return;
    }
    initialAutoArrangeDone.current = true;
    void handleBeautifyFlow({ silent: true, allNodes: true })
      .then(() => {
        onAutoArranged?.();
      })
      .catch(() => {});
  }, [autoArrangeOnOpen, layoutBusy, nodes, project.nodes]);
  const replayLayout = async (direction: "undo" | "redo") => {
    if (layoutBusy) return;
    const change = layoutHistory[direction].at(-1);
    if (!change) return;
    const expected = direction === "undo" ? change.after : change.before;
    if (
      Object.entries(expected).some(([id, position]) => {
        const current = project.nodes[id]?.position;
        return !current || current.x !== position.x || current.y !== position.y;
      })
    ) {
      toast.warning("This layout changed after it was saved.");
      return;
    }
    setLayoutBusy(true);
    try {
      if (
        await saveLayout(direction === "undo" ? change.before : change.after)
      ) {
        setLayoutHistory((history) =>
          direction === "undo"
            ? {
                undo: history.undo.slice(0, -1),
                redo: [...history.redo, change],
              }
            : {
                undo: [...history.undo, change],
                redo: history.redo.slice(0, -1),
              },
        );
      }
    } finally {
      setLayoutBusy(false);
    }
  };
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        document.querySelector('[aria-modal="true"]') ||
        (event.target instanceof HTMLElement &&
          event.target.closest(
            "input, textarea, select, button, [contenteditable]",
          ))
      )
        return;
      switch (event.key.toLowerCase()) {
        case "v":
          setToolMode("select");
          break;
        case "s":
          setToolMode("marquee");
          break;
        case "n":
          handleAddStickyNote();
          break;
        case "b":
          void handleBeautifyFlow().catch(() => {});
          break;
      }
    };
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  });
  const jumpToNode = (id: string) => {
    const node = getNode(id);
    const saved = project.nodes[id];
    if (!node && !saved) return;
    const position = node?.position ??
      saved.position ?? { x: STAGE_DEFAULT_X[saved.stage] ?? 60, y: 120 };
    void setCenter(
      position.x + (node?.measured?.width ?? saved?.width ?? 240) / 2,
      position.y + (node?.measured?.height ?? 140) / 2,
      { zoom: Math.max(0.65, getViewport().zoom), duration: 220 },
    );
    onSelectNode(id);
    if (saved && !inspectorPinned && activeHudId !== id) openHud(id);
  };

  // Handle direct typed wire connections
  const handleConnect = useCallback(
    (connection: Connection) => {
      if (
        !connection.source ||
        !connection.target ||
        !isGraphConnectionValid(project, connection)
      )
        return;
      if (connection.source === connection.target) {
        toast.error("Cannot connect node to itself");
        return;
      }

      const source = project.nodes[connection.source];
      const target = project.nodes[connection.target];

      if (source?.type === "asset.entity" && target?.type === "asset.group") {
        // Handled by standard edge creation with asset_member type
      }
      if (
        source?.type === "direction.mood" ||
        source?.type === "direction.look"
      ) {
        const allowedTargets = new Set(["ideation", "story", "script", "scene", "shot"]);
        if (!target || !allowedTargets.has(target.stage)) {
          toast.warning("Connect Mood & Tone or Visual Look to Idea, Story, Script, Scene, or Shot.");
          return;
        }
        const kind =
          source.type === "direction.mood"
            ? "direction_mood"
            : "direction_look";
        const existing = Object.values(project.edges ?? {}).find(
          (edge) => edge.targetNodeId === target.id && edge.type === kind,
        );
        const change = { sourceId: source.id, targetId: target.id };
        if (existing?.sourceNodeId === source.id) return;
        if (existing) setDirectionLink(change);
        else void saveDirectionLink(change).catch(() => {});
        return;
      }

      if (
        source?.type === "source.motion" &&
        target?.type === "editor.motion"
      ) {
        void apiJson<{ project: FilmProject }>(
          `/api/projects/${project.id}/nodes/${source.id}/use-in-motion`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              motionId: target.id,
              revision: project.revision ?? 0,
            }),
          },
        )
          .then((result) => onUpdateProject(result.project))
          .catch(() => {});
        return;
      }
      if (target?.type === "editor.video" && source && availableVideoSource(source)) {
        void apiJson<{ project: FilmProject }>(
          `/api/projects/${project.id}/nodes/${source.id}/use-in-video`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              videoId: target.id,
              revision: project.revision ?? 0,
            }),
          },
        )
          .then((result) => onUpdateProject(result.project))
          .catch(() => {});
        return;
      }

      if (target?.type === "editor.video" || target?.type === "editor.motion") {
        void apiJson<{ project: FilmProject }>(
          `/api/projects/${project.id}/timelines/${target.id}/place-source`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              revision: projectRevision(project.id) || project.revision || 0,
              sourceId: source.id,
              kind: "layer",
            }),
          },
        )
          .then((result) => onUpdateProject(result.project))
          .catch(() => {});
        return;
      }

      // 1. Cycle detection
      if (
        wouldCreateCycle(
          connection.source,
          connection.target,
          project.edges || {},
        )
      ) {
        toast.error(
          "Connection rejected: would create a circular dependency loop",
        );
        return;
      }

      // 3. Create explicit typed edge
      const edgeId = `edge_${connection.source}_${connection.target}_${Date.now()}`;
      const newEdge: GraphEdge = {
        id: edgeId,
        sourceNodeId: connection.source,
        sourcePortId: connection.sourceHandle || "out_primary",
        targetNodeId: connection.target,
        targetPortId: connection.targetHandle || "in_primary",
        type: "primary",
      };

      const updatedEdges = {
        ...(project.edges || {}),
        [edgeId]: newEdge,
      };

      void apiFetch(`/api/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          edges: updatedEdges,
          revision: project.revision ?? 0,
        }),
      })
        .then(async (response) => {
          const result = await response.json();
          if (response.ok && result.project) onUpdateProject(result.project);
        })
        .catch(() => {});
    },
    [project, onUpdateProject],
  );

  // Connect End Handle Growth Spawning (when handle is dropped on empty canvas)
  const handleConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, connectionState: any) => {
      if (
        !connectionState.isValid &&
        !connectionState.toNode &&
        connectionState.fromNode &&
        connectionState.fromHandle?.type === "source" &&
        graphChildren[project.nodes[connectionState.fromNode.id]?.stage]?.length
      ) {
        const pointer =
          "changedTouches" in event ? event.changedTouches[0] : event;
        if (!pointer) return;
        const flowPos = screenToFlowPosition({
          x: pointer.clientX,
          y: pointer.clientY,
        });
        setGrowthPicker({
          sourceNodeId: connectionState.fromNode.id,
          screenX: pointer.clientX,
          screenY: pointer.clientY,
          flowX: flowPos.x,
          flowY: flowPos.y,
        });
      }
    },
    [screenToFlowPosition, project.nodes],
  );

  // Card status inputs computed once per project change, not once per node.
  const takesByShot = useMemo(() => indexShotTakes(project), [project]);
  const [shotApprovals, setShotApprovals] = useState<Record<string, ShotApproval>>();
  useEffect(() => {
    const controller = new AbortController();
    void apiJson<{ approvals: Record<string, ShotApproval> }>(
      `/api/projects/${project.id}/shot-approvals`,
      { signal: controller.signal, errorToast: false },
    )
      .then((result) => { if (!controller.signal.aborted) setShotApprovals(result.approvals); })
      .catch(() => {});
    return () => controller.abort();
  }, [project.id, project.revision]);
  const statusContext = useMemo(() => ({ takesByShot, shotApprovals }), [takesByShot, shotApprovals]);
  const [previewTakeId, setPreviewTakeId] = useState<string>();
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [cutVariantSource, setCutVariantSource] = useState<string>();
  const [cutVariantTitle, setCutVariantTitle] = useState("");
  const [chooseTakeFor, setChooseTakeFor] = useState<string>();
  const [reuseTake, setReuseTake] = useState<string>();
  const [edgeInfo, setEdgeInfo] = useState<{
    source: string;
    target: string;
    label: string;
    sceneNodeId?: string;
    sourceId?: string;
    targetId?: string;
    asset?: { sourceId: string; shotId: string };
    direction?: { sourceId: string; targetId: string };
    voiceSource?: { sourceId: string; voiceId: string; fallbackText: string };
  }>();
  const [edgeError, setEdgeError] = useState("");
  const [relationBusy, setRelationBusy] = useState(false);
  const [pendingTake, setPendingTake] = useState<{
    nodeId: string;
    shotId: string;
    takeId: string;
  }>();
  const activeTimelineId = useContext(ActiveTimelineContext);
  const projectRef = useRef(project);
  projectRef.current = project;
  const projectEditor = useProjectEditor();
  const applyTake = async (take: VersionNode, placementId?: string, shorten = false) => {
    if (projectEditor && !(await projectEditor.save(async () => {}))) return;
    const current = await apiJson<FilmProject>(
      `/api/projects/${projectRef.current.id}`,
    );
    projectRef.current = current;
    const cutId = activeWorkingCutId(current);
    const cut = current.timelines[cutId ?? ""];
    const savedTake = current.nodes[take.id];
    if (!savedTake?.artifacts.mediaUrl || savedTake.videoTakeArchived) {
      toast.warning("Choose an available video take.");
      return;
    }
    const placements = cut?.sequence.filter(clip => clip.shotId === take.shotId) ?? [];
    if (cutId && cut && placements.length === 0 && !placementId) {
      const saved = await apiJson<{ project: FilmProject }>(`/api/projects/${current.id}/nodes/${take.id}/use-in-video`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoId: cutId, revision: current.revision }),
      });
      onUpdateProject(saved.project);
      return;
    }
    const placement = placementId ? placements.find(clip => clip.id === placementId) : placements.length === 1 ? placements[0] : undefined;
    if (!cutId || !cut || !placement) {
      toast.warning("Choose a timeline placement for this Shot.");
      return;
    }
    const prior = placement.sourceId;
    const duration = Number(savedTake.artifacts.metadata?.durationSec);
    const takeWithMarks = savedTake as typeof savedTake & {
      actionMarks?: GeneratedActionMark[];
      actionAlignment?: ActionAlignment;
    };
    const alignment = takeWithMarks.actionAlignment
      ? alignedSourceStart(
          takeWithMarks,
          placement.frames,
          cut.fps,
          Number.isFinite(duration) ? duration : placement.frames / cut.fps,
        )
      : undefined;
    const nextSourceStartSec = alignment?.aligned ? alignment.sourceStartSec : placement.sourceStartSec;
    const availableFrames = Number.isFinite(duration)
      ? Math.floor((duration - nextSourceStartSec) * cut.fps + 0.001)
      : placement.frames;
    if (availableFrames < 1 || (availableFrames < placement.frames && !shorten)) {
      toast.warning("This take is too short for the placement’s current trim.");
      return;
    }
    const update = (
      source: FilmProject["timelines"][string],
      value: string | undefined,
      frames: number,
      sourceStartSec: number,
    ) => ({
      ...source,
      sequence: source.sequence.map((clip) =>
        clip.id === placement.id ? { ...clip, sourceId: value, sourceStartSec, frames } : clip,
      ),
    });
    const replacementFrames = Math.min(availableFrames, placement.frames);
    const saved = await updateWorkingCut(current, cutId, {
      cut: update(cut, take.id, replacementFrames, nextSourceStartSec),
    });
    projectRef.current = saved;
    onUpdateProject(saved);
    setChooseTakeFor(undefined);
    const alignmentNote = alignment?.aligned && alignment.residualSec !== 0
      ? ` (clamped by ${Math.abs(alignment.residualSec).toFixed(2)}s)`
      : "";
    toast.success(`Take selected${alignmentNote}.`, undefined, 6000, {
      label: "Undo",
      onClick: async () => {
        const latest = projectRef.current,
          doc = latest.timelines[cutId];
        const selected = doc?.sequence.find(clip => clip.id === placement.id);
        if (
          selected?.sourceId !== take.id ||
          selected.frames !== replacementFrames ||
          Math.abs(selected.sourceStartSec - nextSourceStartSec) > 1e-4
        ) {
          throw new Error("This placement changed after selection.");
        }
        onUpdateProject(
          await updateWorkingCut(latest, cutId, {
            cut: update(doc, prior, placement.frames, placement.sourceStartSec),
          }),
        );
      },
    });
  };

  const startNodeVariant = async (id: string) => {
    if (["ideation", "shot"].includes(project.nodes[id]?.stage ?? "")) return;
    if (project.nodes[id]?.type !== "editor.video") {
      onBranchNode(id);
      return;
    }
    try {
      if (projectEditor && !(await projectEditor.save(async () => {}))) return;
      setCutVariantSource(id);
      setCutVariantTitle("");
      setEdgeError("");
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  const [variantTarget, setVariantTarget] = useState<{
    id: string;
    choices: { label: string; placementId?: string; consumerId?: string }[];
  }>();
  const activateVariant = async (
    id: string,
    target?: { placementId?: string; consumerId?: string },
  ) => {
    try {
      if (projectEditor && !(await projectEditor.save(async () => {}))) return;
      const current = projectRef.current;
      if (
        current.nodes[id]?.type === "source.motion" ||
        current.nodes[id]?.type === "editor.motion"
      ) {
        onSelectNode(id);
        return;
      }
      if (!target) {
        const node = current.nodes[id];
        const familyIds = new Set(
          variantFamily(current.nodes, id).map((n) => n.id),
        );
        const scenes = workingCutScenes(current);
        const placements = scenes.flatMap((scene) =>
          (scene.shots ?? [])
            .filter((shot) =>
              node.stage === "shot"
                ? familyIds.has(shot.shotId)
                : ["footage"].includes(node.stage) &&
                  shot.shotId === node.shotId,
            )
            .map((shot, index) => ({
              label: `${scene.name} · ${current.nodes[shot.shotId]?.title ?? "Shot"} · placement ${index + 1}`,
              placementId: shot.placementId,
            })),
        );
        const consumers = [
          ...new Set(
            Object.values(current.edges ?? {})
              .filter(
                (edge) =>
                  !edge.id.startsWith("assembly_usage:") &&
                  familyIds.has(edge.sourceNodeId) &&
                  !familyIds.has(edge.targetNodeId),
              )
              .map((edge) => edge.targetNodeId),
          ),
        ];
        if (placements.length > 1) {
          setVariantTarget({ id, choices: placements });
          return;
        }
        if (
          ![
            "story",
            "script",
            "scene",
            "shot",
            "footage",
            "motion",
            "assembly",
            "render",
          ].includes(node.stage) &&
          consumers.length
        ) {
          setVariantTarget({
            id,
            choices: consumers.map((consumerId) => ({
              consumerId,
              label: current.nodes[consumerId]?.title ?? consumerId,
            })),
          });
          return;
        }
        const cut = current.timelines[activeWorkingCutId(current) ?? ""];
        const layers = (cut?.layers ?? []).filter((layer) =>
          familyIds.has(layer.nodeId),
        );
        if (layers.length > 1) {
          setVariantTarget({
            id,
            choices: layers.map((layer, index) => ({
              placementId: layer.id,
              label: `Timeline placement ${index + 1}`,
            })),
          });
          return;
        }
      }
      const response = await apiFetch(
        `/api/projects/${current.id}/nodes/${id}/activate-variant`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            revision: projectRevision(current.id) || current.revision || 0,
            ...target,
          }),
        },
      );
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "Could not activate variant");
      setVariantTarget(undefined);
      projectRef.current = result.project;
      onUpdateProject(result.project);
      jumpToNode(id);
      toast.success("Variant selected");
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  // Build ReactFlow Nodes and Edges
  const computedFlow = useMemo(() => {
    const activeCutId = activeTimelineId ?? activeWorkingCutId(project);
    const cutScenes = workingCutScenes(project, activeCutId);
    const activeScenePlacement = new Map(
      cutScenes.map((scene) => [scene.id, scene]),
    );
    const focusedScene = project.nodes[selectedNodeId ?? ""]?.sceneId;
    const flowNodes: Node[] = [];
    const flowEdges: Edge[] = [];

    const scope = activeCutId ?? project.activeScriptId ?? "project";
    const familyOf = (id: string) => variantFamily(project.nodes, id);
    const familyActive = (id: string) => {
      const family = familyOf(id);
      const preferred =
        project.variantChoices?.[scope]?.[variantRoot(project.nodes, id)];
      const explicit = family.some((n) => n.id === preferred)
        ? preferred
        : undefined;
      if (project.nodes[id]?.stage === "previs") return id === (explicit ?? family[0]?.id);
      const used = family.filter(
        (n) =>
          Object.values(project.edges ?? {}).some(
            (edge) =>
              edge.sourceNodeId === n.id &&
              !edge.id.startsWith("assembly_usage:") &&
              edge.type &&
              edge.type !== "primary" &&
              (edge.targetNodeId === project.activeScriptId ||
                cutScenes.some(
                  (scene) =>
                    scene.id === project.nodes[edge.targetNodeId]?.sceneId,
                )),
          ) ||
          n.id === project.activeStoryId ||
          n.id === project.activeScriptId ||
          n.id === activeCutId ||
          cutScenes.some(
            (scene) =>
              (scene.id === n.sceneId && n.stage === "scene") ||
              scene.shots?.some(
                (shot) =>
                  shot.shotId === n.id ||
                  shot.videoTakeId === n.id ||
                  shot.layers?.some((layer) => layer.nodeId === n.id),
              ),
          ) ||
          project.timelines[activeCutId ?? ""]?.layers.some(
            (layer) => layer.nodeId === n.id,
          ),
      );
      return used.length
        ? used.some((n) => n.id === id)
        : id === (explicit ?? family[0]?.id);
    };
    const versionsOf = (id: string) =>
      familyOf(id).map((item, index) => ({
        id: item.id,
        label: (item.stage === "previs" ? variantLabel(index) : item.variantLabel ?? variantLabel(index)) + " · " + item.title,
        status: familyActive(item.id) ? "Active" : undefined,
      }));

    // Calculate active lineage
    const activeSinkId =
      activeTimelineId ||
      project.activeSinkNodeId ||
      Object.keys(project.nodes).find(
        (id) => project.nodes[id].stage === "assembly",
      ) ||
      "";
    const activeLineageList = getActiveLineageNodeIds(
      activeSinkId,
      project.nodes,
      project.edges || {},
    );
    const activeLineageSet = new Set(activeLineageList);

    const activeSceneIds = new Set(cutScenes.map((scene) => scene.id));
    const selectedTakeIds = new Set(
      cutScenes.flatMap(
        (scene) => scene.shots?.flatMap((shot) => [shot.videoTakeId]) ?? [],
      ),
    );
    if (project.activeScriptId) {
      const script = project.nodes[project.activeScriptId];
      activeLineageSet.add(project.activeScriptId);
      if (script?.parentId) {
        activeLineageSet.add(script.parentId);
        const ideaId = project.nodes[script.parentId]?.parentId;
        if (ideaId) activeLineageSet.add(ideaId);
      }
      for (const node of Object.values(project.nodes)) {
        if (
          (node.sceneId && activeSceneIds.has(node.sceneId)) ||
          selectedTakeIds.has(node.id) ||
          (node.type === "editor.video" && node.parentId === script?.id)
        )
          activeLineageSet.add(node.id);
      }
    }

    // 1. Version Nodes
    Object.values(project.nodes).forEach((node) => {
      if (node.editorialAudio || node.filmTimelineSource || (node.stage === "footage" && node.shotId)) return;
      const isActiveCut = Boolean(selectedTakeIds.has(node.id));

      const stageKey = node.stage || "ideation";
      const defaultX = STAGE_DEFAULT_X[stageKey] || 60;
      const defaultY = 120;
      const position = node.position || { x: defaultX, y: defaultY };
      const isNodeActiveLineage =
        activeLineageSet.size === 0 || activeLineageSet.has(node.id);

      flowNodes.push({
        id: node.id,
        type: "customVersion",
        position,
        draggable: true,
        className: query
          ? matchingNodeIds.has(node.id)
            ? "graph-search-match"
            : "graph-search-muted"
          : undefined,
        data: {
          node,
          onChangeWorkflow: ["shot", "assets"].includes(node.stage)
            ? (comfyWorkflowId: string) =>
                configureNode(node.id, { comfyWorkflowId })
            : undefined,
          projectId: project.id,
          projectAspectRatio: project.aspectRatio,
          effectiveAspectRatio: effectiveShotAspectRatio(node.shotContextOverrides?.aspectRatio ?? project.nodes[node.shotId ?? '']?.shotContextOverrides?.aspectRatio, project.aspectRatio),
          timelineSummary: timelineSummary(project, node.stage === 'export' ? node.parentId ?? Object.values(project.edges ?? {}).find(edge => edge.targetNodeId === node.id)?.sourceNodeId ?? '' : node.id),
          onChooseDirection: async (selected: string) => {
            const current = projectRef.current;
            const result = await apiJson<{ project: FilmProject }>(
              `/api/projects/${current.id}/direction/${node.id}`,
              {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  revision:
                    projectRevision(current.id) || current.revision || 0,
                  selected,
                  notes: current.nodes[node.id]?.direction?.notes ?? "",
                }),
              },
            );
            projectRef.current = result.project;
            onUpdateProject(result.project);
          },
          isActiveCut,
          isSelected:
            selectedNodeId === node.id ||
            edgeInfo?.sourceId === node.id ||
            edgeInfo?.targetId === node.id,
          isHudOpen: activeHudId === node.id,
          isDimmed:
            (focusedScene
              ? node.sceneId !== focusedScene
              : !isNodeActiveLineage) ||
            !isStageInWorkspaceFocus(node.stage, workspaceFocus),
          sceneCode: node.sceneId
            ? (() => {
                const scene = project.scenes.find(
                  (item) => item.id === node.sceneId,
                );
                if (!scene) return undefined;
                const branch =
                  project.nodes[scene.scriptId ?? ""]?.title ?? "Scene";
                const code = branch
                  .split(/\s+/)
                  .filter(Boolean)
                  .slice(0, 3)
                  .map((word) => word[0].toUpperCase())
                  .join("");
                const index = project.scenes
                  .filter((item) => item.scriptId === scene.scriptId)
                  .findIndex((item) => item.id === scene.id);
                return code + " · " + String(index + 1).padStart(2, "0");
              })()
            : undefined,
          versions: node.stage === "ideation" ? [] : versionsOf(node.id),
          hasVariants:
            node.stage !== "ideation" && familyOf(node.id).length > 1,
          variantStatus:
            node.stage !== "ideation" && familyOf(node.id).length > 1
              ? ((node.stage === 'previs' ? undefined : node.variantLabel) ??
                  variantLabel(
                    familyOf(node.id).findIndex((n) => n.id === node.id),
                  )) + (familyActive(node.id) ? " · Active" : "")
              : undefined,
          onSelectVersion: activateVariant,
          onSelect: onSelectNode,
          onToggleHud: handleOpenInPanel,
          onOpenVoice: node.stage === "voice" ? openHud : undefined,
          onBranch: (id: string) => void startNodeVariant(id),
          onDelete: (id: string) =>
            void reviewDeletion([id]).catch(() => {}),
          onRename: handleRenameNode,
          onColorTag: handleColorTagNode,
          fps: project.fps,
          sceneDurationSec: project.scenes.find(scene => scene.id === node.sceneId)?.targetDurationSec,
          ...(() => {
            if (node.stage !== "scene") return {};
            const scriptNode = node.parentId && project.nodes[node.parentId]?.stage === "script"
              ? project.nodes[node.parentId]
              : Object.values(project.nodes).find((n) => n.stage === "script");
            const scriptScenes = Array.isArray(scriptNode?.artifacts?.scenes)
              ? scriptNode.artifacts.scenes
              : [];
            const idx = scriptScenes.findIndex((s) => s.id === node.artifacts?.scriptSceneId);
            const linked = idx >= 0 ? scriptScenes[idx] : undefined;
            return {
              sceneIndexLabel: idx >= 0 ? `${idx + 1}/${scriptScenes.length}` : undefined,
              sceneSlugline: linked?.slugline,
              sceneObjective: linked?.objective,
            };
          })(),
          onFocusShot: jumpToNode,
          onOpenDaVinciExport,
          shotRows: node.stage === "scene" ? Object.values(project.nodes)
            .filter(shot => shot.stage === 'shot' && shot.sceneId === node.sceneId)
            .flatMap<{ id: string; placementId?: string; title: string; duration: number; placed: boolean; covered: boolean; outdated: boolean }>(shot => {
              const placements = activeScenePlacement.get(node.sceneId ?? '')?.shots.filter(item => item.shotId === shot.id) ?? [];
              return placements.length ? placements.map(item => ({ id: shot.id, placementId: item.placementId, title: shot.title,
                duration: item.durationSec, placed: true, covered: !!project.nodes[item.videoTakeId ?? '']?.artifacts.mediaUrl && !project.nodes[item.videoTakeId ?? '']?.isStale,
                outdated: !!project.nodes[item.videoTakeId ?? '']?.isStale })) : [{ id: shot.id, title: shot.title,
                duration: shot.plannedDurationSec ?? project.scenes.find(scene => scene.id === node.sceneId)?.targetDurationSec ?? 0,
                placed: false, covered: false, outdated: false }];
            }) : undefined,
          onPreview:
            node.stage === "scene" &&
            node.sceneId &&
            activeScenePlacement
              .get(node.sceneId)
              ?.shots?.some((shot) => shot.videoTakeId)
              ? () =>
                  onTimelineRequest?.({ sceneId: node.sceneId, play: true })
              : node.stage === "footage" && node.artifacts.mediaUrl
                ? () => {
                    setPreviewTakeId(node.id);
                    setPreviewPlaying(false);
                  }
                : node.stage === "shot"
                  ? () => {
                      const shot = activeScenePlacement
                        .get(node.sceneId ?? "")
                        ?.shots?.find((item) => item.shotId === node.id);
                      const preferred = shot?.videoTakeId;
                      const takeId = preferred ?? shot?.videoTakeId;
                      if (takeId) {
                        setPreviewTakeId(takeId);
                        setPreviewPlaying(false);
                      } else
                        toast.info("Choose a Take for this Shot first.");
                    }
                  : undefined,
          status: nodeStatus(project, node, jobForNode(project, projectJobs, node.id), statusContext),
          shotTakes: node.stage === "shot" ? (statusContext.takesByShot.get(node.id) ?? []) : undefined,
          onOpenInPanel: handleOpenInPanel,
          onReuseTake:
            node.shotId &&
            node.stage === "footage" &&
            node.artifacts.mediaUrl
              ? () => {
                  setEdgeError("");
                  setReuseTake(node.id);
                }
              : undefined,
          onChooseTake:
            node.stage === "shot"
              ? () => setChooseTakeFor(node.id)
              : undefined,
          onUseTake:
            project.timelines && node.shotId && node.stage === "footage"
              ? () => void applyTake(node).catch(() => {})
              : undefined,
          onMediaDrop,
          onResyncStale: handleResyncStale,
          onResize: handleResizeNode,
          onAutoAddNextStage: handleAutoAddNextStage,
          project,
          isAssetHighlighted: Boolean(
            hoveredAssetId && node.assetBindings?.some((b) => b.assetId === hoveredAssetId),
          ),
          onOpenAsset: (assetId: string) => setActiveAssetId(assetId),
          onBindDroppedAsset: (targetId: string, payload: { assetId?: string; assetIds?: string[] }) =>
            void handleBindDroppedAsset(targetId, payload),
        } satisfies React.ComponentProps<typeof CustomVersionNode>["data"],
      });
    });

    // 2. Edges
    if (project.edges && Object.keys(project.edges).length > 0) {
      Object.values(project.edges).forEach((edge) => {
        const sourceNode = project.nodes[edge.sourceNodeId];
        const targetNode = project.nodes[edge.targetNodeId];
        if (!sourceNode || !targetNode) return;
        if (
          (!edge.type || edge.type === "primary") &&
          familyOf(targetNode.id).length > 1 &&
          !familyActive(targetNode.id) &&
          familyOf(targetNode.id).some(
            (n) =>
              n.parentId === sourceNode.id || n.versionOfId === targetNode.id,
          )
        )
          return;

        const isBothActive = focusedScene
          ? sourceNode.sceneId === focusedScene ||
            targetNode.sceneId === focusedScene
          : activeLineageSet.has(edge.sourceNodeId) &&
            activeLineageSet.has(edge.targetNodeId);

        const strokeColor = isBothActive
          ? "var(--text-muted)"
          : "var(--border-control)";
        const strokeWidth = isBothActive ? 2.5 : 1.5;
        const opacity = isBothActive ? 1 : 0.35;

        flowEdges.push({
          id: edge.id,
          source: edge.sourceNodeId,
          ...(edge.type === "direction_mood" || edge.type === "direction_look"
            ? {
                label: edge.type === "direction_mood" ? "Mood" : "Visual Look",
                labelBgPadding: [5, 3],
                labelBgBorderRadius: 3,
                labelStyle: { fill: "var(--text-primary)" },
                labelBgStyle: { fill: "var(--bg-surface)" },
                data: {
                  relationship:
                    edge.type === "direction_mood"
                      ? "Mood reference"
                      : "Visual Look reference",
                },
                reconnectable: false,
              }
            : {}),
          reconnectable: false,
          sourceHandle: edge.sourcePortId,
          target: edge.targetNodeId,
          targetHandle: edge.targetPortId,
          animated: isBothActive,
          style: {
            stroke: strokeColor,
            strokeWidth,
            opacity,
            ...(edge.type?.startsWith("direction_")
              ? { strokeDasharray: "5 4" }
              : {}),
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
        if (
          familyActive(node.id) &&
          node.parentId &&
          project.nodes[node.parentId] &&
          !Object.values(project.edges ?? {}).some(
            (edge) =>
              edge.sourceNodeId === node.parentId &&
              edge.targetNodeId === node.id,
          )
        ) {
          const isBothActive = focusedScene
            ? node.sceneId === focusedScene
            : activeLineageSet.has(node.parentId) &&
              activeLineageSet.has(node.id);
          flowEdges.push({
            id: `e-${node.parentId}-${node.id}`,
            reconnectable: false,
            data: {
              relationship: "Ownership",
              shotId: node.stage === "shot" ? node.id : undefined,
            },
            source: node.parentId,
            target: node.id,
            animated: isBothActive,
            style: {
              stroke: isBothActive ? "#38BDF8" : "var(--border-subtle)",
              strokeDasharray:
                node.versionOfId === node.parentId ? "5 4" : undefined,
              strokeWidth: isBothActive ? 2.5 : 1.5,
              opacity: isBothActive ? 1 : 0.35,
            },
            markerEnd: {
              type: MarkerType.ArrowClosed,
              color: isBothActive ? "#38BDF8" : "var(--border-subtle)",
            },
          });
        }
      });
    }

    // 2. Sticky Notes Nodes
    (project.stickyNotes || []).forEach((note) => {
      flowNodes.push({
        id: note.id,
        type: "stickyNote",
        position: note.position,
        draggable: true,
        data: {
          id: note.id,
          text: note.text,
          color: note.color,
          onUpdateNote: handleUpdateStickyNote,
          onDeleteNote: handleDeleteStickyNote,
        },
      });
    });

    const seenFamilies = new Set<string>();
    for (const node of Object.values(project.nodes)) {
      if (node.stage === "ideation") continue;
      const family = familyOf(node.id);
      const key = family[0]?.id;
      if (family.length < 2 || seenFamilies.has(key)) continue;
      seenFamilies.add(key);
      const ordered = [...family].sort(
        (a, b) =>
          (a.position?.y ?? 0) - (b.position?.y ?? 0) ||
          a.id.localeCompare(b.id),
      );
      for (let i = 1; i < ordered.length; i++)
        flowEdges.push({
          id: `variant:${ordered[i - 1].id}:${ordered[i].id}`,
          source: ordered[i - 1].id,
          target: ordered[i].id,
          sourceHandle: "variant-out",
          targetHandle: "variant-in",
          reconnectable: false,
          deletable: false,
          data: { relationship: "Variants of the same item", variant: true },
          style: { stroke: "var(--text-muted)", strokeDasharray: "4 4" },
        });
    }
    const ports = graphPorts(
      project,
      flowEdges.filter((edge) => !edge.data?.variant),
    );
    for (const node of flowNodes)
      if (ports.has(node.id)) node.data.ports = ports.get(node.id);
    return { nodes: flowNodes, edges: flowEdges };
  }, [
    project,
    activeTimelineId,
    selectedNodeId,
    workspaceFocus,
    edgeInfo,
    matchingNodeIds,
    query,
    projectJobs,
    statusContext,
    activeHudId,
    toolMode,
    onSelectNode,
    handleOpenInPanel,
    openHud,
    onBranchNode,
    handleRenameNode,
    handleColorTagNode,
    handleResyncStale,
    onMediaDrop,
    handleResizeNode,
    handleAutoAddNextStage,
    configureNode,
    handleUpdateStickyNote,
    handleDeleteStickyNote,
  ]);

  const prevFocusRef = useRef<WorkspaceFocusMode>(workspaceFocus);
  useEffect(() => {
    if (prevFocusRef.current === workspaceFocus) return;
    prevFocusRef.current = workspaceFocus;
    const focusNodes =
      workspaceFocus === "all"
        ? getNodes()
        : getNodes().filter((n) => {
            const projNode = project.nodes[n.id];
            return projNode ? isStageInWorkspaceFocus(projNode.stage, workspaceFocus) : false;
          });
    if (focusNodes.length > 0) {
      void fitView({ nodes: focusNodes, duration: 220, padding: 0.2 });
    }
  }, [workspaceFocus, fitView, getNodes, project.nodes]);

  useEffect(() => {
    setNodes((previous) => {
      const byId = new Map(previous.map((node) => [node.id, node]));
      return computedFlow.nodes.map((node) => {
        const existing = byId.get(node.id);
        return existing
          ? {
              ...node,
              selected: existing.selected,
              measured: existing.measured,
            }
          : node;
      });
    });
    setEdges(computedFlow.edges);
  }, [computedFlow, setNodes, setEdges]);

  const canvasArea = useRef<HTMLDivElement>(null);

  const panNodeIntoView = useCallback((id: string) => {
    const savedNode = projectRef.current.nodes[id];
    if (!savedNode?.position) return;
    const area = canvasArea.current?.getBoundingClientRect();
    if (!area || area.width <= 0 || area.height <= 0) return;
    const flowNode = getNode(id);
    const nodeX = flowNode?.position.x ?? savedNode.position.x;
    const nodeY = flowNode?.position.y ?? savedNode.position.y;
    const nodeWidth =
      flowNode?.measured?.width ?? flowNode?.width ?? savedNode.width ?? 280;
    const nodeHeight =
      flowNode?.measured?.height ?? flowNode?.height ?? 160;
    const { x, y, zoom } = getViewport();
    const pan = computeMinimalPanIntoBounds({
      nodeLeft: nodeX * zoom + x,
      nodeTop: nodeY * zoom + y,
      nodeWidth: nodeWidth * zoom,
      nodeHeight: nodeHeight * zoom,
      boundsLeft: 56,
      boundsTop: 56,
      boundsRight: area.width - 16,
      boundsBottom: area.height - 16,
    });
    if (pan) {
      void setViewport(
        { x: x + pan.dx, y: y + pan.dy, zoom },
        { duration: 240 },
      );
    }
  }, [getNode, getViewport, setViewport]);

  useEffect(() => {
    if (!selectedNodeId) return;
    if (justCreatedNode.current === selectedNodeId) {
      justCreatedNode.current = undefined;
      return;
    }
    panNodeIntoView(selectedNodeId);
  }, [selectedNodeId, panNodeIntoView]);

  // Render HUD for a given node
  const renderFloatingHudForNode = (nodeId: string) => {
    const node = project.nodes[nodeId];
    if (!node) return null;

    const commonProps = {
      node,
      project,
      onUpdateProject,
      onMediaDrop,
      onOpenAsset: (assetId: string) => setActiveAssetId(assetId),
      onClose: () =>
        guardHudClose(nodeId, () => {
          setPendingTake((current) =>
            current?.nodeId === nodeId ? undefined : current,
          );
          if (activeHudId === nodeId) setActiveHudId(null);
        }),
    };

    if (node.type?.startsWith("assembly."))
      return (
        <div className="flex h-full min-h-0 w-full flex-col space-y-3 bg-surface p-3 text-sm text-text-primary">
          <header className="sticky top-0 z-20 -mx-3 -mt-3 flex items-center justify-between gap-2 border-b border-subtle bg-surface/95 px-3 py-2.5 backdrop-blur-xl">
            <h3 className="truncate font-semibold">{node.title}</h3>
          </header>
          {node.artifacts.textContent !== undefined && (
            <p className="whitespace-pre-wrap">{node.artifacts.textContent}</p>
          )}
          <p className="text-xs text-text-muted">
            Edit this content and its placement in the timeline.
          </p>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              onSelectNode(node.id);
              window.dispatchEvent(
                new CustomEvent("studio:assembly-select", { detail: node.id }),
              );
            }}
          >
            Show in timeline
          </Button>
        </div>
      );
    if (node.type === "gen.voice")
      return <VoiceFloatingHud key={node.id} {...commonProps}
        focusBeatId={focusedVoiceBeat?.nodeId === node.id ? focusedVoiceBeat.beatId : undefined} />;
    if (
      node.type === "source.voice" ||
      node.type === "source.audio" ||
      node.stage === "sound" ||
      node.stage === "voice_take"
    )
      return <SoundFloatingHud key={node.id} {...commonProps}
        focusItemId={focusedVoiceBeat?.nodeId === node.id ? focusedVoiceBeat.beatId : undefined} />;
    if (node.type === "source.motion" || node.type === "editor.motion")
      return (
        <MotionFloatingHud
          key={node.id}
          {...commonProps}
          onOpenEditor={() => { onSelectNode(node.id); commonProps.onClose(); }}
          onAutoAddNextStage={handleAutoAddNextStage}
        />
      );
    if (node.type === "sink.export")
      return (
        <ExportFloatingHud
          key={node.id}
          {...commonProps}
          onOpenDaVinciExport={onOpenDaVinciExport}
        />
      );
    if (node.type === "editor.video" || node.stage === "assembly")
      return (
        <VideoFloatingHud
          key={node.id}
          {...commonProps}
          onOpenDaVinciExport={onOpenDaVinciExport}
          onOpenTimeline={() => { onSelectNode(node.id); commonProps.onClose(); onTimelineRequest?.({ play: true }); }}
        />
      );
    switch (node.stage) {
      case "scene": {
        const scene = project.scenes.find(
          (item) => item.id === node.sceneId,
        ) ?? {
          id: node.sceneId || `scene_${node.id}`,
          name: node.title || "SCENE 01",
          order: 1,
          targetDurationSec: node.plannedDurationSec ?? 15,
        };
        return (
          <SceneFloatingHud
            key={node.id}
            onFocusNode={(id: string, tab?: string) => openHud(id, undefined, () => onSelectNode(id), tab)}
            focusPlanId={focusedVoiceBeat?.nodeId === node.id ? focusedVoiceBeat.beatId : undefined}
            {...commonProps}
            scene={scene}
            node={node}
            pendingTake={
              pendingTake?.nodeId === node.id ? pendingTake : undefined
            }
            onAutoAddNextStage={handleAutoAddNextStage}
            onTimelineRequest={onTimelineRequest}
          />
        );
      }
      case "story":
        return (
          <StoryFloatingHud
            key={node.id}
            {...commonProps}
            onAutoAddNextStage={handleAutoAddNextStage}
            onOpenAsset={(assetId) => setActiveAssetId(assetId)}
          />
        );
      case "ideation":
        return (
          <IdeaFloatingHud
            key={node.id}
            {...commonProps}
            onAutoAddNextStage={handleAutoAddNextStage}
          />
        );
      case "taste":
        return <DirectionChoiceHud key={node.id} {...commonProps} />;
      case 'script':
        return (
          <ScriptFloatingHud
            key={node.id}
            {...commonProps}
            onAutoAddNextStage={handleAutoAddNextStage}
          />
        );
      case 'shot':
        return <ShotFloatingHud key={node.id} {...commonProps} onApplyTake={applyTake} onOpenPrevis={id => openHud(id, undefined, () => onSelectNode(id))} onFocusNode={jumpToNode} initialTab={focusHudTab?.nodeId === node.id ? (focusHudTab.tab as ShotHudTab) : undefined} tabRequestId={focusHudTab?.nodeId === node.id ? focusHudTab.seq : undefined} focusTakeId={focusedVoiceBeat?.nodeId === node.id ? focusedVoiceBeat.beatId : undefined} />;
      case 'previs':
        return <PrevisFloatingHud key={node.id} {...commonProps} initialTab={focusHudTab?.nodeId === node.id ? focusHudTab.tab : undefined} tabRequestId={focusHudTab?.nodeId === node.id ? focusHudTab.seq : undefined} onCreateVariant={() => void startNodeVariant(node.id)} onFocusNode={(id: string, tab?: string) => openHud(id, undefined, () => onSelectNode(id), tab)} onAutoAddNextStage={handleAutoAddNextStage} />;
      case "vfx":
        return (
          <VfxFloatingHud
            key={node.id}
            {...commonProps}
            onAutoAddNextStage={handleAutoAddNextStage}
          />
        );
      case "motion_take":
      case "motion":
        return (
          <MotionFloatingHud
            key={node.id}
            {...commonProps}
            onOpenEditor={() => { onSelectNode(node.id); commonProps.onClose(); }}
            onAutoAddNextStage={handleAutoAddNextStage}
          />
        );

      case "export":
        return (
          <ExportFloatingHud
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
      if (
        !target.closest("[data-canvas-actions]") &&
        searchOpen &&
        !nodeQuery.trim()
      ) {
        setSearchOpen(false);
        setNodeQuery("");
      }
      if (
        target.closest(
          '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-canvas-overlay], .studio-inspector',
        )
      )
        return;
      if (
        !canvasArea.current?.contains(target) ||
        target.closest(".react-flow__handle")
      )
        return;
      const id = target
        .closest(".react-flow__node[data-id]")
        ?.getAttribute("data-id");
      const isNodeAction =
        id &&
        project.nodes[id] &&
        target.closest('button, select, input, [role="button"]');
      if (isNodeAction) {
        if (selectedNodeId !== id) onSelectNode(id);
        return;
      }
      if (
        target.closest(
          '[data-canvas-actions], [role="toolbar"], .react-flow__minimap, .react-flow__edge',
        )
      )
        return;
      setContextMenu(null);
      setGrowthPicker(null);
      if (!id) {
        if (selectedNodeId) onSelectNode(null);
        setNodes((previous) =>
          previous.some((node) => node.selected)
            ? previous.map((node) =>
                node.selected ? { ...node, selected: false } : node,
              )
            : previous,
        );
      }
    };
    document.addEventListener("pointerdown", dismissOnOutside, true);
    return () =>
      document.removeEventListener("pointerdown", dismissOnOutside, true);
  }, [
    nodeQuery,
    onSelectNode,
    project.nodes,
    searchOpen,
    selectedNodeId,
    setNodes,
  ]);

  const screenplayTarget = screenplayVisit?.target.scriptNodeId === activeHudId ? screenplayVisit?.target : undefined;

  return (
    <div className="relative w-full h-full bg-app overflow-hidden select-none flex flex-col">
      {historyHost &&
        createPortal(
          <div
            className="flex items-center gap-0.5"
            aria-label="Layout history"
            role="group"
          >
            <Tooltip label="Undo auto-arrange">
              <IconButton
                size="icon-sm"
                label="Undo auto-arrange"
                disabled={layoutBusy || !layoutHistory.undo.length}
                onClick={() => void replayLayout("undo").catch(() => {})}
              >
                <Undo2 />
              </IconButton>
            </Tooltip>
            <Tooltip label="Redo auto-arrange">
              <IconButton
                size="icon-sm"
                label="Redo auto-arrange"
                disabled={layoutBusy || !layoutHistory.redo.length}
                onClick={() => void replayLayout("redo").catch(() => {})}
              >
                <Redo2 />
              </IconButton>
            </Tooltip>
          </div>,
          historyHost,
        )}
      {/* TOP-LEFT CONNECTED MENU (Mirrored-7: Horizontal top bar + Vertical left tools) */}
      <div className="absolute left-4 top-3 z-30 flex flex-col items-start pointer-events-none drop-shadow-lg">
        <div className="pointer-events-auto relative flex items-center gap-1 rounded-t-xl rounded-br-xl border border-subtle bg-surface/95 backdrop-blur-xl p-1 pl-10">
          <Tooltip side="right" label={assetDrawerOpen || activeAssetId ? "Hide Asset Library" : "Asset Library"}>
            <Button
              size="sm"
              variant={assetDrawerOpen || Boolean(activeAssetId) ? "primary" : "quiet"}
              onClick={() => {
                if (activeAssetId) {
                  setActiveAssetId(null);
                  setAssetDrawerOpen(false);
                } else {
                  setAssetDrawerOpen((v) => !v);
                }
              }}
              className="h-7 px-2.5 gap-1.5 text-xs font-medium rounded-lg"
            >
              <Sparkles className="w-3.5 h-3.5 text-purple-400" />
              <span>Assets</span>
              {Object.keys(project.assets ?? {}).length > 0 && (
                <span className="text-[10px] font-mono opacity-75">
                  {Object.keys(project.assets ?? {}).length}
                </span>
              )}
            </Button>
          </Tooltip>
        </div>

        <div className="pointer-events-auto relative -mt-px w-[38px] flex flex-col items-center rounded-b-xl border-x border-b border-subtle bg-surface/95 backdrop-blur-xl px-1 pb-1 pt-0.5">
          <div aria-hidden className="absolute -top-[1px] left-px right-px h-[2px] bg-surface/95" />
          <FloatingCanvasToolbar
            embedded
            tooltipSide="right"
            hasIdea={Object.values(project.nodes).some(
              (n) => n.stage === "ideation",
            )}
            toolMode={toolMode}
            onSetToolMode={setToolMode}
            onAddStickyNote={() => handleAddStickyNote()}
            onAddNode={(stage) => handleAddNode(stage)}
            onZoomIn={zoomIn}
            onZoomOut={zoomOut}
            onResetZoom={() => {
              void zoomTo(1, { duration: 180 });
            }}
            onFitView={() => {
              fitGraph(0.16, 1.75, 600);
            }}
          />
        </div>
      </div>

      {(assetDrawerOpen || Boolean(activeAssetId && project.assets?.[activeAssetId])) && (
        <div className="pointer-events-auto absolute top-14 left-[60px] z-50">
          <AssetPanel
            project={project}
            activeAssetId={activeAssetId}
            selectedNodeId={selectedNodeId}
            onUpdateProject={onUpdateProject}
            onSelectAsset={(assetId) => {
              setActiveAssetId(assetId);
              if (assetId === null) setAssetDrawerOpen(true);
            }}
            onHoverAsset={setHoveredAssetId}
            onClose={() => {
              setActiveAssetId(null);
              setAssetDrawerOpen(false);
            }}
          />
        </div>
      )}

      {/* Canvas Area */}
      <Dialog
        open={!!developStory}
        onOpenChange={(open) => {
          if (!open && !generatingStory) closeDevelopStory();
        }}
      >
        <DialogContent>
          <DialogTitle>Develop story</DialogTitle>
          <DialogDescription>
            Write a story or generate alternatives from the Idea brief.
          </DialogDescription>
          {generateStory ? (
            <>
              <label className="grid gap-1 text-sm">
                Language engine
                <select
                  value={storyEngine}
                  onChange={(event) =>
                    setStoryEngine(event.target.value as typeof storyEngine)
                  }
                  className="rounded-md border border-control bg-card p-2"
                >
                  <option value="antigravity-cli">Antigravity</option>
                  <option value="codex-cli">Codex CLI</option>
                  <option value="claude-cli">Claude Code</option>
                  <option value="ollama">Ollama</option>
                </select>
              </label>
              {storyError && (
                <p role="alert" className="text-sm text-danger">
                  {storyError}
                </p>
              )}
              <div className="max-h-56 space-y-2 overflow-auto">
                {storyIdeas.map((option) => (
                  <div
                    key={option.title}
                    className="space-y-1 rounded-md border border-subtle p-2"
                  >
                    <strong>{option.title}</strong>
                    <p className="text-xs text-text-muted">{option.story}</p>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        if (!developStory) return;
                        await handleAddNode(
                          "story",
                          developStory.point,
                          developStory.nodeId,
                          option,
                        );
                        closeDevelopStory();
                      }}
                    >
                      Add story
                    </Button>
                  </div>
                ))}
              </div>
              <Button
                loading={generatingStory}
                onClick={async () => {
                  if (!developStory) return;
                  const sourceNode = project.nodes[developStory.nodeId];
                  const prompt =
                    sourceNode?.artifacts?.logLine?.trim() ||
                    sourceNode?.prompt?.trim();
                  if (!prompt) {
                    setStoryError("Edit the Idea first and add a brief.");
                    return;
                  }
                  const ideaArtifacts = sourceNode?.stage === "ideation" ? sourceNode.artifacts : undefined;
                  const ideaPayload = ideaArtifacts && (ideaArtifacts.logLine || ideaArtifacts.protagonist || ideaArtifacts.dramaticQuestion)
                    ? {
                        ...(ideaArtifacts.logLine ? { logLine: ideaArtifacts.logLine } : {}),
                        ...(ideaArtifacts.protagonist ? { protagonist: ideaArtifacts.protagonist } : {}),
                        ...(ideaArtifacts.opposition ? { opposition: ideaArtifacts.opposition } : {}),
                        ...(ideaArtifacts.stakes ? { stakes: ideaArtifacts.stakes } : {}),
                        ...(ideaArtifacts.dramaticQuestion ? { dramaticQuestion: ideaArtifacts.dramaticQuestion } : {}),
                        ...(ideaArtifacts.endingFeel ? { endingFeel: ideaArtifacts.endingFeel } : {}),
                        ...(ideaArtifacts.scale ? { scale: ideaArtifacts.scale } : {}),
                      }
                    : undefined;
                  setGeneratingStory(true);
                  setStoryError("");
                  try {
                    const response = await apiFetch(
                      "/api/ai/story-directions",
                      {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        errorToast: false,
                        body: JSON.stringify({
                          prompt,
                          duration: project.targetDurationSec,
                          modelEngine: storyEngine,
                          draftId: storyDraft.current,
                          ...(ideaPayload ? { idea: ideaPayload } : {}),
                        }),
                      },
                    );
                    const data = await response.json();
                    if (!response.ok) throw new Error(data.error);
                    setStoryIdeas(data.directions);
                  } catch (error) {
                    setStoryError((error as Error).message);
                  } finally {
                    setGeneratingStory(false);
                  }
                }}
              >
                {generatingStory
                  ? "Generating story ideas…"
                  : "Generate alternatives"}
              </Button>
            </>
          ) : (
            <div className="flex gap-2">
              <Button
                onClick={() => {
                  if (developStory)
                    void handleAddNode(
                      "story",
                      developStory.point,
                      developStory.nodeId,
                    );
                  closeDevelopStory();
                }}
              >
                Write story
              </Button>
              <Button
                variant="secondary"
                onClick={() => setGenerateStory(true)}
              >
                Generate story
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!deleteImpact}
        onOpenChange={(open) => {
          if (!open && !relationBusy) setDeleteImpact(undefined);
        }}
      >
        <DialogContent>
          <DialogTitle>Review graph deletion</DialogTitle>
          <DialogDescription>
            {deleteImpact?.nodes.length ?? 0} graph items and{" "}
            {deleteImpact?.edgeCount ?? 0} connections will be removed.
          </DialogDescription>
          <div className="max-h-56 space-y-2 overflow-auto text-sm">
            {deleteImpact?.nodes.map((node) => (
              <p key={node.id}>{node.title}</p>
            ))}
            {deleteImpact?.cuts.length ? (
              <p>Affected cuts: {deleteImpact.cuts.join(", ")}</p>
            ) : null}
            {deleteImpact?.retained.map((file) => (
              <p key={file.file}>
                Keep {file.file}
                {file.usedBy.length
                  ? " · Used by " + file.usedBy.join(", ")
                  : ""}
              </p>
            ))}
          </div>
          {(deleteImpact?.blocker || deleteError) && (
            <p role="alert" className="text-danger">
              {deleteImpact?.blocker || deleteError}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {(["remove", "trash"] as const).map((action) => (
              <Button
                key={action}
                variant={action === "trash" ? "destructive" : "secondary"}
                disabled={
                  relationBusy ||
                  !!deleteImpact?.blocker ||
                  (action === "trash" && !deleteImpact?.eligible.length)
                }
                onClick={async () => {
                  if (!deleteImpact) return;
                  setRelationBusy(true);
                  try {
                    const response = await apiFetch(
                      `/api/projects/${project.id}/graph-deletion`,
                      {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        errorToast: false,
                        body: JSON.stringify({
                          nodeIds: deleteImpact.roots,
                          revision: deleteImpact.revision,
                          action,
                        }),
                      },
                    );
                    const result = await response.json();
                    if (!response.ok) throw new Error(result.error);
                    onUpdateProject(result.project);
                    if (activeHudId && !result.project.nodes[activeHudId]) {
                      setActiveHudId(null);
                    }
                    setDeleteImpact(undefined);
                    if (result.failed?.length)
                      toast.warning(
                        "Some media could not move to Trash: " +
                          result.failed.join(", "),
                      );
                  } catch (error) {
                    setDeleteError((error as Error).message);
                  } finally {
                    setRelationBusy(false);
                  }
                }}
              >
                {action === "trash"
                  ? "Remove and Trash eligible media"
                  : "Remove graph items only"}
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!directionLink}
        onOpenChange={(open) => {
          if (!open) setDirectionLink(undefined);
        }}
      >
        <DialogContent>
          <DialogTitle>Replace direction connection?</DialogTitle>
          <DialogDescription>
            {project.nodes[directionLink?.sourceId ?? ""]?.title} will supply
            direction to {project.nodes[directionLink?.targetId ?? ""]?.title}.
          </DialogDescription>
          <Button
            onClick={() =>
              directionLink &&
              void saveDirectionLink({ ...directionLink, replace: true }).catch(
                () => {},
              )
            }
          >
            Replace connection
          </Button>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!upstreamReview}
        onOpenChange={(open) => {
          if (!open && !relationBusy) setUpstreamReview(undefined);
        }}
      >
        <DialogContent>
          <DialogTitle>Review upstream changes</DialogTitle>
          <DialogDescription>
            {project.nodes[upstreamReview?.nodeId ?? ""]?.staleReason ??
              "Compare the saved generation inputs with the current plan."}
          </DialogDescription>
          <div className="max-h-56 space-y-2 overflow-y-auto text-xs">
            {upstreamReview?.changes.map((change) => (
              <div
                key={change.field}
                className="rounded-md border border-subtle p-2"
              >
                <strong>{change.field}</strong>
                <p className="break-words text-text-muted">
                  Previously:{" "}
                  {change.previous === undefined
                    ? "Not recorded"
                    : JSON.stringify(change.previous)}
                </p>
                <p className="break-words">
                  Now:{" "}
                  {change.current === undefined
                    ? "None"
                    : JSON.stringify(change.current)}
                </p>
              </div>
            ))}
          </div>
          {upstreamReview?.manual ? (
            <div className="space-y-3">
              <p className="text-xs text-text-muted">
                Check this node against the change, update it if needed, then mark it up to date.
              </p>
              <Button
                loading={relationBusy}
                onClick={async () => {
                  if (!upstreamReview) return;
                  setRelationBusy(true);
                  try {
                    const response = await apiFetch(
                      `/api/projects/${project.id}/nodes/${upstreamReview.nodeId}/resolve-stale`,
                      { method: "POST" },
                    );
                    if (response.ok) {
                      onUpdateProject((await response.json()).project);
                      setUpstreamReview(undefined);
                    }
                  } finally {
                    setRelationBusy(false);
                  }
                }}
              >
                Mark up to date
              </Button>
            </div>
          ) : (
          <div className="flex flex-wrap gap-2">
            <Button
              loading={relationBusy}
              onClick={async () => {
                if (!upstreamReview) return;
                setRelationBusy(true);
                try {
                  const response = await apiFetch(
                    `/api/projects/${project.id}/nodes/${upstreamReview.shotId}/synthesize-prompt`,
                    { method: "POST" },
                  );
                  if (response.ok) {
                    onUpdateProject((await response.json()).project);
                    setUpstreamReview(undefined);
                  }
                } finally {
                  setRelationBusy(false);
                }
              }}
            >
              Update planned prompt
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                if (!upstreamReview) return;
                jumpToNode(upstreamReview.shotId);
                openHud(upstreamReview.shotId);
                setUpstreamReview(undefined);
              }}
            >
              Open generation settings
            </Button>
          </div>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!edgeInfo}
        onOpenChange={(open) => {
          if (!open) setEdgeInfo(undefined);
        }}
      >
        <DialogContent>
          <DialogTitle>{edgeInfo?.label}</DialogTitle>
          <DialogDescription>
            {edgeInfo?.source} → {edgeInfo?.target}
          </DialogDescription>
          {edgeInfo?.sceneNodeId && (
            <Button
              onClick={() => {
                jumpToNode(edgeInfo.sceneNodeId!);
                document
                  .querySelector<HTMLElement>(
                    '[aria-label="Timeline playhead"]',
                  )
                  ?.focus();
                setEdgeInfo(undefined);
              }}
            >
              Open in timeline
            </Button>
          )}
          {edgeInfo?.asset && (
            <Button
              variant="secondary"
              onClick={async () => {
                const response = await apiFetch(
                  `/api/projects/${project.id}/asset-references/remove`,
                  {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      ...edgeInfo.asset,
                      revision: project.revision ?? 0,
                    }),
                  },
                );
                if (response.ok) {
                  onUpdateProject((await response.json()).project);
                  setEdgeInfo(undefined);
                }
              }}
            >
              Remove Asset reference
            </Button>
          )}
          {edgeInfo?.direction && (
            <Button
              variant="secondary"
              onClick={() => {
                if (edgeInfo.direction)
                  void saveDirectionLink({
                    ...edgeInfo.direction,
                    remove: true,
                  }).catch(() => {});
              }}
            >
              Remove reference
            </Button>
          )}
          {edgeInfo?.voiceSource && (
            <Button
              variant="secondary"
              disabled={relationBusy}
              onClick={async () => {
                const info = edgeInfo.voiceSource;
                if (!info) return;
                setRelationBusy(true);
                setEdgeError("");
                try {
                  const res = await apiJson<{ project: FilmProject }>(
                    `/api/projects/${project.id}/voice-nodes/${info.voiceId}`,
                    {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        revision:
                          projectRevision(project.id) || project.revision || 0,
                        source: { mode: "manual", text: info.fallbackText },
                      }),
                    },
                  );
                  onUpdateProject(res.project);
                  setEdgeInfo(undefined);
                } catch (err) {
                  setEdgeError(
                    err instanceof Error
                      ? err.message
                      : "Could not disconnect Script source.",
                  );
                } finally {
                  setRelationBusy(false);
                }
              }}
            >
              Disconnect Script (switch to manual)
            </Button>
          )}
          {edgeError && (
            <p role="alert" className="text-danger">
              {edgeError}
            </p>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!reuseTake}
        onOpenChange={(open) => {
          if (!open && !relationBusy) setReuseTake(undefined);
        }}
      >
        <DialogContent>
          <DialogTitle>Reuse Take in another Shot</DialogTitle>
          <DialogDescription>
            The destination gets its own Take and shares the existing media
            file.
          </DialogDescription>
          <div className="grid max-h-56 gap-1 overflow-y-auto">
            {Object.values(project.nodes)
              .filter(
                (node) =>
                  node.stage === "shot" &&
                  node.id !== project.nodes[reuseTake ?? ""]?.shotId,
              )
              .map((node) => (
                <Button
                  key={node.id}
                  variant="secondary"
                  disabled={relationBusy}
                  onClick={async () => {
                    setRelationBusy(true);
                    try {
                      const result = await apiFetch(
                        `/api/projects/${project.id}/nodes/${reuseTake}/reuse-take`,
                        {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          errorToast: false,
                          body: JSON.stringify({
                            shotId: node.id,
                            revision: project.revision ?? 0,
                          }),
                        },
                      );
                      const data = await result.json();
                      if (!result.ok) throw new Error(data.error);
                      onUpdateProject(data.project);
                      setReuseTake(undefined);
                    } catch (error) {
                      setEdgeError((error as Error).message);
                    } finally {
                      setRelationBusy(false);
                    }
                  }}
                >
                  {node.title}
                </Button>
              ))}
          </div>
          {edgeError && (
            <p role="alert" className="text-danger">
              {edgeError}
            </p>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!variantTarget}
        onOpenChange={(open) => {
          if (!open) setVariantTarget(undefined);
        }}
      >
        <DialogContent>
          <DialogTitle>Choose where to use this variant</DialogTitle>
          <DialogDescription>
            Other placements and references keep their current choice.
          </DialogDescription>
          <div className="flex flex-col gap-2">
            {variantTarget?.choices.map((choice, index) => (
              <Button
                key={index}
                variant="secondary"
                onClick={() => void activateVariant(variantTarget.id, choice)}
              >
                {choice.label}
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!previewTakeId}
        onOpenChange={(open) => {
          if (!open) {
            setPreviewTakeId(undefined);
            setPreviewPlaying(false);
          }
        }}
      >
        <DialogContent>
          <DialogTitle>{project.nodes[previewTakeId ?? ""]?.title}</DialogTitle>
          <DialogDescription>Source Take preview</DialogDescription>
          {previewTakeId && (
            <TimelinePreview
              project={project}
              node={project.nodes[previewTakeId]}
              time={0}
              mode="video"
              playing={previewPlaying}
              onPause={() => setPreviewPlaying(false)}
              safeAreas={false}
            />
          )}
          {
            <Button onClick={() => setPreviewPlaying((value) => !value)}>
              {previewPlaying ? "Pause" : "Play"}
            </Button>
          }
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!cutVariantSource}
        onOpenChange={(open) => {
          if (!open && !relationBusy) setCutVariantSource(undefined);
        }}
      >
        <DialogContent>
          <DialogTitle>Create Video variant</DialogTitle>
          <DialogDescription>
            {project.nodes[cutVariantSource ?? ""]?.title}
          </DialogDescription>
          <label className="grid gap-1 text-sm">
            Cut name
            <Input
              value={cutVariantTitle}
              onChange={(event) => setCutVariantTitle(event.target.value)}
            />
          </label>
          {edgeError && (
            <p role="alert" className="text-danger">
              {edgeError}
            </p>
          )}
          <div className="flex gap-2">
            {(["copy", "empty"] as const).map((start) => (
              <Button
                key={start}
                variant={start === "copy" ? "primary" : "secondary"}
                disabled={relationBusy || !cutVariantTitle.trim()}
                onClick={async () => {
                  setRelationBusy(true);
                  try {
                    const response = await apiFetch(
                      `/api/projects/${project.id}/timelines`,
                      {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        errorToast: false,
                        body: JSON.stringify({
                          sourceId: cutVariantSource,
                          revision: project.revision ?? 0,
                          start,
                          title: cutVariantTitle.trim(),
                        }),
                      },
                    );
                    const data = await response.json();
                    if (!response.ok) throw new Error(data.error);
                    onUpdateProject(data.project);
                    setCutVariantSource(undefined);
                  } catch (error) {
                    setEdgeError((error as Error).message);
                  } finally {
                    setRelationBusy(false);
                  }
                }}
              >
                {start === "copy" ? "Copy current cut" : "Start empty"}
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!chooseTakeFor}
        onOpenChange={(open) => {
          if (!open) setChooseTakeFor(undefined);
        }}
      >
        <DialogContent>
          <DialogTitle>Choose take</DialogTitle>
          <DialogDescription>
            {project.nodes[activeWorkingCutId(project) ?? ""]?.title ??
              "Active Video"}
          </DialogDescription>
          <div className="grid gap-2">
            {Object.values(project.nodes)
              .filter(
                (take) =>
                  take.shotId === chooseTakeFor &&
                  !take.videoTakeArchived &&
                  availableVideoSource(take) &&
                  take.artifacts.mediaUrl,
              )
              .map((take) => (
                <Button
                  key={take.id}
                  variant="secondary"
                  onClick={() => void applyTake(take).catch(() => {})}
                >
                  {take.title} ·{" "}
                  {take.type === "source.motion" ? "Motion" : "Video"}
                  {take.isStale ? " · Out of date" : ""}
                </Button>
              ))}
          </div>
        </DialogContent>
      </Dialog>
      <div className="flex min-h-0 flex-1">
        <div
          ref={canvasArea}
          className="relative min-h-0 min-w-0 flex-1"
        onDragOverCapture={(event) => {
          if (
            event.dataTransfer.types.includes("application/x-shotgraph-note")
          ) {
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
          }
        }}
        onDropCapture={(event) => {
          if (
            !event.dataTransfer.types.includes("application/x-shotgraph-note")
          )
            return;
          event.preventDefault();
          event.stopPropagation();
          handleAddStickyNote(
            screenToFlowPosition({ x: event.clientX, y: event.clientY }),
          );
        }}
      >
        <div
          data-canvas-actions
          aria-label="Canvas actions"
          role="group"
          className="absolute right-4 top-3 z-30 flex max-w-[calc(100%-5rem)] items-center gap-1"
        >
          {searchOpen && (
            <Input
              autoFocus
              aria-label="Find node"
              placeholder="Find node"
              value={nodeQuery}
              className="h-8 w-32 sm:w-44"
              onChange={(event) => setNodeQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.stopPropagation();
                  setNodeQuery("");
                  setSearchOpen(false);
                }
                if (event.key === "Enter" && matchingNodeIds.size)
                  jumpToNode(matchingNodeIds.values().next().value!);
              }}
            />
          )}
          <Tooltip label={searchOpen ? "Close search" : "Find node"}>
            <IconButton
              size="icon-sm"
              label={searchOpen ? "Close search" : "Find node"}
              aria-expanded={searchOpen}
              onClick={() => {
                if (searchOpen) setNodeQuery("");
                setSearchOpen(!searchOpen);
              }}
            >
              <Search />
            </IconButton>
          </Tooltip>
          {selectedGraphIds.length > 1 && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                void reviewDeletion(selectedGraphIds).catch(() => {})
              }
            >
              Delete selected
            </Button>
          )}
          <GraphLayoutActions
            onArrange={() => void handleBeautifyFlow().catch(() => {})}
          />
        </div>
        <ReactFlow
          onFocusCapture={(event) => {
            if (
              !(
                event.target instanceof Element &&
                event.target.closest("button, input, select")
              ) ||
              event.target.closest(".react-flow__handle")
            )
              return;
            const id = event.target
              .closest(".react-flow__node[data-id]")
              ?.getAttribute("data-id");
            if (id && project.nodes[id] && selectedNodeId !== id)
              onSelectNode(id);
          }}
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onSelectionChange={({ nodes: selected }) => {
            const ids = selected
              .filter((node) => project.nodes[node.id])
              .map((node) => node.id);
            setSelectedGraphIds((previous) =>
              previous.length === ids.length &&
              previous.every((id, i) => id === ids[i])
                ? previous
                : ids,
            );
          }}
          onEdgesChange={onEdgesChange}
          onNodeDragStop={handleNodeDragStop}
          onNodeClick={(event, node) => {
            if (!project.nodes[node.id] || !(event.target instanceof Element) ||
              event.target.closest('button, a, input, textarea, select, [role="button"], [contenteditable], .react-flow__handle')) return;
            if (selectedNodeId === node.id) panNodeIntoView(node.id);
            else onSelectNode(node.id);
            if (!inspectorPinned && activeHudId !== node.id) openHud(node.id);
          }}
          onNodeDoubleClick={(event, node) => {
            if (
              project.nodes[node.id] &&
              !(
                event.target instanceof Element &&
                event.target.closest(
                  'button,input,select,.react-flow__handle,[role="menuitem"]',
                )
              )
            ) {
              openHud(
                node.id,
                undefined,
                inspectorPinned && activeHudId !== node.id
                  ? () => setInspectorPinned(false)
                  : undefined,
              );
            }
          }}
          zoomOnDoubleClick={false}
          onPaneClick={() => {
            setContextMenu(null);
            setGrowthPicker(null);
          }}
          isValidConnection={connection => isGraphConnectionValid(project, connection)}
          elevateEdgesOnSelect={false}
          onConnect={handleConnect}
          onConnectEnd={handleConnectEnd}
          onEdgeClick={(_event, edge) => {
            if (edge.data?.variant) return;
            setEdgeError("");
            const source = project.nodes[edge.source],
              target = project.nodes[edge.target];
            if (!source || !target) return;
            const cut = edge.data?.relationship === "Cut membership";
            const membership = cut
              ? project.timelines[source.id]?.sequence.findIndex(
                  (item) => item.sceneId === target.sceneId,
                )
              : undefined;
            setEdgeInfo({
              source: source.title,
              target: target.title,
              label:
                cut && membership !== undefined && membership >= 0
                  ? "Cut membership · Scene " + (membership + 1)
                  : typeof edge.data?.relationship === "string"
                    ? edge.data.relationship
                    : "Reference",
              sceneNodeId: cut ? target.id : undefined,
              sourceId: source.id,
              targetId: target.id,
              direction: project.edges?.[edge.id]?.type?.startsWith(
                "direction_",
              )
                ? { sourceId: source.id, targetId: target.id }
                : undefined,
              voiceSource:
                source.stage === "script" &&
                target.type === "gen.voice" &&
                project.edges?.[edge.id]?.targetPortId === "in_story"
                  ? {
                      sourceId: source.id,
                      voiceId: target.id,
                      fallbackText: source.prompt || "",
                    }
                  : undefined,
            });
          }}
          onPaneContextMenu={(event) => {
            event.preventDefault();
            const point = screenToFlowPosition({
              x: event.clientX,
              y: event.clientY,
            });
            setContextMenu({
              type: "canvas",
              screenX: event.clientX,
              screenY: event.clientY,
              flowX: point.x,
              flowY: point.y,
            });
          }}
          onNodeContextMenu={(event, node) => {
            event.preventDefault();
            event.stopPropagation();
            if (project.nodes[node.id]) onSelectNode(node.id);
            setContextMenu({
              type: "node",
              screenX: event.clientX,
              screenY: event.clientY,
              flowX: node.position.x,
              flowY: node.position.y,
              nodeId: node.id,
            });
          }}
          style={{ position: "absolute", inset: 0 }}
          minZoom={defaultCanvasMinZoom}
          maxZoom={1.75}
          panOnDrag={toolMode === "select"}
          selectionOnDrag={toolMode === "marquee"}
          selectNodesOnDrag={toolMode === "marquee"}
          className="bg-app canvas-dots"
        >
          <Background
            variant={BackgroundVariant.Dots}
            gap={24}
            size={1}
            color="var(--dot-color)"
          />
          <DraggableGraphMinimap />
        </ReactFlow>

        {/* CONTEXT MENUS (Canvas & Node) */}
        {contextMenu && (
          <div
            data-canvas-overlay
            style={{
              left: Math.min(contextMenu.screenX, window.innerWidth - 232),
              top: Math.min(contextMenu.screenY, window.innerHeight - 230),
            }}
            onClick={(e) => e.stopPropagation()}
            className="fixed z-50 w-56 bg-surface border border-subtle rounded-2xl shadow-2xl p-1.5 space-y-1 animate-scale-in text-xs font-medium"
          >
            {contextMenu.type === "canvas" ? (
              <>
                <div className="group/add relative">
                  <button
                    type="button"
                    className="w-full rounded p-2 text-left hover:bg-hover focus:bg-hover"
                  >
                    Add node{" "}
                    <span aria-hidden className="float-right">
                      ›
                    </span>
                  </button>
                  <div
                    className={`absolute top-0 hidden w-44 group-hover/add:block group-focus-within/add:block ${contextMenu.screenX > window.innerWidth - 435 ? "right-full pr-1" : "left-full pl-1"}`}
                  >
                    <div className="rounded-lg border border-subtle bg-surface p-1">
                      {rootGraphTypes
                        .filter(
                          (item) =>
                            item.stage !== "ideation" ||
                            !Object.values(project.nodes).some(
                              (n) => n.stage === "ideation",
                            ),
                        )
                        .map((item) => (
                          <Button
                            key={item.stage}
                            variant="quiet"
                            className="w-full justify-start"
                            onClick={() => {
                              void handleAddNode(item.stage, {
                                x: contextMenu.flowX,
                                y: contextMenu.flowY,
                              });
                              setContextMenu(null);
                            }}
                          >
                            {item.label}
                          </Button>
                        ))}
                    </div>
                  </div>
                </div>
                <div className="h-[1px] bg-subtle my-1" />
                <button
                  onClick={() => {
                    handleAddStickyNote({
                      x: contextMenu.flowX,
                      y: contextMenu.flowY,
                    });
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
                  {project.nodes[contextMenu.nodeId ?? ""]?.title ?? "Node"}
                </div>
                {contextMenu.nodeId && (
                  <>
                    {!["ideation", "shot"].includes(project.nodes[contextMenu.nodeId]?.stage ?? "") && (
                      <button
                        onClick={() => {
                          const id = contextMenu.nodeId!;
                          void startNodeVariant(id);
                          setContextMenu(null);
                        }}
                        className="w-full flex items-center gap-2 p-2 rounded-xl text-text-primary hover:bg-card transition text-left"
                      >
                        <GitBranch className="w-3.5 h-3.5 text-sky-400" />
                        <span>Create variant</span>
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
                        if (
                          selectedGraphIds.length > 1 &&
                          selectedGraphIds.includes(contextMenu.nodeId!)
                        ) {
                          void reviewDeletion(selectedGraphIds).catch(() => {});
                        } else {
                          void reviewDeletion([contextMenu.nodeId!]).catch(
                            () => {},
                          );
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
          <div
            data-canvas-overlay
            data-testid="canvas-node-drop-menu"
            style={{
              left: Math.min(growthPicker.screenX, window.innerWidth - 184),
              top: Math.min(growthPicker.screenY, window.innerHeight - 96),
            }}
            className="fixed z-50 w-44 space-y-1 rounded-md border border-subtle bg-surface p-1"
          >
            {project.nodes[growthPicker.sourceNodeId]?.stage === "scene" && (
              <div className="max-h-56 overflow-auto">
                <p className="px-2 py-1 text-xs text-text-muted">Choose a shot plan</p>
                {project.nodes[growthPicker.sourceNodeId].shotList?.map((panel, index) => (
                  <div key={panel.id} className="flex"><Button variant="quiet" className="w-full justify-start" onClick={() => {
                    void addPanelPrevis(growthPicker.sourceNodeId, panel.id, { x: growthPicker.flowX, y: growthPicker.flowY });
                    setGrowthPicker(null);
                  }}>
                    <span className="truncate">Previs · {panel.label || `Plan ${index + 1}`}</span>
                  </Button>
                  <Button variant="quiet" onClick={() => {
                    void handleAutoAddNextStage(growthPicker.sourceNodeId, "shot", panel.id, "frames");
                    setGrowthPicker(null);
                  }}>Shot</Button></div>
                ))}
              </div>
            )}
            {(
              <>
                {(
                  graphChildren[project.nodes[growthPicker.sourceNodeId]?.stage] ??
                  []
                ).filter(option => project.nodes[growthPicker.sourceNodeId]?.stage !== "scene" || !["shot","previs"].includes(option.stage)).map((option) => (
                  <Button
                    key={option.stage}
                    variant="quiet"
                    className="w-full justify-start"
                    disabled={addingAllScenes}
                    onClick={() => {
                      const point = {
                        x: growthPicker.flowX,
                        y: growthPicker.flowY,
                      };
                      if (option.stage === "story") {
                        setStoryEngine(
                          nodeLanguageEngines.find(
                            ([id]) =>
                              id ===
                              project.nodes[growthPicker.sourceNodeId]?.modelEngine,
                          )?.[0] ?? "antigravity-cli",
                        );
                        setDevelopStory({
                          nodeId: growthPicker.sourceNodeId,
                          point,
                        });
                      } else
                        void handleAddNode(
                          option.stage,
                          point,
                          growthPicker.sourceNodeId,
                        );
                      setGrowthPicker(null);
                    }}
                  >
                    {option.label}
                  </Button>
                ))}
                {project.nodes[growthPicker.sourceNodeId]?.stage === "script" && (
                  <Button
                    variant="quiet"
                    className="w-full justify-start"
                    disabled={addingAllScenes}
                    onClick={() => void handleAddAllScenes(growthPicker.sourceNodeId)}
                  >
                    {addingAllScenes && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
                    Add all scenes
                  </Button>
                )}
              </>
            )}
          </div>
        )}
      </div>
      {activeHudId && (() => {
        const inspector = (
        <InspectorPanel
          key={activeHudId}
          inspectorRef={inspectorRef}
          width={inspectorWidth}
          onWidthChange={handleInspectorWidthChange}
          pinned={inspectorPinned}
          onTogglePin={() => setInspectorPinned((prev) => !prev)}
          onClose={() => guardHudClose(activeHudId, () => setActiveHudId(null))}
          breadcrumb={inspectorBreadcrumb(project, activeHudId)}
          onOpenAncestor={(id) => openHud(id, undefined, () => onSelectNode(id))}
          footer={
            project.nodes[activeHudId] || closeHudReview?.id === activeHudId ? (
              <>
                {project.nodes[activeHudId] && (
                  <div className="flex justify-end">
                    <GenerationsPopover
                      nodeId={activeHudId}
                      traceHistory={project.nodes[activeHudId].artifacts.metadata?.traceHistory}
                      projectId={project.id}
                    />
                  </div>
                )}
                {closeHudReview?.id === activeHudId && (
                  <div className="mt-1.5 flex items-center justify-between gap-2 rounded-xl border border-subtle bg-card px-3 py-2 text-xs">
                    <span className="truncate text-text-muted">Unsaved changes</span>
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      <button
                        type="button"
                        disabled={savingHud}
                        onClick={() => setCloseHudReview(undefined)}
                        className="rounded-lg px-2.5 py-1 font-mono text-[11px] text-text-muted hover:text-text-primary disabled:opacity-50"
                      >
                        Keep editing
                      </button>
                      <button
                        type="button"
                        disabled={savingHud}
                        onClick={() => {
                          closeHudReview.proceed();
                          setCloseHudReview(undefined);
                        }}
                        className="rounded-lg border border-subtle bg-surface px-2.5 py-1 font-mono text-[11px] text-text-muted transition hover:bg-hover hover:text-text-primary disabled:opacity-50"
                      >
                        Discard
                      </button>
                      <button
                        type="button"
                        disabled={savingHud}
                        onClick={async () => {
                          if (!closeHudReview) return;
                          setSavingHud(true);
                          try {
                            const dirty = [
                              ...(hudDrafts.current.get(closeHudReview.id)?.values() ?? []),
                            ].filter((draft) => draft.dirty());
                            for (const draft of dirty) if (!(await draft.save())) return;
                            closeHudReview.proceed();
                            setCloseHudReview(undefined);
                          } catch {
                          } finally {
                            setSavingHud(false);
                          }
                        }}
                        className="rounded-lg border border-subtle bg-surface px-2.5 py-1 font-mono text-[11px] text-text-primary transition hover:bg-hover disabled:opacity-50"
                      >
                        {savingHud ? 'Applying…' : 'Apply and leave'}
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : undefined
          }
        >
          <HudDraftContext.Provider value={registerFor(activeHudId)}>
            <ScreenplayNavigationContext.Provider
              value={{
                target: screenplayTarget,
                restore:
                  inspectorReturn?.nodeId === activeHudId
                    ? inspectorReturn.position
                    : undefined,
                back:
                  screenplayTarget &&
                  screenplayVisit &&
                  project.nodes[screenplayVisit.originId]
                    ? {
                        label: `Back to ${screenplayVisit.originStage === 'voice' ? 'Voice' : screenplayVisit.originStage === 'sound' ? 'Sound' : 'Scene'}`,
                        go: returnFromScreenplay,
                      }
                    : undefined,
                openEditor: openHud,
                openScript: openScreenplay,
              }}
            >
              {renderFloatingHudForNode(activeHudId)}
            </ScreenplayNavigationContext.Provider>
          </HudDraftContext.Provider>
        </InspectorPanel>
        );
        return inspectorHost ? createPortal(inspector, inspectorHost) : inspector;
      })()}
    </div>

      {/* NODE DELETION CONFIRMATION DIALOG (Studio / System Trash) */}
    </div>
  );
}

export const SpatialDirectorCanvas: React.FC<SpatialDirectorCanvasProps> = (
  props,
) => {
  return (
    <ReactFlowProvider>
      <SpatialDirectorCanvasInner {...props} />
    </ReactFlowProvider>
  );
};
