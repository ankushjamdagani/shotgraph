import React, { type CSSProperties, type ReactNode } from "react";
import {
  AlertTriangle,
  AudioLines,
  BookOpen,
  Box,
  Camera,
  Check,
  Clapperboard,
  FileText,
  Film,
  Image,
  Layers,
  Lightbulb,
  Palette,
  PanelsTopLeft,
  RotateCw,
  Scissors,
  Sparkles,
  Star,
  Volume2,
} from "lucide-react";
import type { VersionNode } from "../../../types";
import { cn } from "../../ui/cn";
import { GraphNodeHeaderActions } from "./GraphNodeHeaderActions";
import { graphColor } from "./GraphNodeControls";
import {
  GraphNodeVariantBadge,
  type GraphVersion,
} from "./GraphNodeVariantBadge";

export const graphNodeTypes = {
  idea: { label: "Idea", width: 216, icon: Lightbulb },
  story: { label: "Story", width: 248, icon: BookOpen },
  script: { label: "Script", width: 264, icon: FileText },
  scene: { label: "Scene", width: 232, icon: Clapperboard },
  storyboard: { label: "Storyboard", width: 232, icon: PanelsTopLeft },
  shot: { label: "Shot", width: 200, icon: Camera },
  previs: { label: "Previs", width: 200, icon: Box },
  motionTake: { label: "Motion Take", width: 206, icon: Clapperboard },
  motion: { label: "Motion", width: 206, icon: Layers },
  take: { label: "Video Take", width: 174, icon: Film },
  asset: { label: "Asset", width: 206, icon: Image },
  mood: { label: "Mood", width: 248, icon: AudioLines },
  look: { label: "Visual Look", width: 248, icon: Palette },
  sound: { label: "Sound", width: 176, icon: Volume2 },
  effect: { label: "Effect", width: 184, icon: Layers },
  vfx: { label: "VFX / Motion", width: 184, icon: Sparkles },
  workingCut: { label: "Video", width: 232, icon: Scissors },
} as const;

export type GraphNodeKind = keyof typeof graphNodeTypes;

/** Resolves any stage name or node type string to a canonical GraphNodeKind */
export function resolveNodeKind(
  stageOrKind?: string,
  nodeType?: string,
): GraphNodeKind {
  if (nodeType === "direction.mood") return "mood";
  if (nodeType === "direction.look") return "look";
  if (nodeType === "source.motion") return "motionTake";
  if (nodeType === "editor.motion") return "motion";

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
    case "sound":
      return "sound";
    case "vfx":
    case "effect":
      return "vfx";
    case "assembly":
    case "render":
    case "workingCut":
      return "workingCut";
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

  // Inline renaming
  isEditingTitle?: boolean;
  titleDraft?: string;
  onChangeTitleDraft?: (title: string) => void;
  onCommitRename?: () => void;
  onCancelRename?: () => void;

  // Drag-and-drop
  onDragOver?: (event: React.DragEvent) => void;
  onDragLeave?: (event: React.DragEvent) => void;
  onDrop?: (event: React.DragEvent) => void;

  // Content Slots
  summary?: ReactNode;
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
  isEditingTitle,
  titleDraft,
  onChangeTitleDraft,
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

  const getBorderClass = () => {
    if (selected) return "border-white ring-2 ring-white/70 shadow-lg shadow-white/5";
    if (isActiveVariant) return "border-emerald-500/70 ring-1 ring-emerald-500/30";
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
        borderInlineStartColor: tagColor,
        borderInlineStartWidth: tagColor ? 3 : undefined,
        ...style,
      }}
      className={cn(
        "group relative overflow-visible rounded-xl border bg-surface text-text-primary transition-colors duration-150",
        selected && "graph-card-selected",
        getBorderClass(),
        isDimmed ? "opacity-65 hover:opacity-100" : "opacity-100",
        isDragOver && "ring-2 ring-emerald-400/80 bg-emerald-950/20",
        onSelect && "cursor-grab active:cursor-grabbing",
        className,
      )}
    >
      {resizeControls}

      {/* EXTERNAL VARIANT BADGE (FLOATING OUTSIDE CONTAINER) */}
      {variantBadge ??
        (hasVariants && (
          <GraphNodeVariantBadge
            variantLabel={versionLabel}
            isActive={isActiveVariant}
            versions={versions}
            onActivate={onActivateVariant}
            onSelectVersion={onSelectVersion}
          />
        ))}

      {/* DISCIPLINED GRAPHITE STAGE HEADER */}
      <header className="flex items-center justify-between border-b border-subtle px-3 py-2 rounded-t-xl">
        <span className="flex min-w-0 items-center gap-1.5 text-xs text-text-muted">
          <Icon aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="truncate text-[11px] font-medium">{label}</span>
        </span>

        <div className="ml-2 flex shrink-0 items-center gap-1">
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
      <div className="p-3 space-y-2.5">
        {/* Title & Version Slug */}
        <div>
          {isEditingTitle ? (
            <div
              className="flex items-center gap-1"
              onClick={(e) => e.stopPropagation()}
            >
              <input
                type="text"
                value={titleDraft ?? ""}
                onChange={(e) => onChangeTitleDraft?.(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") onCommitRename?.();
                  if (e.key === "Escape") onCancelRename?.();
                }}
                autoFocus
                className="nodrag w-full rounded border border-subtle bg-card px-2 py-1 font-mono text-xs text-text-primary focus:border-subtle focus:outline-none"
              />
              <button
                type="button"
                onClick={onCommitRename}
                className="nodrag cursor-pointer rounded bg-white p-1 text-black transition hover:bg-zinc-200 active:scale-95"
                title="Save title"
              >
                <Check className="size-3" />
              </button>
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
        <footer className="flex flex-col gap-1.5 border-t border-subtle bg-card/40 px-3 py-2 text-xs leading-relaxed rounded-b-xl">
          {footer}
          {children}
        </footer>
      )}

      {ports}
      {actions}
    </article>
  );
}
