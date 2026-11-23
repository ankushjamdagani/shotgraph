import { Check, ChevronDown } from "lucide-react";
import { cn } from "../../ui/cn";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu";

export interface GraphVersion {
  id: string;
  label: string;
  status?: string;
}

export type VariantBadgeColor =
  | "sky"
  | "amber"
  | "emerald"
  | "purple"
  | "blue"
  | "indigo"
  | "rose"
  | "cyan"
  | "zinc";

const badgeColorStyles: Record<
  VariantBadgeColor,
  {
    activeInline: string;
    activeFloating: string;
    inactiveInline: string;
    inactiveFloating: string;
    check: string;
    buttonHover: string;
  }
> = {
  sky: {
    activeInline:
      "border-sky-400/40 bg-sky-400/15 text-sky-300 ring-1 ring-sky-400/25 shadow-[0_0_8px_rgba(56,189,248,0.18)]",
    activeFloating:
      "border-sky-400/50 bg-zinc-950/90 text-sky-300 shadow-[0_0_12px_rgba(56,189,248,0.22)] ring-1 ring-sky-400/30",
    inactiveInline:
      "group/badge cursor-pointer border border-white/10 bg-white/5 text-zinc-400 hover:border-sky-400/40 hover:bg-sky-400/10 hover:text-sky-200",
    inactiveFloating:
      "group/badge cursor-pointer border border-white/10 bg-zinc-950/85 text-zinc-400 hover:border-sky-400/50 hover:bg-zinc-900 hover:text-zinc-200 shadow-sm",
    check: "text-sky-400",
    buttonHover:
      "hover:border-sky-400 hover:bg-sky-500/20 hover:text-sky-300 group-hover/badge:border-sky-400 group-hover/badge:text-sky-300",
  },
  amber: {
    activeInline:
      "border-amber-400/40 bg-amber-400/15 text-amber-300 ring-1 ring-amber-400/25 shadow-[0_0_8px_rgba(251,191,36,0.18)]",
    activeFloating:
      "border-amber-400/50 bg-zinc-950/90 text-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.22)] ring-1 ring-amber-400/30",
    inactiveInline:
      "group/badge cursor-pointer border border-white/10 bg-white/5 text-zinc-400 hover:border-amber-400/40 hover:bg-amber-400/10 hover:text-amber-200",
    inactiveFloating:
      "group/badge cursor-pointer border border-white/10 bg-zinc-950/85 text-zinc-400 hover:border-amber-400/50 hover:bg-zinc-900 hover:text-zinc-200 shadow-sm",
    check: "text-amber-400",
    buttonHover:
      "hover:border-amber-400 hover:bg-amber-500/20 hover:text-amber-300 group-hover/badge:border-amber-400 group-hover/badge:text-amber-300",
  },
  emerald: {
    activeInline:
      "border-emerald-500/40 bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/25 shadow-[0_0_8px_rgba(16,185,129,0.18)]",
    activeFloating:
      "border-emerald-500/60 bg-zinc-950/90 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.22)] ring-1 ring-emerald-500/30",
    inactiveInline:
      "group/badge cursor-pointer border border-white/10 bg-white/5 text-zinc-400 hover:border-emerald-500/40 hover:bg-white/10 hover:text-zinc-200",
    inactiveFloating:
      "group/badge cursor-pointer border border-white/10 bg-zinc-950/85 text-zinc-400 hover:border-emerald-500/50 hover:bg-zinc-900 hover:text-zinc-200 shadow-sm",
    check: "text-emerald-400",
    buttonHover:
      "hover:border-emerald-400 hover:bg-emerald-500/20 hover:text-emerald-400 group-hover/badge:border-emerald-400 group-hover/badge:text-emerald-400",
  },
  purple: {
    activeInline:
      "border-purple-400/40 bg-purple-400/15 text-purple-300 ring-1 ring-purple-400/25 shadow-[0_0_8px_rgba(192,132,252,0.18)]",
    activeFloating:
      "border-purple-400/50 bg-zinc-950/90 text-purple-300 shadow-[0_0_12px_rgba(192,132,252,0.22)] ring-1 ring-purple-400/30",
    inactiveInline:
      "group/badge cursor-pointer border border-white/10 bg-white/5 text-zinc-400 hover:border-purple-400/40 hover:bg-purple-400/10 hover:text-zinc-200",
    inactiveFloating:
      "group/badge cursor-pointer border border-white/10 bg-zinc-950/85 text-zinc-400 hover:border-purple-400/50 hover:bg-zinc-900 hover:text-zinc-200 shadow-sm",
    check: "text-purple-400",
    buttonHover:
      "hover:border-purple-400 hover:bg-purple-500/20 hover:text-purple-300 group-hover/badge:border-purple-400 group-hover/badge:text-purple-300",
  },
  blue: {
    activeInline:
      "border-blue-400/40 bg-blue-400/15 text-blue-300 ring-1 ring-blue-400/25 shadow-[0_0_8px_rgba(96,165,250,0.18)]",
    activeFloating:
      "border-blue-400/50 bg-zinc-950/90 text-blue-300 shadow-[0_0_12px_rgba(96,165,250,0.22)] ring-1 ring-blue-400/30",
    inactiveInline:
      "group/badge cursor-pointer border border-white/10 bg-white/5 text-zinc-400 hover:border-blue-400/40 hover:bg-blue-400/10 hover:text-zinc-200",
    inactiveFloating:
      "group/badge cursor-pointer border border-white/10 bg-zinc-950/85 text-zinc-400 hover:border-blue-400/50 hover:bg-zinc-900 hover:text-zinc-200 shadow-sm",
    check: "text-blue-400",
    buttonHover:
      "hover:border-blue-400 hover:bg-blue-500/20 hover:text-blue-300 group-hover/badge:border-blue-400 group-hover/badge:text-blue-300",
  },
  indigo: {
    activeInline:
      "border-indigo-400/40 bg-indigo-500/15 text-indigo-300 ring-1 ring-indigo-400/25 shadow-[0_0_8px_rgba(99,102,241,0.18)]",
    activeFloating:
      "border-indigo-400/50 bg-zinc-950/90 text-indigo-300 shadow-[0_0_12px_rgba(99,102,241,0.22)] ring-1 ring-indigo-400/30",
    inactiveInline:
      "group/badge cursor-pointer border border-white/10 bg-white/5 text-zinc-400 hover:border-indigo-400/40 hover:bg-indigo-400/10 hover:text-zinc-200",
    inactiveFloating:
      "group/badge cursor-pointer border border-white/10 bg-zinc-950/85 text-zinc-400 hover:border-indigo-400/50 hover:bg-zinc-900 hover:text-zinc-200 shadow-sm",
    check: "text-indigo-400",
    buttonHover:
      "hover:border-indigo-400 hover:bg-indigo-500/20 hover:text-indigo-300 group-hover/badge:border-indigo-400 group-hover/badge:text-indigo-300",
  },
  rose: {
    activeInline:
      "border-rose-400/40 bg-rose-400/15 text-rose-300 ring-1 ring-rose-400/25 shadow-[0_0_8px_rgba(251,113,133,0.18)]",
    activeFloating:
      "border-rose-400/50 bg-zinc-950/90 text-rose-300 shadow-[0_0_12px_rgba(251,113,133,0.22)] ring-1 ring-rose-400/30",
    inactiveInline:
      "group/badge cursor-pointer border border-white/10 bg-white/5 text-zinc-400 hover:border-rose-400/40 hover:bg-rose-400/10 hover:text-zinc-200",
    inactiveFloating:
      "group/badge cursor-pointer border border-white/10 bg-zinc-950/85 text-zinc-400 hover:border-rose-400/50 hover:bg-zinc-900 hover:text-zinc-200 shadow-sm",
    check: "text-rose-400",
    buttonHover:
      "hover:border-rose-400 hover:bg-rose-500/20 hover:text-rose-300 group-hover/badge:border-rose-400 group-hover/badge:text-rose-300",
  },
  cyan: {
    activeInline:
      "border-cyan-400/40 bg-cyan-400/15 text-cyan-300 ring-1 ring-cyan-400/25 shadow-[0_0_8px_rgba(6,182,212,0.18)]",
    activeFloating:
      "border-cyan-400/50 bg-zinc-950/90 text-cyan-300 shadow-[0_0_12px_rgba(6,182,212,0.22)] ring-1 ring-cyan-400/30",
    inactiveInline:
      "group/badge cursor-pointer border border-white/10 bg-white/5 text-zinc-400 hover:border-cyan-400/40 hover:bg-cyan-400/10 hover:text-cyan-200",
    inactiveFloating:
      "group/badge cursor-pointer border border-white/10 bg-zinc-950/85 text-zinc-400 hover:border-cyan-400/50 hover:bg-zinc-900 hover:text-zinc-200 shadow-sm",
    check: "text-cyan-400",
    buttonHover:
      "hover:border-cyan-400 hover:bg-cyan-500/20 hover:text-cyan-300 group-hover/badge:border-cyan-400 group-hover/badge:text-cyan-300",
  },
  zinc: {
    activeInline:
      "border-white/20 bg-white/10 text-zinc-200 ring-1 ring-white/15 shadow-[0_0_8px_rgba(255,255,255,0.08)]",
    activeFloating:
      "border-white/25 bg-zinc-950/90 text-zinc-200 shadow-sm ring-1 ring-white/20",
    inactiveInline:
      "group/badge cursor-pointer border border-white/10 bg-white/5 text-zinc-400 hover:border-white/20 hover:bg-white/10 hover:text-zinc-200",
    inactiveFloating:
      "group/badge cursor-pointer border border-white/10 bg-zinc-950/85 text-zinc-400 hover:border-white/25 hover:bg-zinc-900 hover:text-zinc-200 shadow-sm",
    check: "text-zinc-200",
    buttonHover:
      "hover:border-white/40 hover:bg-white/10 hover:text-white group-hover/badge:border-white/40 group-hover/badge:text-white",
  },
};

