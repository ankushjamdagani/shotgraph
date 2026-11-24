import { motionTakeInfo } from '../../../../server/src/domain/motionTakeInfo';
import { takeMediaInfo } from '../../../../server/src/domain/mediaInfo';
import { effectiveShotAspectRatio } from '../../../../server/src/domain/aspectRatio';
import React, { useState, useMemo, useRef, useEffect } from "react";
import { NodeResizeControl, ResizeControlVariant } from "@xyflow/react";
import {
  Box,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Download,
  Edit2,
  Eye,
  Film,
  Image as ImageIcon,
  Layers,
  MapPin,
  PanelsTopLeft,
  Pause,
  Play,
  Plus,
  Sparkles,
  Star,
  Trash2,
  Volume2,
} from "lucide-react";
import { cn } from "../ui/cn.js";
import { toast } from "../../services/toastService.js";
import { type ModelEngine, VersionNode } from "../../types.js";
import {
  GraphNodeActions,
  type GraphVersion,
} from "../canvas/graph/GraphNodeActions.js";
import { GraphNodeCard } from "../canvas/graph/GraphNodeCard.js";
import {
  GraphNodeModel,
  GraphNodeWorkflow,
} from "../canvas/graph/GraphNodeControls.js";
import {
  GraphNodePorts,
  type GraphPort,
} from "../canvas/graph/GraphNodePorts.js";
import { DirectionNodeChoices } from "../canvas/graph/DirectionNodeChoices.js";
import { graphChildren } from "../canvas/graph/graphCreation.js";
import { PrevisViewport3D } from "../canvas/graph/PrevisViewport3D.js";
import {
  AssetMonitorPreview,
  PromptTextPreview,
} from "../canvas/graph/StagePreviews.js";

interface CustomVersionNodeProps {
  data: {
    node: VersionNode;
    ports?: GraphPort[];
    variantStatus?: string;
    hasVariants?: boolean;
    onChangeWorkflow?: (id: string) => Promise<void>;
    onChangeEngine?: (engine: ModelEngine) => Promise<void>;
    projectId: string;
    projectAspectRatio?: string;
    onChooseDirection?: (title: string) => Promise<void>;
    isActiveCut: boolean;
    isSelected: boolean;
    isHudOpen?: boolean;
    isDimmed?: boolean;
    onSelect: (nodeId: string) => void;
    onToggleHud?: (nodeId: string) => void;
    onBranch: (nodeId: string) => void;
    onDelete?: (nodeId: string) => void;
    onRename?: (nodeId: string, newTitle: string) => void;
    onColorTag?: (nodeId: string, color: VersionNode["colorTag"]) => void;
    onMediaDrop: (nodeId: string, file: File) => void;
    onResyncStale?: (nodeId: string) => void;
    onResize?: (nodeId: string, width: number) => void;
    onAutoAddNextStage?: (nodeId: string, nextStage: string) => void;
    sceneCode?: string;
    fps?: number;
    jobLabel?: string;
    onUseTake?: () => void;
    onChooseTake?: () => void;
    onReuseTake?: () => void;
    onPreview?: () => void;
    shotRows?: readonly {
      id: string;
      placementId?: string;
      title: string;
      duration: number;
      covered: boolean;
      outdated: boolean;
    }[];
    onFocusShot?: (id: string) => void;
    versions?: readonly GraphVersion[];
    onSelectVersion?: (versionId: string) => void;
    onOpenDaVinciExport?: () => void;
  };
}

