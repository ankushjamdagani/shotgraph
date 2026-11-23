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
  Edit2,
  Film,
  GitBranch,
  Pause,
  Play,
  Sliders,
  Star,
  Trash2,
} from "lucide-react";
import { cn } from "../../ui/cn";
import { AsciiArt } from "../../ui/ascii-art";
import { GraphNodeVariantBadge, type GraphVersion } from "../graph/GraphNodeVariantBadge";
import { TakeFloatingHud } from "../hud/TakeFloatingHud";
import type { FilmProject, ModelEngine, VersionNode } from "../../../types";

export interface FootageNodePlaygroundProps {
  onBack?: () => void;
}

export function FootageNodePlayground({ onBack }: FootageNodePlaygroundProps) {
  return (
    <ReactFlowProvider>
      <FootageNodePlaygroundContent onBack={onBack} />
    </ReactFlowProvider>
  );
}

interface TakeVariantData {
  id: string;
  label: string;
  status: "Active" | "Candidate" | "Draft";
  title: string;
  takeNumber: number;
  shotCode: string;
  sceneCode: string;
  durationSec: number;
  fps: number;
  resolution: string;
  aspectRatio: string;
  modelEngine: ModelEngine;
  modelName: string;
  seed: number;
  motionBucket: number;
  isActiveTimelineHero: boolean;
  prompt: string;
  logSummary: string;
}

