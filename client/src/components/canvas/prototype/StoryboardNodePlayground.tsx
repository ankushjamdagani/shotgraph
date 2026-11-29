import { useState, useMemo, useEffect, useRef } from "react";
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
  Check,
  ChevronLeft,
  ChevronRight,
  Edit2,
  GitBranch,
  Image,
  PanelsTopLeft,
  Pause,
  Play,
  Plus,
  Sliders,
  Sparkles,
  Trash2,
} from "lucide-react";
import { cn } from "../../ui/cn";
import { AsciiArt } from "../../ui/ascii-art";
import { GraphNodeVariantBadge, type GraphVersion } from "../graph/GraphNodeVariantBadge";
import { GraphNodeCard } from "../graph/GraphNodeCard";
import { GraphNodePorts } from "../graph/GraphNodePorts";
import { GraphNodeActions } from "../graph/GraphNodeActions";
import { GraphNodeModel } from "../graph/GraphNodeControls";
import { graphChildren } from "../graph/graphCreation";
import { ShotOpticsPreview, StoryboardPanelPreview } from "../graph/StagePreviews";
import { StoryboardFloatingHud } from "../hud/StoryboardFloatingHud";
import type { FilmProject, ModelEngine, VersionNode } from "../../../types";

export interface StoryboardNodePlaygroundProps {
  onBack?: () => void;
}

export function StoryboardNodePlayground({ onBack }: StoryboardNodePlaygroundProps) {
  return (
    <ReactFlowProvider>
      <StoryboardNodePlaygroundContent onBack={onBack} />
    </ReactFlowProvider>
  );
}

interface StoryboardPanel {
  id: string;
  label: string;
  beat: string;
  camera: string;
  notes: string;
  duration: number;
}

interface StoryboardVariantData {
  id: string;
  label: string;
  status: "Active" | "Candidate" | "Draft";
  title: string;
  sceneCode: string;
  aspectRatio: string;
  activePanelIndex: number;
  panels: StoryboardPanel[];
  modelEngine: ModelEngine;
  modelName: string;
  logSummary: string;
}