const CustomVersionNodeComponent: React.FC<CustomVersionNodeProps> = ({
  data,
}) => {
  const {
    node,
    isActiveCut,
    isSelected,
    isHudOpen,
    isDimmed,
    onSelect,
    onToggleHud,
    onBranch,
    onDelete,
    onRename,
    onColorTag,
    onMediaDrop,
    onResyncStale,
    onResize,
    onAutoAddNextStage,
    onOpenDaVinciExport,
    sceneCode,
    versions,
    onSelectVersion,
    onUseTake,
    onChooseTake,
    onReuseTake,
  } = data;

  const [panelIndex, setPanelIndex] = useState(0);
  const panels = node.storyboardPanels ?? [];
  const panel = panels[panelIndex % Math.max(1, panels.length)];
  const [isPlayingAnimatic, setIsPlayingAnimatic] = useState(false);
  const [animaticElapsedSec, setAnimaticElapsedSec] = useState(0);
  const panelsRef = useRef(panels);
  panelsRef.current = panels;

  const [previsViewMode, setPrevisViewMode] = useState<
    "viewfinder" | "god_view"
  >("viewfinder");
  const [isPrevisPlaying, setIsPrevisPlaying] = useState(false);

  const [isTakePlaying, setIsTakePlaying] = useState(false);
  const [takeElapsedSec, setTakeElapsedSec] = useState(0);

  useEffect(() => {
    if (!isTakePlaying) return;
    const duration =
      node.artifacts?.metadata?.durationSec || node.plannedDurationSec || 4.0;
    const intervalMs = 50;
    const interval = setInterval(() => {
      setTakeElapsedSec((prev) => {
        const next = prev + intervalMs / 1000;
        return next >= duration ? 0 : next;
      });
    }, intervalMs);
    return () => clearInterval(interval);
  }, [
    isTakePlaying,
    node.artifacts?.metadata?.durationSec,
    node.plannedDurationSec,
  ]);

  const [isVfxPlaying, setIsVfxPlaying] = useState(false);
  const [vfxElapsedSec, setVfxElapsedSec] = useState(0);

  useEffect(() => {
    if (!isVfxPlaying) return;
    const duration =
      node.vfxMetadata?.durationSec ||
      (node.artifacts?.metadata as any)?.durationSec ||
      3.0;
    const intervalMs = 50;
    const interval = setInterval(() => {
      setVfxElapsedSec((prev) => {
        const next = prev + intervalMs / 1000;
        return next >= duration ? 0 : next;
      });
    }, intervalMs);
    return () => clearInterval(interval);
  }, [isVfxPlaying, node.vfxMetadata?.durationSec, node.artifacts?.metadata]);

  const [isAssemblyPlaying, setIsAssemblyPlaying] = useState(false);
  const [assemblyElapsedSec, setAssemblyElapsedSec] = useState(0);

  useEffect(() => {
    if (!isAssemblyPlaying) return;
    const duration = node.plannedDurationSec || 15.0;
    const intervalMs = 50;
    const interval = setInterval(() => {
      setAssemblyElapsedSec((prev) => {
        const next = prev + intervalMs / 1000;
        return next >= duration ? 0 : next;
      });
    }, intervalMs);
    return () => clearInterval(interval);
  }, [isAssemblyPlaying, node.plannedDurationSec]);

  const [isMotionPlaying, setIsMotionPlaying] = useState(false);
  const [motionElapsedSec, setMotionElapsedSec] = useState(0);

  useEffect(() => {
    if (!isMotionPlaying) return;
    const duration =
      node.artifacts?.metadata?.durationSec ||
      (node.artifacts?.metadata as any)?.motion?.durationSec ||
      node.plannedDurationSec ||
      3.0;
    const intervalMs = 50;
    const interval = setInterval(() => {
      setMotionElapsedSec((prev) => {
        const next = prev + intervalMs / 1000;
        return next >= duration ? 0 : next;
      });
    }, intervalMs);
    return () => clearInterval(interval);
  }, [
    isMotionPlaying,
    node.artifacts?.metadata?.durationSec,
    node.artifacts?.metadata,
    node.plannedDurationSec,
  ]);

  const totalStoryboardDuration = useMemo(() => {
    return panels.reduce((acc, p) => acc + (p.duration ?? 4.0), 0);
  }, [panels]);

  useEffect(() => {
    if (!isPlayingAnimatic || panels.length === 0) {
      setAnimaticElapsedSec(0);
      return;
    }

    const intervalMs = 50;
    const interval = setInterval(() => {
      const curPanels = panelsRef.current;
      if (curPanels.length === 0) return;
      const total =
        curPanels.reduce((acc, p) => acc + (p.duration ?? 4.0), 0) || 1;

      setAnimaticElapsedSec((prev) => {
        let next = prev + intervalMs / 1000;
        if (next >= total) {
          next = 0; // loop
        }

        let accumulated = 0;
        let targetIndex = 0;
        for (let i = 0; i < curPanels.length; i++) {
          accumulated += curPanels[i].duration ?? 4.0;
          if (next < accumulated) {
            targetIndex = i;
            break;
          }
        }

        setPanelIndex(targetIndex);
        return next;
      });
    }, intervalMs);

    return () => clearInterval(interval);
  }, [isPlayingAnimatic, panels.length]);

  const [isSimulatingCamera, setIsSimulatingCamera] = useState(false);
  const [simElapsedSec, setSimElapsedSec] = useState(0);
  const shotDurationSec = node.plannedDurationSec || 4.0;

  useEffect(() => {
    if (!isSimulatingCamera) {
      setSimElapsedSec(0);
      return;
    }

    const intervalMs = 50;
    const interval = setInterval(() => {
      setSimElapsedSec((prev) => {
        const next = prev + intervalMs / 1000;
        if (next >= shotDurationSec) {
          return 0; // loop
        }
        return next;
      });
    }, intervalMs);

    return () => clearInterval(interval);
  }, [isSimulatingCamera, shotDurationSec]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(node.title);

  const nextStages = graphChildren[node.stage];
  const isMasterAnchor = Boolean(node.assetMetadata?.isMasterStyleAnchor);

  const handleCommitRename = () => {
    if (titleDraft.trim() && titleDraft !== node.title && onRename) {
      onRename(node.id, titleDraft.trim());
    }
    setIsEditingTitle(false);
  };

  const handleCancelRename = () => {
    setTitleDraft(node.title);
    setIsEditingTitle(false);
  };

  // Node Stage Specific Preview Body
  const stagePreview = useMemo(() => {
    // 1. Direction Mood & Look
    if (node.type === "direction.mood" || node.type === "direction.look") {
      return (
        <DirectionNodeChoices
          kind={node.type === "direction.mood" ? "mood" : "look"}
          options={node.artifacts.metadata?.options ?? []}
          selected={node.artifacts.metadata?.selected}
          onChoose={data.onChooseDirection}
        />
      );
    }

    // 2. Motion Take: Remotion TSX Procedural Easing Viewport (Emerald #10b981)
    if (node.stage === "motion_take" || node.type === "source.motion") {
      const composition = motionTakeInfo(node.artifacts.metadata);
      const rendered = takeMediaInfo(node.artifacts);
      const duration = composition.durationSec ?? 3;
      const progress0to1 = Math.min(1, motionElapsedSec / (duration || 1));
      const springValue = isMotionPlaying
        ? Math.sin(progress0to1 * Math.PI * 4) * Math.exp(-progress0to1 * 3)
        : 0;
      const bounceOffset = Math.round(springValue * 18);

      return (
        <div className="space-y-2.5">
          {/* Remotion TSX Visual Canvas Viewport */}
          <div className="relative overflow-hidden rounded-lg border border-emerald-500/30 bg-black/80">
            <div className="relative h-32 w-full overflow-hidden bg-gradient-to-tr from-emerald-950/70 via-zinc-950 to-zinc-900 flex flex-col justify-between p-2.5 select-none">
              {/* Scrub ribbon */}
              {isMotionPlaying && (
                <div className="absolute top-0 inset-x-0 h-1 bg-black/60 z-20 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-emerald-400 via-teal-300 to-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.8)] transition-all duration-75"
                    style={{ width: `${progress0to1 * 100}%` }}
                  />
                </div>
              )}

              {/* Header Telemetry */}
              <div className="flex items-center justify-between z-10 text-[8.5px] font-mono">
                <span className="rounded bg-black/80 backdrop-blur-md px-2 py-0.5 border border-emerald-400/40 text-emerald-300 font-bold flex items-center gap-1">
                  <span
                    className={cn(
                      "size-1.5 rounded-full",
                      isMotionPlaying
                        ? "bg-emerald-400 animate-pulse"
                        : "bg-emerald-500",
                    )}
                  />
                  <span>{composition.runtimeLabel}</span>
                </span>
                <span className="rounded bg-black/80 backdrop-blur-md px-1.5 py-0.5 border border-white/10 text-zinc-300">
                  {composition.settingsLabel}
                </span>
              </div>

              {/* Interactive Spring Motion Visual Preview */}
              <div className="my-auto flex flex-col items-center justify-center text-center px-2 z-10">
                <div
                  className="rounded-lg border border-emerald-400/60 bg-black/75 px-3 py-1.5 backdrop-blur-md shadow-[0_0_12px_rgba(16,185,129,0.25)] transition-transform duration-75"
                  style={{
                    transform: `translateY(${bounceOffset}px) scale(${1 + springValue * 0.1})`,
                  }}
                >
                  <div className="flex items-center gap-1.5 font-mono text-[8.5px] text-emerald-300">
                    <Sparkles className="size-2.5 text-emerald-400 animate-spin" />
                    <span className="font-bold">Placeholder preview</span>
                  </div>
                  <div className="text-[10px] font-extrabold text-white tracking-wide truncate max-w-[200px] mt-0.5">
                    Open Motion editor to preview source
                  </div>
                </div>
              </div>

              {/* Viewport Footer Telemetry */}
              <div className="flex items-center justify-between z-10 text-[8px] font-mono text-zinc-400">
                <span className="bg-black/80 px-1.5 py-0.5 rounded border border-white/10">
                  {composition.sourceLabel}
                </span>
                <span className="bg-black/80 px-1.5 py-0.5 rounded border border-emerald-500/30 text-emerald-300 font-bold">
                  {composition.dimensionsLabel}
                </span>
              </div>
            </div>

            {/* Tape Deck Scrubber Ribbon */}
            <div className="border-t border-white/10 bg-black/90 px-2 py-1.5 space-y-1">
              <div className="relative h-3 w-full bg-zinc-900 rounded overflow-hidden flex items-center px-1">
                <div className="absolute inset-0 flex justify-between items-center px-2 pointer-events-none opacity-25">
                  {Array.from({ length: 12 }).map((_, i) => (
                    <div key={i} className="h-1.5 w-px bg-emerald-400" />
                  ))}
                </div>
                <div
                  className="absolute left-0 top-0 bottom-0 bg-emerald-500/30 transition-all duration-75"
                  style={{ width: `${progress0to1 * 100}%` }}
                />
                <div
                  className="absolute top-0 bottom-0 w-1 bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.8)] transition-all duration-75 z-10"
                  style={{ left: `${progress0to1 * 100}%` }}
                />
              </div>

              <div className="flex items-center justify-between font-mono text-[8px] text-zinc-500">
                <span>00:00.0</span>
                <span className="text-emerald-400/80 font-bold">Placeholder animation</span>
                <span>{composition.durationSec ? `${composition.durationSec}s configured` : 'Duration unknown'}</span>
              </div>
            </div>
          </div>
          <p className="text-[10px] text-text-muted">
            {rendered.hasSource ? `${node.isStale ? 'Previous render' : 'Rendered file'}: ${rendered.formatLabel} · ${rendered.fpsLabel} · ${rendered.durationLabel}` : 'Not rendered'}
          </p>
        </div>
      );
    }

    // Motion Composition: Composed Multi-Track Timeline Viewport (Teal #14b8a6)
    if (node.stage === "motion" || node.type === "editor.motion") {
      const duration = node.plannedDurationSec || 6.0;
      const progress0to1 = Math.min(1, motionElapsedSec / (duration || 1));

      return (
        <div className="space-y-2.5">
          {/* Composed Motion Viewport */}
          <div className="relative overflow-hidden rounded-lg border border-teal-500/30 bg-black/80">
            <div className="relative h-32 w-full overflow-hidden bg-gradient-to-tr from-teal-950/70 via-zinc-950 to-zinc-900 flex flex-col justify-between p-2.5 select-none">
              {/* Scrub ribbon */}
              {isMotionPlaying && (
                <div className="absolute top-0 inset-x-0 h-1 bg-black/60 z-20 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-teal-400 via-cyan-300 to-teal-500 shadow-[0_0_8px_rgba(20,184,166,0.8)] transition-all duration-75"
                    style={{ width: `${progress0to1 * 100}%` }}
                  />
                </div>
              )}

              {/* Viewport Header */}
              <div className="flex items-center justify-between z-10 text-[8.5px] font-mono">
                <span className="rounded bg-black/80 backdrop-blur-md px-2 py-0.5 border border-teal-400/40 text-teal-300 font-bold flex items-center gap-1">
                  <span
                    className={cn(
                      "size-1.5 rounded-full",
                      isMotionPlaying ? "bg-teal-400 animate-pulse" : "bg-teal-500",
                    )}
                  />
                  <span>MOTION MASTER</span>
                </span>
                <span className="rounded bg-black/80 backdrop-blur-md px-1.5 py-0.5 border border-white/10 text-zinc-300">
                  {duration.toFixed(1)}s · 60 FPS
                </span>
              </div>

              {/* Layered Multi-Take Motion Blocks */}
              <div className="my-auto space-y-1 w-full px-1 z-10">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[7px] text-teal-400 w-5 shrink-0">M1</span>
                  <div className="h-3 flex-1 rounded-xs bg-teal-500/30 border border-teal-400/40 flex items-center px-1 text-[7.5px] font-mono text-teal-200 truncate">
                    LowerThird.tsx [spring]
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[7px] text-cyan-400 w-5 shrink-0">M2</span>
                  <div className="h-3 w-3/4 rounded-xs bg-cyan-500/30 border border-cyan-400/40 flex items-center px-1 text-[7.5px] font-mono text-cyan-200 truncate ml-4">
                    CalloutBadge.tsx [stagger]
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[7px] text-emerald-400 w-5 shrink-0">M3</span>
                  <div className="h-3 w-1/2 rounded-xs bg-emerald-500/30 border border-emerald-400/40 flex items-center px-1 text-[7.5px] font-mono text-emerald-200 truncate ml-10">
                    ParticleField.tsx [canvas]
                  </div>
                </div>
              </div>

              {/* Viewport Footer */}
              <div className="flex items-center justify-between z-10 text-[8px] font-mono text-zinc-400">
                <span className="bg-black/80 px-1.5 py-0.5 rounded border border-white/10">
                  3 MOTION TRACKS
                </span>
                <span className="bg-black/80 px-1.5 py-0.5 rounded border border-teal-500/30 text-teal-300 font-bold">
                  4K REMOTION BUNDLE
                </span>
              </div>
            </div>

            {/* Scrubber Ribbon */}
            <div className="border-t border-white/10 bg-black/90 px-2 py-1.5 space-y-1">
              <div className="relative h-3 w-full bg-zinc-900 rounded overflow-hidden flex items-center px-1">
                <div className="absolute inset-0 flex justify-between items-center px-2 pointer-events-none opacity-25">
                  {Array.from({ length: 12 }).map((_, i) => (
                    <div key={i} className="h-1.5 w-px bg-teal-400" />
                  ))}
                </div>
                <div
                  className="absolute left-0 top-0 bottom-0 bg-teal-500/30 transition-all duration-75"
                  style={{ width: `${progress0to1 * 100}%` }}
                />
                <div
                  className="absolute top-0 bottom-0 w-1 bg-teal-400 shadow-[0_0_8px_rgba(20,184,166,0.8)] transition-all duration-75 z-10"
                  style={{ left: `${progress0to1 * 100}%` }}
                />
              </div>

              <div className="flex items-center justify-between font-mono text-[8px] text-zinc-500">
                <span>00:00.0</span>
                <span className="text-teal-400/80 font-bold">COMPOSITION RUNTIME</span>
                <span>00:0{duration.toFixed(1)}</span>
              </div>
            </div>
          </div>
        </div>
      );
    }

    // Export Master Terminal Viewport (Violet #8b5cf6)
    if (node.stage === "export" || node.type === "sink.export") {
      return (
        <div className="space-y-2.5">
          <div className="rounded-lg border border-violet-500/30 bg-black/80 p-2.5 space-y-2">
            <div className="flex items-center justify-between font-mono text-[8.5px]">
              <span className="rounded bg-violet-500/20 px-2 py-0.5 border border-violet-400/40 text-violet-300 font-bold flex items-center gap-1">
                <Download className="size-2.5 text-violet-400" />
                <span>DELIVERY TERMINAL</span>
              </span>
              <span className="text-zinc-400">4 PACKAGES READY</span>
            </div>

            {/* Destination Package Grid */}
            <div className="grid grid-cols-2 gap-1.5 font-mono text-[8px]">
              <div className="p-1.5 rounded-md bg-zinc-900/80 border border-violet-500/20 flex flex-col justify-between">
                <span className="text-violet-300 font-bold">ProRes 422 HQ</span>
                <span className="text-[7px] text-zinc-400">4K DCI · Archive Master</span>
              </div>
              <div className="p-1.5 rounded-md bg-zinc-900/80 border border-violet-500/20 flex flex-col justify-between">
                <span className="text-violet-300 font-bold">Web H.264 MP4</span>
                <span className="text-[7px] text-zinc-400">4K 60fps · -14 LUFS</span>
              </div>
              <div className="p-1.5 rounded-md bg-zinc-900/80 border border-violet-500/20 flex flex-col justify-between">
                <span className="text-violet-300 font-bold">9:16 Shorts/Reels</span>
                <span className="text-[7px] text-zinc-400">1080×1920 Vertical Crop</span>
              </div>
              <div className="p-1.5 rounded-md bg-zinc-900/80 border border-violet-500/20 flex flex-col justify-between">
                <span className="text-violet-300 font-bold">DaVinci FCPXML</span>
                <span className="text-[7px] text-zinc-400">Timeline & Media Relink</span>
              </div>
            </div>

            <div className="pt-1 border-t border-white/5 flex items-center justify-between text-[8px] font-mono text-zinc-500">
              <span>Rec.709 · Stereo 48kHz</span>
              <span className="text-violet-400 font-bold">Ready to Package</span>
            </div>
          </div>
        </div>
      );
    }

    // 3. Asset Studio Portrait Monitor
    if (node.stage === "assets") {
      return (
        <AssetMonitorPreview
          projectId={data.projectId}
          mediaUrl={node.artifacts?.mediaUrl}
          styleReferenceAssetUrl={node.assetMetadata?.styleReferenceAssetUrl}
          title={node.title}
          fps={data.fps}
        />
      );
    }

    // 4. Script Screenplay Beat Card
    if (node.stage === "script") {
      const hasAudio = Boolean(node.artifacts?.audioUrl);
      return (
        <div className="rounded-lg border border-white/[0.08] bg-black/65 backdrop-blur-xs p-3 space-y-2">
          <div className="flex items-center justify-between font-mono text-[9px]">
            <span className="font-bold text-emerald-400/90 tracking-wider truncate">
              {node.sceneId ? `SCENE ${node.sceneId}` : "DIALOGUE BEAT"}
            </span>
            {hasAudio && (
              <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[8px] font-semibold text-emerald-300 border border-emerald-500/25 shrink-0">
                <Volume2 className="size-2.5 text-emerald-400" />
                <span>STEM READY</span>
              </span>
            )}
          </div>
          <div className="border-l-2 border-emerald-400/70 pl-2.5 py-0.5">
            <p className="line-clamp-3 text-[11.5px] italic leading-relaxed text-zinc-100 font-sans">
              "
              {node.prompt ||
                "Awaiting dialogue script..."}
              "
            </p>
          </div>
        </div>
      );
    }

    // 5. Storyboard Keyframe Viewport & Animatic Player
    if (node.stage === "storyboard") {
      const activePanel = panel ||
        panels[0] || {
          id: "pnl-def",
          label: "Panel 01",
          beat: node.prompt || "Wide establishing camera angle",
          camera: node.shotContextOverrides?.lensFocalLength
            ? `${node.shotContextOverrides.lensFocalLength} · ${node.shotContextOverrides?.cameraMovement ?? "Static"}`
            : "Wide 24mm Prime",
          notes: "Keyframe composition notes",
          duration: 4.0,
        };
      const totalDuration = (totalStoryboardDuration || 4.0).toFixed(1);
      const displayPanelIndex = panelIndex % Math.max(1, panels.length);

      return (
        <div className="space-y-2.5">
          {/* Edge-to-Edge Keyframe Viewport */}
          <div className="relative overflow-hidden rounded-lg border border-blue-500/25 bg-black/65 backdrop-blur-xs">
            {/* Simulated Keyframe Sketch Canvas */}
            <div className="relative h-36 w-full overflow-hidden bg-gradient-to-tr from-blue-950/70 via-zinc-950 to-zinc-900 flex flex-col justify-between p-3">
              {/* Live Animatic Viewport Scrubbing Bar */}
              {isPlayingAnimatic && (
                <div className="absolute top-0 inset-x-0 h-1 bg-black/60 z-20 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-blue-400 via-sky-300 to-blue-500 shadow-[0_0_8px_rgba(96,165,250,0.8)] transition-all duration-75"
                    style={{
                      width: `${Math.min(100, (animaticElapsedSec / (Number(totalDuration) || 1)) * 100)}%`,
                    }}
                  />
                </div>
              )}

              {/* Top Overlay: Camera Framing & Specs */}
              <div className="flex items-center justify-between z-10">
                <span className="rounded bg-black/70 px-2 py-0.5 font-mono text-[8.5px] font-bold text-blue-300 border border-blue-400/30 backdrop-blur-md">
                  {activePanel.camera || "Wide 24mm Prime"}
                </span>
                <span
                  className={cn(
                    "font-mono text-[8.5px] px-1.5 py-0.5 rounded transition flex items-center gap-1",
                    isPlayingAnimatic
                      ? "bg-blue-500/30 text-blue-200 border border-blue-400/50 font-bold shadow-[0_0_8px_rgba(96,165,250,0.3)] animate-pulse"
                      : "bg-black/60 text-zinc-400",
                  )}
                >
                  {isPlayingAnimatic ? (
                    <>
                      <span className="inline-block size-1.5 rounded-full bg-blue-400 animate-ping" />
                      <span>
                        {animaticElapsedSec.toFixed(1)}s / {totalDuration}s
                      </span>
                    </>
                  ) : (
                    `${(activePanel.duration ?? 4.0).toFixed(1)}s`
                  )}
                </span>
              </div>

              {/* Center Visual Sketch Icon & Beat Highlight */}
              <div className="text-center z-10 px-2">
                <div
                  className={cn(
                    "mx-auto mb-1 flex size-7 items-center justify-center rounded-full border transition-all duration-300",
                    isPlayingAnimatic
                      ? "bg-blue-500/30 border-blue-400 text-cyan-200 scale-110 shadow-[0_0_12px_rgba(96,165,250,0.6)]"
                      : "bg-blue-500/15 border-blue-400/30 text-blue-300",
                  )}
                >
                  <PanelsTopLeft className="size-3.5" />
                </div>
                <p className="line-clamp-2 text-[11px] font-medium leading-snug text-zinc-100 font-sans">
                  {activePanel.beat || node.prompt || "Visual beat description"}
                </p>
              </div>

              {/* Bottom Frame Switcher Bar */}
              <div className="flex items-center justify-between rounded-md bg-black/75 backdrop-blur-md px-2 py-1 border border-white/10 z-10 font-mono text-[8px]">
                <div className="flex items-center gap-1.5 text-zinc-400">
                  <span
                    className={cn(
                      "font-bold transition",
                      isPlayingAnimatic
                        ? "text-cyan-300 tracking-wider"
                        : "text-blue-300",
                    )}
                  >
                    {isPlayingAnimatic ? "▶ PLAYING " : "FRAME "}{" "}
                    {displayPanelIndex + 1}
                  </span>
                  <span>/ {Math.max(1, panels.length)}</span>
                </div>

                {/* Frame Navigation Dots */}
                {panels.length > 1 && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={displayPanelIndex === 0}
                      onClick={(e) => {
                        e.stopPropagation();
                        setPanelIndex(Math.max(0, displayPanelIndex - 1));
                      }}
                      className="p-0.5 text-zinc-400 hover:text-white disabled:opacity-30 disabled:hover:text-zinc-400 cursor-pointer"
                      title="Previous frame"
                    >
                      <ChevronLeft className="size-2.5" />
                    </button>

                    {panels.map((_, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPanelIndex(i);
                        }}
                        className={cn(
                          "size-1.5 rounded-full transition cursor-pointer",
                          i === displayPanelIndex
                            ? isPlayingAnimatic
                              ? "bg-cyan-300 scale-150 shadow-[0_0_8px_rgba(103,232,249,0.9)] animate-pulse"
                              : "bg-blue-400 scale-125 shadow-[0_0_6px_rgba(96,165,250,0.8)]"
                            : "bg-white/30 hover:bg-white/60",
                        )}
                        title={`Go to Frame ${i + 1}`}
                      />
                    ))}

                    <button
                      type="button"
                      disabled={displayPanelIndex === panels.length - 1}
                      onClick={(e) => {
                        e.stopPropagation();
                        setPanelIndex(
                          Math.min(panels.length - 1, displayPanelIndex + 1),
                        );
                      }}
                      className="p-0.5 text-zinc-400 hover:text-white disabled:opacity-30 disabled:hover:text-zinc-400 cursor-pointer"
                      title="Next frame"
                    >
                      <ChevronRight className="size-2.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Composition Notes Footer inside Viewport */}
            {activePanel.notes && (
              <div className="border-t border-white/5 bg-black/40 px-2.5 py-1.5 text-[9.5px] font-sans text-zinc-400 flex items-center justify-between">
                <span className="truncate">{activePanel.notes}</span>
                <span className="font-mono text-[8px] text-zinc-500 uppercase shrink-0 ml-1.5">
                  2.39:1
                </span>
              </div>
            )}
          </div>

          {/* Sequence Telemetry Strip */}
          <div className="flex items-center justify-between rounded-lg border border-white/[0.08] bg-black/50 px-2.5 py-1.5 font-mono text-[9px] text-zinc-400">
            <span className="flex items-center gap-1.5">
              <ImageIcon className="size-2.5 text-blue-400" />
              <span>{Math.max(1, panels.length)} KEYFRAMES</span>
            </span>
            <span>·</span>
            <span className="text-zinc-300 font-semibold">
              {totalDuration}s ANIMATIC
            </span>
            <span>·</span>
            <span className="text-blue-300 font-bold">2.39:1</span>
          </div>
        </div>
      );
    }

    // 6. Shot Optics & Camera Motion Viewfinder
    if (node.stage === "shot") {
      const overrides = node.shotContextOverrides || {};
      const lens = overrides.lensFocalLength || "35mm Prime";
      const aperture = overrides.aperture || "f/1.8";
      const cameraMove = overrides.cameraMovement || "Dynamic Push-In";
      const shutter = overrides.shutterAngle || "180°";
      const elevation = overrides.elevation || "Eye Level";
      const duration = (node.plannedDurationSec || 4.0).toFixed(1);
      const hasMedia = Boolean(node.artifacts?.mediaUrl);
      const mediaSrc =
        hasMedia && data.projectId
          ? `/api/projects/${data.projectId}/media/${node.artifacts!.mediaUrl!.replace(/^\//, "")}`
          : null;

      // Viewport simulation offsets
      const simProgress = isSimulatingCamera
        ? Math.min(1, simElapsedSec / (parseFloat(duration) || 1))
        : 0;
      const zoomScale =
        isSimulatingCamera && cameraMove.toLowerCase().includes("push")
          ? 1 + simProgress * 0.25
          : 1;
      const panOffset =
        isSimulatingCamera && cameraMove.toLowerCase().includes("pan")
          ? (simProgress - 0.5) * 28
          : 0;
      const tiltOffset =
        isSimulatingCamera && cameraMove.toLowerCase().includes("tilt")
          ? (simProgress - 0.5) * 12
          : 0;

      return (
        <div className="space-y-2.5">
          {/* Edge-to-Edge Optical Viewfinder Viewport */}
          <div className="relative overflow-hidden rounded-lg border border-indigo-500/30 bg-black/75 backdrop-blur-xs transition-colors">
            {/* Viewfinder Canvas */}
            <div className="relative h-36 w-full overflow-hidden bg-gradient-to-tr from-indigo-950/70 via-zinc-950 to-zinc-900 flex flex-col justify-between p-3 select-none">
              {/* If media exists, render background footage */}
              {mediaSrc && (
                <div
                  className="absolute inset-0 z-0 transition-transform duration-100 ease-out"
                  style={{
                    transform: `scale(${zoomScale}) translate(${panOffset}px, ${tiltOffset}px)`,
                  }}
                >
                  <img
                    src={mediaSrc}
                    alt={node.title}
                    className="size-full object-cover opacity-60"
                    onError={(e) => {
                      (e.target as HTMLElement).style.display = "none";
                    }}
                  />
                </div>
              )}

              {/* Cinema Optical Reticle Corners (ARRI / RED Style) */}
              <div className="absolute top-2 left-2 size-3 border-t-2 border-l-2 border-indigo-400/60 pointer-events-none z-10" />
              <div className="absolute top-2 right-2 size-3 border-t-2 border-r-2 border-indigo-400/60 pointer-events-none z-10" />
              <div className="absolute bottom-2 left-2 size-3 border-b-2 border-l-2 border-indigo-400/60 pointer-events-none z-10" />
              <div className="absolute bottom-2 right-2 size-3 border-b-2 border-r-2 border-indigo-400/60 pointer-events-none z-10" />

              {/* Live Scrub Progress Line during Simulation */}
              {isSimulatingCamera && (
                <div className="absolute top-0 inset-x-0 h-1 bg-black/60 z-20 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-indigo-400 via-violet-300 to-indigo-500 shadow-[0_0_8px_rgba(129,140,248,0.8)] transition-all duration-75"
                    style={{
                      width: `${Math.min(100, (simElapsedSec / (parseFloat(duration) || 1)) * 100)}%`,
                    }}
                  />
                </div>
              )}

              {/* Viewfinder Top Telemetry HUD */}
              <div className="flex items-center justify-between z-10 font-mono text-[8.5px]">
                <div className="flex items-center gap-1.5">
                  <span className="rounded bg-black/80 px-2 py-0.5 font-bold text-indigo-300 border border-indigo-400/30 backdrop-blur-md">
                    {lens}
                  </span>
                  <span className="rounded bg-black/60 px-1.5 py-0.5 text-zinc-300 border border-white/5">
                    {aperture}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="rounded bg-black/60 px-1.5 py-0.5 text-zinc-400">
                    {shutter}
                  </span>
                  <span
                    className={cn(
                      "px-1.5 py-0.5 rounded transition font-bold flex items-center gap-1",
                      isSimulatingCamera
                        ? "bg-red-500/25 text-red-200 border border-red-400/50 animate-pulse shadow-[0_0_8px_rgba(244,63,94,0.3)]"
                        : "bg-black/60 text-zinc-400",
                    )}
                  >
                    {isSimulatingCamera ? (
                      <>
                        <span className="size-1.5 rounded-full bg-red-500 animate-ping" />
                        <span>
                          REC {simElapsedSec.toFixed(1)}s / {duration}s
                        </span>
                      </>
                    ) : (
                      `${duration}s`
                    )}
                  </span>
                </div>
              </div>

              {/* Center Optical Crosshairs & Camera Vector */}
              <div
                className="relative flex flex-col items-center justify-center my-auto transition-transform duration-100 ease-out z-10"
                style={{
                  transform: `scale(${zoomScale}) translate(${panOffset}px, ${tiltOffset}px)`,
                }}
              >
                {/* Center Crosshairs */}
                <div className="relative size-10 flex items-center justify-center">
                  <div className="absolute inset-x-0 h-px bg-indigo-400/40" />
                  <div className="absolute inset-y-0 w-px bg-indigo-400/40" />
                  <div className="size-3.5 rounded-full border border-dashed border-indigo-400/50" />
                </div>

                {/* Trajectory Direction Pill */}
                <span
                  className={cn(
                    "mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[8px] font-bold tracking-wide transition shadow-xs",
                    isSimulatingCamera
                      ? "bg-indigo-500/40 text-indigo-100 border border-indigo-400 shadow-[0_0_12px_rgba(99,102,241,0.5)] animate-pulse"
                      : "bg-indigo-500/20 text-indigo-300 border border-indigo-400/30",
                  )}
                >
                  <Compass className="size-2.5" />
                  <span>{cameraMove}</span>
                </span>
              </div>

              {/* Viewfinder Bottom Status: Sensor & Coverage Tag */}
              <div className="flex items-center justify-between rounded-md bg-black/75 backdrop-blur-md px-2 py-1 border border-white/10 z-10 font-mono text-[8px]">
                <span className="text-zinc-400 uppercase tracking-wider">
                  {effectiveShotAspectRatio(overrides.aspectRatio, data.projectAspectRatio)} · {elevation}
                </span>

                <span
                  className={cn(
                    "rounded px-1.5 py-0.2 font-bold uppercase tracking-wider",
                    hasMedia
                      ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                      : "bg-zinc-800 text-zinc-400 border border-white/5",
                  )}
                >
                  {hasMedia ? "✓ Covered" : "Ready"}
                </span>
              </div>
            </div>

            {/* Prompt Preview Snippet inside Viewport Container */}
            {node.prompt && (
              <div className="border-t border-white/5 bg-black/50 px-2.5 py-1.5 text-[10.5px] font-sans text-zinc-300 line-clamp-2 leading-relaxed">
                {node.prompt}
              </div>
            )}
          </div>

          {/* Sequence Telemetry Strip */}
          <div className="flex items-center justify-between rounded-lg border border-white/[0.08] bg-black/50 px-2.5 py-1.5 font-mono text-[9px] text-zinc-400">
            <span className="flex items-center gap-1.5 text-indigo-300 font-bold">
              <Camera className="size-2.5 text-indigo-400" />
              <span>{lens}</span>
            </span>
            <span>·</span>
            <span className="text-zinc-300">{aperture}</span>
            <span>·</span>
            <span className="text-zinc-300">{cameraMove}</span>
            <span>·</span>
            <span className="text-indigo-300 font-bold">{duration}s</span>
          </div>
        </div>
      );
    }

    // 7. Stage 7 Previs 3D Staging Viewport
    if (node.stage === "previs") {
      const overrides = node.shotContextOverrides || {};
      const moveType = (overrides.cameraMovement || "push_in") as
        | "push_in"
        | "orbit"
        | "crane"
        | "dolly_zoom";
      const duration = node.plannedDurationSec || 3.5;
      const lens = overrides.lensFocalLength || "35mm Prime";
      const aperture = overrides.aperture || "f/1.8";

      return (
        <div className="space-y-2.5">
          <PrevisViewport3D
            moveType={moveType}
            durationSec={duration}
            viewMode={previsViewMode}
            isPlaying={isPrevisPlaying}
            lensLabel={lens}
            apertureLabel={aperture}
            aspectRatio="2.39:1"
          />

          {/* Telemetry Strip */}
          <div className="flex items-center justify-between rounded-lg border border-white/[0.08] bg-black/50 px-2.5 py-1.5 font-mono text-[9px] text-zinc-400">
            <span className="flex items-center gap-1.5 text-amber-300 font-semibold">
              <Box className="size-2.5 text-amber-400" />
              <span className="uppercase">
                {moveType.replace("_", " ")} SPLINE
              </span>
            </span>
            <span>·</span>
            <span className="text-zinc-300">
              {duration.toFixed(1)}s ANIMATIC
            </span>
            <span>·</span>
            <span className="text-amber-400 font-bold">
              {previsViewMode === "viewfinder" ? "POV" : "GOD VIEW"}
            </span>
          </div>
        </div>
      );
    }

    // 8. Footage / Video Take (Pin 9 Viewport, Pin 3 Scrubber Ribbon, Pins 6 & 12 Stacked Decks)
    if (node.stage === "footage") {
      const media = takeMediaInfo(node.artifacts);
      const duration = media.durationSec ?? 0;
      const fps = media.fps;
      const totalFrames = fps ? Math.round(duration * fps) : undefined;
      const progress0to1 = Math.min(1, takeElapsedSec / (duration || 1));
      const currentFrame = Math.round(progress0to1 * (totalFrames ?? 0));
      const hasMedia = Boolean(node.artifacts?.mediaUrl);
      const mediaSrc =
        hasMedia && data.projectId
          ? `/api/projects/${data.projectId}/media/${node.artifacts!.mediaUrl!.replace(/^\//, "")}`
          : null;

      return (
        <div className="space-y-2.5">
          {/* Edge-to-Edge Video Monitor Hero Viewport (Pin 9) */}
          <div className="relative w-full aspect-video rounded-xl overflow-hidden bg-zinc-950 border border-rose-500/30 group/viewport shadow-inner">
            <div className="absolute inset-0 bg-gradient-to-tr from-rose-950/80 via-zinc-950 to-zinc-900 flex items-center justify-center overflow-hidden">
              {mediaSrc ? (
                <video
                  src={mediaSrc}
                  className="size-full object-cover"
                  playsInline
                  loop
                  muted
                />
              ) : (
                <img
                  src="/look-previews/cyber-noir.jpg"
                  alt={node.title}
                  className={cn(
                    "size-full object-cover opacity-60 transition-transform duration-500",
                    isTakePlaying && "scale-105",
                  )}
                  onError={(e) => {
                    (e.target as HTMLElement).style.display = "none";
                  }}
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/40" />
            </div>

            {/* Play/Pause Trigger Overlay */}
            <div
              onClick={(e) => {
                e.stopPropagation();
                setIsTakePlaying((p) => !p);
              }}
              className="absolute inset-0 flex items-center justify-center cursor-pointer z-20 group/play"
            >
              <div
                className={cn(
                  "size-11 rounded-full border flex items-center justify-center transition shadow-2xl backdrop-blur-md",
                  isTakePlaying
                    ? "bg-rose-500/20 border-rose-400/50 text-white opacity-0 hover:opacity-100"
                    : "bg-black/60 border-rose-400/70 text-rose-300 group-hover/play:scale-110",
                )}
              >
                {isTakePlaying ? (
                  <Pause className="size-4" />
                ) : (
                  <Play className="size-4 fill-current ml-0.5" />
                )}
              </div>
            </div>

            {/* Top Telemetry Overlay */}
            <div className="absolute top-2.5 inset-x-3 flex items-center justify-between z-20 font-mono text-[9px]">
              <div className="flex items-center gap-1.5 bg-black/75 backdrop-blur-md px-2 py-0.5 rounded-full border border-rose-400/40 text-rose-300">
                <span
                  className={cn(
                    "size-1.5 rounded-full",
                    isTakePlaying ? "bg-red-500 animate-pulse" : "bg-rose-400",
                  )}
                />
                <span className="font-bold">{media.formatLabel}</span>
                <span className="text-zinc-500">·</span>
                <span>{media.fpsLabel}</span>
              </div>

              <div className="bg-black/75 backdrop-blur-md px-2 py-0.5 rounded-full border border-white/10 text-zinc-300 font-bold">
                {media.durationSec ? `${takeElapsedSec.toFixed(1)}s / ${media.durationLabel}` : media.durationLabel}
              </div>
            </div>

            {/* Bottom Format & Aspect Ratio Tag */}
            <div className="absolute bottom-2.5 inset-x-3 flex items-center justify-between z-20 font-mono text-[8.5px]">
              <span className="bg-black/75 backdrop-blur-md px-2 py-0.5 rounded-full border border-white/10 text-zinc-400">
                {media.aspectLabel}
              </span>

              <span className="bg-rose-950/80 backdrop-blur-md px-2 py-0.5 rounded-full border border-rose-400/40 text-rose-300 font-bold">
                {totalFrames ? `FRAME ${currentFrame}/${totalFrames}` : 'Frames unknown'}
              </span>
            </div>
          </div>

          {/* Tape Deck Scrubber Ribbon (Pin 3) */}
          <div className="space-y-1">
            <div className="relative h-4 w-full bg-black/80 rounded-md border border-white/10 overflow-hidden flex items-center px-1">
              <div className="absolute inset-0 flex justify-between items-center px-2 pointer-events-none opacity-30">
                {Array.from({ length: 16 }).map((_, i) => (
                  <div key={i} className="h-2 w-px bg-rose-400" />
                ))}
              </div>
              <div
                className="absolute left-0 top-0 bottom-0 bg-rose-500/30 transition-all duration-75"
                style={{ width: `${progress0to1 * 100}%` }}
              />
              <div
                className="absolute top-0 bottom-0 w-1 bg-rose-400 shadow-[0_0_8px_rgba(244,63,94,0.8)] transition-all duration-75 z-10"
                style={{ left: `${progress0to1 * 100}%` }}
              />
            </div>

            <div className="flex items-center justify-between font-mono text-[8.5px] text-zinc-500 px-0.5">
              <span>00:00.0</span>
              <span className="text-zinc-400">
                {node.modelName || node.modelEngine}
              </span>
              <span>{media.durationLabel}</span>
            </div>
          </div>

          {/* Prompt Snippet Preview */}
          {node.prompt && (
            <p className="text-[10.5px] text-zinc-400 line-clamp-2 leading-relaxed">
              {node.prompt}
            </p>
          )}
        </div>
      );
    }

    // 7. Scene Setting Anchor & Coverage Manifest Breakdown
    if (node.stage === "scene") {
      const shots = data.shotRows ?? [];
      const totalDuration = shots
        .reduce((acc, s) => acc + s.duration, 0)
        .toFixed(1);
      const targetDuration = node.plannedDurationSec || 15.0;
      const pacingPercent = Math.min(
        100,
        Math.round((parseFloat(totalDuration) / targetDuration) * 100),
      );
      const coveredCount = shots.filter((s) => s.covered).length;
      const locationHeading =
        node.direction?.notes ||
        node.prompt?.split("\n")[0] ||
        "EXT. PRODUCTION LOCATION - SEQUENCE";
      const atmosphere =
        node.prompt ||
        "Atmosphere and lighting rules inherited by child shots.";

      return (
        <div className="space-y-2.5">
          {/* Setting & Environmental Anchor */}
          <div className="rounded-lg border border-purple-500/20 bg-black/65 backdrop-blur-xs p-2.5 space-y-1.5">
            <div className="flex items-center justify-between font-mono text-[9px]">
              <span className="flex items-center gap-1.5 font-bold text-purple-300 uppercase tracking-wide truncate">
                <MapPin className="size-2.5 text-purple-400 shrink-0" />
                <span className="truncate">{locationHeading}</span>
              </span>
              <span className="rounded bg-purple-500/15 px-1.5 py-0.2 font-mono text-[8px] font-bold text-purple-300 border border-purple-500/25 shrink-0">
                ANCHOR
              </span>
            </div>
            <p className="text-[10.5px] text-zinc-300 leading-relaxed font-sans">
              <span className="text-zinc-500 font-mono text-[8.5px] uppercase tracking-wider block font-semibold">
                Atmosphere & Mood
              </span>
              {atmosphere}
            </p>
          </div>

          {/* Coverage Manifest & Pacing Budget Box */}
          <div className="rounded-lg border border-white/[0.08] bg-black/65 backdrop-blur-xs p-3 space-y-2.5">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between font-mono text-[9px]">
                <span className="font-bold text-purple-300 uppercase tracking-wider flex items-center gap-1.5">
                  <Film className="size-2.5 text-purple-400" />
                  <span>Coverage Manifest</span>
                </span>
                <span className="rounded bg-purple-500/15 px-1.5 py-0.5 text-purple-300 font-semibold border border-purple-500/25">
                  {totalDuration}s / {targetDuration.toFixed(1)}s ·{" "}
                  {coveredCount}/{shots.length} COVERED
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
            {shots.length > 0 ? (
              <div className="space-y-1.5">
                {shots.map((shot) => (
                  <div
                    key={shot.placementId ?? shot.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      data.onFocusShot?.(shot.id);
                    }}
                    className="flex items-center justify-between rounded-md border border-white/5 bg-zinc-900/60 px-2 py-1.5 text-xs hover:border-purple-400/40 hover:bg-zinc-900/90 transition cursor-pointer group/shot"
                    title={`Click to focus ${shot.title}`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-[9px] font-bold text-purple-300 shrink-0">
                        {shot.placementId ?? shot.id}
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
                          shot.covered
                            ? "bg-purple-500/20 text-purple-300 border border-purple-500/30"
                            : shot.outdated
                              ? "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                              : "bg-zinc-800 text-zinc-400 border border-white/5",
                        )}
                      >
                        {shot.covered
                          ? "Take Covered"
                          : shot.outdated
                            ? "Outdated"
                            : "Ready"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded border border-dashed border-white/10 p-2.5 text-center font-mono text-[9.5px] text-zinc-500">
                No camera setups assigned yet. Use + Add Shot below.
              </div>
            )}
          </div>
        </div>
      );
    }

    // 8. General Text Previews for Ideation / Story / Taste / VFX / Assembly
    if (node.stage === "ideation") {
      return (
        <div className="rounded-lg border border-white/[0.08] bg-black/65 backdrop-blur-xs p-3">
          <p className="text-[11.5px] leading-relaxed text-zinc-300 font-sans">
            {node.artifacts?.textContent ||
              node.prompt ||
              "Enter core idea or premise..."}
          </p>
        </div>
      );
    }

    if (node.stage === "story") {
      return (
        <div className="rounded-lg border border-white/[0.08] bg-black/65 backdrop-blur-xs p-3">
          <p className="text-[11.5px] leading-relaxed text-zinc-300 font-sans">
            {node.artifacts?.textContent ||
              node.prompt ||
              "Enter story beat or treatment..."}
          </p>
        </div>
      );
    }

    // 9. VFX & Transparent Motion Graphics Overlay (Pin 9 Viewport, Track V2)
    if (node.stage === "vfx") {
      const vfxMeta = node.vfxMetadata || {};
      const overlayType = vfxMeta.overlayType || "kinetic_text";
      const blendMode = vfxMeta.blendMode || "screen";
      const inPointSec = vfxMeta.inPointSec ?? 0.5;
      const durationSec = vfxMeta.durationSec ?? 3.0;
      const motionPreset = (vfxMeta as any).motionPreset || "glitch";
      const textPayload =
        (vfxMeta as any).textPayload ||
        node.artifacts?.textContent ||
        node.prompt ||
        "SECTOR 04 // PROTOCOL BREACH DETECTED";
      const colorTint = (vfxMeta as any).colorTint || "#22d3ee";
      const progress0to1 = Math.min(1, vfxElapsedSec / (durationSec || 1));

      return (
        <div className="space-y-2.5">
          {/* Alpha Transparency Checkered Viewport (Pin 9 Edge-to-Edge Monitor) */}
          <div className="relative overflow-hidden rounded-lg border border-cyan-500/25 bg-black/80">
            <div className="relative h-32 w-full overflow-hidden bg-[linear-gradient(45deg,#18181b_25%,transparent_25%),linear-gradient(-45deg,#18181b_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#18181b_75%),linear-gradient(-45deg,transparent_75%,#18181b_75%)] bg-[size:12px_12px] bg-[#09090b] flex flex-col justify-between p-2.5">
              {/* Playback Scrub Ribbon at Top */}
              {isVfxPlaying && (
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
                  <span
                    className={cn(
                      "size-1.5 rounded-full",
                      isVfxPlaying
                        ? "bg-cyan-400 animate-pulse"
                        : "bg-cyan-500",
                    )}
                  />
                  <span>TRACK V2: ALPHA</span>
                </span>
                <span className="rounded bg-black/80 backdrop-blur-md px-1.5 py-0.5 border border-white/10 text-zinc-300">
                  {durationSec.toFixed(1)}s · {motionPreset.toUpperCase()}
                </span>
              </div>

              {/* Centered Overlay Simulation Preview */}
              <div className="my-auto flex flex-col items-center justify-center text-center px-2 z-10">
                {overlayType === "kinetic_text" && (
                  <div className="space-y-0.5">
                    <span className="text-[7.5px] font-mono tracking-widest text-cyan-400/80 font-bold block uppercase">
                      SYS // OVERLAY
                    </span>
                    <h5
                      className="text-[12px] font-extrabold tracking-tight uppercase transition-all drop-shadow-[0_0_8px_rgba(34,211,238,0.6)]"
                      style={{ color: colorTint }}
                    >
                      {textPayload}
                    </h5>
                    <div className="h-0.5 w-16 mx-auto bg-gradient-to-r from-transparent via-cyan-400 to-transparent" />
                  </div>
                )}

                {overlayType === "callout_badge" && (
                  <div className="relative border border-cyan-400/60 rounded p-1.5 bg-black/80 backdrop-blur-sm space-y-0.5 text-left min-w-[170px] shadow-[0_0_12px_rgba(6,182,212,0.25)]">
                    <div className="flex items-center justify-between text-[7px] font-mono text-cyan-400">
                      <span>BIO-SCAN</span>
                      <span>[LOCK 98%]</span>
                    </div>
                    <div className="text-[9.5px] font-bold text-white tracking-wide truncate">
                      {textPayload}
                    </div>
                    <div className="absolute -top-0.5 -left-0.5 size-1.5 border-t border-l border-cyan-400" />
                    <div className="absolute -top-0.5 -right-0.5 size-1.5 border-t border-r border-cyan-400" />
                    <div className="absolute -bottom-0.5 -left-0.5 size-1.5 border-b border-l border-cyan-400" />
                    <div className="absolute -bottom-0.5 -right-0.5 size-1.5 border-b border-r border-cyan-400" />
                  </div>
                )}

                {overlayType === "atmospheric_vfx" && (
                  <div className="relative h-12 w-full flex items-center justify-center">
                    <div className="absolute inset-x-0 h-2 bg-gradient-to-r from-transparent via-cyan-400/70 to-transparent blur-sm" />
                    <div className="absolute inset-x-4 h-0.5 bg-cyan-200 shadow-[0_0_10px_rgba(34,211,238,0.9)]" />
                    <span className="relative text-[8px] font-mono font-bold text-cyan-200 uppercase tracking-widest bg-black/60 px-2 py-0.5 rounded border border-cyan-400/40">
                      ANAMORPHIC FLARE
                    </span>
                  </div>
                )}

                {overlayType === "ui_mockup" && (
                  <div className="grid grid-cols-3 gap-1 w-full max-w-[200px] bg-black/80 p-1 rounded border border-cyan-400/40 text-[7px] text-cyan-300 font-mono text-center">
                    <div className="bg-cyan-950/60 p-1 rounded">HUD 100%</div>
                    <div className="bg-cyan-950/60 p-1 rounded">24.2V</div>
                    <div className="bg-cyan-950/60 p-1 rounded">LAT 37.7</div>
                  </div>
                )}
              </div>

              {/* Viewport Footer Telemetry */}
              <div className="flex items-center justify-between z-10 text-[8px] font-mono text-zinc-400">
                <span className="bg-black/80 px-1.5 py-0.5 rounded border border-white/10">
                  IN: 00:0{inPointSec.toFixed(1)}
                </span>
                <span className="bg-black/80 px-1.5 py-0.5 rounded border border-cyan-500/30 text-cyan-300 font-bold uppercase">
                  {blendMode} BLEND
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
                <span>00:0{inPointSec.toFixed(1)}</span>
                <span className="text-zinc-400">Track V2 · ProRes 4444</span>
                <span>00:0{(inPointSec + durationSec).toFixed(1)}</span>
              </div>
            </div>
          </div>
        </div>
      );
    }

    // 10. Assembly / Master Cut (Pin 9 Hero Monitor, Pin 8 Segmented Timeline, Pin 3 Ribbon)
    if (node.stage === "assembly") {
      const duration = node.plannedDurationSec || 15.0;
      const progress0to1 = Math.min(1, assemblyElapsedSec / (duration || 1));
      const hasMedia = Boolean(node.artifacts?.mediaUrl);
      const mediaSrc =
        hasMedia && data.projectId
          ? `/api/projects/${data.projectId}/media/${node.artifacts!.mediaUrl!.replace(/^\//, "")}`
          : null;

      // Timecode calculations (24 fps)
      const totalFrames = Math.round(assemblyElapsedSec * 24);
      const ff = String(totalFrames % 24).padStart(2, "0");
      const ss = String(Math.floor(assemblyElapsedSec) % 60).padStart(2, "0");
      const mm = String(Math.floor(assemblyElapsedSec / 60)).padStart(2, "0");
      const timecode = `00:${mm}:${ss}:${ff}`;

      return (
        <div className="space-y-2.5">
          {/* Master Monitor Viewport (Pin 9 Edge-to-Edge Hero) */}
          <div className="relative w-full aspect-video rounded-xl overflow-hidden bg-zinc-950 border border-amber-400/40 group/viewport shadow-inner">
            <div className="absolute inset-0 bg-gradient-to-tr from-amber-950/70 via-zinc-950 to-zinc-900 flex items-center justify-center overflow-hidden">
              {mediaSrc ? (
                <video
                  src={mediaSrc}
                  className="size-full object-cover"
                  playsInline
                  loop
                  muted
                />
              ) : (
                <img
                  src="/look-previews/cyber-noir.jpg"
                  alt={node.title}
                  className={cn(
                    "size-full object-cover opacity-60 transition-transform duration-500",
                    isAssemblyPlaying && "scale-105",
                  )}
                  onError={(e) => {
                    (e.target as HTMLElement).style.display = "none";
                  }}
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/40" />
            </div>

            {/* Play/Pause Trigger Overlay */}
            <div
              onClick={(e) => {
                e.stopPropagation();
                setIsAssemblyPlaying((p) => !p);
              }}
              className="absolute inset-0 flex items-center justify-center cursor-pointer z-20 group/play"
            >
              <div
                className={cn(
                  "size-11 rounded-full border flex items-center justify-center transition shadow-2xl backdrop-blur-md",
                  isAssemblyPlaying
                    ? "bg-amber-500/20 border-amber-400/50 text-white opacity-0 hover:opacity-100"
                    : "bg-black/60 border-amber-400/70 text-amber-300 group-hover/play:scale-110",
                )}
              >
                {isAssemblyPlaying ? (
                  <Pause className="size-4" />
                ) : (
                  <Play className="size-4 fill-current ml-0.5" />
                )}
              </div>
            </div>

            {/* Top Telemetry Overlay */}
            <div className="absolute top-2.5 inset-x-3 flex items-center justify-between z-20 font-mono text-[9px]">
              <div className="flex items-center gap-1.5 bg-black/75 backdrop-blur-md px-2 py-0.5 rounded-full border border-amber-400/40 text-amber-300">
                <span
                  className={cn(
                    "size-1.5 rounded-full",
                    isAssemblyPlaying
                      ? "bg-amber-400 animate-pulse"
                      : "bg-amber-500",
                  )}
                />
                <span className="font-bold">MASTER TIMELINE</span>
                <span className="text-zinc-500">·</span>
                <span>24 FPS</span>
              </div>

              <div className="bg-black/75 backdrop-blur-md px-2 py-0.5 rounded-full border border-white/10 text-zinc-300 font-bold">
                {timecode}
              </div>
            </div>

            {/* Bottom Format & Master Tag */}
            <div className="absolute bottom-2.5 inset-x-3 flex items-center justify-between z-20 font-mono text-[8.5px]">
              <span className="bg-black/75 backdrop-blur-md px-2 py-0.5 rounded-full border border-white/10 text-zinc-400">
                3840×2160 · ProRes 422 HQ
              </span>

              <span className="bg-amber-950/80 backdrop-blur-md px-2 py-0.5 rounded-full border border-amber-400/40 text-amber-300 font-bold">
                CONFORMED · {duration.toFixed(1)}s
              </span>
            </div>
          </div>

          {/* Multi-Scene Segmented Timeline Strip (Pin 8) */}
          <div className="space-y-1">
            <div className="flex items-center justify-between font-mono text-[8px] text-zinc-400 px-0.5">
              <span className="text-amber-300 font-bold uppercase tracking-wider">
                Timeline Tracks
              </span>
              <span>3 Scenes Conformed</span>
            </div>

            {/* Track V1 Clip Blocks */}
            <div className="grid grid-cols-12 gap-0.5 h-4 w-full rounded overflow-hidden bg-black/80 border border-white/10 p-0.5">
              <div className="col-span-3 rounded-xs bg-purple-500/40 border border-purple-400/40 flex items-center px-1 text-[7.5px] font-mono text-purple-200 truncate">
                SC.01
              </div>
              <div className="col-span-4 rounded-xs bg-blue-500/40 border border-blue-400/40 flex items-center px-1 text-[7.5px] font-mono text-blue-200 truncate">
                SC.02
              </div>
              <div className="col-span-5 rounded-xs bg-indigo-500/40 border border-indigo-400/40 flex items-center px-1 text-[7.5px] font-mono text-indigo-200 truncate">
                SC.03
              </div>
            </div>

            {/* Tape Deck Scrubber Ribbon (Pin 3) */}
            <div className="relative h-3.5 w-full bg-black/80 rounded-md border border-white/10 overflow-hidden flex items-center px-1">
              <div className="absolute inset-0 flex justify-between items-center px-2 pointer-events-none opacity-30">
                {Array.from({ length: 16 }).map((_, i) => (
                  <div key={i} className="h-2 w-px bg-amber-400" />
                ))}
              </div>
              <div
                className="absolute left-0 top-0 bottom-0 bg-amber-500/30 transition-all duration-75"
                style={{ width: `${progress0to1 * 100}%` }}
              />
              <div
                className="absolute top-0 bottom-0 w-1 bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.9)] transition-all duration-75 z-10"
                style={{ left: `${progress0to1 * 100}%` }}
              />
            </div>

            <div className="flex items-center justify-between font-mono text-[8px] text-zinc-500 px-0.5">
              <span>00:00:00:00</span>
              <span className="text-amber-400/80 font-bold">
                REC.709 · STEREO
              </span>
              <span>
                00:00:{Math.floor(duration).toString().padStart(2, "0")}:00
              </span>
            </div>
          </div>
        </div>
      );
    }

    if (["taste", "render"].includes(node.stage)) {
      return (
        <PromptTextPreview
          text={node.artifacts?.textContent || node.prompt}
          placeholder="Awaiting generation prompt..."
        />
      );
    }

    return null;
  }, [
    node.type,
    node.stage,
    node.artifacts,
    node.prompt,
    node.assetMetadata,
    node.shotContextOverrides,
    node.plannedDurationSec,
    data.projectId,
    data.projectAspectRatio,
    data.fps,
    data.onChooseDirection,
    data.shotRows,
    data.onFocusShot,
    panel,
    panels,
    panelIndex,
    isPlayingAnimatic,
    animaticElapsedSec,
    totalStoryboardDuration,
    isSimulatingCamera,
    simElapsedSec,
    isPrevisPlaying,
    previsViewMode,
    isTakePlaying,
    takeElapsedSec,
    isVfxPlaying,
    vfxElapsedSec,
    node.vfxMetadata,
    isAssemblyPlaying,
    assemblyElapsedSec,
    isMotionPlaying,
    motionElapsedSec,
  ]);

  const hasVariants = Boolean(data.hasVariants);
  const isActiveVariant =
    hasVariants && Boolean(data.variantStatus?.includes("Active"));
  const variantLabel =
    node.variantLabel ??
    (data.variantStatus ? data.variantStatus.split(" · ")[0] : "Variant");

  const isModernNode =
    [
      "ideation",
      "story",
      "script",
      "scene",
      "storyboard",
      "shot",
      "previs",
      "footage",
      "vfx",
      "assembly",
      "motion_take",
      "motion",
      "export",
      "assets",
      "taste",
      "voice",
      "direction",
      "sound",
    ].includes(node.stage) ||
    [
      "source.motion",
      "editor.motion",
      "sink.export",
      "direction.mood",
      "direction.look",
    ].includes(node.type || "");

  const otherActions = [
    ...(data.onPreview
      ? [
          {
            label: node.stage === "scene" ? "Play Scene Cut" : "Preview",
            icon: Play,
            run: data.onPreview,
          },
        ]
      : []),
    ...(node.stage === "scene" && onAutoAddNextStage
      ? [
          {
            label: "Add Shot",
            icon: Plus,
            run: () => onAutoAddNextStage(node.id, "shot"),
          },
        ]
      : []),
    ...(node.stage === "storyboard"
      ? [
          {
            label: isPlayingAnimatic ? "Pause Animatic" : "Play Animatic",
            icon: isPlayingAnimatic ? Pause : Play,
            run: () => setIsPlayingAnimatic((prev) => !prev),
          },
          ...(onAutoAddNextStage
            ? [
                {
                  label: "Add Shot",
                  icon: Plus,
                  run: () => onAutoAddNextStage(node.id, "shot"),
                },
              ]
            : []),
        ]
      : []),
    ...(node.stage === "shot"
      ? [
          {
            label: isSimulatingCamera ? "Pause Sim" : "Simulate Camera",
            icon: isSimulatingCamera ? Pause : Play,
            run: () => setIsSimulatingCamera((prev) => !prev),
          },
          ...(onAutoAddNextStage
            ? [
                {
                  label: "Add Previs",
                  icon: Box,
                  run: () => onAutoAddNextStage(node.id, "previs"),
                },
                {
                  label: "Add Take",
                  icon: Film,
                  run: () => onAutoAddNextStage(node.id, "footage"),
                },
              ]
            : []),
        ]
      : []),
    ...(node.stage === "previs"
      ? [
          {
            label: isPrevisPlaying ? "Pause 3D" : "Play 3D",
            icon: isPrevisPlaying ? Pause : Play,
            run: () => setIsPrevisPlaying((prev) => !prev),
          },
          {
            label: previsViewMode === "viewfinder" ? "God View" : "Viewfinder",
            icon: previsViewMode === "viewfinder" ? Compass : Eye,
            run: () =>
              setPrevisViewMode((prev) =>
                prev === "viewfinder" ? "god_view" : "viewfinder",
              ),
          },
          ...(onAutoAddNextStage && node.shotId
            ? [
                {
                  label: "Add Take",
                  icon: Film,
                  run: () => onAutoAddNextStage(node.shotId!, "footage"),
                },
              ]
            : []),
        ]
      : []),
    ...(node.stage === "footage"
      ? [
          {
            label: isTakePlaying ? "Pause Video" : "Play Video",
            icon: isTakePlaying ? Pause : Play,
            run: () => setIsTakePlaying((prev) => !prev),
          },
          ...(onUseTake
            ? [
                {
                  label: "Make Hero Cut",
                  icon: Star,
                  run: onUseTake,
                },
              ]
            : []),
          ...(onAutoAddNextStage
            ? [
                {
                  label: "Assemble Video",
                  icon: Film,
                  run: () => onAutoAddNextStage(node.id, "assembly"),
                },
              ]
            : []),
        ]
      : []),
    ...(node.stage === "vfx"
      ? [
          {
            label: isVfxPlaying ? "Pause Loop" : "Play Loop",
            icon: isVfxPlaying ? Pause : Play,
            run: () => setIsVfxPlaying((prev) => !prev),
          },
          ...(onAutoAddNextStage
            ? [
                {
                  label: "Add Master Cut",
                  icon: Star,
                  run: () => onAutoAddNextStage(node.id, "assembly"),
                },
              ]
            : []),
        ]
      : []),
    ...(node.stage === "assembly"
      ? [
          {
            label: isAssemblyPlaying ? "Pause Cut" : "Play Master Cut",
            icon: isAssemblyPlaying ? Pause : Play,
            run: () => setIsAssemblyPlaying((prev) => !prev),
          },
          ...(onOpenDaVinciExport
            ? [
                {
                  label: "DaVinci FCPXML",
                  icon: Download,
                  run: onOpenDaVinciExport,
                },
              ]
            : []),
          ...(onAutoAddNextStage
            ? [
                {
                  label: "Export Master",
                  icon: Star,
                  run: () => onAutoAddNextStage(node.id, "export"),
                },
              ]
            : []),
        ]
      : []),
    ...(node.stage === "motion_take" || node.type === "source.motion"
      ? [
          {
            label: isMotionPlaying ? "Pause placeholder" : "Play placeholder",
            icon: isMotionPlaying ? Pause : Play,
            run: () => setIsMotionPlaying((prev) => !prev),
          },
          ...(onAutoAddNextStage
            ? [
                {
                  label: "Compose Motion",
                  icon: Layers,
                  run: () => onAutoAddNextStage(node.id, "motion"),
                },
              ]
            : []),
        ]
      : []),
    ...(node.stage === "motion" || node.type === "editor.motion"
      ? [
          {
            label: isMotionPlaying ? "Pause Composition" : "Play Composition",
            icon: isMotionPlaying ? Pause : Play,
            run: () => setIsMotionPlaying((prev) => !prev),
          },
          ...(onAutoAddNextStage
            ? [
                {
                  label: "Export Master",
                  icon: Star,
                  run: () => onAutoAddNextStage(node.id, "export"),
                },
              ]
            : []),
        ]
      : []),
    ...(node.stage === "export" || node.type === "sink.export"
      ? [
          ...(onOpenDaVinciExport
            ? [
                {
                  label: "DaVinci FCPXML",
                  icon: Download,
                  run: onOpenDaVinciExport,
                },
              ]
            : []),
          {
            label: "Package Master",
            icon: Star,
            run: () => {
              toast.success("Packaging Master Deliverable Bundle...");
            },
          },
        ]
      : []),
    ...(panels.length > 1 && node.stage !== "storyboard"
      ? [
          {
            label: "Next panel",
            icon: Layers,
            run: () => setPanelIndex((index) => index + 1),
          },
        ]
      : []),
    ...(onChooseTake && node.stage !== "footage"
      ? [{ label: "Choose take", icon: Film, run: onChooseTake }]
      : []),
    ...(onReuseTake && node.stage !== "footage"
      ? [
          {
            label: "Reuse take",
            icon: Layers,
            run: onReuseTake,
          },
        ]
      : []),
    ...(onUseTake && node.stage !== "footage"
      ? [{ label: "Use in cut", icon: Check, run: onUseTake }]
      : []),
  ];

  return (
    <GraphNodeCard
      stage={node.stage}
      type={node.type}
      title={node.title}
      sceneCode={sceneCode}
      sceneId={node.sceneId}
      versionLabel={variantLabel}
      hasVariants={hasVariants}
      isActiveVariant={isActiveVariant}
      onActivateVariant={
        onSelectVersion ? () => onSelectVersion(node.id) : undefined
      }
      versions={versions}
      onSelectVersion={onSelectVersion ?? onSelect}
      colorTag={node.colorTag}
      onColorTag={
        onColorTag ? (color) => onColorTag(node.id, color) : undefined
      }
      width={node.width}
      isMasterAnchor={isMasterAnchor}
      isActiveCut={isActiveCut}
      isHudOpen={isHudOpen}
      isStale={node.isStale}
      staleReason={node.staleReason}
      onResyncStale={onResyncStale ? () => onResyncStale(node.id) : undefined}
      jobLabel={data.jobLabel}
      selected={isSelected}
      isDimmed={isDimmed}
      isDragOver={isDragOver}
      onSelect={() => onSelect(node.id)}
      onEdit={onToggleHud ? () => onToggleHud(node.id) : undefined}
      onDelete={onDelete ? () => onDelete(node.id) : undefined}
      onBranch={node.stage === "ideation" ? undefined : () => onBranch(node.id)}
      isEditingTitle={isEditingTitle}
      titleDraft={titleDraft}
      onChangeTitleDraft={setTitleDraft}
      onStartRename={() => {
        setTitleDraft(node.title);
        setIsEditingTitle(true);
      }}
      onCommitRename={handleCommitRename}
      onCancelRename={handleCancelRename}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
          onMediaDrop(node.id, e.dataTransfer.files[0]);
        }
      }}
      resizeControls={
        isSelected ? (
          <>
            <NodeResizeControl
              position="right"
              variant={ResizeControlVariant.Line}
              minWidth={156}
              maxWidth={560}
              className="!border-r !border-subtle hover:!border-subtle"
              onResizeEnd={(_e, params) => {
                if (onResize) onResize(node.id, params.width);
              }}
            />
            <NodeResizeControl
              position="left"
              variant={ResizeControlVariant.Line}
              minWidth={156}
              maxWidth={560}
              className="!border-l !border-subtle hover:!border-subtle"
              onResizeEnd={(_e, params) => {
                if (onResize) onResize(node.id, params.width);
              }}
            />
          </>
        ) : undefined
      }
      body={stagePreview}
      footer={
        data.onChangeWorkflow ||
        data.onChangeEngine ||
        (isModernNode && otherActions.length > 0) ? (
          <div className="space-y-1.5">
            {data.onChangeWorkflow && (
              <GraphNodeWorkflow
                projectId={data.projectId}
                kind={node.stage === "shot" ? "video" : "image"}
                workflowId={node.comfyWorkflowId}
                onChange={data.onChangeWorkflow}
              />
            )}
            {data.onChangeEngine && (
              <GraphNodeModel
                engine={node.modelEngine}
                model={node.modelName}
                onChange={data.onChangeEngine}
              />
            )}
            {isModernNode && otherActions.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap pt-1.5 border-t border-white/[0.08]">
                {otherActions.map(({ label, icon: Icon, run }) => (
                  <button
                    key={label}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      run();
                    }}
                    className={cn(
                      "nodrag inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[10px] font-medium text-zinc-300 transition hover:bg-white/10 hover:text-white active:scale-95",
                      node.stage === "ideation" &&
                        "hover:border-amber-400/40 hover:text-amber-200",
                      node.stage === "story" &&
                        "hover:border-sky-400/40 hover:text-sky-200",
                      node.stage === "script" &&
                        "hover:border-emerald-400/40 hover:text-emerald-200",
                      node.stage === "scene" &&
                        "hover:border-purple-400/40 hover:text-purple-200",
                      node.stage === "storyboard" &&
                        (isPlayingAnimatic
                          ? "border-blue-400/80 bg-blue-500/25 text-blue-200 shadow-[0_0_8px_rgba(96,165,250,0.3)] animate-pulse"
                          : "hover:border-blue-400/40 hover:text-blue-200"),
                      node.stage === "shot" &&
                        (isSimulatingCamera
                          ? "border-indigo-400/80 bg-indigo-500/25 text-indigo-200 shadow-[0_0_8px_rgba(99,102,241,0.3)] animate-pulse"
                          : "hover:border-indigo-400/40 hover:text-indigo-200"),
                      node.stage === "assembly" &&
                        (isAssemblyPlaying
                          ? "border-amber-400/80 bg-amber-500/25 text-amber-200 shadow-[0_0_8px_rgba(245,158,11,0.3)] animate-pulse"
                          : "hover:border-amber-400/50 hover:text-amber-200"),
                      node.stage === "vfx" &&
                        (isVfxPlaying
                          ? "border-cyan-400/80 bg-cyan-500/25 text-cyan-200 shadow-[0_0_8px_rgba(34,211,238,0.3)] animate-pulse"
                          : "hover:border-cyan-400/40 hover:text-cyan-200"),
                      (node.stage === "motion_take" || node.type === "source.motion") &&
                        (isMotionPlaying
                          ? "border-emerald-400/80 bg-emerald-500/25 text-emerald-200 shadow-[0_0_8px_rgba(16,185,129,0.3)] animate-pulse"
                          : "hover:border-emerald-400/40 hover:text-emerald-200"),
                      (node.stage === "motion" || node.type === "editor.motion") &&
                        (isMotionPlaying
                          ? "border-teal-400/80 bg-teal-500/25 text-teal-200 shadow-[0_0_8px_rgba(20,184,166,0.3)] animate-pulse"
                          : "hover:border-teal-400/40 hover:text-teal-200"),
                      (node.stage === "export" || node.type === "sink.export") &&
                        "hover:border-violet-400/40 hover:text-violet-200",
                    )}
                  >
                    <Icon className="size-3" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : undefined
      }
      ports={
        <GraphNodePorts
          variants={data.hasVariants}
          ports={data.ports}
          childrenTypes={nextStages}
          onAdd={
            onAutoAddNextStage
              ? (stage) => onAutoAddNextStage(node.id, stage)
              : undefined
          }
        />
      }
      actions={
        isModernNode ? undefined : (
          <GraphNodeActions
            versions={versions ?? []}
            onSelectVersion={onSelectVersion ?? onSelect}
            onCreateVariant={
              node.stage === "ideation" ? undefined : () => onBranch(node.id)
            }
            secondary={[
              ...(onRename
                ? [
                    {
                      label: "Rename",
                      icon: Edit2,
                      run: () => {
                        setTitleDraft(node.title);
                        setIsEditingTitle(true);
                      },
                    },
                  ]
                : []),
              ...(onDelete
                ? [
                    {
                      label: "Delete",
                      icon: Trash2,
                      run: () => onDelete(node.id),
                    },
                  ]
                : []),
            ]}
            actions={[
              ...(data.onPreview
                ? [
                    {
                      label: node.stage === "scene" ? "Play scene" : "Preview",
                      icon: Play,
                      run: data.onPreview,
                    },
                  ]
                : []),
              ...(panels.length > 1
                ? [
                    {
                      label: "Next storyboard panel",
                      icon: Layers,
                      run: () => setPanelIndex((index) => index + 1),
                    },
                  ]
                : []),
              ...(onChooseTake
                ? [{ label: "Choose take", icon: Film, run: onChooseTake }]
                : []),
              ...(onReuseTake
                ? [
                    {
                      label: "Reuse in another shot",
                      icon: Layers,
                      run: onReuseTake,
                    },
                  ]
                : []),
              ...(onUseTake
                ? [{ label: "Use in cut", icon: Check, run: onUseTake }]
                : []),
            ]}
          />
        )
      }
    />
  );
};

export const CustomVersionNode = React.memo(
  CustomVersionNodeComponent,
  (prev, next) => {
    return (
      prev.data.node.id === next.data.node.id &&
      prev.data.node.modelEngine === next.data.node.modelEngine &&
      prev.data.node.modelName === next.data.node.modelName &&
      prev.data.node.comfyWorkflowId === next.data.node.comfyWorkflowId &&
      prev.data.ports === next.data.ports &&
      prev.data.node.versionLabel === next.data.node.versionLabel &&
      prev.data.node.title === next.data.node.title &&
      prev.data.node.prompt === next.data.node.prompt &&
      prev.data.node.status === next.data.node.status &&
      prev.data.node.isDirty === next.data.node.isDirty &&
      prev.data.node.position?.x === next.data.node.position?.x &&
      prev.data.node.position?.y === next.data.node.position?.y &&
      prev.data.node.width === next.data.node.width &&
      prev.data.node.shotContextOverrides === next.data.node.shotContextOverrides &&
      prev.data.isSelected === next.data.isSelected &&
      prev.data.isActiveCut === next.data.isActiveCut &&
      prev.data.isHudOpen === next.data.isHudOpen &&
      prev.data.isDimmed === next.data.isDimmed &&
      prev.data.node.artifacts === next.data.node.artifacts &&
      prev.data.node.metadata === next.data.node.metadata &&
      prev.data.projectAspectRatio === next.data.projectAspectRatio &&
      prev.data.sceneCode === next.data.sceneCode &&
      prev.data.variantStatus === next.data.variantStatus &&
      prev.data.hasVariants === next.data.hasVariants &&
      prev.data.versions === next.data.versions
    );
  },
);
