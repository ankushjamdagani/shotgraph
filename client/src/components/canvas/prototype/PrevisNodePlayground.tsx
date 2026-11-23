import { useState, useMemo } from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  type Node,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  AlertTriangle,
  ArrowLeft,
  Box,
  Check,
  Compass,
  Edit2,
  Eye,
  GitBranch,
  Pause,
  Play,
  Sliders,
  Trash2,
} from "lucide-react";
import { cn } from "../../ui/cn";
import { AsciiArt } from "../../ui/ascii-art";
import { GraphNodeVariantBadge, type GraphVersion } from "../graph/GraphNodeVariantBadge";
import { PrevisViewport3D } from "../graph/PrevisViewport3D";
import { PrevisFloatingHud } from "../hud/PrevisFloatingHud";
import type { FilmProject, ModelEngine, VersionNode } from "../../../types";

export interface PrevisNodePlaygroundProps {
  onBack?: () => void;
}

export function PrevisNodePlayground({ onBack }: PrevisNodePlaygroundProps) {
  return (
    <ReactFlowProvider>
      <PrevisNodePlaygroundContent onBack={onBack} />
    </ReactFlowProvider>
  );
}

interface PrevisVariantData {
  id: string;
  label: string;
  status: "Active" | "Candidate" | "Draft";
  title: string;
  shotCode: string;
  sceneCode: string;
  moveType: "push_in" | "orbit" | "crane" | "dolly_zoom";
  durationSec: number;
  lensLabel: string;
  apertureLabel: string;
  aspectRatio: string;
  viewMode: "viewfinder" | "god_view";
  keyframeCount: number;
  actorCount: number;
  prompt: string;
  modelEngine: ModelEngine;
  modelName: string;
  logSummary: string;
}

