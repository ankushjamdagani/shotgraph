import React, { type CSSProperties, type ReactNode } from "react";
import {
  AlertTriangle,
  AudioLines,
  BookOpen,
  Box,
  Camera,
  Check,
  Clapperboard,
  Download,
  Edit2,
  FileText,
  Film,
  GitBranch,
  Image,
  Layers,
  Lightbulb,
  Palette,
  PanelsTopLeft,
  RotateCw,
  Scissors,
  Sliders,
  Sparkles,
  Star,
  Trash2,
  Volume2,
} from "lucide-react";
import type { VersionNode } from "../../../types";
import { cn } from "../../ui/cn";
import { AsciiArt } from "../../ui/ascii-art";
import { useNodeAsciiAppearance } from "../../../dev/nodeAppearanceStore";
import { GraphNodeHeaderActions } from "./GraphNodeHeaderActions";
import { graphColor } from "./GraphNodeControls";
import {
  GraphNodeVariantBadge,
  type GraphVersion,
} from "./GraphNodeVariantBadge";

export const graphNodeTypes = {
  idea: { label: "Idea", width: 320, icon: Lightbulb },
  story: { label: "Story", width: 320, icon: BookOpen },
  script: { label: "Script", width: 320, icon: FileText },
  scene: { label: "Scene", width: 336, icon: Clapperboard },
  storyboard: { label: "Storyboard", width: 336, icon: PanelsTopLeft },
  shot: { label: "Shot", width: 336, icon: Camera },
  previs: { label: "Previs", width: 336, icon: Box },
  motionTake: { label: "Motion Take", width: 336, icon: Clapperboard },
  motion: { label: "Motion", width: 336, icon: Layers },
  take: { label: "Video Take", width: 336, icon: Film },
  asset: { label: "Asset", width: 300, icon: Image },
  mood: { label: "Mood", width: 280, icon: AudioLines },
  look: { label: "Visual Look", width: 280, icon: Palette },
  voice: { label: "Voice", width: 320, icon: AudioLines },
  voiceTake: { label: "Voice Take", width: 296, icon: Volume2 },
  sound: { label: "Sound", width: 280, icon: Volume2 },
  effect: { label: "Effect", width: 280, icon: Layers },
  vfx: { label: "VFX / Motion", width: 336, icon: Sparkles },
  workingCut: { label: "Video", width: 336, icon: Scissors },
  export: { label: "Export", width: 336, icon: Download },
} as const;

export type GraphNodeKind = keyof typeof graphNodeTypes;

/** Resolves any stage name or node type string to a canonical GraphNodeKind */
export function resolveNodeKind(
  stageOrKind?: string,
  nodeType?: string,
): GraphNodeKind {
  if (nodeType === "direction.mood") return "mood";
  if (nodeType === "direction.look") return "look";
  if (nodeType === "gen.voice") return "voice";
  if (nodeType === "source.voice") return "voiceTake";
  if (nodeType === "source.audio" || nodeType === "assembly.sound") return "sound";
  if (nodeType === "source.motion") return "motionTake";
  if (nodeType === "editor.motion") return "motion";
  if (nodeType === "sink.export") return "export";

  switch (stageOrKind) {
    case "ideation":
    case "idea":
      return "idea";
    case "story":
      return "story";
    case "script":
      return "script";
    case "scene":
      return "scene";
    case "storyboard":
      return "storyboard";
    case "shot":
      return "shot";
    case "previs":
      return "previs";
    case "motion_take":
    case "motionTake":
      return "motionTake";
    case "motion":
      return "motion";
    case "footage":
    case "take":
      return "take";
    case "assets":
    case "asset":
      return "asset";
    case "taste":
    case "look":
      return "look";
    case "mood":
      return "mood";
    case "voice":
      return "voice";
    case "voice_take":
    case "voiceTake":
      return "voiceTake";
    case "sound":
      return "sound";
    case "vfx":
    case "effect":
      return "vfx";
    case "assembly":
    case "render":
    case "workingCut":
      return "workingCut";
    case "export":
      return "export";
    default:
      return (stageOrKind as GraphNodeKind) in graphNodeTypes
        ? (stageOrKind as GraphNodeKind)
        : "workingCut";
  }
}

export interface GraphNodeCardProps {
  kind?: GraphNodeKind;
  stage?: string;
  type?: string;
  title: string;
  sceneCode?: string;
  sceneId?: string;
  versionLabel?: string;
  colorTag?: VersionNode["colorTag"];
  onColorTag?: (color: VersionNode["colorTag"]) => void;

  // Status badges
  isMasterAnchor?: boolean;
  isActiveCut?: boolean;
  isHudOpen?: boolean;
  headerExtra?: ReactNode;

  // Variants
  hasVariants?: boolean;
  isActiveVariant?: boolean;
  onActivateVariant?: () => void;
  versions?: readonly GraphVersion[];
  onSelectVersion?: (id: string) => void;
  variantBadge?: ReactNode;

  // Stale invalidation
  isStale?: boolean;
  staleReason?: string;
  onResyncStale?: () => void;

  // Job label
  jobLabel?: string;

  // Interaction & Visual States
  selected?: boolean;
  isDimmed?: boolean;
  isDragOver?: boolean;
  width?: number;
  className?: string;
  style?: CSSProperties;
  onSelect?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onBranch?: () => void;