function resolveBadgeColor(
  color?: VariantBadgeColor,
  stage?: string
): VariantBadgeColor {
  if (color && color in badgeColorStyles) return color;
  if (!stage) return "sky";
  switch (stage) {
    case "idea":
    case "ideation":
      return "amber";
    case "story":
      return "sky";
    case "script":
      return "emerald";
    case "scene":
      return "purple";
    case "storyboard":
      return "blue";
    case "shot":
      return "indigo";
    case "previs":
      return "amber";
    case "footage":
    case "take":
      return "rose";
    default:
      return "sky";
  }
}

export interface GraphNodeVariantBadgeProps {
  variantLabel?: string;
  isActive?: boolean;
  inline?: boolean;
  color?: VariantBadgeColor;
  stage?: string;
  versions?: readonly GraphVersion[];
  onActivate?: () => void;
  onSelectVersion?: (id: string) => void;
  className?: string;
}

export function GraphNodeVariantBadge({
  variantLabel = "Variant",
  isActive = false,
  inline = false,
  color,
  stage,
  versions,
  onActivate,
  onSelectVersion,
  className,
}: GraphNodeVariantBadgeProps) {
  const hasMultiple = Boolean(versions && versions.length > 1);
  const resolvedColor = resolveBadgeColor(color, stage);
  const styles = badgeColorStyles[resolvedColor];

  return (
    <div
      aria-label="Variant status"
      className={cn(
        "nodrag nopan inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-[9px] font-medium tracking-wide select-none transition-all duration-200",
        inline
          ? "relative z-10"
          : "absolute -top-3.5 left-3.5 z-30 backdrop-blur-md",
        isActive
          ? inline
            ? styles.activeInline
            : styles.activeFloating
          : inline
          ? styles.inactiveInline
          : styles.inactiveFloating,
        className
      )}
      onClick={
        !isActive && onActivate
          ? (e) => {
              e.stopPropagation();
              onActivate();
            }
          : undefined
      }
      title={
        isActive
          ? "Active variant in pipeline"
          : "Click to set as active variant"
      }
    >
      {/* 1-click Activation Check Button / Indicator (No dot, no visible 'Active' text) */}
      {isActive ? (
        <Check className={cn("size-3 stroke-[2.5] shrink-0", styles.check)} />
      ) : (
        <button
          type="button"
          disabled={isActive}
          aria-label={`Activate ${variantLabel}`}
          onClick={(e) => {
            e.stopPropagation();
            onActivate?.();
          }}
          className={cn(
            "flex size-3.5 items-center justify-center rounded-full border border-zinc-600 text-transparent transition",
            styles.buttonHover
          )}
          title="Click to activate"
        >
          <Check className="size-2.5 stroke-[2.5]" />
        </button>
      )}

      {/* Variant Name & Family Dropdown Trigger */}
      {hasMultiple ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="Choose variant"
              className="flex items-center gap-1 rounded-sm py-0.5 pr-0.5 text-[9.5px] font-semibold tracking-tight outline-none hover:text-white"
              onClick={(e) => e.stopPropagation()}
            >
              <span>{variantLabel}</span>
              <ChevronDown className="size-2.5 opacity-60 hover:opacity-100" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="bottom"
            align="start"
            className="graph-menu nodrag nopan z-[60] min-w-44 border border-white/10 bg-zinc-950/95 backdrop-blur-xl shadow-2xl p-1 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            {versions?.map(({ id, label, status }) => {
              const isItemActive = status === "Active" || status === "active";
              return (
                <DropdownMenuItem
                  key={id}
                  onSelect={() => onSelectVersion?.(id)}
                  className="flex items-center justify-between gap-3 text-xs text-zinc-300 hover:bg-white/10 hover:text-white rounded px-2 py-1.5 cursor-pointer"
                >
                  <span className="truncate">{label}</span>
                  {isItemActive && (
                    <Check className={cn("size-3 shrink-0", styles.check)} />
                  )}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <span className="font-semibold tracking-tight">{variantLabel}</span>
      )}

      {/* Accessible-only text for e2e / screen readers */}
      {isActive && <span className="sr-only">Active</span>}
    </div>
  );
}
