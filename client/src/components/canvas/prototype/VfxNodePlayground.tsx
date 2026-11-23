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
  ArrowLeft,
  Check,
  Edit2,
  GitBranch,
  Pause,
  Play,
  Sliders,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
import { cn } from "../../ui/cn";
import { AsciiArt } from "../../ui/ascii-art";
import { GraphNodeVariantBadge, type GraphVersion } from "../graph/GraphNodeVariantBadge";
import { VfxFloatingHud } from "../hud/VfxFloatingHud";
import type { FilmProject, VersionNode } from "../../../types";

export interface VfxNodePlaygroundProps {
  onBack?: () => void;
}

export function VfxNodePlayground({ onBack }: VfxNodePlaygroundProps) {
  return (
    <ReactFlowProvider>
      <VfxNodePlaygroundContent onBack={onBack} />
    </ReactFlowProvider>
  );
}

interface VfxVariantData {
  id: string;
  label: string;
  status: "Active" | "Candidate" | "Draft";
  title: string;
  overlayType: "kinetic_text" | "callout_badge" | "atmospheric_vfx" | "ui_mockup";
  blendMode: "screen" | "additive" | "normal" | "multiply";
  inPointSec: number;
  durationSec: number;
  motionPreset: "glitch" | "typewriter" | "pop_scale" | "slide_up" | "fade";
  textPayload: string;
  colorTint: string;
  trackLayer: number;
  format: string;
  logSummary: string;
}