function StoryboardNodePlaygroundContent({ onBack }: StoryboardNodePlaygroundProps) {
  // =========================================================================
  // VARIANTS & VERSIONS DATA MODEL (STAGE 5: STORYBOARD KEYFRAME STACK)
  // =========================================================================
  const hasVariants = true;
  const [activeVariantId, setActiveVariantId] = useState<string>("sb-var-1");
  const [selectedCardId, setSelectedCardId] = useState<string>("sb-var-1");
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [variantsList, setVariantsList] = useState<StoryboardVariantData[]>([
    {
      id: "sb-var-1",
      label: "v1.0",
      status: "Active",
      title: "Arrival at Derelict Terminal",
      sceneCode: "SC_01 · SB",
      aspectRatio: "2.39:1 Anamorphic",
      activePanelIndex: 0,
      panels: [
        {
          id: "PNL_01",
          label: "Panel 01: High Crane Establishing",
          beat: "Wide high-angle down into flooded turnstiles; rain cascades through broken skylight.",
          camera: "Wide 24mm · Crane High to Low",
          notes: "Silhouettes against sodium vapor lighting; water surface reflects broken neon.",
          duration: 4.0,
        },
        {
          id: "PNL_02",
          label: "Panel 02: Kael Sprint Slide",
          beat: "Kael slides on one knee across flooded tiles, sparks flying from boots.",
          camera: "Tight Low 35mm · Tracking Dutch",
          notes: "Dynamic Dutch tilt; HUD visor glow cutting through rain mist.",
          duration: 3.5,
        },
        {
          id: "PNL_03",
          label: "Panel 03: Surveillance Reveal",
          beat: "Drone gunship searchlight sweeps the conduit opening, silhouetting Kael against exit.",
          camera: "Push-In 50mm Prime · Eye Level",
          notes: "High contrast rim lighting; searchlight halo bloom.",
          duration: 5.0,
        },
      ],
      modelEngine: "claude-cli",
      modelName: "claude-3-5-sonnet",
      logSummary: "3-panel primary keyframe sequence · 12.5s animatic cut",
    },
    {
      id: "sb-var-2",
      label: "v1.1",
      status: "Candidate",
      title: "Kinetic Rooftop Infiltration",
      sceneCode: "SC_01_ALT · SB",
      aspectRatio: "16:9 Cinema",
      activePanelIndex: 0,
      panels: [
        {
          id: "PNL_01",
          label: "Panel 01: Skybridge Extreme Wide",
          beat: "Extreme wide profile of Mag-Lev railway passing through thunderstorm.",
          camera: "Ultra-Wide 18mm · Static Lock",
          notes: "Mag-Lev sparks illuminating atmospheric clouds.",
          duration: 4.5,
        },
        {
          id: "PNL_02",
          label: "Panel 02: Guardrail Leap",
          beat: "Kael vaults off frosted glass barrier toward moving train roof.",
          camera: "FPV 28mm · Kinetic Push",
          notes: "Motion blur on foreground edges; vertigo depth of fall.",
          duration: 3.5,
        },
      ],
      modelEngine: "antigravity-cli",
      modelName: "gemini-2.0-flash",
      logSummary: "High kinetic alternate · 2-panel leap sequence",
    },
    {
      id: "sb-var-3",
      label: "v2.0",
      status: "Draft",
      title: "VIP Lounge Subtle Espionage",
      sceneCode: "SC_01_VIP · SB",
      aspectRatio: "2.39:1 Anamorphic",
      activePanelIndex: 0,
      panels: [
        {
          id: "PNL_01",
          label: "Panel 01: Mezzanine Steadicam",
          beat: "Glide past champagne tables revealing the syndicate terminal in background.",
          camera: "Steadicam 35mm · Smooth Glide",
          notes: "Velvet dimness with purple/blue neon accents.",
          duration: 6.0,
        },
        {
          id: "PNL_02",
          label: "Panel 02: Biometric Cloner",
          beat: "Close-up on Kael's palm device touching the executive reader.",
          camera: "Macro 85mm · Shallow DOF",
          notes: "Micro-LED data transfer blink pattern.",
          duration: 4.0,
        },
      ],
      modelEngine: "claude-cli",
      modelName: "claude-3-5-sonnet",
      logSummary: "Espionage stealth boards · Focus on social engineering",
    },
  ]);

  // Inline Rename Editing State
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState("");

  // ASCII Background States (Royal Blue Stage 5 Theme default: hue 220)
  const [asciiScope, setAsciiScope] = useState<"full" | "footer">("full");
  const [asciiKind, setAsciiKind] = useState<"36" | "40" | "41" | "44">("40");
  const [asciiMotion, setAsciiMotion] = useState<"running" | "paused">("running");
  const [asciiDepth, setAsciiDepth] = useState<number>(0.85);
  const [asciiHue, setAsciiHue] = useState<number>(220); // 220 = Royal Blue (Storyboard Stage)
  const asciiSaturation = "80%";

  // Common Node Interaction States
  const [isDimmed, setIsDimmed] = useState(false);
  const [isHudOpen, setIsHudOpen] = useState(false);
  const [isStale, setIsStale] = useState(false);
  const staleReason = "Upstream Scene environment anchor modified";
  const [canvasBg, setCanvasBg] = useState<"dots" | "grid" | "plain">("dots");

  // In-Node Animatic Viewport Playback State
  const [playingVariantId, setPlayingVariantId] = useState<string | null>(null);
  const [playbackElapsedSec, setPlaybackElapsedSec] = useState<number>(0);
  const playingVariantRef = useRef<StoryboardVariantData | null>(null);

  // Sync ref with current playing variant
  const currentPlayingVariant = variantsList.find((v) => v.id === playingVariantId);
  playingVariantRef.current = currentPlayingVariant || null;

  useEffect(() => {
    if (!playingVariantId) {
      setPlaybackElapsedSec(0);
      return;
    }

    const intervalMs = 50;
    const interval = setInterval(() => {
      const variant = playingVariantRef.current;
      if (!variant || variant.panels.length === 0) return;

      const totalDuration = variant.panels.reduce((acc, p) => acc + p.duration, 0);

      setPlaybackElapsedSec((prev) => {
        let next = prev + intervalMs / 1000;
        if (next >= totalDuration) {
          next = 0; // seamless loop
        }

        // Determine target panel index based on `next`
        let accumulated = 0;
        let targetIndex = 0;
        for (let i = 0; i < variant.panels.length; i++) {
          accumulated += variant.panels[i].duration;
          if (next < accumulated) {
            targetIndex = i;
            break;
          }
        }

        if (variant.activePanelIndex !== targetIndex) {
          setVariantsList((list) =>
            list.map((v) =>
              v.id === variant.id ? { ...v, activePanelIndex: targetIndex } : v
            )
          );
        }

        return next;
      });
    }, intervalMs);

    return () => clearInterval(interval);
  }, [playingVariantId]);

  // Show Toast Helper
  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2400);
  };

  // Active Variant Reference
  const activeVariant = useMemo(() => {
    return variantsList.find((v) => v.id === activeVariantId) || variantsList[0];
  }, [variantsList, activeVariantId]);

  const mockNode: VersionNode = useMemo(
    () =>
      ({
        id: activeVariant.id,
        title: activeVariant.title,
        stage: "storyboard",
        type: "storyboard",
        variantLabel: activeVariant.label,
        prompt: activeVariant.panels[0]?.beat || "Storyboard sequence",
        storyboardPanels: activeVariant.panels.map((p) => ({
          id: p.id,
          label: p.label,
          beat: p.beat,
          shotSize: "WS",
          lens: p.camera,
          notes: p.notes,
          duration: p.duration,
        })),
        artifacts: {
          metadata: {
            aspectRatio: activeVariant.aspectRatio,
          },
        },
        modelEngine: activeVariant.modelEngine,
        modelName: activeVariant.modelName,
      }) as unknown as VersionNode,
    [activeVariant],
  );

  const mockProject: FilmProject = useMemo(
    () =>
      ({
        id: "demo-storyboard-proj",
        title: "Demonstration Project",
        nodes: {
          [activeVariant.id]: mockNode,
        },
        edges: {},
      }) as unknown as FilmProject,
    [activeVariant.id, mockNode],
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
      prev.map((v) => (v.id === variantId ? { ...v, title: titleDraft.trim() } : v))
    );
    setEditingTitleId(null);
    showToast("Title updated");
  };

  // Action: Activate a Variant
  const handleActivateVariant = (variantId: string) => {
    setActiveVariantId(variantId);
    setVariantsList((prev) =>
      prev.map((v) => ({
        ...v,
        status: v.id === variantId ? "Active" : "Candidate",
      }))
    );
    const target = variantsList.find((v) => v.id === variantId);
    showToast(`✓ Set ${target?.label ?? "Variant"} as Active storyboard`);
  };

  // Action: Branch / Duplicate Variant
  const handleBranchVariant = (sourceId?: string) => {
    const src = variantsList.find((v) => v.id === sourceId) || activeVariant;
    const nextVerIndex = variantsList.length + 1;
    const newId = `sb-var-${Date.now()}`;
    const newVariant: StoryboardVariantData = {
      ...src,
      id: newId,
      label: `v1.${nextVerIndex}`,
      status: "Candidate",
      title: `${src.title} (Take ${nextVerIndex})`,
      logSummary: `Branched from ${src.label}`,
    };
    setVariantsList((prev) => [...prev, newVariant]);
    setSelectedCardId(newId);
    showToast(`Branched new candidate ${newVariant.label}`);
  };

  // Calculate Total Duration
  const calculateTotalDuration = (panels: StoryboardPanel[]) =>
    panels.reduce((acc, p) => acc + p.duration, 0).toFixed(1);

  // =========================================================================
  // RENDER APPROVED STORYBOARD NODE CARD (STAGE 5: ROYAL BLUE THEME)
  // =========================================================================
  const renderRedesignedCard = (
    variant: StoryboardVariantData,
    customWidth?: number,
    forceActiveState?: boolean,
    forceSelectedState?: boolean
  ) => {
    const isActive = forceActiveState !== undefined ? forceActiveState : variant.id === activeVariantId;
    const isSelected = forceSelectedState !== undefined ? forceSelectedState : selectedCardId === variant.id;
    const isFullScope = asciiScope === "full";
    const isEditingTitle = editingTitleId === variant.id;
    const totalDuration = calculateTotalDuration(variant.panels);
    const activePanel = variant.panels[variant.activePanelIndex] || variant.panels[0];
    const isPlaying = playingVariantId === variant.id;

    const handleJumpToPanel = (targetIndex: number) => {
      let offset = 0;
      for (let i = 0; i < targetIndex; i++) {
        offset += variant.panels[i].duration;
      }
      setPlaybackElapsedSec(offset);
      setVariantsList((prev) =>
        prev.map((v) =>
          v.id === variant.id ? { ...v, activePanelIndex: targetIndex } : v
        )
      );
    };

    const getCardBorder = () => {
      if (isSelected) {
        return "border-blue-400/80 ring-2 ring-blue-400/40 shadow-[0_0_24px_rgba(96,165,250,0.25)]";
      }
      if (isActive) {
        return "border-blue-400/60 ring-1 ring-blue-400/30 shadow-[0_0_16px_rgba(96,165,250,0.18)]";
      }
      return "border-white/[0.08] hover:border-white/20";
    };

    return (
      <div className="relative group/stack">
        {/* Physical Stacked Deck Layers Behind (Pin 6: Stacked Physical Decks) */}
        <div className="absolute -top-1.5 inset-x-3 h-3 rounded-t-xl bg-blue-950/60 border-t border-blue-500/20 -z-10 transition-transform group-hover/stack:-top-2" />
        <div className="absolute -top-3 inset-x-6 h-3 rounded-t-xl bg-blue-900/35 border-t border-blue-500/10 -z-20 transition-transform group-hover/stack:-top-3.5" />

        <article
          onClick={() => setSelectedCardId(variant.id)}
          style={{ width: customWidth ?? 336 }}
          className={cn(
            "group relative select-none overflow-visible rounded-xl border text-zinc-100 transition-all duration-200 cursor-pointer shadow-xl",
            "bg-gradient-to-b from-blue-500/10 via-zinc-950/95 to-zinc-950 backdrop-blur-xl",
            getCardBorder(),
            isDimmed && "opacity-50"
          )}
        >
          {/* Full Node ASCII Art Layer (When in Full Node Scope) */}
          {isFullScope && (
            <div
              className="absolute inset-0 overflow-hidden rounded-xl pointer-events-none -z-0 select-none"
              style={{
                "--collection-art-hue": asciiHue,
                "--collection-art-saturation": asciiSaturation,
                "--collection-art-lightness": "55%",
              } as React.CSSProperties}
            >
              <AsciiArt
                appearance={{
                  "--welcome-ascii-kind": asciiKind,
                  "--welcome-ascii-depth": asciiDepth * 0.75,
                  "--welcome-motion": asciiMotion,
                }}
              />
            </div>
          )}

          {/* Soft Invalidation / Stale Warning Bar */}
          {isStale && (
            <div className="relative z-10 flex items-center justify-between border-b border-blue-500/25 bg-blue-500/15 px-3 py-1 font-mono text-[9.5px] text-blue-200 rounded-t-xl">
              <span className="flex items-center gap-1.5 truncate">
                <AlertTriangle className="size-3 text-blue-400 shrink-0" />
                <span className="truncate">{staleReason}</span>
              </span>
              <button
                type="button"
                onClick={() => setIsStale(false)}
                className="rounded bg-blue-500/25 px-1.5 py-0.5 text-[8.5px] font-bold text-blue-100 hover:bg-blue-500/40"
              >
                Sync
              </button>
            </div>
          )}

          {/* Header Strip: Stage Badge & Variant beside it on Left; Actions on Right */}
          <header
            className={cn(
              "relative z-10 flex items-center justify-between border-b border-white/[0.08] px-3.5 py-2",
              isFullScope && "bg-black/40 backdrop-blur-xs rounded-t-xl"
            )}
          >
            <div className="flex items-center gap-2 min-w-0">
              {/* Stage Badge (Node Type Label) */}
              <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-500/30 bg-blue-500/15 px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-blue-300 shadow-xs shrink-0">
                <PanelsTopLeft className="size-3" />
                <span>Storyboard</span>
              </span>

              {/* Variant & Active State in Header beside Node Type Label */}
              {hasVariants && (
                <GraphNodeVariantBadge
                  inline
                  color="blue"
                  stage="storyboard"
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
                className="flex size-6 items-center justify-center rounded-md border border-white/10 bg-white/5 text-zinc-400 hover:border-blue-400/50 hover:bg-blue-500/20 hover:text-blue-300 transition active:scale-95"
                title="Branch new storyboard take"
              >
                <GitBranch className="size-3" />
              </button>

              <button
                type="button"
                onClick={() => setIsHudOpen(!isHudOpen)}
                className={cn(
                  "flex size-6 items-center justify-center rounded-md border transition active:scale-95",
                  isHudOpen
                    ? "border-blue-400/50 bg-blue-400/25 text-blue-300"
                    : "border-white/10 bg-white/5 text-zinc-400 hover:bg-white/15 hover:text-white"
                )}
                title={isHudOpen ? "Close HUD" : "Open HUD"}
              >
                <Sliders className="size-3" />
              </button>

              <button
                type="button"
                onClick={() => {
                  if (confirm(`Delete storyboard variant ${variant.label}?`)) {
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
                    className="h-7 w-full rounded-md border border-blue-400/60 bg-black/90 px-2.5 font-sans text-xs text-zinc-100 focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-400/50"
                  />
                  <button
                    type="button"
                    onClick={() => handleCommitRename(variant.id)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-blue-400 text-black hover:bg-blue-300 transition active:scale-95 shadow-xs"
                    title="Save title"
                  >
                    <Check className="size-3.5 stroke-[2.5]" />
                  </button>
                </div>
              ) : (
                <div className="group/title flex items-center justify-between gap-1.5">
                  <div className="flex items-baseline gap-2 truncate flex-1">
                    <h3
                      onDoubleClick={() => {
                        setTitleDraft(variant.title);
                        setEditingTitleId(variant.id);
                      }}
                      className="text-xs font-bold tracking-tight text-zinc-100 leading-snug cursor-text hover:text-blue-200 transition truncate"
                      title="Double-click to rename"
                    >
                      {variant.title}
                    </h3>
                    <span className="shrink-0 rounded bg-blue-500/10 px-1.5 py-0.5 font-mono text-[9px] text-blue-300 border border-blue-500/20">
                      {variant.sceneCode}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setTitleDraft(variant.title);
                      setEditingTitleId(variant.id);
                    }}
                    className="flex size-5 items-center justify-center rounded text-zinc-500 hover:text-zinc-200 hover:bg-white/10 transition shrink-0 opacity-0 group-hover/title:opacity-100 focus:opacity-100"
                    title="Rename node"
                  >
                    <Edit2 className="size-2.5" />
                  </button>
                </div>
              )}
            </div>

            {/* Edge-to-Edge Keyframe Viewport (Pin 9: Full-Bleed Viewports) */}
            <div
              className={cn(
                "relative overflow-hidden rounded-lg border border-blue-500/25 transition-colors",
                isFullScope ? "bg-black/65 backdrop-blur-xs" : "bg-black/50"
              )}
            >
              {/* Simulated Keyframe Sketch Canvas */}
              <div className="relative h-36 w-full overflow-hidden bg-gradient-to-tr from-blue-950/70 via-zinc-950 to-zinc-900 flex flex-col justify-between p-3">
                {/* Live Animatic Viewport Scrubbing Bar */}
                {isPlaying && (
                  <div className="absolute top-0 inset-x-0 h-1 bg-black/60 z-20 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-blue-400 via-sky-300 to-blue-500 shadow-[0_0_8px_rgba(96,165,250,0.8)] transition-all duration-75"
                      style={{
                        width: `${Math.min(100, (playbackElapsedSec / (Number(totalDuration) || 1)) * 100)}%`,
                      }}
                    />
                  </div>
                )}

                {/* Top Overlay: Camera Framing & Specs */}
                <div className="flex items-center justify-between z-10">
                  <span className="rounded bg-black/70 px-2 py-0.5 font-mono text-[8.5px] font-bold text-blue-300 border border-blue-400/30 backdrop-blur-md">
                    {activePanel.camera}
                  </span>
                  <span
                    className={cn(
                      "font-mono text-[8.5px] px-1.5 py-0.5 rounded transition flex items-center gap-1",
                      isPlaying
                        ? "bg-blue-500/30 text-blue-200 border border-blue-400/50 font-bold shadow-[0_0_8px_rgba(96,165,250,0.3)] animate-pulse"
                        : "bg-black/60 text-zinc-400"
                    )}
                  >
                    {isPlaying ? (
                      <>
                        <span className="inline-block size-1.5 rounded-full bg-blue-400 animate-ping" />
                        <span>{playbackElapsedSec.toFixed(1)}s / {totalDuration}s</span>
                      </>
                    ) : (
                      `${activePanel.duration.toFixed(1)}s`
                    )}
                  </span>
                </div>

                {/* Center Visual Sketch Icon & Beat Highlight */}
                <div className="text-center z-10 px-2">
                  <div
                    className={cn(
                      "mx-auto mb-1 flex size-7 items-center justify-center rounded-full border transition-all duration-300",
                      isPlaying
                        ? "bg-blue-500/30 border-blue-400 text-cyan-200 scale-110 shadow-[0_0_12px_rgba(96,165,250,0.6)]"
                        : "bg-blue-500/15 border-blue-400/30 text-blue-300"
                    )}
                  >
                    <PanelsTopLeft className="size-3.5" />
                  </div>
                  <p className="line-clamp-2 text-[11px] font-medium leading-snug text-zinc-100 font-sans">
                    {activePanel.beat}
                  </p>
                </div>

                {/* Bottom Frame Switcher Bar */}
                <div className="flex items-center justify-between rounded-md bg-black/75 backdrop-blur-md px-2 py-1 border border-white/10 z-10 font-mono text-[8px]">
                  <div className="flex items-center gap-1.5 text-zinc-400">
                    <span className={cn("font-bold transition", isPlaying ? "text-cyan-300 tracking-wider" : "text-blue-300")}>
                      {isPlaying ? "▶ PLAYING " : "FRAME "} {variant.activePanelIndex + 1}
                    </span>
                    <span>/ {variant.panels.length}</span>
                  </div>

                  {/* Frame Navigation Dots */}
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={variant.activePanelIndex === 0}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleJumpToPanel(Math.max(0, variant.activePanelIndex - 1));
                      }}
                      className="p-0.5 text-zinc-400 hover:text-white disabled:opacity-30 disabled:hover:text-zinc-400"
                      title="Previous frame"
                    >
                      <ChevronLeft className="size-2.5" />
                    </button>

                    {variant.panels.map((_, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleJumpToPanel(i);
                        }}
                        className={cn(
                          "size-1.5 rounded-full transition",
                          i === variant.activePanelIndex
                            ? isPlaying
                              ? "bg-cyan-300 scale-150 shadow-[0_0_8px_rgba(103,232,249,0.9)] animate-pulse"
                              : "bg-blue-400 scale-125 shadow-[0_0_6px_rgba(96,165,250,0.8)]"
                            : "bg-white/30 hover:bg-white/60"
                        )}
                        title={`Go to Frame ${i + 1}`}
                      />
                    ))}

                    <button
                      type="button"
                      disabled={variant.activePanelIndex === variant.panels.length - 1}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleJumpToPanel(Math.min(variant.panels.length - 1, variant.activePanelIndex + 1));
                      }}
                      className="p-0.5 text-zinc-400 hover:text-white disabled:opacity-30 disabled:hover:text-zinc-400"
                      title="Next frame"
                    >
                      <ChevronRight className="size-2.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Composition Notes Footer inside Viewport */}
              <div className="border-t border-white/5 bg-black/40 px-2.5 py-1.5 text-[9.5px] font-sans text-zinc-400 flex items-center justify-between">
                <span className="truncate">{activePanel.notes}</span>
                <span className="font-mono text-[8px] text-zinc-500 uppercase shrink-0 ml-1.5">
                  {variant.aspectRatio}
                </span>
              </div>
            </div>

            {/* Sequence Telemetry Strip */}
            <div className="flex items-center justify-between rounded-lg border border-white/[0.08] bg-black/50 px-2.5 py-1.5 font-mono text-[9px] text-zinc-400">
              <span className="flex items-center gap-1.5">
                <Image className="size-2.5 text-blue-400" />
                <span>{variant.panels.length} KEYFRAMES</span>
              </span>
              <span>·</span>
              <span className="text-zinc-300 font-semibold">{totalDuration}s ANIMATIC</span>
              <span>·</span>
              <span className="text-blue-300 font-bold">{variant.aspectRatio.split(" ")[0]}</span>
            </div>
          </div>

          {/* Footer Container: Model Engine + Storyboard Action Bar */}
          <div
            className={cn(
              "relative select-none flex flex-col justify-between px-3 py-2.5 rounded-b-xl border-t border-white/[0.08] space-y-2",
              isFullScope
                ? "z-10 bg-black/45 backdrop-blur-xs"
                : "isolate overflow-hidden bg-black/60"
            )}
            style={
              !isFullScope
                ? ({
                    "--collection-art-hue": asciiHue,
                    "--collection-art-saturation": asciiSaturation,
                    "--collection-art-lightness": "55%",
                  } as React.CSSProperties)
                : undefined
            }
          >
            {!isFullScope && (
              <AsciiArt
                appearance={{
                  "--welcome-ascii-kind": asciiKind,
                  "--welcome-ascii-depth": asciiDepth,
                  "--welcome-motion": asciiMotion,
                }}
              />
            )}

            {/* Model Selector & Variant Tag */}
            <div className="relative z-10 flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <GraphNodeModel
                  engine={variant.modelEngine}
                  model={variant.modelName}
                  onChange={async (newEng) => {
                    setVariantsList((prev) =>
                      prev.map((v) =>
                        v.id === variant.id ? { ...v, modelEngine: newEng } : v
                      )
                    );
                  }}
                  className="[&_select]:bg-black/85 [&_select]:text-blue-200 [&_select]:border-white/10 [&_select]:shadow-md [&_select]:backdrop-blur-md [&_select_option]:bg-zinc-900 [&_select_option]:text-white font-medium text-xs rounded-md"
                />
              </div>
              <span className="text-[9px] font-mono text-zinc-400 shrink-0">
                {variant.label}
              </span>
            </div>

            {/* Action Bar: Play Animatic & Add Panel */}
            <div className="relative z-10 flex items-center gap-1.5 pt-1.5 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (isPlaying) {
                    setPlayingVariantId(null);
                    showToast(`⏸ Paused animatic at Frame ${variant.activePanelIndex + 1}`);
                  } else {
                    let offset = 0;
                    for (let i = 0; i < variant.activePanelIndex; i++) {
                      offset += variant.panels[i].duration;
                    }
                    setPlaybackElapsedSec(offset);
                    setPlayingVariantId(variant.id);
                    showToast(`▶ Playing animatic (${totalDuration}s) inside viewport`);
                  }
                }}
                className={cn(
                  "flex-1 inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1 text-[10px] font-semibold transition active:scale-95 shadow-xs",
                  isPlaying
                    ? "border border-blue-400 bg-blue-500/30 text-blue-100 shadow-[0_0_12px_rgba(96,165,250,0.4)] animate-pulse"
                    : "border border-blue-400/30 bg-blue-500/15 text-blue-200 hover:bg-blue-500/25 hover:border-blue-400/50"
                )}
                title={isPlaying ? "Pause in-node animatic" : "Play animatic inside viewport"}
              >
                {isPlaying ? (
                  <>
                    <Pause className="size-3 fill-blue-200 text-blue-200" />
                    <span>Pause Animatic</span>
                  </>
                ) : (
                  <>
                    <Play className="size-3 fill-blue-300 text-blue-300" />
                    <span>Play Animatic</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const nextNum = variant.panels.length + 1;
                  const newPanel: StoryboardPanel = {
                    id: `PNL_0${nextNum}`,
                    label: `Panel 0${nextNum}: Continuation setup`,
                    beat: `Action beat continuation for ${variant.title}.`,
                    camera: "Medium 35mm Prime",
                    notes: "Keyframe composition notes.",
                    duration: 3.5,
                  };
                  setVariantsList((prev) =>
                    prev.map((v) =>
                      v.id === variant.id
                        ? {
                            ...v,
                            panels: [...v.panels, newPanel],
                            activePanelIndex: v.panels.length,
                          }
                        : v
                    )
                  );
                  showToast(`Added Frame 0${nextNum} to ${variant.label}`);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[10px] font-medium text-zinc-300 hover:bg-white/10 hover:text-white transition active:scale-95"
                title="Add keyframe panel"
              >
                <Plus className="size-3" />
                <span>Panel</span>
              </button>
            </div>
          </div>

          {/* Output Port: Spawn Next Stage (Stage 6: Shot Optics) */}
          <div
            className="nodrag nopan absolute -right-3 top-1/2 -translate-y-1/2 z-30"
            onClick={(e) => {
              e.stopPropagation();
              showToast("Connecting to Stage 6: Shot Optics & Previs");
            }}
          >
            <div
              className="flex size-6 items-center justify-center rounded-full border border-blue-400/60 bg-zinc-950 text-blue-400 shadow-[0_0_10px_rgba(96,165,250,0.3)] hover:scale-110 hover:bg-blue-400 hover:text-black transition cursor-pointer"
              title="Add Shot Optics (Stage 6)"
            >
              <Plus className="size-3.5 stroke-[2.5]" />
            </div>
          </div>
        </article>
      </div>
    );
  };

  // =========================================================================
  // RENDER CURRENT / LEGACY STORYBOARD NODE CARD (FOR DIRECT COMPARISON)
  // =========================================================================
  const renderCurrentCard = () => {
    return (
      <div className="relative">
        <GraphNodeCard
          kind="storyboard"
          stage="storyboard"
          title={activeVariant.title}
          sceneCode={activeVariant.sceneCode}
          versionLabel={activeVariant.label}
          hasVariants={hasVariants}
          isActiveVariant={activeVariant.status === "Active"}
          selected={selectedCardId === "legacy"}
          isDimmed={isDimmed}
          isHudOpen={isHudOpen}
          isStale={isStale}
          staleReason={staleReason}
          onSelect={() => setSelectedCardId("legacy")}
          body={
            <div className="space-y-2">
              <ShotOpticsPreview lens="35mm Prime" motion="Slow Push-In" />
              <StoryboardPanelPreview
                beat={activeVariant.panels[0]?.beat || "Panel beat"}
                notes={activeVariant.panels[0]?.notes || "Notes"}
              />
            </div>
          }
          footer={
            <GraphNodeModel
              engine={activeVariant.modelEngine}
              model={activeVariant.modelName}
              onChange={async (newEng) => {
                setVariantsList((prev) =>
                  prev.map((v) =>
                    v.id === activeVariant.id ? { ...v, modelEngine: newEng } : v
                  )
                );
              }}
            />
          }
          actions={
            <GraphNodeActions
              versions={versionsForBadge}
              onSelectVersion={(id) => handleActivateVariant(id)}
              onCreateVariant={() => handleBranchVariant()}
              secondary={[
                {
                  label: "Rename",
                  icon: Edit2,
                  run: () => {
                    setTitleDraft(activeVariant.title);
                    setEditingTitleId(activeVariant.id);
                  },
                },
                {
                  label: "Delete",
                  icon: Trash2,
                  run: () => alert("Delete node action"),
                },
              ]}
            />
          }
        />
        <GraphNodePorts
          variants={true}
          ports={[{ id: "out", name: "Shot Optics", direction: "output", connectable: true }]}
          childrenTypes={graphChildren.storyboard}
          onAdd={(stage) => alert(`Spawn next stage: ${stage}`)}
        />
      </div>
    );
  };

  // =========================================================================
  // REACT FLOW NODES & TYPES (STATE VARIANTS CANVAS)
  // =========================================================================
  const nodeTypes = useMemo(
    () => ({
      // State 1: Active Variant (v1.0)
      activeStoryboardVariant: () => {
        const v = variantsList.find((item) => item.id === activeVariantId) || variantsList[0];
        return (
          <div className="flex flex-col items-center space-y-2">
            <span className="rounded-full bg-blue-400/15 px-3 py-1 font-mono text-[10px] font-bold text-blue-300 uppercase tracking-wider border border-blue-400/30 shadow-xs">
              Active State ({v.label})
            </span>
            {renderRedesignedCard(v, undefined, true, false)}
          </div>
        );
      },

      // State 2: Candidate Variant (v1.1)
      candidateStoryboardVariant: () => {
        const v = variantsList.find((item) => item.id !== activeVariantId) || variantsList[1];
        return (
          <div className="flex flex-col items-center space-y-2">
            <span className="rounded-full bg-zinc-800/80 px-3 py-1 font-mono text-[10px] font-bold text-zinc-300 uppercase tracking-wider border border-white/10 shadow-xs">
              Candidate State ({v.label})
            </span>
            {renderRedesignedCard(v, undefined, false, false)}
          </div>
        );
      },

      // State 3: Selected State (v1.0)
      selectedStoryboardVariant: () => {
        const v = variantsList.find((item) => item.id === activeVariantId) || variantsList[0];
        return (
          <div className="flex flex-col items-center space-y-2">
            <span className="rounded-full bg-blue-400/20 px-3 py-1 font-mono text-[10px] font-bold text-blue-300 uppercase tracking-wider border border-blue-400/30 shadow-xs">
              Selected State ({v.label})
            </span>
            {renderRedesignedCard(v, undefined, true, true)}
          </div>
        );
      },

      // State 4: Legacy Comparison
      legacyNode: () => (
        <div className="flex flex-col items-center space-y-2">
          <span className="rounded-full bg-zinc-800 px-3 py-1 font-mono text-[10px] font-bold text-zinc-400 uppercase tracking-wider border border-white/5 shadow-md">
            Legacy Comparison
          </span>
          {renderCurrentCard()}
        </div>
      ),
    }),
    [
      variantsList,
      activeVariantId,
      selectedCardId,
      asciiScope,
      asciiKind,
      asciiMotion,
      asciiDepth,
      asciiHue,
      isDimmed,
      isHudOpen,
      isStale,
      editingTitleId,
      titleDraft,
    ]
  );

  // Flow Nodes Layout in 2x2 Clean Grid
  const flowNodes: Node[] = useMemo(
    () => [
      {
        id: "active-node",
        type: "activeStoryboardVariant",
        position: { x: 50, y: 50 },
        data: {},
      },
      {
        id: "candidate-node",
        type: "candidateStoryboardVariant",
        position: { x: 490, y: 50 },
        data: {},
      },
      {
        id: "selected-node",
        type: "selectedStoryboardVariant",
        position: { x: 50, y: 560 },
        data: {},
      },
      {
        id: "legacy-node",
        type: "legacyNode",
        position: { x: 490, y: 560 },
        data: {},
      },
    ],
    []
  );

  return (
    <div className="relative flex h-full w-full bg-[#080b0f] text-zinc-100 overflow-hidden font-sans">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-lg border border-blue-400/40 bg-zinc-950/95 px-4 py-2.5 text-xs font-semibold text-blue-300 shadow-xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-2">
          <Sparkles className="size-3.5 text-blue-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* ===================================================================
          LEFT CONTROLLER PANEL (1 TAB: STATE VARIANTS & PANELS CONTROLLER)
          =================================================================== */}
      <aside className="relative z-20 flex w-88 flex-col border-r border-white/[0.08] bg-black/60 backdrop-blur-2xl shrink-0">
        {/* Top Header of Left Pane */}
        <div className="flex h-14 items-center justify-between border-b border-white/[0.08] px-4">
          <div className="flex items-center gap-2.5">
            <span className="flex size-7 items-center justify-center rounded-lg bg-blue-400 font-mono font-black text-xs text-black shadow-md">
              05
            </span>
            <div>
              <h2 className="text-xs font-black tracking-wider uppercase text-zinc-100 flex items-center gap-1.5">
                <span>Storyboard Lab</span>
                <span className="rounded bg-blue-400/20 px-1.5 py-0.2 font-mono text-[9px] text-blue-300 border border-blue-400/30">
                  Stage 05
                </span>
              </h2>
              <p className="text-[10px] text-zinc-400 font-mono">
                Keyframes · Stacked Decks · Royal Blue #3b82f6
              </p>
            </div>
          </div>

          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[10px] text-zinc-300 hover:bg-white/10 hover:text-white transition"
              title="Return to gallery"
            >
              <ArrowLeft className="size-3" />
              <span>Back</span>
            </button>
          )}
        </div>

        {/* Dedicated Controller Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5 custom-scrollbar text-xs">
          {/* Active Pipeline Status Banner */}
          <div className="rounded-xl border border-blue-500/25 bg-blue-950/20 p-3 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase font-bold text-blue-400 tracking-wider">
                Active Storyboard Deck
              </span>
              <span className="rounded-full bg-blue-400/20 px-2 py-0.5 font-mono text-[9px] font-bold text-blue-300 border border-blue-400/30">
                {activeVariant.label}
              </span>
            </div>
            <p className="text-[11px] font-medium text-zinc-200 line-clamp-1">
              {activeVariant.title}
            </p>
            <div className="flex items-center gap-2 text-[10px] text-zinc-400 font-mono">
              <span>{activeVariant.panels.length} Frames</span>
              <span>·</span>
              <span>{calculateTotalDuration(activeVariant.panels)}s Total</span>
              <span>·</span>
              <span className="text-blue-300 font-bold">{activeVariant.sceneCode}</span>
            </div>
          </div>

          {/* Storyboard Setup */}
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-white/[0.06] pb-1.5">
              <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 font-mono">
                Deck Setup
              </label>
              <span className="text-[9.5px] font-mono text-zinc-500">
                Editing: {activeVariant.label}
              </span>
            </div>

            <div>
              <label className="text-[10px] font-mono text-zinc-400 block mb-1">
                Storyboard Title
              </label>
              <input
                type="text"
                value={activeVariant.title}
                onChange={(e) => {
                  const val = e.target.value;
                  setVariantsList((prev) =>
                    prev.map((v) =>
                      v.id === activeVariant.id ? { ...v, title: val } : v
                    )
                  );
                }}
                className="w-full rounded-md border border-white/10 bg-black/60 px-2.5 py-1.5 font-sans text-xs text-zinc-100 focus:border-blue-400 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] font-mono text-zinc-400 block mb-1">
                  Scene Code
                </label>
                <input
                  type="text"
                  value={activeVariant.sceneCode}
                  onChange={(e) => {
                    const val = e.target.value;
                    setVariantsList((prev) =>
                      prev.map((v) =>
                        v.id === activeVariant.id ? { ...v, sceneCode: val } : v
                      )
                    );
                  }}
                  className="w-full rounded-md border border-white/10 bg-black/60 px-2.5 py-1.5 font-mono text-xs text-blue-300 focus:border-blue-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="text-[10px] font-mono text-zinc-400 block mb-1">
                  Aspect Ratio
                </label>
                <select
                  value={activeVariant.aspectRatio}
                  onChange={(e) => {
                    const val = e.target.value;
                    setVariantsList((prev) =>
                      prev.map((v) =>
                        v.id === activeVariant.id ? { ...v, aspectRatio: val } : v
                      )
                    );
                  }}
                  className="w-full rounded-md border border-white/10 bg-black/60 px-2 py-1.5 font-mono text-xs text-zinc-200 focus:border-blue-400 focus:outline-none"
                >
                  <option value="2.39:1 Anamorphic">2.39:1 Anamorphic</option>
                  <option value="16:9 Cinema">16:9 Cinema</option>
                  <option value="9:16 Vertical">9:16 Vertical</option>
                  <option value="1:1 Square">1:1 Square</option>
                </select>
              </div>
            </div>
          </div>

          {/* Keyframe Panels Editor */}
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-white/[0.06] pb-1.5">
              <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 font-mono">
                Keyframe Panels ({activeVariant.panels.length})
              </label>
              <button
                type="button"
                onClick={() => {
                  const nextNum = activeVariant.panels.length + 1;
                  const newPanel: StoryboardPanel = {
                    id: `PNL_0${nextNum}`,
                    label: `Panel 0${nextNum}: New Keyframe`,
                    beat: `Action beat for panel 0${nextNum}.`,
                    camera: "Medium 35mm Prime",
                    notes: "Lighting and continuity notes.",
                    duration: 3.5,
                  };
                  setVariantsList((prev) =>
                    prev.map((v) =>
                      v.id === activeVariant.id
                        ? {
                            ...v,
                            panels: [...v.panels, newPanel],
                            activePanelIndex: v.panels.length,
                          }
                        : v
                    )
                  );
                  showToast(`Added Frame 0${nextNum}`);
                }}
                className="flex items-center gap-1 text-[9.5px] font-mono font-bold text-blue-400 hover:text-blue-300 transition"
              >
                <Plus className="size-3" />
                <span>Add Panel</span>
              </button>
            </div>

            <div className="space-y-2">
              {activeVariant.panels.map((pnl, idx) => (
                <div
                  key={pnl.id}
                  className={cn(
                    "rounded-lg border p-2.5 space-y-1.5 transition",
                    idx === activeVariant.activePanelIndex
                      ? "border-blue-400/50 bg-blue-950/20"
                      : "border-white/10 bg-black/40"
                  )}
                >
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() =>
                        setVariantsList((prev) =>
                          prev.map((v) =>
                            v.id === activeVariant.id
                              ? { ...v, activePanelIndex: idx }
                              : v
                          )
                        )
                      }
                      className="font-mono text-[9px] font-bold text-blue-300 hover:underline flex items-center gap-1"
                    >
                      <span>{pnl.id}</span>
                      {idx === activeVariant.activePanelIndex && (
                        <span className="rounded bg-blue-400/20 px-1 py-0.2 text-[8px] text-blue-200">
                          Active
                        </span>
                      )}
                    </button>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={pnl.camera}
                        onChange={(e) => {
                          const val = e.target.value;
                          setVariantsList((prev) =>
                            prev.map((v) =>
                              v.id === activeVariant.id
                                ? {
                                    ...v,
                                    panels: v.panels.map((p) =>
                                      p.id === pnl.id ? { ...p, camera: val } : p
                                    ),
                                  }
                                : v
                            )
                          );
                        }}
                        className="rounded border border-white/10 bg-zinc-900 px-1.5 py-0.5 font-mono text-[8.5px] text-zinc-300 w-28 truncate"
                        placeholder="Camera lens/move"
                      />
                      {activeVariant.panels.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            setVariantsList((prev) =>
                              prev.map((v) =>
                                v.id === activeVariant.id
                                  ? {
                                      ...v,
                                      panels: v.panels.filter((p) => p.id !== pnl.id),
                                      activePanelIndex: Math.max(
                                        0,
                                        v.activePanelIndex - 1
                                      ),
                                    }
                                  : v
                              )
                            );
                          }}
                          className="text-zinc-500 hover:text-red-400 transition"
                          title="Remove panel"
                        >
                          <Trash2 className="size-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <textarea
                    rows={2}
                    value={pnl.beat}
                    onChange={(e) => {
                      const val = e.target.value;
                      setVariantsList((prev) =>
                        prev.map((v) =>
                          v.id === activeVariant.id
                            ? {
                                ...v,
                                panels: v.panels.map((p) =>
                                  p.id === pnl.id ? { ...p, beat: val } : p
                                ),
                              }
                            : v
                        )
                      );
                    }}
                    className="w-full rounded border border-white/5 bg-zinc-900/80 px-2 py-1 text-[11px] text-zinc-200 focus:border-blue-400 focus:outline-none resize-none font-sans"
                    placeholder="Action beat narrative"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Model Engine Selector */}
          <div className="space-y-2">
            <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 font-mono block">
              Model Engine
            </label>
            <div className="rounded-lg border border-white/[0.08] bg-black/40 p-2.5">
              <GraphNodeModel
                engine={activeVariant.modelEngine}
                model={activeVariant.modelName}
                onChange={async (newEng) => {
                  setVariantsList((prev) =>
                    prev.map((v) =>
                      v.id === activeVariant.id ? { ...v, modelEngine: newEng } : v
                    )
                  );
                }}
              />
            </div>
          </div>

          {/* ASCII Appearance Controls (Leva Sync) */}
          <div className="space-y-3 pt-2 border-t border-white/[0.08]">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold uppercase tracking-wider text-blue-400 font-mono flex items-center gap-1.5">
                <span>ASCII Atmosphere</span>
                <span className="text-[9px] font-normal text-zinc-400">(Blue #3b82f6)</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  setAsciiHue(220);
                  setAsciiDepth(0.85);
                  setAsciiKind("40");
                  setAsciiMotion("running");
                  showToast("Reset ASCII atmosphere to default Blue");
                }}
                className="text-[9px] font-mono text-zinc-400 hover:text-blue-300 transition"
              >
                Reset
              </button>
            </div>

            {/* Scope Toggle */}
            <div>
              <label className="text-[10px] font-mono text-zinc-400 block mb-1">
                Background Scope
              </label>
              <div className="grid grid-cols-2 gap-1.5 font-mono text-[9px]">
                <button
                  type="button"
                  onClick={() => setAsciiScope("full")}
                  className={cn(
                    "rounded px-2 py-1.5 text-center transition border",
                    asciiScope === "full"
                      ? "bg-blue-400/20 text-blue-300 border-blue-400/40 font-bold"
                      : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10 hover:text-white"
                  )}
                >
                  Full Card
                </button>
                <button
                  type="button"
                  onClick={() => setAsciiScope("footer")}
                  className={cn(
                    "rounded px-2 py-1.5 text-center transition border",
                    asciiScope === "footer"
                      ? "bg-blue-400/20 text-blue-300 border-blue-400/40 font-bold"
                      : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10 hover:text-white"
                  )}
                >
                  Footer Only
                </button>
              </div>
            </div>

            {/* ASCII Scene Preset */}
            <div>
              <label className="text-[10px] font-mono text-zinc-400 block mb-1">
                ASCII Mesh Preset
              </label>
              <div className="grid grid-cols-4 gap-1 font-mono text-[9px]">
                {(["36", "40", "41", "44"] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => setAsciiKind(kind)}
                    className={cn(
                      "rounded py-1 text-center border transition",
                      asciiKind === kind
                        ? "bg-blue-400/20 text-blue-300 border-blue-400/40 font-bold"
                        : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10"
                    )}
                  >
                    #{kind}
                  </button>
                ))}
              </div>
            </div>

            {/* Motion & Depth */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[9px] font-mono text-zinc-400 block mb-1">Motion</label>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setAsciiMotion("running")}
                    className={cn(
                      "flex-1 rounded px-1.5 py-1 text-center font-mono text-[9px] border",
                      asciiMotion === "running"
                        ? "bg-blue-400/20 text-blue-300 border-blue-400/40 font-bold"
                        : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10"
                    )}
                  >
                    Dynamic
                  </button>
                  <button
                    type="button"
                    onClick={() => setAsciiMotion("paused")}
                    className={cn(
                      "flex-1 rounded px-1.5 py-1 text-center font-mono text-[9px] border",
                      asciiMotion === "paused"
                        ? "bg-blue-400/20 text-blue-300 border-blue-400/40 font-bold"
                        : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10"
                    )}
                  >
                    Static
                  </button>
                </div>
              </div>

              <div>
                <div className="flex justify-between text-[9px] font-mono text-zinc-400 mb-1">
                  <span>Depth</span>
                  <span className="text-blue-300">{asciiDepth.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min="0.2"
                  max="1.5"
                  step="0.05"
                  value={asciiDepth}
                  onChange={(e) => setAsciiDepth(parseFloat(e.target.value))}
                  className="w-full accent-blue-400 cursor-pointer"
                />
              </div>
            </div>

            {/* Hue Slider */}
            <div>
              <div className="flex justify-between text-[9px] font-mono text-zinc-400 mb-1">
                <span>Palette Hue (Stage 5 Blue)</span>
                <span className="text-blue-300">{asciiHue}°</span>
              </div>
              <input
                type="range"
                min="0"
                max="360"
                step="5"
                value={asciiHue}
                onChange={(e) => setAsciiHue(parseInt(e.target.value, 10))}
                className="w-full accent-blue-400 cursor-pointer"
              />
            </div>
          </div>

          {/* Quick Simulation Toggles */}
          <div className="space-y-2 pt-2 border-t border-white/[0.08]">
            <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 font-mono block">
              Node States Simulation
            </label>
            <div className="grid grid-cols-2 gap-1.5 font-mono text-[9px]">
              <button
                type="button"
                onClick={() => setIsStale(!isStale)}
                className={cn(
                  "rounded px-2 py-1.5 border text-center transition",
                  isStale
                    ? "bg-amber-500/20 text-amber-300 border-amber-500/40 font-bold"
                    : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10"
                )}
              >
                ⚠️ Stale Upstream
              </button>
              <button
                type="button"
                onClick={() => setIsDimmed(!isDimmed)}
                className={cn(
                  "rounded px-2 py-1.5 border text-center transition",
                  isDimmed
                    ? "bg-white/20 text-white border-white/30 font-bold"
                    : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10"
                )}
              >
                🌫️ Dimmed
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* ===================================================================
          MAIN CANVAS VIEWPORT (STATE VARIANTS CANVAS)
          =================================================================== */}
      <main className="relative flex-1 h-full w-full overflow-hidden">
        {/* Top Floating Control Pill */}
        <div className="absolute top-4 left-6 z-30 flex items-center gap-3">
          <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/75 px-3.5 py-1.5 backdrop-blur-xl shadow-lg">
            <span className="size-2 rounded-full bg-blue-400 animate-pulse" />
            <span className="font-mono text-xs font-semibold text-zinc-200">
              Stage 5 Storyboard Canvas
            </span>
            <span className="rounded bg-blue-400/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-blue-300 border border-blue-400/30">
              1 View · 4 State Variants
            </span>
          </div>

          {/* Canvas Background Style */}
          <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-black/60 p-1 backdrop-blur-md">
            {(["dots", "grid", "plain"] as const).map((bg) => (
              <button
                key={bg}
                type="button"
                onClick={() => setCanvasBg(bg)}
                className={cn(
                  "rounded-lg px-2 py-0.5 font-mono text-[9px] capitalize transition",
                  canvasBg === bg ? "bg-white/15 text-white font-bold" : "text-zinc-400 hover:text-white"
                )}
              >
                {bg}
              </button>
            ))}
          </div>
        </div>

        {/* Floating HUD Overlay if opened */}
        {isHudOpen && (
          <div className="absolute top-8 left-8 z-50">
            <StoryboardFloatingHud
              node={mockNode}
              project={mockProject}
              onUpdateProject={() => {}}
              onClose={() => setIsHudOpen(false)}
              onAutoAddNextStage={(nodeId, stage) => showToast(`Added child ${stage} from ${nodeId}`)}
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
          className="bg-[#080b0f]"
        >
          {canvasBg === "dots" && (
            <Background color="#3b82f6" gap={24} size={1} className="opacity-15" />
          )}
          {canvasBg === "grid" && (
            <Background color="#334155" gap={28} size={1} className="opacity-25" />
          )}
          <Controls className="bg-black/80 border border-white/10 text-white rounded-lg shadow-xl" />
        </ReactFlow>
      </main>
    </div>
  );
}