function FootageNodePlaygroundContent({ onBack }: FootageNodePlaygroundProps) {
  // =========================================================================
  // VARIANTS & VERSIONS DATA MODEL (STAGE 8: FOOTAGE / VIDEO TAKE)
  // =========================================================================
  const hasVariants = true;
  const [activeVariantId, setActiveVariantId] = useState<string>("take-var-1");
  const [selectedCardId, setSelectedCardId] = useState<string>("take-var-1");
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [variantsList, setVariantsList] = useState<TakeVariantData[]>([
    {
      id: "take-var-1",
      label: "v1.0",
      status: "Active",
      title: "Hero Biometric Approach",
      takeNumber: 1,
      shotCode: "TK_01",
      sceneCode: "SC_01",
      durationSec: 4.0,
      fps: 24,
      resolution: "4K UHD ProRes",
      aspectRatio: "2.39:1 Anamorphic",
      modelEngine: "claude-cli",
      modelName: "runway-gen3-alpha",
      seed: 849201,
      motionBucket: 127,
      isActiveTimelineHero: true,
      prompt: "Cinematic 4K render: Kael in weathered tactical coat enters biometric keypad code on rain-slicked bulkhead; high contrast sodium-vapor rim light and organic 16mm grain texture.",
      logSummary: "Primary hero take · High visual continuity · Timeline placement locked",
    },
    {
      id: "take-var-2",
      label: "v1.1",
      status: "Candidate",
      title: "Anamorphic Flare & Specular",
      takeNumber: 2,
      shotCode: "TK_02",
      sceneCode: "SC_01",
      durationSec: 4.0,
      fps: 24,
      resolution: "4K UHD ProRes",
      aspectRatio: "2.39:1 Anamorphic",
      modelEngine: "antigravity-cli",
      modelName: "kling-1.5-pro",
      seed: 391084,
      motionBucket: 140,
      isActiveTimelineHero: false,
      prompt: "Heavy anamorphic horizontal lens flare slicing across camera sensor; intense water droplet reflections on metallic keypad keys.",
      logSummary: "Candidate take · Amplified lens bloom & reflections",
    },
    {
      id: "take-var-3",
      label: "v1.2",
      status: "Candidate",
      title: "Kinetic Micro-Jitter Handheld",
      takeNumber: 3,
      shotCode: "TK_03",
      sceneCode: "SC_01",
      durationSec: 3.5,
      fps: 24,
      resolution: "1080p Cinema",
      aspectRatio: "16:9",
      modelEngine: "claude-cli",
      modelName: "luma-ray-2",
      seed: 948172,
      motionBucket: 180,
      isActiveTimelineHero: false,
      prompt: "High kinetic intensity handheld whip motion as Kael nervously turns his head before keying the final digit.",
      logSummary: "Action candidate · Rapid pace micro-camera shake",
    },
  ]);

  // Playback timer & scrub state per card
  const [playingTakeId, setPlayingTakeId] = useState<string | null>("take-var-1");
  const [elapsedTimes, setElapsedTimes] = useState<Record<string, number>>({
    "take-var-1": 1.8,
    "take-var-2": 0.0,
    "take-var-3": 2.1,
  });

  const playingRef = useRef(playingTakeId);
  playingRef.current = playingTakeId;

  // Playback transport simulation loop
  useEffect(() => {
    if (!playingTakeId) return;

    const intervalMs = 50;
    const interval = setInterval(() => {
      const curId = playingRef.current;
      if (!curId) return;

      const variant = variantsList.find((v) => v.id === curId);
      if (!variant) return;

      setElapsedTimes((prev) => {
        const curTime = prev[curId] || 0;
        let next = curTime + intervalMs / 1000;
        if (next >= variant.durationSec) {
          next = 0; // loop playback
        }
        return { ...prev, [curId]: next };
      });
    }, intervalMs);

    return () => clearInterval(interval);
  }, [playingTakeId, variantsList]);

  // Inspector & HUD state
  const [isHudOpen, setIsHudOpen] = useState(false);
  const [isStale, setIsStale] = useState(false);
  const staleReason = "New audio mix rendered for Scene 01";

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
        stage: "footage",
        type: "footage",
        variantLabel: activeVariant.label,
        prompt: activeVariant.prompt,
        plannedDurationSec: activeVariant.durationSec,
        modelEngine: activeVariant.modelEngine,
        modelName: activeVariant.modelName,
        artifacts: {
          mediaUrl: "look-previews/cyber-noir.jpg",
          metadata: {
            durationSec: activeVariant.durationSec,
            fps: activeVariant.fps,
            resolution: activeVariant.resolution,
          },
        },
      }) as unknown as VersionNode,
    [activeVariant],
  );

  const mockProject: FilmProject = useMemo(
    () =>
      ({
        id: "demo-take-proj",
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
        timelines: {
          "main-cut": {
            id: "main-cut",
            title: "Assembly Cut v1.0",
            sequence: [
              {
                id: "placement-1",
                shotId: activeVariant.shotCode,
                sourceId: activeVariant.id,
              },
            ],
            layers: [],
          },
        },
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
    showToast(`✓ Set Take 0${target?.takeNumber ?? 1} as Active video take`);
  };

  // Action: Branch a Variant (New Take)
  const handleBranchVariant = (sourceId: string) => {
    const source = variantsList.find((v) => v.id === sourceId) || variantsList[0];
    const newTakeNum = variantsList.length + 1;
    const newVariant: TakeVariantData = {
      ...source,
      id: `take-var-${Date.now()}`,
      label: `v1.${newTakeNum - 1}`,
      status: "Candidate",
      title: `Take 0${newTakeNum} (Alternate Render)`,
      takeNumber: newTakeNum,
      shotCode: `TK_0${newTakeNum}`,
      seed: Math.floor(Math.random() * 900000) + 100000,
      isActiveTimelineHero: false,
      logSummary: `Branched from Take 0${source.takeNumber} for alternate generation seed`,
    };
    setVariantsList((prev) => [...prev, newVariant]);
    showToast(`Branched new candidate Take 0${newTakeNum}`);
  };

  // Action: Toggle Active Timeline Hero Cut
  const handleToggleTimelineHero = (variantId: string) => {
    setVariantsList((prev) =>
      prev.map((v) => ({
        ...v,
        isActiveTimelineHero: v.id === variantId,
      })),
    );
    const target = variantsList.find((v) => v.id === variantId);
    showToast(`⭐ Take 0${target?.takeNumber ?? 1} designated as Timeline Hero Cut!`);
  };

  // Toggle Video Playback
  const handleTogglePlay = (variantId: string) => {
    if (playingTakeId === variantId) {
      setPlayingTakeId(null);
      showToast("⏸ Paused video take");
    } else {
      setPlayingTakeId(variantId);
      showToast("▶ Playing 4K video take");
    }
  };

  // =========================================================================
  // CARD RENDERER (STAGE 8: FOOTAGE / VIDEO TAKE WITH STACKED DECK & SCRUBBER)
  // =========================================================================
  const renderFootageNodeCard = (
    variant: TakeVariantData,
    mode: "active" | "candidate" | "selected" | "legacy",
  ) => {
    const isSelected = selectedCardId === variant.id || mode === "selected";
    const isActive = variant.status === "Active" || mode === "active";
    const isEditingTitle = editingTitleId === variant.id;
    const isPlaying = playingTakeId === variant.id;
    const elapsed = elapsedTimes[variant.id] || 0;
    const progress0to1 = Math.min(1, elapsed / (variant.durationSec || 1));
    const currentFrame = Math.round(progress0to1 * (variant.durationSec * variant.fps));
    const totalFrames = Math.round(variant.durationSec * variant.fps);

    // Legacy card comparison variant
    if (mode === "legacy") {
      return (
        <article className="group relative w-80 rounded-xl border border-zinc-800 bg-zinc-950/90 p-4 shadow-xl text-zinc-300 font-sans select-none">
          <div className="flex items-center justify-between border-b border-zinc-800 pb-2 mb-3">
            <div className="flex items-center gap-1.5">
              <Film className="size-4 text-zinc-500" />
              <span className="text-xs font-mono font-bold text-zinc-400">Take Legacy (2024)</span>
            </div>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 font-mono">
              Old Boxy Card
            </span>
          </div>

          <div className="space-y-2 text-xs">
            <h4 className="font-semibold text-zinc-200">{variant.title}</h4>
            <div className="h-32 rounded bg-black/60 border border-zinc-800 flex items-center justify-center text-zinc-600 text-xs font-mono">
              [ Tiny 174px Gray Box ]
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
            <span>Stage 8 Prototype</span>
            <span className="text-red-400">Needs Modernization</span>
          </div>
        </article>
      );
    }

    // Modern Footage / Video Take Card Layout
    return (
      <article
        onClick={() => setSelectedCardId(variant.id)}
        className={cn(
          "group relative flex flex-col rounded-2xl border transition-all duration-200 select-none overflow-visible w-[336px]",
          isSelected
            ? "border-rose-400/80 ring-2 ring-rose-400/50 shadow-[0_0_24px_rgba(244,63,94,0.3)] bg-gradient-to-b from-rose-500/10 via-zinc-950/95 to-zinc-950"
            : isActive
              ? "border-rose-400/50 ring-1 ring-rose-400/30 bg-gradient-to-b from-rose-500/5 via-zinc-950/90 to-zinc-950 hover:border-rose-400/70 shadow-lg"
              : "border-zinc-800/80 bg-zinc-950/90 hover:border-zinc-700/80 shadow-md",
        )}
      >
        {/* PHYSICAL STACKED DECK LAYERS FANNING OUT BEHIND (PINS 6 & 12) */}
        <div className="absolute -top-1.5 inset-x-3 h-3 rounded-t-xl bg-rose-950/60 border-t border-rose-500/30 -z-10 transition-transform group-hover:-top-2" />
        <div className="absolute -top-3 inset-x-6 h-3 rounded-t-xl bg-rose-900/35 border-t border-rose-500/20 -z-20 transition-transform group-hover:-top-3.5" />

        {/* Generative Subtle Technical ASCII Backdrop (Hue 345 Rose, Zero Text Words) */}
        <div
          className="pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-2xl opacity-15"
          style={
            {
              "--collection-art-hue": "345",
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
          <div className="relative z-10 flex items-center justify-between gap-1.5 border-b border-rose-500/30 bg-rose-500/15 px-3 py-1 text-[10px] text-rose-200">
            <span className="flex items-center gap-1 min-w-0">
              <AlertTriangle className="size-3 text-rose-400 shrink-0" />
              <span className="truncate">{staleReason}</span>
            </span>
            <button
              type="button"
              onClick={() => setIsStale(false)}
              className="rounded bg-rose-500/25 px-1.5 py-0.5 text-[8.5px] font-bold text-rose-100 hover:bg-rose-500/40"
            >
              Sync
            </button>
          </div>
        )}

        {/* Header Strip: Stage Badge & Variant beside it on Left; Actions on Right */}
        <header className="relative z-10 flex items-center justify-between border-b border-white/[0.08] px-3.5 py-2 bg-black/40 backdrop-blur-xs rounded-t-xl">
          <div className="flex items-center gap-2 min-w-0">
            {/* Stage Badge (Node Type Label) */}
            <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/30 bg-rose-500/15 px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-rose-300 shadow-xs shrink-0">
              <Film className="size-3" />
              <span>Footage</span>
            </span>

            {/* Variant & Active State in Header beside Node Type Label */}
            {hasVariants && (
              <GraphNodeVariantBadge
                inline
                color="rose"
                stage="footage"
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

            {/* Timeline Hero Cut Badge */}
            {variant.isActiveTimelineHero && (
              <span className="inline-flex items-center gap-1 rounded bg-amber-400/20 px-1.5 py-0.5 font-mono text-[8px] font-bold text-amber-300 border border-amber-400/30">
                <Star className="size-2 fill-current" />
                <span>HERO</span>
              </span>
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
              className="flex size-6 items-center justify-center rounded-md border border-white/10 bg-white/5 text-zinc-400 hover:border-rose-400/50 hover:bg-rose-500/20 hover:text-rose-300 transition active:scale-95"
              title="Branch new video take render"
            >
              <GitBranch className="size-3" />
            </button>

            <button
              type="button"
              onClick={() => setIsHudOpen(!isHudOpen)}
              className={cn(
                "flex size-6 items-center justify-center rounded-md border transition active:scale-95",
                isHudOpen
                  ? "border-rose-400/50 bg-rose-400/25 text-rose-300"
                  : "border-white/10 bg-white/5 text-zinc-400 hover:bg-white/15 hover:text-white",
              )}
              title={isHudOpen ? "Close HUD" : "Open HUD"}
            >
              <Sliders className="size-3" />
            </button>

            <button
              type="button"
              onClick={() => {
                if (confirm(`Delete video take ${variant.label}?`)) {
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
                  className="flex-1 rounded-md border border-rose-400 bg-black/80 px-2 py-0.5 font-mono text-xs text-white focus:outline-none"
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
                  className="font-mono text-xs font-bold text-zinc-100 hover:text-rose-300 cursor-pointer flex items-center gap-1.5"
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
                  {variant.shotCode} · Take 0{variant.takeNumber}
                </span>
              </div>
            )}
          </div>

          {/* Full-Bleed Video Monitor Hero Viewport (Pin 9) */}
          <div className="relative w-full aspect-video rounded-xl overflow-hidden bg-zinc-950 border border-rose-500/30 group/viewport shadow-inner">
            {/* Stylized Synthetic Video Stream Canvas */}
            <div className="absolute inset-0 bg-gradient-to-tr from-rose-950/80 via-zinc-950 to-zinc-900 flex items-center justify-center overflow-hidden">
              <img
                src="/look-previews/cyber-noir.jpg"
                alt="Take Preview"
                className={cn(
                  "size-full object-cover opacity-60 transition-transform duration-500",
                  isPlaying && "scale-105",
                )}
                onError={(e) => {
                  (e.target as HTMLElement).style.display = "none";
                }}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/40" />
            </div>

            {/* Play/Pause Center Trigger Overlay */}
            <div
              onClick={(e) => {
                e.stopPropagation();
                handleTogglePlay(variant.id);
              }}
              className="absolute inset-0 flex items-center justify-center cursor-pointer z-20 group/play"
            >
              <div
                className={cn(
                  "size-11 rounded-full border flex items-center justify-center transition shadow-2xl backdrop-blur-md",
                  isPlaying
                    ? "bg-rose-500/20 border-rose-400/50 text-white opacity-0 hover:opacity-100"
                    : "bg-black/60 border-rose-400/70 text-rose-300 group-hover/play:scale-110",
                )}
              >
                {isPlaying ? <Pause className="size-4" /> : <Play className="size-4 fill-current ml-0.5" />}
              </div>
            </div>

            {/* Top Telemetry Overlay */}
            <div className="absolute top-2.5 inset-x-3 flex items-center justify-between z-20 font-mono text-[9px]">
              <div className="flex items-center gap-1.5 bg-black/75 backdrop-blur-md px-2 py-0.5 rounded-full border border-rose-400/40 text-rose-300">
                <span className={cn("size-1.5 rounded-full", isPlaying ? "bg-red-500 animate-pulse" : "bg-rose-400")} />
                <span className="font-bold">{variant.resolution}</span>
                <span className="text-zinc-500">·</span>
                <span>{variant.fps} FPS</span>
              </div>

              <div className="bg-black/75 backdrop-blur-md px-2 py-0.5 rounded-full border border-white/10 text-zinc-300 font-bold">
                {elapsed.toFixed(1)}s / {variant.durationSec.toFixed(1)}s
              </div>
            </div>

            {/* Bottom Format & Aspect Ratio Tag */}
            <div className="absolute bottom-2.5 inset-x-3 flex items-center justify-between z-20 font-mono text-[8.5px]">
              <span className="bg-black/75 backdrop-blur-md px-2 py-0.5 rounded-full border border-white/10 text-zinc-400">
                {variant.aspectRatio}
              </span>

              <span className="bg-rose-950/80 backdrop-blur-md px-2 py-0.5 rounded-full border border-rose-400/40 text-rose-300 font-bold">
                FRAME {currentFrame}/{totalFrames}
              </span>
            </div>
          </div>

          {/* Tape Deck Scrubber Ribbon (Pin 3) */}
          <div className="space-y-1">
            <div className="relative h-4 w-full bg-black/80 rounded-md border border-white/10 overflow-hidden flex items-center px-1">
              {/* Graduated Frame Ticks */}
              <div className="absolute inset-0 flex justify-between items-center px-2 pointer-events-none opacity-30">
                {Array.from({ length: 16 }).map((_, i) => (
                  <div key={i} className="h-2 w-px bg-rose-400" />
                ))}
              </div>

              {/* Progress Scrub Fill */}
              <div
                className="absolute left-0 top-0 bottom-0 bg-rose-500/30 transition-all duration-75"
                style={{ width: `${progress0to1 * 100}%` }}
              />

              {/* Playhead Time Needle */}
              <div
                className="absolute top-0 bottom-0 w-1 bg-rose-400 shadow-[0_0_8px_rgba(244,63,94,0.8)] transition-all duration-75 z-10"
                style={{ left: `${progress0to1 * 100}%` }}
              />
            </div>

            <div className="flex items-center justify-between font-mono text-[8.5px] text-zinc-500 px-0.5">
              <span>00:00.0</span>
              <span className="text-zinc-400">{variant.modelName} · Seed #{variant.seed}</span>
              <span>00:0{variant.durationSec.toFixed(1)}</span>
            </div>
          </div>

          {/* Prompt Snippet Preview */}
          <p className="text-[10px] text-zinc-400 line-clamp-2 leading-relaxed">
            {variant.prompt}
          </p>
        </div>

        {/* Card Footer with In-Node Actions */}
        <footer className="relative z-10 flex items-center justify-between border-t border-white/[0.08] bg-black/40 px-3.5 py-2.5 rounded-b-xl gap-2 nodrag nopan">
          <div className="flex items-center gap-1.5">
            {/* Play/Pause Button */}
            <button
              type="button"
              onClick={() => handleTogglePlay(variant.id)}
              className={cn(
                "flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[10px] font-semibold transition active:scale-95",
                isPlaying
                  ? "border-red-500/50 bg-red-500/20 text-red-300 shadow-sm"
                  : "border-rose-400/40 bg-rose-500/15 text-rose-200 hover:border-rose-400/70 hover:bg-rose-500/25",
              )}
            >
              {isPlaying ? <Pause className="size-3 text-red-400" /> : <Play className="size-3 text-rose-400 fill-current" />}
              <span>{isPlaying ? "Pause" : "Play"}</span>
            </button>

            {/* Set Timeline Hero Cut Toggle */}
            <button
              type="button"
              onClick={() => handleToggleTimelineHero(variant.id)}
              className={cn(
                "flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[10px] transition active:scale-95",
                variant.isActiveTimelineHero
                  ? "border-amber-400/50 bg-amber-400/20 text-amber-300 font-bold"
                  : "border-white/10 bg-white/5 text-zinc-400 hover:text-zinc-200 hover:border-white/20",
              )}
              title="Set as Hero Timeline Placement"
            >
              <Star className={cn("size-3", variant.isActiveTimelineHero && "fill-current")} />
              <span>Hero</span>
            </button>
          </div>

          {/* Send to Timeline Action */}
          <button
            type="button"
            onClick={() => showToast(`🎬 Sent Take 0${variant.takeNumber} to assembly timeline!`)}
            className="flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-600/30 hover:bg-rose-600/50 px-2.5 py-1 font-mono text-[10px] font-bold text-rose-200 transition active:scale-95 shadow-xs"
            title="Insert into Timeline Sequence"
          >
            <span>Timeline</span>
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
        type: "footageCard",
        position: { x: 50, y: 50 },
        data: { variant: variantsList[0], mode: "active" },
      },
      {
        id: "node-2",
        type: "footageCard",
        position: { x: 440, y: 50 },
        data: { variant: variantsList[1], mode: "candidate" },
      },
      {
        id: "node-3",
        type: "footageCard",
        position: { x: 830, y: 50 },
        data: { variant: variantsList[2], mode: "selected" },
      },
      {
        id: "node-4",
        type: "footageCard",
        position: { x: 1220, y: 50 },
        data: { variant: variantsList[0], mode: "legacy" },
      },
    ];
  }, [variantsList, selectedCardId, activeVariantId, playingTakeId, elapsedTimes]);

  const nodeTypes = useMemo(
    () => ({
      footageCard: ({ data }: { data: { variant: TakeVariantData; mode: "active" | "candidate" | "selected" | "legacy" } }) => (
        <div className="nodrag">{renderFootageNodeCard(data.variant, data.mode)}</div>
      ),
    }),
    [variantsList, selectedCardId, activeVariantId, playingTakeId, elapsedTimes],
  );

  return (
    <div className="relative flex flex-col h-full w-full bg-[#0a0d14] text-zinc-100 overflow-hidden font-sans select-none">
      {/* Toast Notification Pill */}
      {toastMessage && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-50 animate-in fade-in slide-in-from-top-2 duration-150">
          <div className="rounded-full bg-rose-500/20 border border-rose-400/50 px-4 py-1.5 text-xs font-mono font-bold text-rose-200 backdrop-blur-md shadow-2xl flex items-center gap-2">
            <span className="size-2 rounded-full bg-rose-400 animate-pulse" />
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
            Stage 8: Footage Take
          </span>
          <div className="h-4 w-px bg-white/10" />
          <button
            onClick={() => setIsHudOpen(!isHudOpen)}
            className={cn(
              "flex items-center gap-1.5 px-3 py-1 rounded-lg transition",
              isHudOpen
                ? "bg-rose-500 text-white font-bold shadow"
                : "bg-white/5 text-zinc-300 hover:text-white hover:bg-white/10",
            )}
          >
            <Sliders className="size-3" />
            <span>{isHudOpen ? "Close Take HUD" : "Open Take HUD"}</span>
          </button>
        </div>

        {/* Floating HUD Overlay if opened */}
        {isHudOpen && (
          <div className="absolute top-8 left-8 z-50">
            <TakeFloatingHud
              node={mockNode}
              project={mockProject}
              onUpdateProject={() => {}}
              onClose={() => setIsHudOpen(false)}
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
          <Background color="#f43f5e" gap={28} size={1} className="opacity-10" />
          <Controls className="bg-black/80 border border-white/10 text-white fill-white rounded-lg overflow-hidden" />
        </ReactFlow>
      </div>

      {/* Bottom Telemetry Strip */}
      <footer className="flex h-10 items-center justify-between border-t border-white/[0.08] bg-black/80 px-5 text-xs font-mono text-zinc-400 shrink-0 z-30">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-rose-400 animate-pulse" />
            <span className="text-zinc-200 font-bold">Stage 8: Footage / Video Take Decks</span>
          </div>
          <span>·</span>
          <span>Tape Deck Scrubber Ribbon (Pin 3)</span>
          <span>·</span>
          <span>Physical Multi-Take Fanning Stack (Pins 6 & 12)</span>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-zinc-500">4-State Grid: Active · Candidate · Selected · Legacy</span>
        </div>
      </footer>
    </div>
  );
}