function VfxNodePlaygroundContent({ onBack }: VfxNodePlaygroundProps) {
  // =========================================================================
  // VARIANTS & VERSIONS DATA MODEL (STAGE 9: VFX / MOTION GRAPHICS)
  // =========================================================================
  const [activeVariantId, setActiveVariantId] = useState<string>("vfx-var-1");
  const [selectedCardId, setSelectedCardId] = useState<string>("vfx-var-1");
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [variantsList, setVariantsList] = useState<VfxVariantData[]>([
    {
      id: "vfx-var-1",
      label: "v1.0",
      status: "Active",
      title: "Cyberpunk Kinetic Lower-Third",
      overlayType: "kinetic_text",
      blendMode: "screen",
      inPointSec: 0.5,
      durationSec: 3.0,
      motionPreset: "glitch",
      textPayload: "SECTOR 04 // PROTOCOL BREACH DETECTED",
      colorTint: "#22d3ee",
      trackLayer: 2,
      format: "Apple ProRes 4444 (RGBA)",
      logSummary: "Active Track V2 overlay · Sub-pixel typographic alignment · Locked",
    },
    {
      id: "vfx-var-2",
      label: "v1.1",
      status: "Candidate",
      title: "Tactical Biometric Reticle",
      overlayType: "callout_badge",
      blendMode: "additive",
      inPointSec: 1.0,
      durationSec: 2.5,
      motionPreset: "pop_scale",
      textPayload: "TARGET LOCKED: KAEL [98.4% MATCH]",
      colorTint: "#4ade80",
      trackLayer: 2,
      format: "Apple ProRes 4444 (RGBA)",
      logSummary: "Candidate reticle HUD · Additive specular glow pass",
    },
    {
      id: "vfx-var-3",
      label: "v1.2",
      status: "Draft",
      title: "Volumetric Sodium Flare & Particles",
      overlayType: "atmospheric_vfx",
      blendMode: "screen",
      inPointSec: 0.0,
      durationSec: 4.0,
      motionPreset: "fade",
      textPayload: "HORIZONTAL ANAMORPHIC STREAK 45°",
      colorTint: "#fbbf24",
      trackLayer: 3,
      format: "OpenEXR Float16",
      logSummary: "Draft atmospheric lighting flare · Optical bloom experiment",
    },
  ]);

  const activeVariant = useMemo(() => {
    return variantsList.find((v) => v.id === activeVariantId) || variantsList[0];
  }, [variantsList, activeVariantId]);

  const selectedVariant = useMemo(() => {
    return variantsList.find((v) => v.id === selectedCardId) || activeVariant;
  }, [variantsList, selectedCardId, activeVariant]);

  // Rename state
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState<string>("");

  const startRename = (item: VfxVariantData) => {
    setEditingTitleId(item.id);
    setTitleDraft(item.title);
  };

  const saveRename = (id: string) => {
    if (titleDraft.trim()) {
      setVariantsList((prev) =>
        prev.map((v) => (v.id === id ? { ...v, title: titleDraft.trim() } : v)),
      );
      showToast(`Renamed variant to "${titleDraft.trim()}"`);
    }
    setEditingTitleId(null);
  };

  const branchVariant = (item: VfxVariantData) => {
    const nextVerNum = (variantsList.length + 1) * 0.1 + 1.0;
    const newId = `vfx-var-${Date.now().toString().slice(-4)}`;
    const newVariant: VfxVariantData = {
      ...item,
      id: newId,
      label: `v${nextVerNum.toFixed(1)}`,
      status: "Candidate",
      title: `${item.title} (Branch)`,
      logSummary: `Branched from ${item.label}`,
    };
    setVariantsList((prev) => [...prev, newVariant]);
    setSelectedCardId(newId);
    showToast(`Created branch ${newVariant.label}`);
  };

  const deleteVariant = (id: string) => {
    if (variantsList.length <= 1) {
      showToast("Cannot delete the last variant");
      return;
    }
    setVariantsList((prev) => prev.filter((v) => v.id !== id));
    if (activeVariantId === id) {
      const remaining = variantsList.filter((v) => v.id !== id);
      setActiveVariantId(remaining[0].id);
    }
    if (selectedCardId === id) {
      const remaining = variantsList.filter((v) => v.id !== id);
      setSelectedCardId(remaining[0].id);
    }
    showToast("Deleted variant");
  };

  const promoteToActive = (id: string) => {
    setActiveVariantId(id);
    setVariantsList((prev) =>
      prev.map((v) => ({
        ...v,
        status: v.id === id ? "Active" : v.status === "Active" ? "Candidate" : v.status,
      })),
    );
    showToast("Promoted to Active Track V2 Overlay");
  };

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2500);
  };

  // Live Playback Simulation
  const [isPlayingOverlay, setIsPlayingOverlay] = useState(true);
  const [overlayElapsedSec, setOverlayElapsedSec] = useState(0.0);
  const animFrameRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isPlayingOverlay) {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      lastTimeRef.current = null;
      return;
    }

    const duration = selectedVariant.durationSec || 3.0;

    const tick = (now: number) => {
      if (lastTimeRef.current != null) {
        const deltaSec = (now - lastTimeRef.current) / 1000;
        setOverlayElapsedSec((prev) => {
          const next = prev + deltaSec;
          return next >= duration ? 0 : next;
        });
      }
      lastTimeRef.current = now;
      animFrameRef.current = requestAnimationFrame(tick);
    };

    animFrameRef.current = requestAnimationFrame(tick);
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      lastTimeRef.current = null;
    };
  }, [isPlayingOverlay, selectedVariant.durationSec]);

  // Floating HUD state
  const [isHudOpen, setIsHudOpen] = useState(false);

  // Mock project & node for HUD
  const mockNode: VersionNode = useMemo(
    () => ({
      id: selectedVariant.id,
      stage: "vfx",
      title: selectedVariant.title,
      versionLabel: selectedVariant.label,
      prompt: selectedVariant.textPayload,
      modelEngine: "hyperframes",
      modelName: "hyperframes-remotion",
      plannedDurationSec: selectedVariant.durationSec,
      parentId: "shot-01",
      position: { x: 0, y: 0 },
      vfxMetadata: {
        overlayType: selectedVariant.overlayType,
        blendMode: selectedVariant.blendMode,
        inPointSec: selectedVariant.inPointSec,
        durationSec: selectedVariant.durationSec,
        motionPreset: selectedVariant.motionPreset,
        textPayload: selectedVariant.textPayload,
        colorTint: selectedVariant.colorTint,
        trackLayer: selectedVariant.trackLayer,
      } as any,
      artifacts: {
        textContent: selectedVariant.textPayload,
        metadata: {
          vfx: {
            overlayType: selectedVariant.overlayType,
            blendMode: selectedVariant.blendMode,
            inPointSec: selectedVariant.inPointSec,
            durationSec: selectedVariant.durationSec,
            motionPreset: selectedVariant.motionPreset,
            colorTint: selectedVariant.colorTint,
          },
        },
      },
      metadata: {
        createdAt: new Date().toISOString(),
        status: "ready",
      },
    }),
    [selectedVariant],
  );

  const mockProject: FilmProject = useMemo(
    () =>
      ({
        id: "proj_cyberpunk_film",
        title: "Neon Extraction",
        aspectRatio: "2.39:1",
        fps: 24,
        scenes: [],
        timelines: {},
        nodes: {},
      }) as any,
    [],
  );

  // Versions list for badge
  const allVersions: GraphVersion[] = useMemo(() => {
    return variantsList.map((v) => ({
      id: v.id,
      label: v.label,
      isCurrent: v.id === selectedCardId,
      status: v.status,
    }));
  }, [variantsList, selectedCardId]);

  // =========================================================================
  // CARD RENDERER FOR THE 4-STATE PROTOCOL
  // =========================================================================
  const renderVfxNodeCard = (item: VfxVariantData, isSelectedCard: boolean) => {
    const isActive = item.id === activeVariantId;
    const isEditing = editingTitleId === item.id;
    const progress0to1 = Math.min(1, overlayElapsedSec / (item.durationSec || 1));

    return (
      <article
        key={item.id}
        onClick={() => setSelectedCardId(item.id)}
        className={cn(
          "group relative overflow-visible rounded-xl border text-text-primary transition-all duration-200 select-none cursor-pointer",
          isSelectedCard
            ? "border-cyan-400/80 ring-2 ring-cyan-400/40 shadow-[0_0_28px_rgba(6,182,212,0.25)]"
            : isActive
              ? "border-cyan-400/60 ring-1 ring-cyan-400/30 shadow-[0_0_16px_rgba(6,182,212,0.16)]"
              : "border-white/[0.08] hover:border-cyan-400/40",
          "w-[340px] bg-zinc-950/95 backdrop-blur-md",
        )}
      >
        {/* Full Node ASCII Art Background (Zero text words, technical appearance) */}
        <div
          className="absolute inset-0 overflow-hidden rounded-xl pointer-events-none -z-0 select-none opacity-25"
          style={
            {
              "--collection-art-hue": 190,
              "--collection-art-saturation": "85%",
            } as any
          }
        >
          <AsciiArt
            className="w-full h-full object-cover text-[7px] leading-[7px] font-mono"
            appearance={{
              "--welcome-ascii-kind": "technical",
              "--welcome-ascii-depth": 1,
              "--welcome-motion": "subtle",
            }}
          />
        </div>

        {/* STAGE HEADER: Inline Stage Badge + Inline Variant Badge + Header Actions */}
        <header className="relative z-10 flex items-center justify-between border-b border-white/[0.08] bg-black/40 backdrop-blur-xs px-3.5 py-2 rounded-t-xl">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/40 bg-cyan-400/15 px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-cyan-300 shadow-xs shrink-0">
              <Sparkles className="size-3 text-cyan-400" />
              <span>VFX · TRACK V2</span>
            </span>

            {/* Inline Color-Coded Variant Badge */}
            <GraphNodeVariantBadge
              inline
              color="cyan"
              stage="vfx"
              variantLabel={item.label}
              isActive={isActive}
              versions={allVersions}
              onSelectVersion={(selectedId) => setSelectedCardId(selectedId)}
            />
          </div>

          {/* In-Header Quick Actions (Rename / Branch / Delete) */}
          <div className="flex items-center gap-1 opacity-60 group-hover:opacity-100 transition shrink-0 ml-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                startRename(item);
              }}
              className="p-1 rounded text-zinc-400 hover:text-white hover:bg-white/10 transition"
              title="Rename overlay"
            >
              <Edit2 className="size-3" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                branchVariant(item);
              }}
              className="p-1 rounded text-zinc-400 hover:text-cyan-300 hover:bg-white/10 transition"
              title="Branch new VFX variant"
            >
              <GitBranch className="size-3" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                deleteVariant(item.id);
              }}
              className="p-1 rounded text-zinc-400 hover:text-rose-400 hover:bg-white/10 transition"
              title="Delete variant"
            >
              <Trash2 className="size-3" />
            </button>
          </div>
        </header>

        {/* NODE BODY CONTENT */}
        <div className="relative z-10 p-3 space-y-2.5">
          {/* Title row */}
          <div>
            {isEditing ? (
              <div
                className="flex items-center gap-1.5"
                onClick={(e) => e.stopPropagation()}
              >
                <input
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") saveRename(item.id);
                    if (e.key === "Escape") setEditingTitleId(null);
                  }}
                  autoFocus
                  className="min-w-0 flex-1 rounded bg-black/60 px-2 py-0.5 text-xs font-bold text-white border border-cyan-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => saveRename(item.id)}
                  className="rounded bg-cyan-500 p-1 text-black hover:bg-cyan-400"
                  title="Save title"
                >
                  <Check className="size-3.5 stroke-[2.5]" />
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-1.5">
                <h3
                  onDoubleClick={() => startRename(item)}
                  className="min-w-0 truncate text-xs font-bold tracking-tight text-zinc-100 transition flex-1 cursor-text"
                  title="Double click to rename"
                >
                  {item.title}
                </h3>
                <span className="font-mono text-[9px] uppercase px-1.5 py-0.2 rounded bg-cyan-950/80 border border-cyan-500/30 text-cyan-300 shrink-0 font-bold">
                  {item.blendMode}
                </span>
              </div>
            )}
          </div>

          {/* Alpha Transparency Checkered Viewport (Pin 9 Edge-to-Edge Monitor) */}
          <div className="relative overflow-hidden rounded-lg border border-cyan-500/25 bg-black/80">
            <div className="relative h-32 w-full overflow-hidden bg-[linear-gradient(45deg,#18181b_25%,transparent_25%),linear-gradient(-45deg,#18181b_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#18181b_75%),linear-gradient(-45deg,transparent_75%,#18181b_75%)] bg-[size:12px_12px] bg-[#09090b] flex flex-col justify-between p-2.5">
              {/* Playback Scrub Ribbon at Top */}
              {isSelectedCard && isPlayingOverlay && (
                <div className="absolute top-0 inset-x-0 h-1 bg-black/60 z-20 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-cyan-400 via-teal-300 to-cyan-500 shadow-[0_0_8px_rgba(34,211,238,0.8)] transition-all duration-75"
                    style={{ width: `${progress0to1 * 100}%` }}
                  />
                </div>
              )}

              {/* Viewport Header Telemetry */}
              <div className="flex items-center justify-between z-10 text-[8.5px] font-mono">
                <span className="rounded bg-black/80 backdrop-blur-md px-2 py-0.5 border border-cyan-400/40 text-cyan-300 font-bold flex items-center gap-1">
                  <span className="size-1.5 rounded-full bg-cyan-400 animate-pulse" />
                  <span>ALPHA RGBA</span>
                </span>
                <span className="rounded bg-black/80 backdrop-blur-md px-1.5 py-0.5 border border-white/10 text-zinc-300">
                  {item.durationSec.toFixed(1)}s · {item.motionPreset.toUpperCase()}
                </span>
              </div>

              {/* Centered Overlay Simulation Preview */}
              <div className="my-auto flex flex-col items-center justify-center text-center px-2 z-10">
                {item.overlayType === "kinetic_text" && (
                  <div className="space-y-0.5">
                    <span className="text-[7.5px] font-mono tracking-widest text-cyan-400/80 font-bold block uppercase">
                      SYS // OVERLAY
                    </span>
                    <h5
                      className="text-[12px] font-extrabold tracking-tight uppercase transition-all drop-shadow-[0_0_8px_rgba(34,211,238,0.6)]"
                      style={{ color: item.colorTint }}
                    >
                      {item.textPayload}
                    </h5>
                    <div className="h-0.5 w-16 mx-auto bg-gradient-to-r from-transparent via-cyan-400 to-transparent" />
                  </div>
                )}

                {item.overlayType === "callout_badge" && (
                  <div className="relative border border-cyan-400/60 rounded p-1.5 bg-black/80 backdrop-blur-sm space-y-0.5 text-left min-w-[170px] shadow-[0_0_12px_rgba(6,182,212,0.25)]">
                    <div className="flex items-center justify-between text-[7px] font-mono text-cyan-400">
                      <span>BIO-SCAN</span>
                      <span>[LOCK 98%]</span>
                    </div>
                    <div className="text-[9.5px] font-bold text-white tracking-wide truncate">
                      {item.textPayload}
                    </div>
                    {/* Corner marks */}
                    <div className="absolute -top-0.5 -left-0.5 size-1.5 border-t border-l border-cyan-400" />
                    <div className="absolute -top-0.5 -right-0.5 size-1.5 border-t border-r border-cyan-400" />
                    <div className="absolute -bottom-0.5 -left-0.5 size-1.5 border-b border-l border-cyan-400" />
                    <div className="absolute -bottom-0.5 -right-0.5 size-1.5 border-b border-r border-cyan-400" />
                  </div>
                )}

                {item.overlayType === "atmospheric_vfx" && (
                  <div className="relative h-12 w-full flex items-center justify-center">
                    <div className="absolute inset-x-0 h-2 bg-gradient-to-r from-transparent via-cyan-400/70 to-transparent blur-sm" />
                    <div className="absolute inset-x-4 h-0.5 bg-cyan-200 shadow-[0_0_10px_rgba(34,211,238,0.9)]" />
                    <span className="relative text-[8px] font-mono font-bold text-cyan-200 uppercase tracking-widest bg-black/60 px-2 py-0.5 rounded border border-cyan-400/40">
                      ANAMORPHIC FLARE
                    </span>
                  </div>
                )}
              </div>

              {/* Viewport Footer Telemetry */}
              <div className="flex items-center justify-between z-10 text-[8px] font-mono text-zinc-400">
                <span className="bg-black/80 px-1.5 py-0.5 rounded border border-white/10">
                  IN: 00:0{item.inPointSec.toFixed(1)}
                </span>
                <span className="bg-black/80 px-1.5 py-0.5 rounded border border-cyan-500/30 text-cyan-300 font-bold">
                  {item.blendMode.toUpperCase()} BLEND
                </span>
              </div>
            </div>

            {/* Tape Deck Scrubber Ribbon (Pin 3) */}
            <div className="border-t border-white/10 bg-black/90 px-2 py-1.5 space-y-1">
              <div className="relative h-3 w-full bg-zinc-900 rounded overflow-hidden flex items-center px-1">
                <div className="absolute inset-0 flex justify-between items-center px-2 pointer-events-none opacity-25">
                  {Array.from({ length: 12 }).map((_, i) => (
                    <div key={i} className="h-1.5 w-px bg-cyan-400" />
                  ))}
                </div>
                <div
                  className="absolute left-0 top-0 bottom-0 bg-cyan-500/30 transition-all duration-75"
                  style={{ width: `${progress0to1 * 100}%` }}
                />
                <div
                  className="absolute top-0 bottom-0 w-1 bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.8)] transition-all duration-75 z-10"
                  style={{ left: `${progress0to1 * 100}%` }}
                />
              </div>

              <div className="flex items-center justify-between font-mono text-[8px] text-zinc-500">
                <span>00:0{item.inPointSec.toFixed(1)}</span>
                <span className="text-zinc-400">Track V2 · ProRes 4444</span>
                <span>00:0{(item.inPointSec + item.durationSec).toFixed(1)}</span>
              </div>
            </div>
          </div>

          {/* Telemetry Summary Log */}
          <div className="rounded-lg border border-white/[0.06] bg-black/40 px-2.5 py-1.5 font-mono text-[9px] text-zinc-400">
            {item.logSummary}
          </div>
        </div>

        {/* CARD FOOTER: Edge-to-Edge Secondary Actions */}
        <footer className="relative z-10 flex items-center justify-between border-t border-white/[0.08] bg-black/45 backdrop-blur-xs px-3 py-2 min-h-[58px] rounded-b-xl">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsPlayingOverlay((prev) => !prev);
              }}
              className="flex items-center gap-1 rounded-md border border-cyan-400/40 bg-cyan-500/15 px-2.5 py-1 text-[10px] font-mono font-bold text-cyan-300 hover:bg-cyan-500/25 transition"
            >
              {isSelectedCard && isPlayingOverlay ? (
                <>
                  <Pause className="size-3" />
                  <span>Pause Loop</span>
                </>
              ) : (
                <>
                  <Play className="size-3 fill-current" />
                  <span>Play Loop</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                showToast("Render alpha matte initiated (HyperFrames)");
              }}
              className="flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] font-mono text-zinc-300 hover:text-white hover:bg-white/10 transition"
            >
              <Wand2 className="size-3 text-cyan-400" />
              <span>Render Alpha</span>
            </button>

            {!isActive && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  promoteToActive(item.id);
                }}
                className="flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-1 text-[10px] font-mono font-bold text-emerald-300 hover:bg-emerald-500/25 transition ml-auto"
              >
                <span>Make Active</span>
              </button>
            )}
          </div>
        </footer>
      </article>
    );
  };

  // =========================================================================
  // LEGACY COMPARISON CARD
  // =========================================================================
  const renderLegacyVfxCard = () => (
    <article className="w-[300px] rounded-xl border border-pink-500/25 bg-zinc-950 p-4 shadow-xl opacity-75 font-mono text-xs">
      <div className="flex items-center justify-between border-b border-pink-500/20 pb-2 mb-3">
        <span className="text-[10px] font-bold text-pink-400">LEGACY VFX CARD</span>
        <span className="text-[9px] text-zinc-500">Unstyled Text Fallback</span>
      </div>
      <div className="rounded border border-white/10 bg-black/60 p-3 space-y-2 text-[10px]">
        <div className="text-zinc-400">Prompt / Effect Spec:</div>
        <p className="text-zinc-300 font-sans italic">
          "Cyberpunk neon HUD overlay with biometric scan text"
        </p>
        <div className="text-zinc-500 text-[9px] pt-1 border-t border-white/5">
          No alpha transparency preview · No blend mode controls · No timeline scrubber
        </div>
      </div>
    </article>
  );

  // =========================================================================
  // REACTFLOW CANVAS NODES SETUP
  // =========================================================================
  const nodeTypes = useMemo(
    () => ({
      activeNode: () => (
        <div className="nodrag">{renderVfxNodeCard(variantsList[0], selectedCardId === variantsList[0].id)}</div>
      ),
      candidateNode: () => (
        <div className="nodrag">
          {variantsList[1] && renderVfxNodeCard(variantsList[1], selectedCardId === variantsList[1].id)}
        </div>
      ),
      draftNode: () => (
        <div className="nodrag">
          {variantsList[2] && renderVfxNodeCard(variantsList[2], selectedCardId === variantsList[2].id)}
        </div>
      ),
      legacyNode: () => <div className="nodrag">{renderLegacyVfxCard()}</div>,
    }),
    [variantsList, selectedCardId, isPlayingOverlay, overlayElapsedSec, editingTitleId, titleDraft],
  );

  const flowNodes: Node[] = useMemo(
    () => [
      {
        id: "active-node",
        type: "activeNode",
        position: { x: 50, y: 50 },
        data: {},
      },
      {
        id: "candidate-node",
        type: "candidateNode",
        position: { x: 440, y: 50 },
        data: {},
      },
      {
        id: "draft-node",
        type: "draftNode",
        position: { x: 830, y: 50 },
        data: {},
      },
      {
        id: "legacy-node",
        type: "legacyNode",
        position: { x: 1220, y: 50 },
        data: {},
      },
    ],
    [],
  );

  return (
    <div className="relative flex h-full w-full flex-col bg-zinc-950 text-white overflow-hidden">
      {/* Top Banner Navigation */}
      <header className="flex h-14 items-center justify-between border-b border-white/[0.08] bg-black/60 px-5 shrink-0 z-30 backdrop-blur-md">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-zinc-300 hover:bg-white/10 hover:text-white transition"
            >
              <ArrowLeft className="size-3.5" />
              <span>Gallery</span>
            </button>
          )}

          <div className="h-4 w-px bg-white/10" />

          <div className="flex items-center gap-2">
            <span className="flex items-center justify-center size-6 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-400/30">
              <Sparkles className="size-3.5" />
            </span>
            <div>
              <h2 className="text-xs font-bold text-white tracking-wide">
                Stage 9: VFX / Motion Graphics Node
              </h2>
              <p className="text-[10px] text-zinc-400 font-mono">
                Alpha Channel Transparency (Pin 9) · Blend Mode Pass · Track V2 Overlay
              </p>
            </div>
          </div>
        </div>

        {/* Variant Picker & Floating HUD Trigger */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl bg-black/80 p-1 border border-white/10 text-xs font-mono">
            {variantsList.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setSelectedCardId(v.id)}
                className={cn(
                  "px-2.5 py-1 rounded-lg transition text-[11px] font-semibold flex items-center gap-1.5",
                  selectedCardId === v.id
                    ? "bg-cyan-500 text-black font-bold shadow-xs"
                    : "text-zinc-400 hover:text-white hover:bg-white/5",
                )}
              >
                <span>{v.label}</span>
                {v.id === activeVariantId && (
                  <span className="size-1.5 rounded-full bg-black/70" />
                )}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setIsHudOpen(!isHudOpen)}
            className={cn(
              "flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-mono font-bold transition",
              isHudOpen
                ? "bg-cyan-500 text-black border-cyan-400 shadow-md"
                : "bg-cyan-500/15 border-cyan-400/40 text-cyan-300 hover:bg-cyan-500/25",
            )}
          >
            <Sliders className="size-3.5" />
            <span>{isHudOpen ? "Close VFX HUD" : "Open VFX HUD"}</span>
          </button>
        </div>
      </header>

      {/* Main Canvas Area */}
      <div className="relative flex-1 overflow-hidden">
        {/* Toast Notification */}
        {toastMessage && (
          <div className="absolute top-4 inset-x-0 mx-auto w-fit z-50 rounded-full border border-cyan-400/50 bg-black/90 px-4 py-1.5 font-mono text-xs text-cyan-300 shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-top-2">
            {toastMessage}
          </div>
        )}

        {/* Floating VFX HUD */}
        {isHudOpen && (
          <div className="absolute top-6 left-6 z-40">
            <VfxFloatingHud
              node={mockNode}
              project={mockProject}
              onClose={() => setIsHudOpen(false)}
              onAutoAddNextStage={() => showToast("Next Stage: Assembly (Stage 10)")}
            />
          </div>
        )}

        {/* React Flow Interactive Canvas */}
        <ReactFlow
          nodes={flowNodes}
          nodeTypes={nodeTypes}
          fitView
          fitViewOptions={{ padding: 0.3 }}
          minZoom={0.3}
          maxZoom={1.8}
          proOptions={{ hideAttribution: true }}
        >
          <Background color="#06b6d4" gap={28} size={1} className="opacity-10" />
          <Controls className="bg-black/80 border border-white/10 text-white fill-white rounded-lg overflow-hidden" />
        </ReactFlow>
      </div>

      {/* Bottom Telemetry Strip */}
      <footer className="flex h-10 items-center justify-between border-t border-white/[0.08] bg-black/80 px-5 text-xs font-mono text-zinc-400 shrink-0 z-30">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-cyan-400 animate-pulse" />
            <span className="text-zinc-200 font-bold">Stage 9: VFX / Motion Graphics Node</span>
          </div>
          <span>·</span>
          <span>Alpha Transparency Checkered Viewport (Pin 9)</span>
          <span>·</span>
          <span>ProRes 4444 RGBA / Track V2 Overlay Composite</span>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-zinc-500">4-State Grid: Active · Candidate · Draft · Legacy</span>
        </div>
      </footer>
    </div>
  );
}
