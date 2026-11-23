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
  Box,
  Camera,
  Check,
  Compass,
  Edit2,
  Film,
  GitBranch,
  Pause,
  Play,
  Sliders,
  Sparkles,
  Trash2,
} from "lucide-react";
import { cn } from "../../ui/cn";
import { AsciiArt } from "../../ui/ascii-art";
import { GraphNodeVariantBadge, type GraphVersion } from "../graph/GraphNodeVariantBadge";
import { GraphNodeCard } from "../graph/GraphNodeCard";
import { GraphNodeModel } from "../graph/GraphNodeControls";
import { ShotOpticsPreview } from "../graph/StagePreviews";
import { ShotFloatingHud } from "../hud/ShotFloatingHud";
import type { FilmProject, ModelEngine, VersionNode } from "../../../types";

export interface ShotNodePlaygroundProps {
  onBack?: () => void;
}

export function ShotNodePlayground({ onBack }: ShotNodePlaygroundProps) {
  return (
    <ReactFlowProvider>
      <ShotNodePlaygroundContent onBack={onBack} />
    </ReactFlowProvider>
  );
}

interface ShotVariantData {
  id: string;
  label: string;
  status: "Active" | "Candidate" | "Draft";
  title: string;
  shotCode: string;
  sceneCode: string;
  lensFocalLength: string;
  aperture: string;
  cameraMovement: string;
  shutterAngle: string;
  aspectRatio: string;
  elevation: string;
  durationSec: number;
  coverageStatus: "covered" | "candidate" | "uncovered";
  coveredTakeLabel?: string;
  prompt: string;
  modelEngine: ModelEngine;
  modelName: string;
  logSummary: string;
}