function PrevisNodePlaygroundContent({ onBack }: PrevisNodePlaygroundProps) {
  // =========================================================================
  // VARIANTS & VERSIONS DATA MODEL (STAGE 7: PREVIS 3D STAGING & BLOCKING)
  // =========================================================================
  const hasVariants = true;
  const [activeVariantId, setActiveVariantId] = useState<string>("previs-var-1");
  const [selectedCardId, setSelectedCardId] = useState<string>("previs-var-1");
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [variantsList, setVariantsList] = useState<PrevisVariantData[]>([
    {
      id: "previs-var-1",
      label: "v1.0",
      status: "Active",
      title: "Biometric Approach Push-In",
      shotCode: "PREVIS_01",
      sceneCode: "SC_01",
      moveType: "push_in",
      durationSec: 3.5,
      lensLabel: "35mm Prime",
      apertureLabel: "f/1.8",
      aspectRatio: "2.39:1",
      viewMode: "viewfinder",
      keyframeCount: 4,
      actorCount: 2,
      prompt: "Low-poly proxy staging: Kael mannequin approaches biometric terminal pedestal. Dynamic forward camera dolly on Z-axis with soft 1.4m stop.",
      modelEngine: "claude-cli",
      modelName: "claude-3-5-sonnet",
      logSummary: "Primary 3D blocking · Push-In Z spline trajectory",
    },
    {
      id: "previs-var-2",
      label: "v1.1",
      status: "Candidate",
      title: "Perimeter Standoff Orbit 360",
      shotCode: "PREVIS_01_ALT",
      sceneCode: "SC_01",
      moveType: "orbit",
      durationSec: 4.0,
      lensLabel: "24mm Wide",
      apertureLabel: "f/2.8",
      aspectRatio: "16:9",
      viewMode: "god_view",
      keyframeCount: 6,
      actorCount: 3,
      prompt: "Full 360 degree orbital camera arc around hero actor mannequin and surveillance turret proxies.",
      modelEngine: "antigravity-cli",
      modelName: "gemini-2.0-flash",
      logSummary: "Alternate 3D blocking · God View orbital overview",
    },
    {
      id: "previs-var-3",
      label: "v1.2",
      status: "Candidate",
      title: "Overhead Crane Pedestal Drop",
      shotCode: "PREVIS_01_CRANE",
      sceneCode: "SC_01",
      moveType: "crane",
      durationSec: 3.0,
      lensLabel: "50mm Crisp",
      apertureLabel: "f/2.0",
      aspectRatio: "2.39:1",
      viewMode: "viewfinder",
      keyframeCount: 4,
      actorCount: 2,
      prompt: "Crane boom descending from high 2.8m overhead vantage point down to eye-level lock on security keypad.",
      modelEngine: "claude-cli",
      modelName: "claude-3-5-sonnet",
      logSummary: "Tactical crane drop · Vertical spline interpolation",
    },
  ]);

  // View Mode per card state
  const [viewModes, setViewModes] = useState<Record<string, "viewfinder" | "god_view">>({
    "previs-var-1": "viewfinder",
    "previs-var-2": "god_view",
    "previs-var-3": "viewfinder",
  });

  // Animatic Playback state per card
  const [playingVariantId, setPlayingVariantId] = useState<string | null>(null);

  // Inspector & HUD state
  const [isHudOpen, setIsHudOpen] = useState(false);
  const [isStale, setIsStale] = useState(false);
  const staleReason = "Camera trajectory updated from Storyboard beat timing";

  // Renaming State
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState("");

  // Show Toast Helper
  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2400);
  };

  // Active Variant Reference
  const activeVariant = useMemo(() => {
    return variantsList.find((v) => v.id === activeVariantId) || variantsList[0];
  }, [variantsList, activeVariantId]);

  // Mock Objects for HUD
  const mockNode: VersionNode = useMemo(
    () =>
      ({
        id: activeVariant.id,
        title: activeVariant.title,
        stage: "previs",
        type: "previs",
        variantLabel: activeVariant.label,
        prompt: activeVariant.prompt,
        plannedDurationSec: activeVariant.durationSec,
        shotContextOverrides: {
          cameraMovement: activeVariant.moveType,
          lensFocalLength: activeVariant.lensLabel,
          aperture: activeVariant.apertureLabel,
        },
        modelEngine: activeVariant.modelEngine,
        modelName: activeVariant.modelName,
      }) as unknown as VersionNode,
    [activeVariant],
  );

  const mockProject: FilmProject = useMemo(
    () =>
      ({
        id: "demo-previs-proj",
        title: "Demonstration Project",
        aspectRatio: activeVariant.aspectRatio,
        nodes: {
          [activeVariant.id]: mockNode,
        },
        scenes: [
          {
            id: activeVariant.sceneCode,
            name: "Derelict Terminal Conduit",
            targetDurationSec: 15.0,
          },
        ],
        edges: {},
      }) as unknown as FilmProject,
    [activeVariant, mockNode],
  );

  // Versions for the Variant Badge Dropdown
  const versionsForBadge: GraphVersion[] = useMemo(() => {
    return variantsList.map((v) => ({
      id: v.id,
      label: v.label,
      status: v.status,
    }));
  }, [variantsList]);

  // Commit Title Rename
  const handleCommitRename = (variantId: string) => {
    if (!titleDraft.trim()) {
      setEditingTitleId(null);
      return;
    }
    setVariantsList((prev) =>
      prev.map((v) => (v.id === variantId ? { ...v, title: titleDraft.trim() } : v)),
    );
    setEditingTitleId(null);
    showToast("Title updated");
  };

  // Action: Activate a Variant
  const handleActivateVariant = (variantId: string) => {
    setActiveVariantId(variantId);
    setVariantsList((prev) =>
      prev.map((v) => {
        if (v.id === variantId) return { ...v, status: "Active" as const };
        if (v.status === "Active") return { ...v, status: "Candidate" as const };
        return v;
      }),
    );
    const target = variantsList.find((v) => v.id === variantId);
    showToast(`✓ Set ${target?.label ?? "Variant"} as Active previs`);
  };

  // Action: Branch a Variant
  const handleBranchVariant = (sourceId: string) => {
    const source = variantsList.find((v) => v.id === sourceId) || variantsList[0];
    const newIdx = variantsList.length + 1;
    const newVariant: PrevisVariantData = {
      ...source,
      id: `previs-var-${Date.now()}`,
      label: `v1.${newIdx - 1}`,
      status: "Candidate",
      title: `${source.title} (Branch)`,
      shotCode: `${source.shotCode}_B`,
      logSummary: `Branched from ${source.label} for alternate 3D blocking`,
    };
    setVariantsList((prev) => [...prev, newVariant]);
    showToast(`Branched new candidate ${newVariant.label}`);
  };

  // Toggle View Mode
  const handleToggleViewMode = (variantId: string) => {
    setViewModes((prev) => {
      const current = prev[variantId] || "viewfinder";
      const next = current === "viewfinder" ? "god_view" : "viewfinder";
      showToast(`Switched to ${next === "viewfinder" ? "Viewfinder POV" : "God View (Stage Overview)"}`);
      return { ...prev, [variantId]: next };
    });
  };

  // Toggle Playback
  const handleTogglePlayback = (variantId: string) => {
    if (playingVariantId === variantId) {
      setPlayingVariantId(null);
      showToast("⏸ Paused animatic playback");
    } else {
      setPlayingVariantId(variantId);
      showToast("▶ Playing 30fps 3D animatic");
    }
  };

  // =========================================================================
  // CARD RENDERER (STAGE 7 PREVIS: THREE.JS 3D VIEWPORT & SPLINE TRAJECTORY)
  // =========================================================================
  const renderPrevisNodeCard = (
    variant: PrevisVariantData,
    mode: "active" | "candidate" | "selected" | "legacy",
  ) => {
    const isSelected = selectedCardId === variant.id || mode === "selected";
    const isActive = variant.status === "Active" || mode === "active";
    const isEditingTitle = editingTitleId === variant.id;
    const currentViewMode = viewModes[variant.id] || variant.viewMode;
    const isPlaying = playingVariantId === variant.id;

    // Legacy card comparison variant
    if (mode === "legacy") {
      return (
        <article className="group relative w-80 rounded-xl border border-zinc-800 bg-zinc-950/90 p-4 shadow-xl text-zinc-300 font-sans select-none">
          <div className="flex items-center justify-between border-b border-zinc-800 pb-2 mb-3">
            <div className="flex items-center gap-1.5">
              <Box className="size-4 text-zinc-500" />
              <span className="text-xs font-mono font-bold text-zinc-400">Previs Legacy (2024)</span>
            </div>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 font-mono">
              Unstyled Rail
            </span>
          </div>

          <div className="space-y-2 text-xs">
            <h4 className="font-semibold text-zinc-200">{variant.title}</h4>
            <div className="h-32 rounded bg-black/60 border border-zinc-800 flex items-center justify-center text-zinc-600 text-xs font-mono">
              [ Static 2D Canvas Mockup ]
            </div>
            <p className="text-[11px] text-zinc-500 line-clamp-2">{variant.prompt}</p>
          </div>

          {/* Legacy floating action rail attached on right */}
          <div className="absolute -right-10 top-4 flex flex-col gap-1 bg-zinc-900 border border-zinc-800 p-1 rounded-md shadow-lg">
            <button className="size-6 text-zinc-500 hover:text-white flex items-center justify-center text-[10px]">
              <GitBranch className="size-3" />
            </button>
            <button className="size-6 text-zinc-500 hover:text-white flex items-center justify-center text-[10px]">
              <Trash2 className="size-3" />
            </button>
          </div>

          <div className="mt-3 pt-2 border-t border-zinc-800/80 flex items-center justify-between text-[10px] text-zinc-500 font-mono">
            <span>Stage 7 Prototype</span>
            <span className="text-red-400">Needs Modernization</span>
          </div>
        </article>
      );
    }

    // Modern Previs Card Layout
    return (
      <article
        onClick={() => setSelectedCardId(variant.id)}
        className={cn(
          "group relative flex flex-col rounded-2xl border transition-all duration-200 select-none overflow-visible w-[336px]",
          isSelected
            ? "border-amber-400/80 ring-2 ring-amber-400/50 shadow-[0_0_24px_rgba(245,158,11,0.3)] bg-gradient-to-b from-amber-500/10 via-zinc-950/95 to-zinc-950"
            : isActive
              ? "border-amber-400/50 ring-1 ring-amber-400/30 bg-gradient-to-b from-amber-500/5 via-zinc-950/90 to-zinc-950 hover:border-amber-400/70 shadow-lg"
              : "border-zinc-800/80 bg-zinc-950/90 hover:border-zinc-700/80 shadow-md",
        )}
      >
        {/* Generative Subtle Technical ASCII Backdrop (Hue 45 Amber, Zero Text Words) */}
        <div
          className="pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-2xl opacity-15"
          style={
            {
              "--collection-art-hue": "45",
              "--collection-art-saturation": "85%",
              "--collection-art-lightness": "55%",
            } as React.CSSProperties
          }
        >
          <AsciiArt
            appearance={{
              "--welcome-ascii-kind": "technical",
              "--welcome-ascii-depth": 1,
              "--welcome-motion": "subtle",
            }}
          />
        </div>

        {/* Stale Invalidation Banner */}
        {isStale && isActive && (
          <div className="relative z-10 flex items-center justify-between gap-1.5 border-b border-amber-500/30 bg-amber-500/15 px-3 py-1 text-[10px] text-amber-200">
            <span className="flex items-center gap-1 min-w-0">
              <AlertTriangle className="size-3 text-amber-400 shrink-0" />
              <span className="truncate">{staleReason}</span>
            </span>
            <button
              type="button"
              onClick={() => setIsStale(false)}
              className="rounded bg-amber-500/25 px-1.5 py-0.5 text-[8.5px] font-bold text-amber-100 hover:bg-amber-500/40"
            >
              Sync
            </button>
          </div>
        )}

        {/* Header Strip: Stage Badge & Variant beside it on Left; Actions on Right */}
        <header className="relative z-10 flex items-center justify-between border-b border-white/[0.08] px-3.5 py-2 bg-black/40 backdrop-blur-xs rounded-t-xl">
          <div className="flex items-center gap-2 min-w-0">
            {/* Stage Badge (Node Type Label) */}
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-500/15 px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-amber-300 shadow-xs shrink-0">
              <Box className="size-3" />
              <span>Previs</span>
            </span>

            {/* Variant & Active State in Header beside Node Type Label */}
            {hasVariants && (
              <GraphNodeVariantBadge
                inline
                color="amber"
                stage="previs"
                variantLabel={variant.label}
                isActive={isActive}
                versions={versionsForBadge}
                onActivate={() => handleActivateVariant(variant.id)}
                onSelectVersion={(id) => {
                  setSelectedCardId(id);
                  handleActivateVariant(id);
                }}
              />
            )}
          </div>

          {/* Header Right Actions */}
          <div
            className="flex items-center gap-1 nodrag nopan"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => handleBranchVariant(variant.id)}
              className="flex size-6 items-center justify-center rounded-md border border-white/10 bg-white/5 text-zinc-400 hover:border-amber-400/50 hover:bg-amber-500/20 hover:text-amber-300 transition active:scale-95"
              title="Branch new 3D staging setup"
            >
              <GitBranch className="size-3" />
            </button>

            <button
              type="button"
              onClick={() => setIsHudOpen(!isHudOpen)}
              className={cn(
                "flex size-6 items-center justify-center rounded-md border transition active:scale-95",
                isHudOpen
                  ? "border-amber-400/50 bg-amber-400/25 text-amber-300"
                  : "border-white/10 bg-white/5 text-zinc-400 hover:bg-white/15 hover:text-white",
              )}
              title={isHudOpen ? "Close HUD" : "Open HUD"}
            >
              <Sliders className="size-3" />
            </button>

            <button
              type="button"
              onClick={() => {
                if (confirm(`Delete previs variant ${variant.label}?`)) {
                  setVariantsList((prev) => prev.filter((v) => v.id !== variant.id));
                  showToast(`Deleted ${variant.label}`);
                }
              }}
              className="flex size-6 items-center justify-center rounded-md border border-white/10 bg-white/5 text-zinc-400 hover:border-red-500/40 hover:bg-red-500/20 hover:text-red-300 transition active:scale-95"
              title="Delete variant"
            >
              <Trash2 className="size-3" />
            </button>
          </div>
        </header>

        {/* Card Body */}
        <div className="relative z-10 p-3.5 space-y-2.5">
          {/* Title Area with inline Rename */}
          <div>
            {isEditingTitle ? (
              <div
                className="flex items-center gap-1.5"
                onClick={(e) => e.stopPropagation()}
              >
                <input
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleCommitRename(variant.id);
                    if (e.key === "Escape") setEditingTitleId(null);
                  }}
                  autoFocus
                  className="flex-1 rounded-md border border-amber-400 bg-black/80 px-2 py-0.5 font-mono text-xs text-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleCommitRename(variant.id)}
                  className="rounded p-1 text-emerald-400 hover:bg-emerald-500/20"
                >
                  <Check className="size-3" />
                </button>
              </div>
            ) : (
              <div className="group/title flex items-center justify-between">
                <h3
                  className="font-mono text-xs font-bold text-zinc-100 hover:text-amber-300 cursor-pointer flex items-center gap-1.5"
                  onClick={(e) => {
                    e.stopPropagation();
                    setTitleDraft(variant.title);
                    setEditingTitleId(variant.id);
                  }}
                  title="Click to rename"
                >
                  <span>{variant.title}</span>
                  <Edit2 className="size-2.5 opacity-0 group-hover/title:opacity-100 text-zinc-400" />
                </h3>
                <span className="font-mono text-[9px] text-zinc-500 uppercase tracking-wider">
                  {variant.shotCode}
                </span>
              </div>
            )}
          </div>

          {/* Interactive 3D Three.js Viewport (Real-time WebGL) */}
          <div className="relative">
            <PrevisViewport3D
              moveType={variant.moveType}
              durationSec={variant.durationSec}
              viewMode={currentViewMode}
              isPlaying={isPlaying}
              aspectRatio={variant.aspectRatio}
              lensLabel={variant.lensLabel}
              apertureLabel={variant.apertureLabel}
            />
          </div>

          {/* Telemetry Technical Strip */}
          <div className="rounded-lg bg-black/60 border border-white/5 p-2 font-mono text-[9px] text-zinc-400 space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-zinc-500">TRAJECTORY SPLINE:</span>
              <span className="text-amber-300 font-semibold uppercase">{variant.moveType.replace('_', ' ')} · CUBIC EASE</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-500">3D BLOCKOUT PROXIES:</span>
              <span className="text-zinc-300">{variant.actorCount} STAGE ELEMENTS</span>
            </div>
          </div>
        </div>

        {/* Card Footer with In-Node Actions */}
        <footer className="relative z-10 flex items-center justify-between border-t border-white/[0.08] bg-black/40 px-3.5 py-2.5 rounded-b-xl gap-2 nodrag nopan">
          <div className="flex items-center gap-1.5">
            {/* Play/Pause Animatic Simulation Button */}
            <button
              type="button"
              onClick={() => handleTogglePlayback(variant.id)}
              className={cn(
                "flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[10px] font-semibold transition active:scale-95",
                isPlaying
                  ? "border-red-500/50 bg-red-500/20 text-red-300 shadow-sm"
                  : "border-amber-400/40 bg-amber-500/15 text-amber-200 hover:border-amber-400/70 hover:bg-amber-500/25",
              )}
            >
              {isPlaying ? <Pause className="size-3 text-red-400" /> : <Play className="size-3 text-amber-400" />}
              <span>{isPlaying ? "Pause 3D" : "Play 3D"}</span>
            </button>

            {/* Toggle View Mode Button */}
            <button
              type="button"
              onClick={() => handleToggleViewMode(variant.id)}
              className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 font-mono text-[10px] text-zinc-300 hover:border-amber-400/40 hover:text-white transition active:scale-95"
              title="Toggle Viewfinder / God View"
            >
              {currentViewMode === "viewfinder" ? (
                <>
                  <Compass className="size-3 text-amber-400" />
                  <span>God View</span>
                </>
              ) : (
                <>
                  <Eye className="size-3 text-amber-400" />
                  <span>Viewfinder</span>
                </>
              )}
            </button>
          </div>

          {/* Add Video Take Downstream Action */}
          <button
            type="button"
            onClick={() => showToast(`+ Video Take queued from ${variant.shotCode}`)}
            className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 font-mono text-[10px] font-bold text-zinc-200 hover:border-amber-400/50 hover:bg-amber-500/20 hover:text-amber-300 transition active:scale-95"
            title="Generate Video Take from this Previs Blockout"
          >
            <span>+ Take</span>
          </button>
        </footer>
      </article>
    );
  };

  // ReactFlow Nodes Generation
  const flowNodes: Node[] = useMemo(() => {
    return [
      {
        id: "node-1",
        type: "previsCard",
        position: { x: 50, y: 50 },
        data: { variant: variantsList[0], mode: "active" },
      },
      {
        id: "node-2",
        type: "previsCard",
        position: { x: 440, y: 50 },
        data: { variant: variantsList[1], mode: "candidate" },
      },
      {
        id: "node-3",
        type: "previsCard",
        position: { x: 830, y: 50 },
        data: { variant: variantsList[2], mode: "selected" },
      },
      {
        id: "node-4",
        type: "previsCard",
        position: { x: 1220, y: 50 },
        data: { variant: variantsList[0], mode: "legacy" },
      },
    ];
  }, [variantsList, selectedCardId, activeVariantId, viewModes, playingVariantId]);

  const nodeTypes = useMemo(
    () => ({
      previsCard: ({ data }: { data: { variant: PrevisVariantData; mode: "active" | "candidate" | "selected" | "legacy" } }) => (
        <div className="nodrag">{renderPrevisNodeCard(data.variant, data.mode)}</div>
      ),
    }),
    [variantsList, selectedCardId, activeVariantId, viewModes, playingVariantId],
  );

  return (
    <div className="relative flex flex-col h-full w-full bg-[#0a0d14] text-zinc-100 overflow-hidden font-sans select-none">
      {/* Toast Notification Pill */}
      {toastMessage && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-50 animate-in fade-in slide-in-from-top-2 duration-150">
          <div className="rounded-full bg-amber-500/20 border border-amber-400/50 px-4 py-1.5 text-xs font-mono font-bold text-amber-200 backdrop-blur-md shadow-2xl flex items-center gap-2">
            <span className="size-2 rounded-full bg-amber-400 animate-pulse" />
            <span>{toastMessage}</span>
          </div>
        </div>
      )}

      {/* Main Canvas Workspace */}
      <div className="relative flex-1 w-full h-full">
        {/* Floating Controls Bar */}
        <div className="absolute top-4 right-4 z-40 flex items-center gap-2 bg-black/60 backdrop-blur-md border border-white/10 p-1.5 rounded-xl text-xs font-mono">
          {onBack && (
            <button
              onClick={onBack}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white transition"
            >
              <ArrowLeft className="size-3" />
              <span>Back</span>
            </button>
          )}
          <span className="text-[10px] text-zinc-400 px-2 uppercase tracking-wider">
            Stage 7: Previs
          </span>
          <div className="h-4 w-px bg-white/10" />
          <button
            onClick={() => setIsHudOpen(!isHudOpen)}
            className={cn(
              "flex items-center gap-1.5 px-3 py-1 rounded-lg transition",
              isHudOpen
                ? "bg-amber-500 text-black font-bold shadow"
                : "bg-white/5 text-zinc-300 hover:text-white hover:bg-white/10",
            )}
          >
            <Sliders className="size-3" />
            <span>{isHudOpen ? "Close Previs HUD" : "Open Previs HUD"}</span>
          </button>
        </div>

        {/* Floating HUD Overlay if opened */}
        {isHudOpen && (
          <div className="absolute top-8 left-8 z-50">
            <PrevisFloatingHud
              node={mockNode}
              project={mockProject}
              onUpdateProject={() => {}}
              onClose={() => setIsHudOpen(false)}
              onAutoAddNextStage={(_id, stage) => showToast(`+ Auto-added next stage: ${stage.toUpperCase()}`)}
            />
          </div>
        )}

        {/* ReactFlow Interactive Canvas */}
        <ReactFlow
          nodes={flowNodes}
          nodeTypes={nodeTypes}
          fitView
          fitViewOptions={{ padding: 0.35 }}
          minZoom={0.3}
          maxZoom={1.8}
          proOptions={{ hideAttribution: true }}
        >
          <Background color="#f59e0b" gap={28} size={1} className="opacity-10" />
          <Controls className="bg-black/80 border border-white/10 text-white fill-white rounded-lg overflow-hidden" />
        </ReactFlow>
      </div>

      {/* Bottom Telemetry Strip */}
      <footer className="flex h-10 items-center justify-between border-t border-white/[0.08] bg-black/80 px-5 text-xs font-mono text-zinc-400 shrink-0 z-30">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-amber-400 animate-pulse" />
            <span className="text-zinc-200 font-bold">Stage 7: Previs 3D Staging</span>
          </div>
          <span>·</span>
          <span>Cubic Spline Camera Rigging</span>
          <span>·</span>
          <span>Three.js WebGL Real-time Viewports</span>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-zinc-500">4-State Grid: Active · Candidate · Selected · Legacy</span>
        </div>
      </footer>
    </div>
  );
}
