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
  Check,
  Clapperboard,
  Edit2,
  Film,
  GitBranch,
  MapPin,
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
import { SceneShotsPreview } from "../graph/StagePreviews";
import { SceneFloatingHud } from "../hud/SceneFloatingHud";
import type { ModelEngine, FilmProject, VersionNode, ProductionScene } from "../../../types";

export interface SceneNodePlaygroundProps {
  onBack?: () => void;
}

export function SceneNodePlayground({ onBack }: SceneNodePlaygroundProps) {
  return (
    <ReactFlowProvider>
      <SceneNodePlaygroundContent onBack={onBack} />
    </ReactFlowProvider>
  );
}

interface SceneShot {
  id: string;
  title: string;
  duration: number;
  status: "Covered" | "Previs" | "Ready";
  takeTag: string;
}

interface SceneVariantData {
  id: string;
  label: string;
  status: "Active" | "Candidate" | "Draft";
  title: string;
  sceneCode: string;
  locationHeading: string;
  atmosphere: string;
  dramaticBeat: string;
  targetDurationSec: number;
  shots: SceneShot[];
  modelEngine: ModelEngine;
  modelName: string;
  logSummary: string;
}

function SceneNodePlaygroundContent({ onBack }: SceneNodePlaygroundProps) {
  // =========================================================================
  // VARIANTS & VERSIONS DATA MODEL (STAGE 4: SCENE / COVERAGE)
  // =========================================================================
  const hasVariants = true;
  const [activeVariantId, setActiveVariantId] = useState<string>("scene-var-1");
  const [selectedCardId, setSelectedCardId] = useState<string>("scene-var-1");
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [variantsList, setVariantsList] = useState<SceneVariantData[]>([
    {
      id: "scene-var-1",
      label: "v1.0",
      status: "Active",
      title: "Scene 01 · Derelict Subway Descent",
      sceneCode: "SC_01",
      locationHeading: "EXT. DERELICT SUBWAY - NIGHT",
      atmosphere: "Wet ferroconcrete, conduit sparks, distant surveillance sirens",
      dramaticBeat: "Kael enters the flooded transit grid in search of the encrypted relay.",
      targetDurationSec: 15.0,
      shots: [
        {
          id: "SH_01",
          title: "Wide crane establishing over rusted turnstiles",
          duration: 4.0,
          status: "Covered",
          takeTag: "Take 02",
        },
        {
          id: "SH_02",
          title: "Tight OTS on Kael's flickering retinal HUD",
          duration: 3.5,
          status: "Covered",
          takeTag: "Take 01",
        },
        {
          id: "SH_03",
          title: "Tracking low push down flooded conduit tunnel",
          duration: 7.0,
          status: "Covered",
          takeTag: "Take 04",
        },
      ],
      modelEngine: "claude-cli",
      modelName: "claude-3-5-sonnet",
      logSummary: "Primary sequence · 3-shot coverage with 14.5s total cut",
    },
    {
      id: "scene-var-2",
      label: "v1.1",
      status: "Candidate",
      title: "Scene 01 · Skybridge High-Altitude Leap",
      sceneCode: "SC_01_ALT",
      locationHeading: "EXT. SKYBRIDGE 04 - NIGHT",
      atmosphere: "Gale force crosswinds, gunship searchlights, Mag-Lev vibrations",
      dramaticBeat: "Syndicate gunships corner Kael on the Mag-Lev bridge deck, forcing a blind drop.",
      targetDurationSec: 14.0,
      shots: [
        {
          id: "SH_01",
          title: "Extreme wide drone track across Mag-Lev railway",
          duration: 5.0,
          status: "Covered",
          takeTag: "Take 01",
        },
        {
          id: "SH_02",
          title: "Medium profile sprint on frosted glass guardrail",
          duration: 3.0,
          status: "Previs",
          takeTag: "Take 03",
        },
        {
          id: "SH_03",
          title: "FPV plunge off bridge lip toward train roof",
          duration: 4.5,
          status: "Ready",
          takeTag: "Pending",
        },
      ],
      modelEngine: "antigravity-cli",
      modelName: "gemini-2.0-flash",
      logSummary: "High kinetic alternate · Rooftop chase and leap sequence",
    },
    {
      id: "scene-var-3",
      label: "v2.0",
      status: "Draft",
      title: "Scene 01 · Club Elysium Infiltration",
      sceneCode: "SC_01_VIP",
      locationHeading: "INT. CLUB ELYSIUM - VIP LOUNGE",
      atmosphere: "Velvet dimness, laser haze, low bass sub-frequencies",
      dramaticBeat: "Kael blends into the VIP lounge to clone the director's biometric keycard.",
      targetDurationSec: 16.0,
      shots: [
        {
          id: "SH_01",
          title: "Slow steady glide across champagne mezzanine",
          duration: 6.0,
          status: "Covered",
          takeTag: "Take 01",
        },
        {
          id: "SH_02",
          title: "Choker close-up on executive biometric scanner",
          duration: 2.5,
          status: "Previs",
          takeTag: "Take 02",
        },
        {
          id: "SH_03",
          title: "Two-shot across tinted syndicate terminal glass",
          duration: 5.5,
          status: "Ready",
          takeTag: "Pending",
        },
      ],
      modelEngine: "claude-cli",
      modelName: "claude-3-5-sonnet",
      logSummary: "Stealth espionage cut · Dialogue & social engineering",
    },
  ]);

  // Inline Rename Editing State
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState("");

  // ASCII Background States (Purple / Violet Stage 4 Theme default: hue 280)
  const [asciiScope, setAsciiScope] = useState<"full" | "footer">("full");
  const [asciiKind, setAsciiKind] = useState<"36" | "40" | "41" | "44">("36");
  const [asciiMotion, setAsciiMotion] = useState<"running" | "paused">("running");
  const [asciiDepth, setAsciiDepth] = useState<number>(0.85);
  const [asciiHue, setAsciiHue] = useState<number>(280); // 280 = Purple / Violet (Scene Stage)
  const asciiSaturation = "80%";

  // Common Node Interaction States
  const [isDimmed, setIsDimmed] = useState(false);
  const [isHudOpen, setIsHudOpen] = useState(false);
  const [isStale, setIsStale] = useState(false);
  const [staleReason] = useState("Upstream Script dialogue line modified");

  const [canvasBg, setCanvasBg] = useState<"grid" | "dots" | "plain">("dots");

  // Helper: Active Variant Data
  const activeVariant = useMemo(
    () => variantsList.find((v) => v.id === activeVariantId) || variantsList[0],
    [variantsList, activeVariantId]
  );

  const mockScene: ProductionScene = useMemo(
    () => ({
      id: "scene_01",
      name: activeVariant.locationHeading,
      order: 1,
      targetDurationSec: activeVariant.targetDurationSec,
    }),
    [activeVariant]
  );

  const mockProject: FilmProject = useMemo(() => {
    const shotNodes: Record<string, VersionNode> = {};
    activeVariant.shots.forEach((shot) => {
      shotNodes[shot.id] = {
        id: shot.id,
        stage: "shot",
        sceneId: "scene_01",
        title: shot.title,
        plannedDurationSec: shot.duration,
        modelEngine: "external",
        artifacts: {},
      } as unknown as VersionNode;
    });

    return {
      id: "proj-playground",
      name: "Playground Project",
      projectRoot: "/tmp/playground",
      aspectRatio: "16:9",
      targetDurationSec: 60,
      fps: 24,
      revision: 1,
      styleMarkdown: "",
      styleTokens: {} as any,
      scenes: [mockScene],
      nodes: {
        ...shotNodes,
        [activeVariant.id]: {
          id: activeVariant.id,
          stage: "scene",
          sceneId: "scene_01",
          title: activeVariant.title,
          prompt: activeVariant.atmosphere,
          plannedDurationSec: activeVariant.targetDurationSec,
          modelEngine: activeVariant.modelEngine,
          modelName: activeVariant.modelName,
          versionLabel: "v1.0",
          position: { x: 0, y: 0 },
          metadata: { createdAt: new Date().toISOString() },
          artifacts: {
            textContent: activeVariant.atmosphere,
          },
        } as unknown as VersionNode,
      },
      edges: {},
      timelines: {
        cut_01: {
          id: "cut_01",
          name: "Working Cut",
          fps: 24,
          sequence: [
            {
              id: "placement_scene_01",
              sceneId: "scene_01",
              shots: activeVariant.shots.map((s, idx) => ({
                shotId: s.id,
                placementId: `pl_${idx + 1}`,
                trimStartSec: 0,
                durationSec: s.duration,
                videoTakeId: s.status === "Covered" ? `take_${s.id}` : undefined,
              })),
            },
          ],
        } as any,
      },
    } as unknown as FilmProject;
  }, [activeVariant, mockScene]);

  // Helper: Format GraphVersion list for Dropdown
  const versionsForBadge: GraphVersion[] = useMemo(
    () =>
      variantsList.map((v) => ({
        id: v.id,
        label: v.label,
        status: v.id === activeVariantId ? "Active" : "Candidate",
      })),
    [variantsList, activeVariantId]
  );

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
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
    showToast(`✓ Set ${target?.label ?? "Variant"} as Active scene take`);
  };

  // Action: Branch / Duplicate Variant
  const handleBranchVariant = (sourceId?: string) => {
    const src = variantsList.find((v) => v.id === sourceId) || activeVariant;
    const nextVerIndex = variantsList.length + 1;
    const newId = `scene-var-${Date.now()}`;
    const newVariant: SceneVariantData = {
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

  // Action: Rename Title Commit
  const handleCommitRename = (variantId: string) => {
    if (titleDraft.trim()) {
      setVariantsList((prev) =>
        prev.map((v) =>
          v.id === variantId ? { ...v, title: titleDraft.trim() } : v
        )
      );
      showToast("Updated scene title");
    }
    setEditingTitleId(null);
  };

  // Calculate Total Duration
  const calculateTotalDuration = (shots: SceneShot[]) =>
    shots.reduce((acc, s) => acc + s.duration, 0).toFixed(1);

  // =========================================================================
  // RENDER APPROVED SCENE NODE CARD (STAGE 4: PURPLE / VIOLET THEME)
  // =========================================================================
  const renderRedesignedCard = (
    variant: SceneVariantData,
    customWidth?: number,
    forceActiveState?: boolean,
    forceSelectedState?: boolean
  ) => {
    const isActive = forceActiveState !== undefined ? forceActiveState : variant.id === activeVariantId;
    const isSelected = forceSelectedState !== undefined ? forceSelectedState : selectedCardId === variant.id;
    const isFullScope = asciiScope === "full";
    const isEditingTitle = editingTitleId === variant.id;
    const totalDuration = calculateTotalDuration(variant.shots);
    const targetDuration = variant.targetDurationSec || 15.0;
    const pacingPercent = Math.min(100, Math.round((parseFloat(totalDuration) / targetDuration) * 100));
    const coveredCount = variant.shots.filter((s) => s.status === "Covered").length;

    const getCardBorder = () => {
      if (isSelected) {
        return "border-purple-400/80 ring-2 ring-purple-400/40 shadow-[0_0_24px_rgba(168,85,247,0.22)]";
      }
      if (isActive) {
        return "border-purple-400/60 ring-1 ring-purple-400/30 shadow-[0_0_16px_rgba(168,85,247,0.16)]";
      }
      return "border-white/[0.08] hover:border-white/20";
    };

    return (
      <article
        onClick={() => setSelectedCardId(variant.id)}
        style={{ width: customWidth ?? 336 }}
        className={cn(
          "group relative select-none overflow-visible rounded-xl border text-zinc-100 transition-all duration-200 cursor-pointer shadow-xl",
          "bg-gradient-to-b from-purple-500/10 via-zinc-950/95 to-zinc-950 backdrop-blur-xl",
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
          <div className="relative z-10 flex items-center justify-between border-b border-purple-500/25 bg-purple-500/15 px-3 py-1 font-mono text-[9.5px] text-purple-200 rounded-t-xl">
            <span className="flex items-center gap-1.5 truncate">
              <AlertTriangle className="size-3 text-purple-400 shrink-0" />
              <span className="truncate">{staleReason}</span>
            </span>
            <button
              type="button"
              onClick={() => setIsStale(false)}
              className="rounded bg-purple-500/25 px-1.5 py-0.5 text-[8.5px] font-bold text-purple-100 hover:bg-purple-500/40"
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
            <span className="inline-flex items-center gap-1.5 rounded-full border border-purple-500/30 bg-purple-500/15 px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-purple-300 shadow-xs shrink-0">
              <Clapperboard className="size-3" />
              <span>Scene</span>
            </span>

            {/* Variant & Active State in Header beside Node Type Label (Same Color as Node) */}
            {hasVariants && (
              <GraphNodeVariantBadge
                inline
                color="purple"
                stage="scene"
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
              className="flex size-6 items-center justify-center rounded-md border border-white/10 bg-white/5 text-zinc-400 hover:border-purple-400/50 hover:bg-purple-500/20 hover:text-purple-300 transition active:scale-95"
              title="Branch new scene take"
            >
              <GitBranch className="size-3" />
            </button>

            <button
              type="button"
              onClick={() => setIsHudOpen(!isHudOpen)}
              className={cn(
                "flex size-6 items-center justify-center rounded-md border transition active:scale-95",
                isHudOpen
                  ? "border-purple-400/50 bg-purple-400/25 text-purple-300"
                  : "border-white/10 bg-white/5 text-zinc-400 hover:bg-white/15 hover:text-white"
              )}
              title={isHudOpen ? "Close HUD" : "Open HUD"}
            >
              <Sliders className="size-3" />
            </button>

            <button
              type="button"
              onClick={() => {
                if (confirm(`Delete scene variant ${variant.label}?`)) {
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
                  className="h-7 w-full rounded-md border border-purple-400/60 bg-black/90 px-2.5 font-sans text-xs text-zinc-100 focus:border-purple-400 focus:outline-none focus:ring-1 focus:ring-purple-400/50"
                />
                <button
                  type="button"
                  onClick={() => handleCommitRename(variant.id)}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-purple-400 text-black hover:bg-purple-300 transition active:scale-95 shadow-xs"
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
                    className="text-xs font-bold tracking-tight text-zinc-100 leading-snug cursor-text hover:text-purple-200 transition truncate"
                    title="Double-click to rename"
                  >
                    {variant.title}
                  </h3>
                  <span className="shrink-0 rounded bg-purple-500/10 px-1.5 py-0.5 font-mono text-[9px] text-purple-300 border border-purple-500/20">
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

          {/* 1. Setting & Environmental Anchor */}
          <div
            className={cn(
              "rounded-lg border border-purple-500/20 p-2.5 space-y-1.5 transition-colors",
              isFullScope ? "bg-black/65 backdrop-blur-xs" : "bg-black/50"
            )}
          >
            <div className="flex items-center justify-between font-mono text-[9px]">
              <span className="flex items-center gap-1.5 font-bold text-purple-300 uppercase tracking-wide truncate">
                <MapPin className="size-2.5 text-purple-400 shrink-0" />
                <span className="truncate">{variant.locationHeading}</span>
              </span>
              <span className="rounded bg-purple-500/15 px-1.5 py-0.2 font-mono text-[8px] font-bold text-purple-300 border border-purple-500/25 shrink-0">
                ANCHOR
              </span>
            </div>
            <p className="text-[10.5px] text-zinc-300 leading-relaxed font-sans">
              <span className="text-zinc-500 font-mono text-[8.5px] uppercase tracking-wider block font-semibold">
                Atmosphere & Mood
              </span>
              {variant.atmosphere}
            </p>
          </div>

          {/* 2. Coverage Manifest & Pacing Budget Box */}
          <div
            className={cn(
              "rounded-lg border border-white/[0.08] p-3 space-y-2.5 transition-colors",
              isFullScope ? "bg-black/65 backdrop-blur-xs" : "bg-black/50"
            )}
          >
            {/* Header: Pacing Budget + Health */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between font-mono text-[9px]">
                <span className="font-bold text-purple-300 uppercase tracking-wider flex items-center gap-1.5">
                  <Film className="size-2.5 text-purple-400" />
                  <span>Coverage Manifest</span>
                </span>
                <span className="rounded bg-purple-500/15 px-1.5 py-0.5 text-purple-300 font-semibold border border-purple-500/25">
                  {totalDuration}s / {targetDuration.toFixed(1)}s · {coveredCount}/{variant.shots.length} COVERED
                </span>
              </div>

              {/* Pacing Progress Bar */}
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-900 border border-white/5">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-purple-500 to-purple-400 transition-all duration-300 shadow-[0_0_8px_rgba(168,85,247,0.5)]"
                  style={{ width: `${pacingPercent}%` }}
                />
              </div>
            </div>

            {/* Contained Shot Rows */}
            <div className="space-y-1.5">
              {variant.shots.map((shot) => (
                <div
                  key={shot.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    showToast(`Focusing ${shot.id} on canvas`);
                  }}
                  className="flex items-center justify-between rounded-md border border-white/5 bg-zinc-900/60 px-2 py-1.5 text-xs hover:border-purple-400/40 hover:bg-zinc-900/90 transition cursor-pointer group/shot"
                  title={`Click to focus ${shot.id}`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-[9px] font-bold text-purple-300 shrink-0">
                      {shot.id}
                    </span>
                    <span className="truncate text-[10.5px] text-zinc-200 group-hover/shot:text-white font-sans">
                      {shot.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 ml-2">
                    <span className="font-mono text-[9px] text-zinc-400">
                      {shot.duration.toFixed(1)}s
                    </span>
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 font-mono text-[8px] font-bold uppercase",
                        shot.status === "Covered"
                          ? "bg-purple-500/20 text-purple-300 border border-purple-500/30"
                          : shot.status === "Previs"
                            ? "bg-blue-500/20 text-blue-300 border border-blue-500/30"
                            : "bg-zinc-800 text-zinc-400 border border-white/5"
                      )}
                    >
                      {shot.status === "Covered" ? shot.takeTag : shot.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Footer Container: Model Engine + Scene Action Bar */}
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
                className="[&_select]:bg-black/85 [&_select]:text-purple-200 [&_select]:border-white/10 [&_select]:shadow-md [&_select]:backdrop-blur-md [&_select_option]:bg-zinc-900 [&_select_option]:text-white font-medium text-xs rounded-md"
              />
            </div>
            <span className="text-[9px] font-mono text-zinc-400 shrink-0">
              {variant.label}
            </span>
          </div>

          {/* Action Bar: Play Scene Cut & Add Shot */}
          <div className="relative z-10 flex items-center gap-1.5 pt-1.5 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                showToast(`Playing Scene Cut: ${variant.sceneCode} (${totalDuration}s)`);
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md border border-purple-400/30 bg-purple-500/15 px-2.5 py-1 text-[10px] font-semibold text-purple-200 hover:bg-purple-500/25 hover:border-purple-400/50 transition active:scale-95 shadow-xs"
              title="Preview assembled cut for this scene"
            >
              <Play className="size-3 fill-purple-300 text-purple-300" />
              <span>Play Scene Cut</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const nextNum = variant.shots.length + 1;
                const newShot: SceneShot = {
                  id: `SH_0${nextNum}`,
                  title: `New camera setup for ${variant.sceneCode}`,
                  duration: 3.5,
                  status: "Ready",
                  takeTag: "Pending",
                };
                setVariantsList((prev) =>
                  prev.map((v) =>
                    v.id === variant.id ? { ...v, shots: [...v.shots, newShot] } : v
                  )
                );
                showToast(`Added SH_0${nextNum} to ${variant.label}`);
              }}
              className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[10px] font-medium text-zinc-300 hover:bg-white/10 hover:text-white transition active:scale-95"
              title="Add camera setup / shot"
            >
              <Plus className="size-3" />
              <span>Shot</span>
            </button>
          </div>
        </div>

        {/* Output Port: Spawn Next Stage (Stage 5: Storyboard / Shot) */}
        <div
          className="nodrag nopan absolute -right-3 top-1/2 -translate-y-1/2 z-30"
          onClick={(e) => {
            e.stopPropagation();
            showToast("Connecting to Stage 5: Storyboard / Shot Nodes");
          }}
        >
          <div
            className="flex size-6 items-center justify-center rounded-full border border-purple-400/60 bg-zinc-950 text-purple-400 shadow-[0_0_10px_rgba(168,85,247,0.3)] hover:scale-110 hover:bg-purple-400 hover:text-black transition cursor-pointer"
            title="Add Storyboard / Shot (Stage 5)"
          >
            <Plus className="size-3.5 stroke-[2.5]" />
          </div>
        </div>
      </article>
    );
  };

  // =========================================================================
  // RENDER CURRENT / LEGACY SCENE NODE CARD (FOR DIRECT COMPARISON)
  // =========================================================================
  const renderCurrentCard = () => {
    const shotRows = activeVariant.shots.map((s) => ({
      id: s.id,
      title: s.title,
      duration: s.duration,
      covered: s.status === "Covered",
      outdated: false,
    }));

    return (
      <div className="relative">
        <GraphNodeCard
          kind="scene"
          stage="scene"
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
            <SceneShotsPreview
              shots={shotRows}
              onFocusShot={(id) => alert(`Focus shot ${id}`)}
            />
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
          ports={[{ id: "out", name: "Storyboard", direction: "output", connectable: true }]}
          childrenTypes={graphChildren.scene}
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
      activeSceneVariant: () => {
        const v = variantsList.find((item) => item.id === activeVariantId) || variantsList[0];
        return (
          <div className="flex flex-col items-center space-y-2">
            <span className="rounded-full bg-purple-400/15 px-3 py-1 font-mono text-[10px] font-bold text-purple-300 uppercase tracking-wider border border-purple-400/30 shadow-xs">
              Active State ({v.label})
            </span>
            {renderRedesignedCard(v, undefined, true, false)}
          </div>
        );
      },

      // State 2: Candidate Variant (v1.1)
      candidateSceneVariant: () => {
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
      selectedSceneVariant: () => {
        const v = variantsList.find((item) => item.id === activeVariantId) || variantsList[0];
        return (
          <div className="flex flex-col items-center space-y-2">
            <span className="rounded-full bg-purple-400/20 px-3 py-1 font-mono text-[10px] font-bold text-purple-300 uppercase tracking-wider border border-purple-400/30 shadow-xs">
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
      hasVariants,
      isDimmed,
      isHudOpen,
      asciiScope,
      asciiKind,
      asciiMotion,
      asciiDepth,
      asciiHue,
      asciiSaturation,
      isStale,
      staleReason,
      editingTitleId,
      titleDraft,
    ]
  );

  const flowNodes: Node[] = useMemo(
    () => [
      {
        id: "active-scene-variant",
        type: "activeSceneVariant",
        position: { x: 30, y: 70 },
        data: {},
      },
      {
        id: "candidate-scene-variant",
        type: "candidateSceneVariant",
        position: { x: 410, y: 70 },
        data: {},
      },
      {
        id: "selected-scene-variant",
        type: "selectedSceneVariant",
        position: { x: 790, y: 70 },
        data: {},
      },
      {
        id: "legacy-scene-variant",
        type: "legacyNode",
        position: { x: 1170, y: 70 },
        data: {},
      },
    ],
    []
  );

  return (
    <div className="relative flex h-full w-full bg-[#080b0f] text-zinc-100 overflow-hidden font-sans">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-lg border border-purple-400/40 bg-zinc-950/95 px-4 py-2.5 text-xs font-semibold text-purple-300 shadow-xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-2">
          <Sparkles className="size-3.5 text-purple-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* ===================================================================
          LEFT CONTROLLER PANEL (1 TAB: STATE VARIANTS & SCENE COVERAGE)
          =================================================================== */}
      <aside className="relative z-20 flex w-88 flex-col border-r border-white/[0.08] bg-black/60 backdrop-blur-2xl shrink-0">
        {/* Top Header of Left Pane */}
        <div className="flex h-14 items-center justify-between border-b border-white/[0.08] px-4">
          <div className="flex items-center gap-2.5">
            <span className="flex size-7 items-center justify-center rounded-lg bg-purple-400 font-mono font-black text-xs text-black shadow-md">
              04
            </span>
            <div>
              <h2 className="text-xs font-black tracking-wider uppercase text-zinc-100 flex items-center gap-1.5">
                <span>Scene Node Lab</span>
                <span className="rounded bg-purple-400/20 px-1.5 py-0.2 font-mono text-[9px] text-purple-300 border border-purple-400/30">
                  Stage 04
                </span>
              </h2>
              <p className="text-[10px] text-zinc-400 font-mono">
                Coverage · Contained Shots · Purple #a855f7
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

        {/* Single Dedicated Controller Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5 custom-scrollbar text-xs">
          {/* Active Pipeline Status Banner */}
          <div className="rounded-xl border border-purple-500/25 bg-purple-950/20 p-3 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase font-bold text-purple-400 tracking-wider">
                Active Scene Take
              </span>
              <span className="rounded-full bg-purple-400/20 px-2 py-0.5 font-mono text-[9px] font-bold text-purple-300 border border-purple-400/30">
                {activeVariant.label}
              </span>
            </div>
            <p className="text-[11px] font-medium text-zinc-200 line-clamp-1">
              {activeVariant.title}
            </p>
            <div className="flex items-center gap-2 text-[10px] text-zinc-400 font-mono">
              <span>{activeVariant.shots.length} Shots</span>
              <span>·</span>
              <span>{calculateTotalDuration(activeVariant.shots)}s Cut</span>
              <span>·</span>
              <span className="text-purple-300 font-bold">{activeVariant.sceneCode}</span>
            </div>
          </div>

          {/* Scene Metadata & Location Editor */}
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-white/[0.06] pb-1.5">
              <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 font-mono">
                Scene Setup
              </label>
              <span className="text-[9.5px] font-mono text-zinc-500">
                Editing: {activeVariant.label}
              </span>
            </div>

            <div>
              <label className="text-[10px] font-mono text-zinc-400 block mb-1">
                Scene Title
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
                className="w-full rounded-md border border-white/10 bg-black/60 px-2.5 py-1.5 font-sans text-xs text-zinc-100 focus:border-purple-400 focus:outline-none"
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
                  className="w-full rounded-md border border-white/10 bg-black/60 px-2.5 py-1.5 font-mono text-xs text-purple-300 focus:border-purple-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="text-[10px] font-mono text-zinc-400 block mb-1">
                  Target Duration (s)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="2.0"
                  max="60.0"
                  value={activeVariant.targetDurationSec || 15.0}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value) || 15.0;
                    setVariantsList((prev) =>
                      prev.map((v) =>
                        v.id === activeVariant.id ? { ...v, targetDurationSec: val } : v
                      )
                    );
                  }}
                  className="w-full rounded-md border border-white/10 bg-black/60 px-2.5 py-1.5 font-mono text-xs text-zinc-200 focus:border-purple-400 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="text-[10px] font-mono text-zinc-400 block mb-1">
                Location Heading (Slugline)
              </label>
              <input
                type="text"
                value={activeVariant.locationHeading}
                onChange={(e) => {
                  const val = e.target.value;
                  setVariantsList((prev) =>
                    prev.map((v) =>
                      v.id === activeVariant.id ? { ...v, locationHeading: val } : v
                    )
                  );
                }}
                className="w-full rounded-md border border-white/10 bg-black/60 px-2.5 py-1.5 font-mono text-xs text-zinc-200 focus:border-purple-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="text-[10px] font-mono text-zinc-400 block mb-1">
                Atmosphere & Mood
              </label>
              <textarea
                rows={2}
                value={activeVariant.atmosphere}
                onChange={(e) => {
                  const val = e.target.value;
                  setVariantsList((prev) =>
                    prev.map((v) =>
                      v.id === activeVariant.id ? { ...v, atmosphere: val } : v
                    )
                  );
                }}
                className="w-full rounded-md border border-white/10 bg-black/60 px-2.5 py-1.5 font-sans text-xs text-zinc-200 focus:border-purple-400 focus:outline-none resize-none"
              />
            </div>
          </div>

          {/* Contained Shots Coverage List */}
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-white/[0.06] pb-1.5">
              <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 font-mono">
                Contained Shots ({activeVariant.shots.length})
              </label>
              <button
                type="button"
                onClick={() => {
                  const nextShotNum = activeVariant.shots.length + 1;
                  const newShot: SceneShot = {
                    id: `SH_0${nextShotNum}`,
                    title: `New coverage angle for ${activeVariant.sceneCode}`,
                    duration: 3.5,
                    status: "Ready",
                    takeTag: "Pending",
                  };
                  setVariantsList((prev) =>
                    prev.map((v) =>
                      v.id === activeVariant.id
                        ? { ...v, shots: [...v.shots, newShot] }
                        : v
                    )
                  );
                  showToast(`Added SH_0${nextShotNum}`);
                }}
                className="flex items-center gap-1 text-[9.5px] font-mono font-bold text-purple-400 hover:text-purple-300 transition"
              >
                <Plus className="size-3" />
                <span>Add Shot</span>
              </button>
            </div>

            <div className="space-y-2">
              {activeVariant.shots.map((shot) => (
                <div
                  key={shot.id}
                  className="rounded-lg border border-white/10 bg-black/40 p-2.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[9px] font-bold text-purple-300">
                      {shot.id}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={shot.status}
                        onChange={(e) => {
                          const newStatus = e.target.value as any;
                          setVariantsList((prev) =>
                            prev.map((v) =>
                              v.id === activeVariant.id
                                ? {
                                    ...v,
                                    shots: v.shots.map((s) =>
                                      s.id === shot.id
                                        ? { ...s, status: newStatus }
                                        : s
                                    ),
                                  }
                                : v
                            )
                          );
                        }}
                        className="rounded border border-white/10 bg-zinc-900 px-1.5 py-0.5 font-mono text-[8.5px] text-zinc-200"
                      >
                        <option value="Covered">Covered</option>
                        <option value="Previs">Previs</option>
                        <option value="Ready">Ready</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          setVariantsList((prev) =>
                            prev.map((v) =>
                              v.id === activeVariant.id
                                ? {
                                    ...v,
                                    shots: v.shots.filter((s) => s.id !== shot.id),
                                  }
                                : v
                            )
                          );
                        }}
                        className="text-zinc-500 hover:text-red-400 transition"
                        title="Remove shot"
                      >
                        <Trash2 className="size-3" />
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={shot.title}
                    onChange={(e) => {
                      const newTitle = e.target.value;
                      setVariantsList((prev) =>
                        prev.map((v) =>
                          v.id === activeVariant.id
                            ? {
                                ...v,
                                shots: v.shots.map((s) =>
                                  s.id === shot.id ? { ...s, title: newTitle } : s
                                ),
                              }
                            : v
                        )
                      );
                    }}
                    className="w-full rounded border border-white/5 bg-zinc-900/80 px-2 py-1 text-[11px] text-zinc-200 focus:border-purple-400 focus:outline-none"
                  />
                  <div className="flex items-center justify-between text-[9px] font-mono text-zinc-400">
                    <span>Duration:</span>
                    <input
                      type="number"
                      step="0.5"
                      min="1.0"
                      max="30.0"
                      value={shot.duration}
                      onChange={(e) => {
                        const newDur = parseFloat(e.target.value) || 1.0;
                        setVariantsList((prev) =>
                          prev.map((v) =>
                            v.id === activeVariant.id
                              ? {
                                  ...v,
                                  shots: v.shots.map((s) =>
                                    s.id === shot.id ? { ...s, duration: newDur } : s
                                  ),
                                }
                              : v
                          )
                        );
                      }}
                      className="w-16 rounded border border-white/5 bg-zinc-900/80 px-1.5 py-0.5 text-right text-zinc-200"
                    />
                  </div>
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
              <label className="text-[11px] font-bold uppercase tracking-wider text-purple-400 font-mono flex items-center gap-1.5">
                <span>ASCII Atmosphere</span>
                <span className="text-[9px] font-normal text-zinc-400">(Purple #a855f7)</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  setAsciiHue(280);
                  setAsciiDepth(0.85);
                  setAsciiKind("36");
                  setAsciiMotion("running");
                  showToast("Reset ASCII atmosphere to default Purple");
                }}
                className="text-[9px] font-mono text-zinc-400 hover:text-purple-300 transition"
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
                      ? "bg-purple-400/20 text-purple-300 border-purple-400/40 font-bold"
                      : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10 hover:text-white"
                  )}
                >
                  🌌 Full Node
                </button>
                <button
                  type="button"
                  onClick={() => setAsciiScope("footer")}
                  className={cn(
                    "rounded px-2 py-1.5 text-center transition border",
                    asciiScope === "footer"
                      ? "bg-purple-400/20 text-purple-300 border-purple-400/40 font-bold"
                      : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10 hover:text-white"
                  )}
                >
                  📦 Footer Only
                </button>
              </div>
            </div>

            {/* Scene Preset Buttons */}
            <div>
              <div className="flex items-center justify-between pb-1">
                <label className="text-[10px] font-mono text-zinc-400 uppercase">
                  ASCII Scene Preset
                </label>
                <span className="text-[9px] font-mono text-purple-300 font-bold uppercase">
                  Kind {asciiKind}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 font-mono text-[9px]">
                {[
                  { id: "36", label: "🌾 Living Meadow", tag: "Kind 36" },
                  { id: "40", label: "🌧️ Rain & Ripples", tag: "Kind 40" },
                  { id: "41", label: "〰️ Sine Waves", tag: "Kind 41" },
                  { id: "44", label: "✨ Petal Drift", tag: "Kind 44" },
                ].map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setAsciiKind(v.id as any)}
                    className={cn(
                      "rounded px-2 py-1.5 text-left transition border flex flex-col gap-0.5",
                      asciiKind === v.id
                        ? "bg-purple-400/20 text-purple-300 border-purple-400/40 font-bold"
                        : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10 hover:text-white"
                    )}
                  >
                    <span>{v.label}</span>
                    <span className="text-[8px] opacity-60 font-normal">{v.tag}</span>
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
                        ? "bg-purple-400/20 text-purple-300 border-purple-400/40 font-bold"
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
                        ? "bg-purple-400/20 text-purple-300 border-purple-400/40 font-bold"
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
                  <span className="text-purple-300">{asciiDepth.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min="0.2"
                  max="1.5"
                  step="0.05"
                  value={asciiDepth}
                  onChange={(e) => setAsciiDepth(parseFloat(e.target.value))}
                  className="w-full accent-purple-400 cursor-pointer"
                />
              </div>
            </div>

            {/* Hue Slider */}
            <div>
              <div className="flex justify-between text-[9px] font-mono text-zinc-400 mb-1">
                <span>Palette Hue (Stage 4 Purple)</span>
                <span className="text-purple-300">{asciiHue}°</span>
              </div>
              <input
                type="range"
                min="0"
                max="360"
                step="5"
                value={asciiHue}
                onChange={(e) => setAsciiHue(parseInt(e.target.value, 10))}
                className="w-full accent-purple-400 cursor-pointer"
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
            <span className="size-2 rounded-full bg-purple-400 animate-pulse" />
            <span className="font-mono text-xs font-semibold text-zinc-200">
              Stage 4 Scene Canvas
            </span>
            <span className="rounded bg-purple-400/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-purple-300 border border-purple-400/30">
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
            <SceneFloatingHud
              scene={mockScene}
              node={mockProject.nodes[activeVariant.id]}
              project={mockProject}
              onUpdateProject={() => {}}
              onClose={() => setIsHudOpen(false)}
              onAutoAddNextStage={(nodeId, stage) => showToast(`Added child ${stage} from ${nodeId}`)}
              onTimelineRequest={() => showToast("Playing scene cut in timeline...")}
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
            <Background gap={24} size={1.2} color="rgba(255, 255, 255, 0.08)" />
          )}
          {canvasBg === "grid" && (
            <Background gap={28} size={1} color="rgba(255, 255, 255, 0.05)" />
          )}
          <Controls className="!border-white/10 !bg-zinc-950/80 !fill-white/70" />
        </ReactFlow>
      </main>
    </div>
  );
}