  // Inline renaming
  isEditingTitle?: boolean;
  titleDraft?: string;
  onChangeTitleDraft?: (title: string) => void;
  onStartRename?: () => void;
  onCommitRename?: () => void;
  onCancelRename?: () => void;

  // Drag-and-drop
  onDragOver?: (event: React.DragEvent) => void;
  onDragLeave?: (event: React.DragEvent) => void;
  onDrop?: (event: React.DragEvent) => void;

  // Content Slots
  summary?: ReactNode;
  titleExtra?: ReactNode;
  body?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  ports?: ReactNode;
  resizeControls?: ReactNode;
}

export function GraphNodeCard({
  kind,
  stage,
  type,
  title,
  sceneCode,
  sceneId,
  versionLabel,
  colorTag,
  onColorTag,
  isMasterAnchor,
  isActiveCut,
  isHudOpen,
  headerExtra,
  titleExtra,
  hasVariants,
  isActiveVariant,
  onActivateVariant,
  versions,
  onSelectVersion,
  variantBadge,
  isStale,
  staleReason,
  onResyncStale,
  jobLabel,
  selected,
  isDimmed,
  isDragOver,
  width,
  className,
  style,
  onSelect,
  onEdit,
  onDelete,
  onBranch,
  isEditingTitle,
  titleDraft,
  onChangeTitleDraft,
  onStartRename,
  onCommitRename,
  onCancelRename,
  onDragOver,
  onDragLeave,
  onDrop,
  summary,
  body,
  footer,
  children,
  actions,
  ports,
  resizeControls,
}: GraphNodeCardProps) {
  const resolvedKind = kind ?? resolveNodeKind(stage, type);
  const config = graphNodeTypes[resolvedKind] ?? graphNodeTypes.workingCut;
  const Icon = config.icon;
  const label = config.label;
  const tagColor = graphColor(colorTag);
  const asciiAppearance = useNodeAsciiAppearance();
  const isIdeaNode = resolvedKind === "idea";
  const isStoryNode = resolvedKind === "story";
  const isScriptNode = resolvedKind === "script";
  const isSceneNode = resolvedKind === "scene";
  const isStoryboardNode = resolvedKind === "storyboard";
  const isShotNode = resolvedKind === "shot";
  const isPrevisNode = resolvedKind === "previs";
  const isTakeNode = resolvedKind === "take" || stage === "footage";
  const isVfxNode = resolvedKind === "vfx" || stage === "vfx";
  const isAssemblyNode = resolvedKind === "workingCut" || stage === "assembly";
  const isMotionTakeNode = resolvedKind === "motionTake" || stage === "motion_take" || type === "source.motion";
  const isMotionNode = resolvedKind === "motion" || stage === "motion" || type === "editor.motion";
  const isExportNode = resolvedKind === "export" || stage === "export" || type === "sink.export";
  const isAssetNode = resolvedKind === "asset" || stage === "assets";
  const isDirectionNode = resolvedKind === "mood" || resolvedKind === "look" || Boolean(type?.startsWith("direction."));
  const isVoiceNode = resolvedKind === "voice" || type === "gen.voice";
  const isVoiceTakeNode = resolvedKind === "voiceTake" || type === "source.voice";
  const isSoundNode = resolvedKind === "sound" || stage === "sound" || type === "source.audio" || type === "assembly.sound";
  const isModernNode = isIdeaNode || isStoryNode || isScriptNode || isSceneNode || isStoryboardNode || isShotNode || isPrevisNode || isTakeNode || isVfxNode || isAssemblyNode || isMotionTakeNode || isMotionNode || isExportNode || isAssetNode || isDirectionNode || isVoiceNode || isVoiceTakeNode || isSoundNode;

  const getBorderClass = () => {
    if (isIdeaNode) {
      if (selected)
        return "border-amber-400/80 ring-2 ring-amber-400/40 shadow-[0_0_24px_rgba(251,191,36,0.18)]";
      if (isActiveVariant)
        return "border-amber-400/60 ring-1 ring-amber-400/30 shadow-[0_0_16px_rgba(251,191,36,0.16)]";
      return "border-white/[0.08] hover:border-white/20";
    }
    if (isStoryNode) {
      if (selected)
        return "border-sky-400/80 ring-2 ring-sky-400/40 shadow-[0_0_24px_rgba(56,189,248,0.22)]";
      if (isActiveVariant)
        return "border-sky-400/60 ring-1 ring-sky-400/30 shadow-[0_0_16px_rgba(56,189,248,0.16)]";
      return "border-white/[0.08] hover:border-white/20";
    }
    if (isScriptNode) {
      if (selected)
        return "border-emerald-400/80 ring-2 ring-emerald-400/40 shadow-[0_0_24px_rgba(52,211,153,0.22)]";
      if (isActiveVariant)
        return "border-emerald-400/60 ring-1 ring-emerald-400/30 shadow-[0_0_16px_rgba(52,211,153,0.16)]";
      return "border-white/[0.08] hover:border-white/20";
    }
    if (isSceneNode) {
      if (selected)
        return "border-purple-400/80 ring-2 ring-purple-400/40 shadow-[0_0_24px_rgba(168,85,247,0.22)]";
      if (isActiveVariant)
        return "border-purple-400/60 ring-1 ring-purple-400/30 shadow-[0_0_16px_rgba(168,85,247,0.16)]";
      return "border-white/[0.08] hover:border-white/20";
    }
    if (isStoryboardNode) {
      if (selected)
        return "border-blue-400/80 ring-2 ring-blue-400/40 shadow-[0_0_24px_rgba(96,165,250,0.25)]";
      if (isActiveVariant)
        return "border-blue-400/60 ring-1 ring-blue-400/30 shadow-[0_0_16px_rgba(96,165,250,0.18)]";
      return "border-white/[0.08] hover:border-white/20";
    }
    if (isShotNode) {
      if (selected)
        return "border-indigo-400/80 ring-2 ring-indigo-400/50 shadow-[0_0_24px_rgba(99,102,241,0.3)]";
      if (isActiveVariant)
        return "border-indigo-400/60 ring-1 ring-indigo-400/30 shadow-[0_0_16px_rgba(99,102,241,0.2)]";
      return "border-white/[0.08] hover:border-white/20";
    }
    if (isPrevisNode) {
      if (selected)
        return "border-amber-400/80 ring-2 ring-amber-400/50 shadow-[0_0_24px_rgba(245,158,11,0.3)]";
      if (isActiveVariant)
        return "border-amber-400/60 ring-1 ring-amber-400/30 shadow-[0_0_16px_rgba(245,158,11,0.2)]";
      return "border-white/[0.08] hover:border-white/20";
    }
    if (isTakeNode) {
      if (selected)
        return "border-rose-400/80 ring-2 ring-rose-400/50 shadow-[0_0_24px_rgba(244,63,94,0.3)]";
      if (isActiveVariant)
        return "border-rose-400/60 ring-1 ring-rose-400/30 shadow-[0_0_16px_rgba(244,63,94,0.2)]";
      return "border-white/[0.08] hover:border-white/20";
    }
    if (isVfxNode) {
      if (selected)
        return "border-cyan-400/80 ring-2 ring-cyan-400/50 shadow-[0_0_24px_rgba(6,182,212,0.3)]";
      if (isActiveVariant)
        return "border-cyan-400/60 ring-1 ring-cyan-400/30 shadow-[0_0_16px_rgba(6,182,212,0.2)]";
      return "border-white/[0.08] hover:border-white/20";
    }
    if (isAssemblyNode) {
      if (selected)
        return "border-amber-400/90 ring-2 ring-amber-400/50 shadow-[0_0_24px_rgba(245,158,11,0.35)]";
      if (isActiveVariant)
        return "border-amber-400/60 ring-1 ring-amber-400/30 shadow-[0_0_16px_rgba(245,158,11,0.2)]";
      return "border-white/[0.08] hover:border-white/20";
    }
    if (isMotionTakeNode) {
      if (selected) return "border-emerald-400/80 ring-2 ring-emerald-400/50 shadow-[0_0_24px_rgba(16,185,129,0.3)]";
      if (isActiveVariant) return "border-emerald-400/60 ring-1 ring-emerald-400/30 shadow-[0_0_16px_rgba(16,185,129,0.2)]";
      return "border-white/[0.08] hover:border-white/20";
    }
    if (isMotionNode) {
      if (selected) return "border-teal-400/80 ring-2 ring-teal-400/50 shadow-[0_0_24px_rgba(20,184,166,0.3)]";
      if (isActiveVariant) return "border-teal-400/60 ring-1 ring-teal-400/30 shadow-[0_0_16px_rgba(20,184,166,0.2)]";
      return "border-white/[0.08] hover:border-white/20";
    }
    if (isExportNode) {
      if (selected) return "border-violet-400/90 ring-2 ring-violet-400/50 shadow-[0_0_24px_rgba(139,92,246,0.35)]";
      if (isActiveVariant) return "border-violet-400/60 ring-1 ring-violet-400/30 shadow-[0_0_16px_rgba(139,92,246,0.2)]";
      return "border-white/[0.08] hover:border-white/20";
    }
    if (isAssetNode) {
      if (selected) return "border-amber-400/80 ring-2 ring-amber-400/40 shadow-[0_0_24px_rgba(251,191,36,0.2)]";
      if (isActiveVariant) return "border-amber-400/60 ring-1 ring-amber-400/30";
      return "border-white/[0.08] hover:border-white/20";
    }
    if (isDirectionNode) {
      if (selected) return "border-pink-400/80 ring-2 ring-pink-400/40 shadow-[0_0_24px_rgba(244,114,182,0.2)]";
      if (isActiveVariant) return "border-pink-400/60 ring-1 ring-pink-400/30";
      return "border-white/[0.08] hover:border-white/20";
    }
    if (isVoiceNode) {
      if (selected) return "border-cyan-400/80 ring-2 ring-cyan-400/40 shadow-[0_0_24px_rgba(34,211,238,0.2)]";
      if (isActiveVariant) return "border-cyan-400/60 ring-1 ring-cyan-400/30";
      return "border-white/[0.08] hover:border-white/20";
    }
    if (isVoiceTakeNode) {
      if (selected) return "border-sky-400/80 ring-2 ring-sky-400/40 shadow-[0_0_24px_rgba(56,189,248,0.2)]";
      if (isActiveVariant) return "border-sky-400/60 ring-1 ring-sky-400/30";
      return "border-white/[0.08] hover:border-white/20";
    }
    if (isSoundNode) {
      if (selected) return "border-blue-400/80 ring-2 ring-blue-400/40 shadow-[0_0_24px_rgba(96,165,250,0.2)]";
      if (isActiveVariant) return "border-blue-400/60 ring-1 ring-blue-400/30";
      return "border-white/[0.08] hover:border-white/20";
    }
    if (selected)
      return "border-white ring-2 ring-white/70 shadow-lg shadow-white/5";
    if (isActiveVariant)
      return "border-emerald-500/70 ring-1 ring-emerald-500/30";
    if (isActiveCut) return "border-amber-400/90 ring-1 ring-amber-400/40";
    if (isHudOpen) return "border-zinc-400 ring-1 ring-white/20";
    return "border-subtle hover:border-zinc-500/80";
  };

  return (
    <article
      aria-label={title}
      data-node-stage={stage ?? resolvedKind}
      onClick={
        onSelect
          ? (event) => {
              if (
                !(event.target instanceof Element) ||
                event.target.closest(
                  'button, a, input, textarea, select, [role="button"], [contenteditable]',
                )
              ) {
                return;
              }
              onSelect();
            }
          : undefined
      }
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      style={{
        width: width ?? config.width,
        borderInlineStartColor: isModernNode ? undefined : tagColor,
        borderInlineStartWidth: !isModernNode && tagColor ? 3 : undefined,
        ...style,
      }}
      className={cn(
        "group relative overflow-visible rounded-xl border text-text-primary transition-colors duration-150",
        isIdeaNode
          ? "bg-gradient-to-b from-amber-500/10 via-zinc-950/95 to-zinc-950 backdrop-blur-xl shadow-xl"
          : isStoryNode
            ? "bg-gradient-to-b from-sky-500/10 via-zinc-950/95 to-zinc-950 backdrop-blur-xl shadow-xl"
            : isScriptNode
              ? "bg-gradient-to-b from-emerald-500/10 via-zinc-950/95 to-zinc-950 backdrop-blur-xl shadow-xl"
              : isSceneNode
                ? "bg-gradient-to-b from-purple-500/10 via-zinc-950/95 to-zinc-950 backdrop-blur-xl shadow-xl"
                : isStoryboardNode
                  ? "bg-gradient-to-b from-blue-500/10 via-zinc-950/95 to-zinc-950 backdrop-blur-xl shadow-xl"
                  : isShotNode
                    ? "bg-gradient-to-b from-indigo-500/10 via-zinc-950/95 to-zinc-950 backdrop-blur-xl shadow-xl"
                    : isPrevisNode
                      ? "bg-gradient-to-b from-amber-500/10 via-zinc-950/95 to-zinc-950 backdrop-blur-xl shadow-xl"
                      : isTakeNode
                        ? "bg-gradient-to-b from-rose-500/10 via-zinc-950/95 to-zinc-950 backdrop-blur-xl shadow-xl"
                        : isVfxNode
                          ? "bg-gradient-to-b from-cyan-500/10 via-zinc-950/95 to-zinc-950 backdrop-blur-xl shadow-xl"
                          : isAssemblyNode
                            ? "bg-gradient-to-b from-amber-500/15 via-zinc-950/95 to-zinc-950 backdrop-blur-xl shadow-xl"
                            : isMotionTakeNode
                              ? "bg-gradient-to-b from-emerald-500/15 via-zinc-950/95 to-zinc-950 backdrop-blur-xl shadow-xl"
                              : isMotionNode
                                ? "bg-gradient-to-b from-teal-500/15 via-zinc-950/95 to-zinc-950 backdrop-blur-xl shadow-xl"
                                : isExportNode
                                  ? "bg-gradient-to-b from-violet-500/15 via-zinc-950/95 to-zinc-950 backdrop-blur-xl shadow-xl"
                                  : isAssetNode
                                    ? "bg-gradient-to-b from-amber-500/10 via-zinc-950/95 to-zinc-950 backdrop-blur-xl shadow-xl"
                                    : isDirectionNode
                                      ? "bg-gradient-to-b from-pink-500/10 via-zinc-950/95 to-zinc-950 backdrop-blur-xl shadow-xl"
                                      : isVoiceNode
                                        ? "bg-gradient-to-b from-cyan-500/10 via-zinc-950/95 to-zinc-950 backdrop-blur-xl shadow-xl"
                                        : isVoiceTakeNode
                                          ? "bg-gradient-to-b from-sky-500/10 via-zinc-950/95 to-zinc-950 backdrop-blur-xl shadow-xl"
                                          : isSoundNode
                                            ? "bg-gradient-to-b from-blue-500/10 via-zinc-950/95 to-zinc-950 backdrop-blur-xl shadow-xl"
                                            : "bg-surface",
        selected && "graph-card-selected",
        getBorderClass(),
        isDimmed ? "opacity-65 hover:opacity-100" : "opacity-100",
        isDragOver && "ring-2 ring-emerald-400/80 bg-emerald-950/20",
        onSelect && "cursor-grab active:cursor-grabbing",
        className,
      )}
    >
      {resizeControls}

      {/* PHYSICAL STACKED DECK LAYERS (STAGE 5 STORYBOARD & STAGE 8 FOOTAGE PINS 6 & 12) */}
      {isStoryboardNode && (
        <>
          <div className="absolute -top-1.5 inset-x-3 h-3 rounded-t-xl bg-blue-950/60 border-t border-blue-500/20 -z-10 transition-transform group-hover:-top-2" />
          <div className="absolute -top-3 inset-x-6 h-3 rounded-t-xl bg-blue-900/35 border-t border-blue-500/10 -z-20 transition-transform group-hover:-top-3.5" />
        </>
      )}
      {isTakeNode && (
        <>
          <div className="absolute -top-1.5 inset-x-3 h-3 rounded-t-xl bg-rose-950/60 border-t border-rose-500/30 -z-10 transition-transform group-hover:-top-2" />
          <div className="absolute -top-3 inset-x-6 h-3 rounded-t-xl bg-rose-900/35 border-t border-rose-500/20 -z-20 transition-transform group-hover:-top-3.5" />
        </>
      )}

      {/* FULL NODE ASCII ART BACKGROUND (IDEA, STORY, SCRIPT, SCENE & STORYBOARD DESIGN) */}
      {isModernNode && (
        <div
          className="absolute inset-0 overflow-hidden rounded-xl pointer-events-none -z-0 select-none"
          style={{
            "--collection-art-hue": isScriptNode ? 155 : isStoryNode ? 200 : isSceneNode ? 280 : isStoryboardNode ? 220 : isShotNode ? 250 : isPrevisNode ? 45 : isTakeNode ? 345 : isVfxNode ? 190 : isAssemblyNode ? 48 : isMotionTakeNode ? 160 : isMotionNode ? 175 : isExportNode ? 275 : isAssetNode ? 40 : isDirectionNode ? 320 : isVoiceNode ? 195 : isVoiceTakeNode ? 205 : isSoundNode ? 215 : asciiAppearance.hue,
            "--collection-art-saturation": isScriptNode ? "75%" : isStoryNode ? "80%" : isSceneNode ? "80%" : isStoryboardNode ? "80%" : isShotNode ? "80%" : isPrevisNode ? "80%" : isTakeNode ? "85%" : isVfxNode ? "85%" : isAssemblyNode ? "85%" : isMotionTakeNode ? "80%" : isMotionNode ? "80%" : isExportNode ? "85%" : asciiAppearance.saturation,
            "--collection-art-lightness": "55%",
          } as React.CSSProperties}
        >
          <AsciiArt
            appearance={{
              "--welcome-ascii-kind": asciiAppearance.kind,
              "--welcome-ascii-depth": asciiAppearance.depth * 0.75,
              "--welcome-motion": asciiAppearance.motion,
            }}
          />
        </div>
      )}

      {/* CUSTOM OVERRIDE VARIANT BADGE (IF EXPLICITLY PROVIDED) */}
      {variantBadge}

      {/* STAGE HEADER */}
      {isModernNode ? (
        <header className="relative z-10 flex items-center justify-between border-b border-white/[0.08] bg-black/40 backdrop-blur-xs px-3.5 py-2 rounded-t-xl">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider shadow-xs shrink-0",
                isIdeaNode
                  ? "border-amber-400/30 bg-amber-400/15 text-amber-300"
                  : isStoryNode
                    ? "border-sky-400/30 bg-sky-400/15 text-sky-300"
                    : isScriptNode
                      ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                      : isSceneNode
                        ? "border-purple-400/30 bg-purple-400/15 text-purple-300"
                        : isStoryboardNode
                          ? "border-blue-500/30 bg-blue-500/15 text-blue-300"
                          : isShotNode
                            ? "border-indigo-400/30 bg-indigo-500/15 text-indigo-300"
                            : isPrevisNode
                              ? "border-amber-400/30 bg-amber-500/15 text-amber-300"
                              : isTakeNode
                                ? "border-rose-400/30 bg-rose-500/15 text-rose-300"
                                : isVfxNode
                                  ? "border-cyan-400/30 bg-cyan-500/15 text-cyan-300"
                                  : isAssemblyNode
                                    ? "border-amber-400/35 bg-amber-400/15 text-amber-300"
                                    : isMotionTakeNode
                                      ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-300"
                                      : isMotionNode
                                        ? "border-teal-400/35 bg-teal-500/15 text-teal-300"
                                        : isExportNode
                                          ? "border-violet-400/35 bg-violet-500/15 text-violet-300"
                                          : isAssetNode
                                            ? "border-amber-400/30 bg-amber-400/15 text-amber-300"
                                            : isDirectionNode
                                              ? "border-pink-400/30 bg-pink-400/15 text-pink-300"
                                              : "border-blue-400/30 bg-blue-400/15 text-blue-300",
              )}
            >
              {isIdeaNode ? (
                <Lightbulb className="size-3" />
              ) : isStoryNode ? (
                <BookOpen className="size-3" />
              ) : isScriptNode ? (
                <FileText className="size-3" />
              ) : isSceneNode ? (
                <Clapperboard className="size-3" />
              ) : isStoryboardNode ? (
                <PanelsTopLeft className="size-3" />
              ) : isShotNode ? (
                <Camera className="size-3" />
              ) : isPrevisNode ? (
                <Box className="size-3" />
              ) : isTakeNode ? (
                <Film className="size-3" />
              ) : isVfxNode ? (
                <Sparkles className="size-3" />
              ) : isAssemblyNode ? (
                <Star className="size-3" />
              ) : isMotionTakeNode ? (
                <Clapperboard className="size-3" />
              ) : isMotionNode ? (
                <Layers className="size-3" />
              ) : isExportNode ? (
                <Download className="size-3" />
              ) : isAssetNode ? (
                <Image className="size-3" />
              ) : isDirectionNode ? (
                <Palette className="size-3" />
              ) : isVoiceNode ? (
                <AudioLines className="size-3" />
              ) : (
                <Volume2 className="size-3" />
              )}
              <span>{isIdeaNode ? "Idea" : isStoryNode ? "Story" : isScriptNode ? "Script" : isSceneNode ? "Scene" : isStoryboardNode ? "Storyboard" : isShotNode ? "Shot" : isPrevisNode ? "Previs" : isTakeNode ? "Footage" : isVfxNode ? "VFX" : isAssemblyNode ? "Video" : isMotionTakeNode ? "Motion Take" : isMotionNode ? "Motion" : isExportNode ? "Export" : isAssetNode ? "Asset" : isDirectionNode ? "Direction" : isVoiceNode ? "Voice" : isVoiceTakeNode ? "Voice Take" : "Sound"}</span>
            </span>
            {hasVariants && (
              <GraphNodeVariantBadge
                inline
                color={isScriptNode ? "emerald" : isStoryNode ? "sky" : isSceneNode ? "purple" : isStoryboardNode ? "blue" : isShotNode ? "indigo" : isPrevisNode ? "amber" : isTakeNode ? "rose" : isVfxNode ? "cyan" : isAssemblyNode ? "amber" : isMotionTakeNode ? "emerald" : isMotionNode ? "cyan" : isExportNode ? "purple" : "amber"}
                stage={isIdeaNode ? "idea" : isStoryNode ? "story" : isScriptNode ? "script" : isSceneNode ? "scene" : isStoryboardNode ? "storyboard" : isShotNode ? "shot" : isPrevisNode ? "previs" : isTakeNode ? "footage" : isVfxNode ? "vfx" : isAssemblyNode ? "assembly" : isMotionTakeNode ? "motion_take" : isMotionNode ? "motion" : isExportNode ? "export" : "idea"}
                variantLabel={versionLabel}
                isActive={isActiveVariant}
                versions={versions}
                onActivate={onActivateVariant}
                onSelectVersion={onSelectVersion}
              />
            )}
          </div>

          <div
            className="flex items-center gap-1 nodrag nopan"
            onClick={(e) => e.stopPropagation()}
          >
            {onBranch && (
              <button
                type="button"
                onClick={onBranch}
                className={cn(
                  "flex size-6 items-center justify-center rounded-md border border-white/10 bg-white/5 text-zinc-400 transition active:scale-95",
                  isIdeaNode
                    ? "hover:border-amber-400/50 hover:bg-amber-400/20 hover:text-amber-300"
                    : isStoryNode
                      ? "hover:border-sky-400/50 hover:bg-sky-400/20 hover:text-sky-300"
                      : isScriptNode
                        ? "hover:border-emerald-400/50 hover:bg-emerald-400/20 hover:text-emerald-300"
                        : isSceneNode
                          ? "hover:border-purple-400/50 hover:bg-purple-400/20 hover:text-purple-300"
                          : isStoryboardNode
                            ? "hover:border-blue-400/50 hover:bg-blue-400/20 hover:text-blue-300"
                            : isShotNode
                              ? "hover:border-indigo-400/50 hover:bg-indigo-400/20 hover:text-indigo-300"
                              : isPrevisNode
                                ? "hover:border-amber-400/50 hover:bg-amber-400/20 hover:text-amber-300"
                                : isTakeNode
                                  ? "hover:border-rose-400/50 hover:bg-rose-500/20 hover:text-rose-300"
                                  : isVfxNode
                                    ? "hover:border-cyan-400/50 hover:bg-cyan-500/20 hover:text-cyan-300"
                                    : isAssemblyNode
                                      ? "hover:border-amber-400/50 hover:bg-amber-400/20 hover:text-amber-300"
                                      : isMotionTakeNode
                                        ? "hover:border-emerald-400/50 hover:bg-emerald-500/20 hover:text-emerald-300"
                                        : isMotionNode
                                          ? "hover:border-teal-400/50 hover:bg-teal-500/20 hover:text-teal-300"
                                          : isExportNode
                                            ? "hover:border-violet-400/50 hover:bg-violet-500/20 hover:text-violet-300"
                                            : "hover:border-white/30 hover:bg-white/10 hover:text-white",
                )}
                title="Branch variant"
              >
                <GitBranch className="size-3" />
              </button>
            )}
            {onEdit && (
              <button
                type="button"
                onClick={onEdit}
                className={cn(
                  "flex size-6 items-center justify-center rounded-md border transition active:scale-95",
                  isHudOpen
                    ? isIdeaNode
                      ? "border-amber-400/50 bg-amber-400/25 text-amber-300"
                      : isStoryNode
                        ? "border-sky-400/50 bg-sky-400/25 text-sky-300"
                        : isScriptNode
                          ? "border-emerald-400/50 bg-emerald-400/25 text-emerald-300"
                          : isSceneNode
                            ? "border-purple-400/50 bg-purple-400/25 text-purple-300"
                            : isStoryboardNode
                              ? "border-blue-400/50 bg-blue-400/25 text-blue-300"
                              : isShotNode
                                ? "border-indigo-400/50 bg-indigo-400/25 text-indigo-300"
                                : isPrevisNode
                                  ? "border-amber-400/50 bg-amber-400/25 text-amber-300"
                                  : isTakeNode
                                    ? "border-rose-400/50 bg-rose-400/25 text-rose-300"
                                    : isVfxNode
                                      ? "border-cyan-400/50 bg-cyan-400/25 text-cyan-300"
                                      : isAssemblyNode
                                        ? "border-amber-400/50 bg-amber-400/25 text-amber-300"
                                        : isMotionTakeNode
                                          ? "border-emerald-400/50 bg-emerald-400/25 text-emerald-300"
                                          : isMotionNode
                                            ? "border-teal-400/50 bg-teal-400/25 text-teal-300"
                                            : isExportNode
                                              ? "border-violet-400/50 bg-violet-400/25 text-violet-300"
                                              : "border-white/30 bg-white/20 text-white"
                    : "border-white/10 bg-white/5 text-zinc-400 hover:bg-white/15 hover:text-white",
                )}
                title={isHudOpen ? "Close HUD" : "Open HUD"}
              >
                <Sliders className="size-3" />
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={() => {
                  const nodeTypeName = isIdeaNode ? "Idea" : isStoryNode ? "Story" : isScriptNode ? "Script" : isSceneNode ? "Scene" : isStoryboardNode ? "Storyboard" : isShotNode ? "Shot" : isPrevisNode ? "Previs" : isTakeNode ? "Footage" : isVfxNode ? "VFX" : isAssemblyNode ? "Video" : isMotionTakeNode ? "Motion Take" : isMotionNode ? "Motion" : isExportNode ? "Export" : isAssetNode ? "Asset" : isDirectionNode ? "Direction" : "node";
                  if (confirm(`Delete this ${nodeTypeName} node?`)) onDelete();
                }}
                className="flex size-6 items-center justify-center rounded-md border border-white/10 bg-white/5 text-zinc-400 hover:border-red-500/40 hover:bg-red-500/20 hover:text-red-300 transition active:scale-95"
                title="Delete node"
              >
                <Trash2 className="size-3" />
              </button>
            )}
            {headerExtra}
          </div>
        </header>
      ) : (
        <header className="flex items-center justify-between border-b border-subtle px-3 py-2 rounded-t-xl">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex min-w-0 items-center gap-1.5 text-xs text-text-muted shrink-0">
              <Icon aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="truncate text-[11px] font-medium">{label}</span>
            </span>
            {hasVariants && (
              <GraphNodeVariantBadge
                inline
                stage={stage ?? resolvedKind}
                variantLabel={versionLabel}
                isActive={isActiveVariant}
                versions={versions}
                onActivate={onActivateVariant}
                onSelectVersion={onSelectVersion}
              />
            )}
            <GraphNodeHeaderActions
              onEdit={onEdit}
              colorTag={colorTag}
              onColorTag={onColorTag}
            />

            {isMasterAnchor && (
              <span className="inline-flex items-center gap-1 rounded border border-purple-500/30 bg-purple-500/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-wider text-purple-300 uppercase">
                <Star className="size-2.5 fill-purple-300 text-purple-300" />
                ANCHOR
              </span>
            )}
            {isActiveCut && (
              <span className="inline-flex items-center gap-1 rounded border border-amber-400/30 bg-amber-400/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-wider text-amber-300 uppercase">
                <Star className="size-2.5 fill-amber-300 text-amber-300" />
                CUT
              </span>
            )}
            {isHudOpen && (
              <span className="rounded border border-subtle bg-card px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-wider text-text-primary uppercase">
                HUD
              </span>
            )}
            {headerExtra}
          </div>
        </header>
      )}

      {/* SOFT INVALIDATION (STALE FLAGGING) WARNING BAR */}
      {isStale && (
        <div className="flex items-center justify-between border-b border-amber-500/20 bg-amber-500/10 px-3 py-1 font-mono text-[10px] text-amber-300">
          <div className="flex items-center gap-1.5 truncate">
            <AlertTriangle className="size-3 shrink-0 text-amber-400" />
            <span className="truncate">
              {staleReason || "Upstream ancestor modified"}
            </span>
          </div>
          {onResyncStale && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onResyncStale();
              }}
              className="nodrag flex shrink-0 cursor-pointer items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-200 transition hover:bg-amber-500/30 active:scale-95"
              title="Review upstream changes"
            >
              <RotateCw className="size-2.5" />
              <span>Review</span>
            </button>
          )}
        </div>
      )}

      {jobLabel && (
        <p className="border-b border-subtle px-3 py-1 text-xs text-text-muted">
          {jobLabel}
        </p>
      )}

      {/* NODE BODY CONTENT */}
      <div className={cn("p-3 space-y-2.5", isModernNode && "relative z-10")}>
        {/* Title & Version Slug */}
        <div>
          {isEditingTitle ? (
            <div
              className="flex items-center gap-1.5"
              onClick={(e) => e.stopPropagation()}
            >
              <input
                type="text"
                maxLength={20}
                value={titleDraft ?? ""}
                style={{
                  width: `${Math.min(22, Math.max(6, (titleDraft ?? "").length + 2))}ch`,
                }}
                onChange={(e) => onChangeTitleDraft?.(e.target.value.slice(0, 20))}
                onKeyDown={(e) => {
                  if (e.key === "Enter") onCommitRename?.();
                  if (e.key === "Escape") onCancelRename?.();
                }}
                autoFocus
                className={cn(
                  "nodrag max-w-full rounded border px-2 py-1 font-mono text-xs focus:outline-none",
                  isIdeaNode
                    ? "h-7 rounded-md border-amber-400/60 bg-black/90 font-sans text-zinc-100 focus:border-amber-400 focus:ring-1 focus:ring-amber-400/50"
                    : isStoryNode
                      ? "h-7 rounded-md border-sky-400/60 bg-black/90 font-sans text-zinc-100 focus:border-sky-400 focus:ring-1 focus:ring-sky-400/50"
                      : isScriptNode
                        ? "h-7 rounded-md border-emerald-400/60 bg-black/90 font-sans text-zinc-100 focus:border-emerald-400 focus:ring-1 focus:ring-emerald-400/50"
                        : isSceneNode
                          ? "h-7 rounded-md border-purple-400/60 bg-black/90 font-sans text-zinc-100 focus:border-purple-400 focus:ring-1 focus:ring-purple-400/50"
                          : isStoryboardNode
                            ? "h-7 rounded-md border-blue-400/60 bg-black/90 font-sans text-zinc-100 focus:border-blue-400 focus:ring-1 focus:ring-blue-400/50"
                            : isShotNode
                              ? "h-7 rounded-md border-indigo-400/60 bg-black/90 font-sans text-zinc-100 focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400/50"
                              : "border-subtle bg-card text-text-primary focus:border-subtle",
                )}
              />
              <button
                type="button"
                onClick={onCommitRename}
                className={cn(
                  "nodrag flex shrink-0 cursor-pointer items-center justify-center transition active:scale-95",
                  isIdeaNode
                    ? "h-7 w-7 rounded-md bg-amber-400 text-black hover:bg-amber-300 shadow-xs"
                    : isStoryNode
                      ? "h-7 w-7 rounded-md bg-sky-400 text-black hover:bg-sky-300 shadow-xs"
                      : isScriptNode
                        ? "h-7 w-7 rounded-md bg-emerald-400 text-black hover:bg-emerald-300 shadow-xs"
                        : isSceneNode
                          ? "h-7 w-7 rounded-md bg-purple-400 text-black hover:bg-purple-300 shadow-xs"
                          : isStoryboardNode
                            ? "h-7 w-7 rounded-md bg-blue-400 text-black hover:bg-blue-300 shadow-xs"
                            : isShotNode
                              ? "h-7 w-7 rounded-md bg-indigo-500 text-white hover:bg-indigo-400 shadow-xs"
                              : "rounded bg-white p-1 text-black hover:bg-zinc-200",
                )}
                title="Save title"
              >
                <Check
                  className={isModernNode ? "size-3.5 stroke-[2.5]" : "size-3"}
                />
              </button>
            </div>
          ) : isModernNode ? (
            <div className="group/title flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1 min-w-0 flex-1">
                <h3
                  onDoubleClick={onStartRename}
                  className={cn(
                    "min-w-0 truncate text-xs font-bold tracking-tight text-zinc-100 transition cursor-text",
                    isIdeaNode
                      ? "hover:text-amber-200"
                      : isStoryNode
                        ? "hover:text-sky-200"
                        : isScriptNode
                          ? "hover:text-emerald-200"
                          : isSceneNode
                            ? "hover:text-purple-200"
                            : isStoryboardNode
                              ? "hover:text-blue-200"
                              : "hover:text-indigo-200",
                  )}
                  title="Double-click to rename"
                >
                  {title}
                </h3>
                {onStartRename && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onStartRename();
                    }}
                    className="flex size-5 items-center justify-center rounded text-zinc-500 hover:text-zinc-200 hover:bg-white/10 transition shrink-0 opacity-0 group-hover/title:opacity-100 focus:opacity-100"
                    title="Rename title"
                  >
                    <Edit2 className="size-2.5" />
                  </button>
                )}
              </div>
              {titleExtra}
            </div>
          ) : (
            <div className="flex items-baseline justify-between gap-1.5">
              <h3
                className="min-w-0 truncate text-sm font-semibold tracking-tight text-text-primary"
                title={title}
              >
                {title}
              </h3>
              {sceneCode && (
                <span className="shrink-0 rounded-sm bg-hover px-1 font-mono text-[10px] text-text-muted">
                  {sceneCode}
                </span>
              )}
            </div>
          )}

          {sceneId && (
            <div className="mt-1 flex items-center justify-end font-mono text-[9px] uppercase tracking-widest text-text-muted">
              <span>{sceneId}</span>
            </div>
          )}
        </div>

        {summary && <div className="text-xs text-text-muted">{summary}</div>}
        {body}
      </div>

      {/* CARD FOOTER: Edge-to-edge full width border */}
      {(footer || children) && (
        <footer
          className={cn(
            "flex flex-col gap-1.5 border-t px-3 py-2 text-xs leading-relaxed rounded-b-xl",
            isModernNode
              ? "relative z-10 border-white/[0.08] bg-black/45 backdrop-blur-xs min-h-[58px]"
              : "border-subtle bg-card/40",
          )}
        >
          {footer}
          {children}
        </footer>
      )}

      {ports}
      {!isModernNode && actions}
    </article>
  );
}
