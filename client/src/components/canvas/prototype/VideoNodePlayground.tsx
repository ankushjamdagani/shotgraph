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
  ExternalLink,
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
import { VideoFloatingHud } from "../hud/VideoFloatingHud";
import type { FilmProject, VersionNode } from "../../../types";

export interface VideoNodePlaygroundProps {
  onBack?: () => void;
}

export function VideoNodePlayground({ onBack }: VideoNodePlaygroundProps) {
  return (
    <ReactFlowProvider>
      <VideoNodePlaygroundContent onBack={onBack} />
    </ReactFlowProvider>
  );
}

interface VideoVariantData {
  id: string;
  label: string;
  status: "Active" | "Candidate" | "Draft";
  title: string;
  durationSec: number;
  fps: number;
  sceneCount: number;
  shotCount: number;
  pacingStyle: string;
  format: string;
  logSummary: string;
  scenes: {
    code: string;
    name: string;
    duration: number;
    color: string;
  }[];
}

function VideoNodePlaygroundContent({ onBack }: VideoNodePlaygroundProps) {
  // =========================================================================
  // VARIANTS & VERSIONS DATA MODEL (STAGE 10: VIDEO / MASTER WORKING CUT)
  // =========================================================================
  const [activeVariantId, setActiveVariantId] = useState<string>("video-var-1");
  const [selectedCardId, setSelectedCardId] = useState<string>("video-var-1");
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [variantsList, setVariantsList] = useState<VideoVariantData[]>([
    {
      id: "video-var-1",
      label: "v2.0",
      status: "Active",
      title: "Hero Timeline Assembly",
      durationSec: 84.5,
      fps: 24,
      sceneCount: 3,
      shotCount: 8,
      pacingStyle: "Rhythmic (Musical Sync)",
      format: "Apple ProRes 422 HQ",
      logSummary: "Primary master cut · 8 takes conformed · Timeline placement locked",
      scenes: [
        { code: "SC 01", name: "Exterior Breach", duration: 18.5, color: "sky" },
        { code: "SC 02", name: "Biometric Access", duration: 32.0, color: "purple" },
        { code: "SC 03", name: "Server Core Standoff", duration: 34.0, color: "amber" },
      ],
    },
    {
      id: "video-var-2",
      label: "v2.1",
      status: "Candidate",
      title: "High-Energy Teaser Cut",
      durationSec: 58.0,
      fps: 24,
      sceneCount: 3,
      shotCount: 12,
      pacingStyle: "Frenetic (Fast Cuts)",
      format: "Apple ProRes 4444",
      logSummary: "Candidate fast-paced cut · Tight pacing and rapid shot transitions",
      scenes: [
        { code: "SC 01", name: "Exterior Breach", duration: 12.0, color: "sky" },
        { code: "SC 02", name: "Biometric Access", duration: 22.0, color: "purple" },
        { code: "SC 03", name: "Server Core Standoff", duration: 24.0, color: "amber" },
      ],
    },
    {
      id: "video-var-3",
      label: "v2.2",
      status: "Draft",
      title: "Extended Director's Cut",
      durationSec: 130.0,
      fps: 24,
      sceneCount: 3,
      shotCount: 8,
      pacingStyle: "Contemplative (Ambient Pauses)",
      format: "OpenEXR Master Bundle",
      logSummary: "Draft extended cut · Atmospheric pauses and prolonged dialogue beats",
      scenes: [
        { code: "SC 01", name: "Exterior Breach", duration: 30.0, color: "sky" },
        { code: "SC 02", name: "Biometric Access", duration: 50.0, color: "purple" },
        { code: "SC 03", name: "Server Core Standoff", duration: 50.0, color: "amber" },
      ],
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

  const startRename = (item: VideoVariantData) => {
    setEditingTitleId(item.id);
    setTitleDraft(item.title);
  };

  const saveRename = (id: string) => {
    if (titleDraft.trim()) {
      setVariantsList((prev) =>
        prev.map((v) => (v.id === id ? { ...v, title: titleDraft.trim() } : v)),
      );
      showToast(`Renamed cut to "${titleDraft.trim()}"`);
    }
    setEditingTitleId(null);
  };

  const branchVariant = (item: VideoVariantData) => {
    const nextVerNum = (variantsList.length + 1) * 0.1 + 2.0;
    const newId = `video-var-${Date.now().toString().slice(-4)}`;
    const newVariant: VideoVariantData = {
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
    showToast("Promoted to Master Active Video Cut");
  };

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2500);
  };

  // Live Playback Simulation
  const [isPlayingTimeline, setIsPlayingTimeline] = useState(false);
  const [timelineElapsedSec, setTimelineElapsedSec] = useState(0.0);
  const animFrameRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isPlayingTimeline) {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      lastTimeRef.current = null;
      return;
    }

    const duration = selectedVariant.durationSec || 84.5;

    const tick = (now: number) => {
      if (lastTimeRef.current != null) {
        const deltaSec = (now - lastTimeRef.current) / 1000;
        setTimelineElapsedSec((prev) => {
          const next = prev + deltaSec * 2; // Accelerated preview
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
  }, [isPlayingTimeline, selectedVariant.durationSec]);

  // Floating HUD state
  const [isHudOpen, setIsHudOpen] = useState(false);

  // Timecode formatting helper
  const formatTimecode = (seconds: number, fps: number = 24) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    const frames = Math.floor((seconds % 1) * fps);
    return `${hrs.toString().padStart(2, "0")}:${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}:${frames.toString().padStart(2, "0")}`;
  };

  // Mock project & node for HUD
  const mockNode: VersionNode = useMemo(
    () => ({
      id: selectedVariant.id,
      stage: "assembly",
      type: "editor.video",
      title: selectedVariant.title,
      versionLabel: selectedVariant.label,
      prompt: selectedVariant.pacingStyle,
      modelEngine: "antigravity-cli",
      modelName: "davinci-resolve-fcpxml",
      plannedDurationSec: selectedVariant.durationSec,
      parentId: "take-var-1",
      position: { x: 0, y: 0 },
      artifacts: {
        textContent: selectedVariant.pacingStyle,
        metadata: {
          durationSec: selectedVariant.durationSec,
          fps: selectedVariant.fps,
          sceneCount: selectedVariant.sceneCount,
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
        scenes: selectedVariant.scenes.map((s, idx) => ({
          id: `scene_${idx + 1}`,
          name: s.name,
          order: idx + 1,
          targetDurationSec: s.duration,
        })),
        timelines: {
          [selectedVariant.id]: {
            kind: "video",
            fps: 24,
            width: 3840,
            height: 1606,
            sequence: selectedVariant.scenes.map((s, idx) => ({
              id: `clip_${idx + 1}`,
              shotId: `shot_${idx + 1}`,
              sourceId: `take_${idx + 1}`,
              sceneId: `scene_${idx + 1}`,
              sourceStartSec: 0,
              frames: Math.round(s.duration * 24),
              volume: 1,
            })),
            tracks: [],
            layers: [],
          },
        },
        nodes: {},
      }) as any,
    [selectedVariant],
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
  const renderVideoNodeCard = (item: VideoVariantData, isSelectedCard: boolean) => {
    const isActive = item.id === activeVariantId;
    const isEditing = editingTitleId === item.id;
    const progress0to1 = Math.min(1, timelineElapsedSec / (item.durationSec || 1));

    return (
      <article
        key={item.id}
        onClick={() => setSelectedCardId(item.id)}
        className={cn(
          "group relative overflow-visible rounded-xl border text-text-primary transition-all duration-200 select-none cursor-pointer",
          isSelectedCard
            ? "border-amber-400/80 ring-2 ring-amber-400/50 shadow-[0_0_28px_rgba(245,158,11,0.25)]"
            : isActive
              ? "border-amber-400/60 ring-1 ring-amber-400/30 shadow-[0_0_16px_rgba(245,158,11,0.18)]"
              : "border-white/[0.08] hover:border-amber-400/40",
          "w-[350px] bg-zinc-950/95 backdrop-blur-md",
        )}
      >
        {/* Full Node ASCII Art Background (Zero text words, technical appearance) */}
        <div
          className="absolute inset-0 overflow-hidden rounded-xl pointer-events-none -z-0 select-none opacity-25"
          style={
            {
              "--collection-art-hue": 48,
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

        {/* STAGE HEADER: Golden Master Stage Badge + Inline Variant Badge + Header Actions */}
        <header className="relative z-10 flex items-center justify-between border-b border-white/[0.08] bg-black/40 backdrop-blur-xs px-3.5 py-2 rounded-t-xl">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-400/15 px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-amber-300 shadow-xs shrink-0">
              <Star className="size-3 fill-current text-amber-400" />
              <span>MASTER CUT · 10</span>
            </span>

            {/* Inline Color-Coded Variant Badge */}
            <GraphNodeVariantBadge
              inline
              color="amber"
              stage="assembly"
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
              title="Rename cut"
            >
              <Edit2 className="size-3" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                branchVariant(item);
              }}
              className="p-1 rounded text-zinc-400 hover:text-amber-300 hover:bg-white/10 transition"
              title="Branch new video cut"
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
                  className="min-w-0 flex-1 rounded bg-black/60 px-2 py-0.5 text-xs font-bold text-white border border-amber-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => saveRename(item.id)}
                  className="rounded bg-amber-500 p-1 text-black hover:bg-amber-400"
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
                <span className="font-mono text-[9px] font-bold text-amber-300 bg-amber-950/80 px-2 py-0.5 rounded border border-amber-500/30 shrink-0">
                  {formatTimecode(item.durationSec, item.fps)}
                </span>
              </div>
            )}
          </div>

          {/* Multi-Scene Assembly Timeline Strip (Pins 8 & 9) */}
          <div className="rounded-xl border border-amber-500/25 bg-black/80 p-2.5 space-y-2">
            <div className="flex items-center justify-between text-[8.5px] font-mono">
              <span className="text-zinc-300 font-semibold flex items-center gap-1">
                <span className="size-1.5 rounded-full bg-amber-400 animate-pulse" />
                <span>Timeline Assembly ({item.sceneCount} Scenes · {item.shotCount} Takes)</span>
              </span>
              <span className="text-amber-400 font-bold">24 FPS CONFORMED</span>
            </div>

            {/* Segmented Timeline Blocks */}
            <div className="grid grid-cols-3 gap-1 h-9">
              {item.scenes.map((scene) => (
                <div
                  key={scene.code}
                  className={cn(
                    "rounded p-1 flex flex-col justify-between text-[7.5px] font-mono border transition-all",
                    scene.color === "sky"
                      ? "bg-sky-950/80 border-sky-500/40 text-sky-200"
                      : scene.color === "purple"
                        ? "bg-purple-950/80 border-purple-500/40 text-purple-200"
                        : "bg-amber-950/80 border-amber-500/40 text-amber-200",
                  )}
                >
                  <span className="font-bold truncate">{scene.code}</span>
                  <span className="opacity-80">{scene.duration.toFixed(1)}s</span>
                </div>
              ))}
            </div>

            {/* Scrubber Ribbon (Pin 3) */}
            <div className="space-y-1 pt-0.5">
              <div className="relative h-3 w-full bg-zinc-900 rounded overflow-hidden flex items-center px-1">
                <div className="absolute inset-0 flex justify-between items-center px-2 pointer-events-none opacity-25">
                  {Array.from({ length: 14 }).map((_, i) => (
                    <div key={i} className="h-1.5 w-px bg-amber-400" />
                  ))}
                </div>
                <div
                  className="absolute left-0 top-0 bottom-0 bg-amber-500/30 transition-all duration-75"
                  style={{ width: `${progress0to1 * 100}%` }}
                />
                <div
                  className="absolute top-0 bottom-0 w-1 bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.8)] transition-all duration-75 z-10"
                  style={{ left: `${progress0to1 * 100}%` }}
                />
              </div>

              <div className="flex items-center justify-between font-mono text-[8px] text-zinc-500">
                <span>00:00:00:00</span>
                <span className="text-zinc-400">{item.pacingStyle}</span>
                <span>{formatTimecode(item.durationSec, item.fps)}</span>
              </div>
            </div>
          </div>

          {/* Multi-Track Stack Badge Strip */}
          <div className="grid grid-cols-3 gap-1 text-[8px] font-mono">
            <div className="rounded bg-black/60 border border-cyan-500/30 px-1.5 py-1 text-cyan-300 flex items-center gap-1">
              <span className="size-1 rounded-full bg-cyan-400" />
              <span className="truncate">V2: Alpha VFX</span>
            </div>
            <div className="rounded bg-black/60 border border-rose-500/30 px-1.5 py-1 text-rose-300 flex items-center gap-1">
              <span className="size-1 rounded-full bg-rose-400" />
              <span className="truncate">V1: Video Cuts</span>
            </div>
            <div className="rounded bg-black/60 border border-emerald-500/30 px-1.5 py-1 text-emerald-300 flex items-center gap-1">
              <span className="size-1 rounded-full bg-emerald-400" />
              <span className="truncate">A1: Audio Stems</span>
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
                setIsPlayingTimeline((prev) => !prev);
              }}
              className="flex items-center gap-1 rounded-md border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 text-[10px] font-mono font-bold text-amber-300 hover:bg-amber-500/25 transition"
            >
              {isSelectedCard && isPlayingTimeline ? (
                <>
                  <Pause className="size-3" />
                  <span>Pause Cut</span>
                </>
              ) : (
                <>
                  <Play className="size-3 fill-current" />
                  <span>Play Cut</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                showToast("Opening DaVinci Resolve FCPXML exporter...");
              }}
              className="flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] font-mono text-zinc-300 hover:text-white hover:bg-white/10 transition"
            >
              <ExternalLink className="size-3 text-amber-400" />
              <span>DaVinci Export</span>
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
  const renderLegacyVideoCard = () => (
    <article className="w-[300px] rounded-xl border border-zinc-700 bg-zinc-950 p-4 shadow-xl opacity-75 font-mono text-xs">
      <div className="flex items-center justify-between border-b border-zinc-800 pb-2 mb-3">
        <span className="text-[10px] font-bold text-zinc-400">LEGACY WORKING CUT</span>
        <span className="text-[9px] text-zinc-500">Unstyled Fallback</span>
      </div>
      <div className="rounded border border-white/10 bg-black/60 p-3 space-y-2 text-[10px]">
        <div className="text-zinc-400">Prompt / Spec:</div>
        <p className="text-zinc-300 font-sans italic">"Master timeline sequence cut"</p>
        <div className="text-zinc-500 text-[9px] pt-1 border-t border-white/5">
          No multi-scene segment ribbon · No timecode display · No live playback scrubber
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
        <div className="nodrag">{renderVideoNodeCard(variantsList[0], selectedCardId === variantsList[0].id)}</div>
      ),
      candidateNode: () => (
        <div className="nodrag">
          {variantsList[1] && renderVideoNodeCard(variantsList[1], selectedCardId === variantsList[1].id)}
        </div>
      ),
      draftNode: () => (
        <div className="nodrag">
          {variantsList[2] && renderVideoNodeCard(variantsList[2], selectedCardId === variantsList[2].id)}
        </div>
      ),
      legacyNode: () => <div className="nodrag">{renderLegacyVideoCard()}</div>,
    }),
    [variantsList, selectedCardId, isPlayingTimeline, timelineElapsedSec, editingTitleId, titleDraft],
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
        position: { x: 450, y: 50 },
        data: {},
      },
      {
        id: "draft-node",
        type: "draftNode",
        position: { x: 850, y: 50 },
        data: {},
      },
      {
        id: "legacy-node",
        type: "legacyNode",
        position: { x: 1250, y: 50 },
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
            <span className="flex items-center justify-center size-6 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/30">
              <Star className="size-3.5 fill-current" />
            </span>
            <div>
              <h2 className="text-xs font-bold text-white tracking-wide">
                Stage 10: Video / Master Working Cut Node
              </h2>
              <p className="text-[10px] text-zinc-400 font-mono">
                Multi-Scene Assembly Strip (Pin 8) · Timecode Conform · DaVinci Resolve Handoff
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
                    ? "bg-amber-400 text-black font-bold shadow-xs"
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
                ? "bg-amber-400 text-black border-amber-300 shadow-md"
                : "bg-amber-500/15 border-amber-400/40 text-amber-300 hover:bg-amber-500/25",
            )}
          >
            <Sliders className="size-3.5" />
            <span>{isHudOpen ? "Close Video HUD" : "Open Video HUD"}</span>
          </button>
        </div>
      </header>

      {/* Main Canvas Area */}
      <div className="relative flex-1 overflow-hidden">
        {/* Toast Notification */}
        {toastMessage && (
          <div className="absolute top-4 inset-x-0 mx-auto w-fit z-50 rounded-full border border-amber-400/50 bg-black/90 px-4 py-1.5 font-mono text-xs text-amber-300 shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-top-2">
            {toastMessage}
          </div>
        )}

        {/* Floating Video HUD */}
        {isHudOpen && (
          <div className="absolute top-6 left-6 z-40">
            <VideoFloatingHud
              node={mockNode}
              project={mockProject}
              onClose={() => setIsHudOpen(false)}
              onOpenDaVinciExport={() => showToast("Opening DaVinci Resolve FCPXML exporter...")}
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
          <Background color="#f59e0b" gap={28} size={1} className="opacity-10" />
          <Controls className="bg-black/80 border border-white/10 text-white fill-white rounded-lg overflow-hidden" />
        </ReactFlow>
      </div>

      {/* Bottom Telemetry Strip */}
      <footer className="flex h-10 items-center justify-between border-t border-white/[0.08] bg-black/80 px-5 text-xs font-mono text-zinc-400 shrink-0 z-30">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-amber-400 animate-pulse" />
            <span className="text-zinc-200 font-bold">Stage 10: Video / Master Working Cut Node</span>
          </div>
          <span>·</span>
          <span>Multi-Scene Assembly Strip (Pin 8)</span>
          <span>·</span>
          <span>100% Core Production Pipeline Complete</span>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-zinc-500">4-State Grid: Active · Candidate · Draft · Legacy</span>
        </div>
      </footer>
    </div>
  );
}