function ShotNodePlaygroundContent({ onBack }: ShotNodePlaygroundProps) {
  // =========================================================================
  // VARIANTS & VERSIONS DATA MODEL (STAGE 6: SHOT OPTICS & CAMERA MOTION)
  // =========================================================================
  const hasVariants = true;
  const [activeVariantId, setActiveVariantId] = useState<string>("shot-var-1");
  const [selectedCardId, setSelectedCardId] = useState<string>("shot-var-1");
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [variantsList, setVariantsList] = useState<ShotVariantData[]>([
    {
      id: "shot-var-1",
      label: "v1.0",
      status: "Active",
      title: "Biometric Keypad Push-In",
      shotCode: "SH_01",
      sceneCode: "SC_01",
      lensFocalLength: "35mm Prime",
      aperture: "f/1.8",
      cameraMovement: "Dynamic Push-In",
      shutterAngle: "180°",
      aspectRatio: "2.39:1 Anamorphic",
      elevation: "Eye Level",
      durationSec: 4.0,
      coverageStatus: "covered",
      coveredTakeLabel: "Take 02",
      prompt: "Low key lighting cutting across metallic conduit; Kael enters biometric lock code on pulsing keypad.",
      modelEngine: "claude-cli",
      modelName: "claude-3-5-sonnet",
      logSummary: "Primary camera setup · 35mm shallow focus push",
    },
    {
      id: "shot-var-2",
      label: "v1.1",
      status: "Candidate",
      title: "Low Dutch Tilt Handheld Whip",
      shotCode: "SH_01_ALT",
      sceneCode: "SC_01",
      lensFocalLength: "24mm Wide",
      aperture: "f/2.8",
      cameraMovement: "Handheld Whip Pan",
      shutterAngle: "180°",
      aspectRatio: "16:9 Cinema",
      elevation: "Low Angle",
      durationSec: 3.2,
      coverageStatus: "candidate",
      coveredTakeLabel: "Take 01 (Draft)",
      prompt: "High adrenaline whip pan following Kael's boot slide onto flooded tile; water spray catching rim light.",
      modelEngine: "antigravity-cli",
      modelName: "gemini-2.0-flash",
      logSummary: "High kinetic alternate · 24mm wide angle tracking whip",
    },
  ]);

  // Inline Title Rename State
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState<string>("");

  // ASCII Atmosphere Controls (Indigo Theme - Stage 6: #6366f1, Hue 250°)
  const [asciiScope, setAsciiScope] = useState<"full" | "footer">("full");
  const [asciiKind, setAsciiKind] = useState<"36" | "40" | "41" | "44">("40");
  const [asciiMotion, setAsciiMotion] = useState<"running" | "paused">("running");
  const [asciiDepth, setAsciiDepth] = useState<number>(0.85);
  const [asciiHue, setAsciiHue] = useState<number>(250); // Electric Indigo / Violet
  const asciiSaturation = "80%";

  // HUD Open Toggle & Soft Invalidation
  const [isHudOpen, setIsHudOpen] = useState(false);
  const [isStale, setIsStale] = useState(false);
  const [staleReason] = useState<string>("Scene location lighting modified upstream");
  const [isDimmed] = useState(false);
  const [canvasBg, setCanvasBg] = useState<"dots" | "grid" | "plain">("dots");

  // In-Node Optical Viewport Simulation State
  const [simulatingVariantId, setSimulatingVariantId] = useState<string | null>(null);
  const [simElapsedSec, setSimElapsedSec] = useState<number>(0);
  const simulatingVariantRef = useRef<ShotVariantData | null>(null);

  const currentSimulatingVariant = variantsList.find((v) => v.id === simulatingVariantId);
  simulatingVariantRef.current = currentSimulatingVariant || null;

  useEffect(() => {
    if (!simulatingVariantId) {
      setSimElapsedSec(0);
      return;
    }

    const intervalMs = 50;
    const interval = setInterval(() => {
      const variant = simulatingVariantRef.current;
      if (!variant) return;

      setSimElapsedSec((prev) => {
        let next = prev + intervalMs / 1000;
        if (next >= variant.durationSec) {
          next = 0; // loop simulation
        }
        return next;
      });
    }, intervalMs);

    return () => clearInterval(interval);
  }, [simulatingVariantId]);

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
        stage: "shot",
        type: "shot",
        variantLabel: activeVariant.label,
        prompt: activeVariant.prompt,
        plannedDurationSec: activeVariant.durationSec,
        shotContextOverrides: {
          lensFocalLength: activeVariant.lensFocalLength,
          aperture: activeVariant.aperture,
          cameraMovement: activeVariant.cameraMovement,
          shutterAngle: activeVariant.shutterAngle,
        },
        modelEngine: activeVariant.modelEngine,
        modelName: activeVariant.modelName,
      }) as unknown as VersionNode,
    [activeVariant],
  );

  const mockProject: FilmProject = useMemo(
    () =>
      ({
        id: "demo-shot-proj",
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
      prev.map((v) => ({
        ...v,
        status: v.id === variantId ? "Active" : "Candidate",
      })),
    );
    const target = variantsList.find((v) => v.id === variantId);
    showToast(`✓ Set ${target?.label ?? "Variant"} as Active shot`);
  };

  // Action: Branch / Duplicate Variant
  const handleBranchVariant = (sourceId?: string) => {
    const src = variantsList.find((v) => v.id === sourceId) || activeVariant;
    const nextVerIndex = variantsList.length + 1;
    const newId = `shot-var-${Date.now()}`;
    const newVariant: ShotVariantData = {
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

  // =========================================================================
  // RENDER APPROVED SHOT NODE CARD (STAGE 6: ELECTRIC INDIGO / VIOLET THEME)
  // =========================================================================
  const renderRedesignedCard = (
    variant: ShotVariantData,
    customWidth?: number,
    forceActiveState?: boolean,
    forceSelectedState?: boolean,
  ) => {
    const isActive = forceActiveState !== undefined ? forceActiveState : variant.id === activeVariantId;
    const isSelected = forceSelectedState !== undefined ? forceSelectedState : selectedCardId === variant.id;
    const isFullScope = asciiScope === "full";
    const isEditingTitle = editingTitleId === variant.id;
    const isSimulating = simulatingVariantId === variant.id;

    // Viewport Simulation Motion Calculation
    const simProgress = isSimulating ? Math.min(1, simElapsedSec / (variant.durationSec || 1)) : 0;
    const zoomScale = isSimulating && variant.cameraMovement.includes("Push") ? 1 + simProgress * 0.25 : 1;
    const panOffset = isSimulating && variant.cameraMovement.includes("Pan") ? (simProgress - 0.5) * 30 : 0;
    const tiltOffset = isSimulating && variant.cameraMovement.includes("Tilt") ? (simProgress - 0.5) * 12 : 0;

    const getCardBorder = () => {
      if (isSelected) {
        return "border-indigo-400/80 ring-2 ring-indigo-400/50 shadow-[0_0_24px_rgba(99,102,241,0.3)]";
      }
      if (isActive) {
        return "border-indigo-400/60 ring-1 ring-indigo-400/30 shadow-[0_0_16px_rgba(99,102,241,0.2)]";
      }
      return "border-white/[0.08] hover:border-white/20";
    };

    return (
      <article
        onClick={() => setSelectedCardId(variant.id)}
        style={{ width: customWidth ?? 336 }}
        className={cn(
          "group relative select-none overflow-visible rounded-xl border text-zinc-100 transition-all duration-200 cursor-pointer shadow-xl",
          "bg-gradient-to-b from-indigo-500/10 via-zinc-950/95 to-zinc-950 backdrop-blur-xl",
          getCardBorder(),
          isDimmed && "opacity-50",
        )}
      >
        {/* Full Node ASCII Art Layer (Stage 6: Zero words, pure geometric mesh, Hue 250°) */}
        {isFullScope && (
          <div
            className="absolute inset-0 overflow-hidden rounded-xl pointer-events-none -z-0 select-none"
            style={
              {
                "--collection-art-hue": asciiHue,
                "--collection-art-saturation": asciiSaturation,
                "--collection-art-lightness": "55%",
              } as React.CSSProperties
            }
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
          <div className="relative z-10 flex items-center justify-between border-b border-indigo-500/25 bg-indigo-500/15 px-3 py-1 font-mono text-[9.5px] text-indigo-200 rounded-t-xl">
            <span className="flex items-center gap-1.5 truncate">
              <AlertTriangle className="size-3 text-indigo-400 shrink-0" />
              <span className="truncate">{staleReason}</span>
            </span>
            <button
              type="button"
              onClick={() => setIsStale(false)}
              className="rounded bg-indigo-500/25 px-1.5 py-0.5 text-[8.5px] font-bold text-indigo-100 hover:bg-indigo-500/40"
            >
              Sync
            </button>
          </div>
        )}

        {/* Header Strip: Stage Badge & Variant beside it on Left; Actions on Right */}
        <header
          className={cn(
            "relative z-10 flex items-center justify-between border-b border-white/[0.08] px-3.5 py-2",
            isFullScope && "bg-black/40 backdrop-blur-xs rounded-t-xl",
          )}
        >
          <div className="flex items-center gap-2 min-w-0">
            {/* Stage Badge (Node Type Label) */}
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-indigo-300 shadow-xs shrink-0">
              <Camera className="size-3" />
              <span>Shot</span>
            </span>

            {/* Variant & Active State in Header beside Node Type Label (No dot, no "Active" text) */}
            {hasVariants && (
              <GraphNodeVariantBadge
                inline
                color="indigo"
                stage="shot"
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
              className="flex size-6 items-center justify-center rounded-md border border-white/10 bg-white/5 text-zinc-400 hover:border-indigo-400/50 hover:bg-indigo-500/20 hover:text-indigo-300 transition active:scale-95"
              title="Branch new shot setup"
            >
              <GitBranch className="size-3" />
            </button>

            <button
              type="button"
              onClick={() => setIsHudOpen(!isHudOpen)}
              className={cn(
                "flex size-6 items-center justify-center rounded-md border transition active:scale-95",
                isHudOpen
                  ? "border-indigo-400/50 bg-indigo-400/25 text-indigo-300"
                  : "border-white/10 bg-white/5 text-zinc-400 hover:bg-white/15 hover:text-white",
              )}
              title={isHudOpen ? "Close HUD" : "Open HUD"}
            >
              <Sliders className="size-3" />
            </button>

            <button
              type="button"
              onClick={() => {
                if (confirm(`Delete shot variant ${variant.label}?`)) {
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
                  className="h-7 w-full rounded-md border border-indigo-400/60 bg-black/90 px-2.5 font-sans text-xs text-zinc-100 focus:border-indigo-400 focus:outline-none focus:ring-1 focus:ring-indigo-400/50"
                />
                <button
                  type="button"
                  onClick={() => handleCommitRename(variant.id)}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-indigo-500 text-white hover:bg-indigo-400 transition active:scale-95 shadow-xs"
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
                    className="text-xs font-bold tracking-tight text-zinc-100 leading-snug cursor-text hover:text-indigo-200 transition truncate"
                    title="Double-click to rename"
                  >
                    {variant.title}
                  </h3>
                  <span className="shrink-0 rounded bg-indigo-500/10 px-1.5 py-0.5 font-mono text-[9px] text-indigo-300 border border-indigo-500/20 font-bold">
                    {variant.shotCode} · {variant.sceneCode}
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
                  title="Rename shot"
                >
                  <Edit2 className="size-2.5" />
                </button>
              </div>
            )}
          </div>

          {/* Optical Camera Viewfinder Viewport (Cinema Reticle & Crosshairs) */}
          <div
            className={cn(
              "relative overflow-hidden rounded-lg border border-indigo-500/30 transition-colors",
              isFullScope ? "bg-black/75 backdrop-blur-xs" : "bg-black/60",
            )}
          >
            {/* Viewfinder Display Area */}
            <div className="relative h-36 w-full overflow-hidden bg-gradient-to-tr from-indigo-950/70 via-zinc-950 to-zinc-900 flex flex-col justify-between p-3 select-none">
              {/* Cinema Optical Reticle Corners (ARRI / RED Style) */}
              <div className="absolute top-2 left-2 size-3 border-t-2 border-l-2 border-indigo-400/60 pointer-events-none" />
              <div className="absolute top-2 right-2 size-3 border-t-2 border-r-2 border-indigo-400/60 pointer-events-none" />
              <div className="absolute bottom-2 left-2 size-3 border-b-2 border-l-2 border-indigo-400/60 pointer-events-none" />
              <div className="absolute bottom-2 right-2 size-3 border-b-2 border-r-2 border-indigo-400/60 pointer-events-none" />

              {/* Live Scrub Progress Line during Camera Simulation */}
              {isSimulating && (
                <div className="absolute top-0 inset-x-0 h-1 bg-black/60 z-20 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-indigo-400 via-violet-300 to-indigo-500 shadow-[0_0_8px_rgba(129,140,248,0.8)] transition-all duration-75"
                    style={{
                      width: `${Math.min(100, (simElapsedSec / (variant.durationSec || 1)) * 100)}%`,
                    }}
                  />
                </div>
              )}

              {/* Viewfinder Top Telemetry HUD */}
              <div className="flex items-center justify-between z-10 font-mono text-[8.5px]">
                <div className="flex items-center gap-1.5">
                  <span className="rounded bg-black/80 px-2 py-0.5 font-bold text-indigo-300 border border-indigo-400/30 backdrop-blur-md">
                    {variant.lensFocalLength}
                  </span>
                  <span className="rounded bg-black/60 px-1.5 py-0.5 text-zinc-300 border border-white/5">
                    {variant.aperture}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="rounded bg-black/60 px-1.5 py-0.5 text-zinc-400">
                    {variant.shutterAngle}
                  </span>
                  <span
                    className={cn(
                      "px-1.5 py-0.5 rounded transition font-bold flex items-center gap-1",
                      isSimulating
                        ? "bg-red-500/25 text-red-200 border border-red-400/50 animate-pulse shadow-[0_0_8px_rgba(244,63,94,0.3)]"
                        : "bg-black/60 text-zinc-400",
                    )}
                  >
                    {isSimulating ? (
                      <>
                        <span className="size-1.5 rounded-full bg-red-500 animate-ping" />
                        <span>REC {simElapsedSec.toFixed(1)}s / {variant.durationSec.toFixed(1)}s</span>
                      </>
                    ) : (
                      `${variant.durationSec.toFixed(1)}s`
                    )}
                  </span>
                </div>
              </div>

              {/* Center Optical Crosshair & Animated Camera Trajectory Vector */}
              <div
                className="relative flex flex-col items-center justify-center my-auto transition-transform duration-100 ease-out z-10"
                style={{
                  transform: `scale(${zoomScale}) translate(${panOffset}px, ${tiltOffset}px)`,
                }}
              >
                {/* Center Crosshairs */}
                <div className="relative size-12 flex items-center justify-center">
                  <div className="absolute inset-x-0 h-px bg-indigo-400/40" />
                  <div className="absolute inset-y-0 w-px bg-indigo-400/40" />
                  <div className="size-4 rounded-full border border-dashed border-indigo-400/50" />
                </div>

                {/* Trajectory Direction Pill */}
                <span
                  className={cn(
                    "mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[8.5px] font-bold tracking-wide transition shadow-xs",
                    isSimulating
                      ? "bg-indigo-500/40 text-indigo-100 border border-indigo-400 shadow-[0_0_12px_rgba(99,102,241,0.5)] animate-pulse"
                      : "bg-indigo-500/20 text-indigo-300 border border-indigo-400/30",
                  )}
                >
                  <Compass className="size-2.5" />
                  <span>{variant.cameraMovement}</span>
                </span>
              </div>

              {/* Viewfinder Bottom Status: Sensor & Coverage Tag */}
              <div className="flex items-center justify-between rounded-md bg-black/75 backdrop-blur-md px-2 py-1 border border-white/10 z-10 font-mono text-[8px]">
                <span className="text-zinc-400 uppercase tracking-wider">
                  {variant.aspectRatio.split(" ")[0]} · {variant.elevation}
                </span>

                <span
                  className={cn(
                    "rounded px-1.5 py-0.2 font-bold uppercase tracking-wider",
                    variant.coverageStatus === "covered"
                      ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                      : variant.coverageStatus === "candidate"
                        ? "bg-indigo-500/20 text-indigo-300 border border-indigo-500/30"
                        : "bg-zinc-800 text-zinc-400 border border-white/5",
                  )}
                >
                  {variant.coverageStatus === "covered"
                    ? `✓ ${variant.coveredTakeLabel ?? "Covered"}`
                    : variant.coverageStatus === "candidate"
                      ? "Candidate Take"
                      : "Uncovered"}
                </span>
              </div>
            </div>

            {/* Prompt Preview Snippet inside Viewport Container */}
            <div className="border-t border-white/5 bg-black/50 px-2.5 py-1.5 text-[10.5px] font-sans text-zinc-300 line-clamp-2 leading-relaxed">
              {variant.prompt}
            </div>
          </div>

          {/* Optical Telemetry Specifications Strip */}
          <div className="flex items-center justify-between rounded-lg border border-white/[0.08] bg-black/50 px-2.5 py-1.5 font-mono text-[9px] text-zinc-400">
            <span className="flex items-center gap-1.5 text-indigo-300 font-bold">
              <Camera className="size-2.5 text-indigo-400" />
              <span>{variant.lensFocalLength}</span>
            </span>
            <span>·</span>
            <span className="text-zinc-300">{variant.aperture}</span>
            <span>·</span>
            <span className="text-zinc-300">{variant.cameraMovement}</span>
            <span>·</span>
            <span className="text-indigo-300 font-bold">{variant.durationSec.toFixed(1)}s</span>
          </div>
        </div>

        {/* Footer Container: Model Selector + Action Buttons (No right rail!) */}
        <div
          className={cn(
            "relative select-none flex flex-col justify-between px-3 py-2.5 rounded-b-xl border-t border-white/[0.08] space-y-2",
            isFullScope ? "z-10 bg-black/45 backdrop-blur-xs" : "isolate overflow-hidden bg-black/60",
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
                      v.id === variant.id ? { ...v, modelEngine: newEng } : v,
                    ),
                  );
                }}
                className="[&_select]:bg-black/85 [&_select]:text-indigo-200 [&_select]:border-white/10 [&_select]:shadow-md [&_select]:backdrop-blur-md [&_select_option]:bg-zinc-900 [&_select_option]:text-white font-medium text-xs rounded-md"
              />
            </div>
            <span className="text-[9px] font-mono text-zinc-400 shrink-0">
              {variant.label}
            </span>
          </div>

          {/* Action Bar: Simulate Camera Motion & Downstream Shortcut */}
          <div className="relative z-10 flex items-center gap-1.5 pt-1.5 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (isSimulating) {
                  setSimulatingVariantId(null);
                  showToast(`⏸ Paused camera simulation`);
                } else {
                  setSimElapsedSec(0);
                  setSimulatingVariantId(variant.id);
                  showToast(`🎯 Simulating camera motion: ${variant.cameraMovement}`);
                }
              }}
              className={cn(
                "flex-1 inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1 text-[10px] font-semibold transition active:scale-95 shadow-xs cursor-pointer",
                isSimulating
                  ? "border border-indigo-400 bg-indigo-500/30 text-indigo-100 shadow-[0_0_12px_rgba(99,102,241,0.4)] animate-pulse"
                  : "border border-indigo-400/30 bg-indigo-500/15 text-indigo-200 hover:bg-indigo-500/25 hover:border-indigo-400/50",
              )}
              title={isSimulating ? "Pause camera simulation" : "Simulate optical camera motion"}
            >
              {isSimulating ? (
                <>
                  <Pause className="size-3 fill-indigo-200 text-indigo-200" />
                  <span>Pause Sim</span>
                </>
              ) : (
                <>
                  <Play className="size-3 fill-indigo-300 text-indigo-300" />
                  <span>Simulate Camera</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                showToast(`+ Previs setup spawned from ${variant.shotCode}`);
              }}
              className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[10px] font-medium text-zinc-300 hover:bg-white/10 hover:text-white transition active:scale-95 cursor-pointer shrink-0"
              title="Spawn downstream Previs 3D camera setup"
            >
              <Box className="size-3 text-indigo-400" />
              <span>+ Previs</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                showToast(`+ Take recording started for ${variant.shotCode}`);
              }}
              className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[10px] font-medium text-zinc-300 hover:bg-white/10 hover:text-white transition active:scale-95 cursor-pointer shrink-0"
              title="Generate new Video Take"
            >
              <Film className="size-3 text-rose-400" />
              <span>+ Take</span>
            </button>
          </div>
        </div>
      </article>
    );
  };

  // =========================================================================
  // RENDER CURRENT / LEGACY SHOT NODE CARD (FOR DIRECT COMPARISON)
  // =========================================================================
  const renderCurrentCard = () => {
    return (
      <div className="relative">
        <GraphNodeCard
          kind="shot"
          stage="shot"
          title={activeVariant.title}
          sceneCode={activeVariant.shotCode}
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
              <ShotOpticsPreview
                lens={activeVariant.lensFocalLength}
                motion={activeVariant.cameraMovement}
              />
              <p className="text-xs text-zinc-400 line-clamp-2">
                {activeVariant.prompt}
              </p>
            </div>
          }
          footer={
            <div className="flex items-center justify-between text-[10px] text-zinc-400 font-mono">
              <span>{activeVariant.durationSec}s Planned</span>
              <span className="text-amber-300">Legacy Card</span>
            </div>
          }
        />
      </div>
    );
  };

  // =========================================================================
  // REACT FLOW NODE REGISTRATION (4 STATE VARIANTS IN CLEAN GRID)
  // =========================================================================
  const nodeTypes = useMemo(
    () => ({
      // State 1: Active Variant (v1.0)
      activeShotVariant: () => {
        const v = variantsList.find((item) => item.id === activeVariantId) || variantsList[0];
        return (
          <div className="flex flex-col items-center space-y-2">
            <span className="rounded-full bg-indigo-500/20 px-3 py-1 font-mono text-[10px] font-bold text-indigo-300 uppercase tracking-wider border border-indigo-500/30 shadow-xs">
              Active State ({v.label})
            </span>
            {renderRedesignedCard(v, undefined, true, false)}
          </div>
        );
      },

      // State 2: Candidate Variant (v1.1)
      candidateShotVariant: () => {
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
      selectedShotVariant: () => {
        const v = variantsList.find((item) => item.id === activeVariantId) || variantsList[0];
        return (
          <div className="flex flex-col items-center space-y-2">
            <span className="rounded-full bg-indigo-400/25 px-3 py-1 font-mono text-[10px] font-bold text-indigo-300 uppercase tracking-wider border border-indigo-400/40 shadow-xs">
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
      simulatingVariantId,
      simElapsedSec,
    ],
  );

  // Flow Nodes Layout in 2x2 Clean Grid
  const flowNodes: Node[] = useMemo(
    () => [
      {
        id: "active-node",
        type: "activeShotVariant",
        position: { x: 50, y: 30 },
        data: {},
      },
      {
        id: "candidate-node",
        type: "candidateShotVariant",
        position: { x: 440, y: 30 },
        data: {},
      },
      {
        id: "selected-node",
        type: "selectedShotVariant",
        position: { x: 50, y: 520 },
        data: {},
      },
      {
        id: "legacy-node",
        type: "legacyNode",
        position: { x: 440, y: 520 },
        data: {},
      },
    ],
    [],
  );

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#080a12] text-zinc-100 font-sans select-none">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-xl border border-indigo-500/40 bg-indigo-950/90 px-4 py-2.5 text-xs font-semibold text-indigo-200 shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-3 duration-200">
          <Sparkles className="size-3.5 text-indigo-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* ========================================================================= */}
      {/* LEFT: INTERACTIVE REACT FLOW CANVAS (STAGE 6 SHOT PROTO) */}
      {/* ========================================================================= */}
      <main className="relative flex-1 h-full overflow-hidden">
        {/* Top Floating Control Pill */}
        <div className="absolute top-4 left-6 z-30 flex items-center gap-3">
          <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/75 px-3.5 py-1.5 backdrop-blur-xl shadow-lg">
            <span className="size-2 rounded-full bg-indigo-400 animate-pulse" />
            <span className="font-mono text-xs font-semibold text-zinc-200">
              Stage 6 Shot Optics Canvas
            </span>
            <span className="rounded bg-indigo-400/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-indigo-300 border border-indigo-400/30">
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
                  "rounded-lg px-2 py-0.5 font-mono text-[9px] capitalize transition cursor-pointer",
                  canvasBg === bg ? "bg-white/15 text-white font-bold" : "text-zinc-400 hover:text-white",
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
            <ShotFloatingHud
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
          className="bg-[#080a12]"
        >
          {canvasBg === "dots" && (
            <Background color="#6366f1" gap={24} size={1} className="opacity-15" />
          )}
          {canvasBg === "grid" && (
            <Background color="#312e81" gap={28} size={1} className="opacity-20" />
          )}
          <Controls className="bg-black/80 border border-white/10 text-white rounded-lg shadow-xl" />
        </ReactFlow>
      </main>

      {/* ========================================================================= */}
      {/* RIGHT: DEDICATED CONTROLLER (INSPECTOR & CAMERA RIG CONFIGURATOR) */}
      {/* ========================================================================= */}
      <aside className="w-84 border-l border-white/[0.08] bg-black/70 backdrop-blur-xl flex flex-col h-full z-40 shrink-0">
        {/* Header Strip */}
        <div className="flex h-14 items-center justify-between border-b border-white/[0.08] px-4 shrink-0">
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-indigo-500 font-mono font-bold text-xs text-white shadow-md">
              06
            </span>
            <div>
              <h2 className="text-xs font-black tracking-wider uppercase text-zinc-100 flex items-center gap-1.5">
                <span>Shot Optics Lab</span>
                <span className="rounded bg-indigo-400/20 px-1.5 py-0.2 font-mono text-[9px] text-indigo-300 border border-indigo-400/30">
                  Stage 06
                </span>
              </h2>
              <p className="text-[10px] text-zinc-400 font-mono">
                Optics · Motion · Electric Indigo #6366f1
              </p>
            </div>
          </div>

          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[10px] text-zinc-300 hover:bg-white/10 hover:text-white transition cursor-pointer"
              title="Return to gallery"
            >
              <ArrowLeft className="size-3" />
              <span>Back</span>
            </button>
          )}
        </div>

        {/* Controller Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5 custom-scrollbar text-xs">
          {/* Active Pipeline Status Banner */}
          <div className="rounded-xl border border-indigo-500/25 bg-indigo-950/20 p-3 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase font-bold text-indigo-400 tracking-wider">
                Active Camera Setup
              </span>
              <span className="rounded-full bg-indigo-400/20 px-2 py-0.5 font-mono text-[9px] font-bold text-indigo-300 border border-indigo-400/30">
                {activeVariant.label}
              </span>
            </div>
            <p className="text-[11px] font-medium text-zinc-200 line-clamp-1">
              {activeVariant.title}
            </p>
            <div className="flex items-center gap-2 text-[10px] text-zinc-400 font-mono">
              <span className="text-indigo-300 font-bold">{activeVariant.lensFocalLength}</span>
              <span>·</span>
              <span>{activeVariant.aperture}</span>
              <span>·</span>
              <span>{activeVariant.durationSec.toFixed(1)}s</span>
            </div>
          </div>

          {/* Camera Optics Configurator */}
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-white/[0.06] pb-1.5">
              <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 font-mono">
                Camera Rig Setup
              </label>
              <span className="text-[9.5px] font-mono text-zinc-500">
                Editing: {activeVariant.label}
              </span>
            </div>

            {/* Lens Focal Length */}
            <div>
              <label className="text-[10px] font-mono text-zinc-400 block mb-1">
                Focal Length
              </label>
              <select
                value={activeVariant.lensFocalLength}
                onChange={(e) => {
                  const val = e.target.value;
                  setVariantsList((prev) =>
                    prev.map((v) =>
                      v.id === activeVariant.id ? { ...v, lensFocalLength: val } : v,
                    ),
                  );
                }}
                className="w-full rounded-md border border-white/10 bg-black/60 px-2.5 py-1.5 font-mono text-xs text-indigo-300 focus:border-indigo-400 focus:outline-none"
              >
                <option value="18mm Ultra-Wide">18mm Ultra-Wide</option>
                <option value="24mm Wide">24mm Wide</option>
                <option value="35mm Prime">35mm Prime (Cinematic Standard)</option>
                <option value="50mm Prime">50mm Prime (Human Eye)</option>
                <option value="85mm Portrait">85mm Portrait</option>
                <option value="135mm Telephoto">135mm Telephoto Compression</option>
              </select>
            </div>

            {/* Aperture & Depth of Field */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] font-mono text-zinc-400 block mb-1">
                  Aperture (DOF)
                </label>
                <select
                  value={activeVariant.aperture}
                  onChange={(e) => {
                    const val = e.target.value;
                    setVariantsList((prev) =>
                      prev.map((v) =>
                        v.id === activeVariant.id ? { ...v, aperture: val } : v,
                      ),
                    );
                  }}
                  className="w-full rounded-md border border-white/10 bg-black/60 px-2 py-1.5 font-mono text-xs text-zinc-200 focus:border-indigo-400 focus:outline-none"
                >
                  <option value="f/1.4">f/1.4 (Razor Thin)</option>
                  <option value="f/1.8">f/1.8 (Shallow DOF)</option>
                  <option value="f/2.8">f/2.8 (Cinema Standard)</option>
                  <option value="f/4.0">f/4.0 (Moderate DOF)</option>
                  <option value="f/5.6">f/5.6 (Deep Focus)</option>
                </select>
              </div>

              <div>
                <label className="text-[10px] font-mono text-zinc-400 block mb-1">
                  Shutter Angle
                </label>
                <select
                  value={activeVariant.shutterAngle}
                  onChange={(e) => {
                    const val = e.target.value;
                    setVariantsList((prev) =>
                      prev.map((v) =>
                        v.id === activeVariant.id ? { ...v, shutterAngle: val } : v,
                      ),
                    );
                  }}
                  className="w-full rounded-md border border-white/10 bg-black/60 px-2 py-1.5 font-mono text-xs text-zinc-200 focus:border-indigo-400 focus:outline-none"
                >
                  <option value="180°">180° (Cinematic 24fps)</option>
                  <option value="90°">90° (Crisp Action)</option>
                  <option value="45°">45° (Gladiator Strobe)</option>
                  <option value="360°">360° (Dreamy Blur)</option>
                </select>
              </div>
            </div>

            {/* Camera Motion Trajectory */}
            <div>
              <label className="text-[10px] font-mono text-zinc-400 block mb-1">
                Camera Motion Trajectory
              </label>
              <select
                value={activeVariant.cameraMovement}
                onChange={(e) => {
                  const val = e.target.value;
                  setVariantsList((prev) =>
                    prev.map((v) =>
                      v.id === activeVariant.id ? { ...v, cameraMovement: val } : v,
                    ),
                  );
                }}
                className="w-full rounded-md border border-white/10 bg-black/60 px-2.5 py-1.5 font-sans text-xs text-indigo-300 focus:border-indigo-400 focus:outline-none font-medium"
              >
                <option value="Static Lock">Static Lock (Tripod)</option>
                <option value="Dynamic Push-In">Dynamic Push-In (Dolly Z-Axis)</option>
                <option value="Tracking Pan Left">Tracking Pan Left (Lateral Slide)</option>
                <option value="Tracking Pan Right">Tracking Pan Right (Lateral Slide)</option>
                <option value="Orbit 360">Orbit 360 (Arc Rig)</option>
                <option value="Crane Boom Down">Crane Boom Down (Jib Arm)</option>
                <option value="Handheld Whip Pan">Handheld Whip Pan (Kinetic Shaky)</option>
              </select>
            </div>

            {/* Duration & Sensor Ratio */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] font-mono text-zinc-400 block mb-1">
                  Duration (Sec)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="30"
                  value={activeVariant.durationSec}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value) || 1.0;
                    setVariantsList((prev) =>
                      prev.map((v) =>
                        v.id === activeVariant.id ? { ...v, durationSec: val } : v,
                      ),
                    );
                  }}
                  className="w-full rounded-md border border-white/10 bg-black/60 px-2.5 py-1.5 font-mono text-xs text-indigo-300 focus:border-indigo-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="text-[10px] font-mono text-zinc-400 block mb-1">
                  Sensor Aspect
                </label>
                <select
                  value={activeVariant.aspectRatio}
                  onChange={(e) => {
                    const val = e.target.value;
                    setVariantsList((prev) =>
                      prev.map((v) =>
                        v.id === activeVariant.id ? { ...v, aspectRatio: val } : v,
                      ),
                    );
                  }}
                  className="w-full rounded-md border border-white/10 bg-black/60 px-2 py-1.5 font-mono text-xs text-zinc-200 focus:border-indigo-400 focus:outline-none"
                >
                  <option value="2.39:1 Anamorphic">2.39:1 Anamorphic</option>
                  <option value="16:9 Cinema">16:9 Cinema</option>
                  <option value="9:16 Vertical">9:16 Vertical</option>
                  <option value="4:3 Academy">4:3 Academy</option>
                </select>
              </div>
            </div>

            {/* Prompt Directive */}
            <div>
              <label className="text-[10px] font-mono text-zinc-400 block mb-1">
                Shot Visual Narrative
              </label>
              <textarea
                value={activeVariant.prompt}
                onChange={(e) => {
                  const val = e.target.value;
                  setVariantsList((prev) =>
                    prev.map((v) =>
                      v.id === activeVariant.id ? { ...v, prompt: val } : v,
                    ),
                  );
                }}
                rows={3}
                className="w-full rounded-md border border-white/10 bg-black/60 px-2.5 py-1.5 font-sans text-xs text-zinc-200 focus:border-indigo-400 focus:outline-none resize-none"
                placeholder="Visual action, lighting, and composition..."
              />
            </div>
          </div>

          {/* Model Engine Selector */}
          <div className="space-y-2">
            <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 font-mono block">
              Generation Engine
            </label>
            <div className="rounded-lg border border-white/[0.08] bg-black/40 p-2.5">
              <GraphNodeModel
                engine={activeVariant.modelEngine}
                model={activeVariant.modelName}
                onChange={async (newEng) => {
                  setVariantsList((prev) =>
                    prev.map((v) =>
                      v.id === activeVariant.id ? { ...v, modelEngine: newEng } : v,
                    ),
                  );
                }}
              />
            </div>
          </div>

          {/* ASCII Atmosphere Controls (Leva Sync) */}
          <div className="space-y-3 pt-2 border-t border-white/[0.08]">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold uppercase tracking-wider text-indigo-400 font-mono flex items-center gap-1.5">
                <span>ASCII Atmosphere</span>
                <span className="text-[9px] font-normal text-zinc-400">(Indigo #6366f1)</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  setAsciiHue(250);
                  setAsciiDepth(0.85);
                  setAsciiKind("40");
                  setAsciiMotion("running");
                  showToast("Reset ASCII atmosphere to default Indigo");
                }}
                className="text-[9px] font-mono text-zinc-400 hover:text-indigo-300 transition cursor-pointer"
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
                    "rounded px-2 py-1.5 text-center transition border cursor-pointer",
                    asciiScope === "full"
                      ? "bg-indigo-500/20 text-indigo-300 border-indigo-500/40 font-bold"
                      : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10 hover:text-white",
                  )}
                >
                  Full Card
                </button>
                <button
                  type="button"
                  onClick={() => setAsciiScope("footer")}
                  className={cn(
                    "rounded px-2 py-1.5 text-center transition border cursor-pointer",
                    asciiScope === "footer"
                      ? "bg-indigo-500/20 text-indigo-300 border-indigo-500/40 font-bold"
                      : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10 hover:text-white",
                  )}
                >
                  Footer Only
                </button>
              </div>
            </div>

            {/* Mesh Presets */}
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
                      "rounded py-1 text-center border transition cursor-pointer",
                      asciiKind === kind
                        ? "bg-indigo-500/20 text-indigo-300 border-indigo-500/40 font-bold"
                        : "bg-white/[0.02] text-zinc-400 border-white/5 hover:bg-white/10",
                    )}
                  >
                    #{kind}
                  </button>
                ))}
              </div>
            </div>

            {/* Depth Slider */}
            <div>
              <div className="flex justify-between text-[9px] font-mono text-zinc-400 mb-1">
                <span>Depth / Contrast</span>
                <span className="text-indigo-300">{asciiDepth.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min="0.2"
                max="1.5"
                step="0.05"
                value={asciiDepth}
                onChange={(e) => setAsciiDepth(parseFloat(e.target.value))}
                className="w-full accent-indigo-400 h-1 bg-zinc-800 rounded-lg cursor-pointer"
              />
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
