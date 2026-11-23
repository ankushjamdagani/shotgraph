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

export interface GraphNodeVariantBadgeProps {
  variantLabel?: string;
  isActive?: boolean;
  versions?: readonly GraphVersion[];
  onActivate?: () => void;
  onSelectVersion?: (id: string) => void;
  className?: string;
}

export function GraphNodeVariantBadge({
  variantLabel = "Variant",
  isActive = false,
  versions,
  onActivate,
  onSelectVersion,
  className,
}: GraphNodeVariantBadgeProps) {
  const hasMultiple = Boolean(versions && versions.length > 1);

  return (
    <div
      aria-label="Variant status"
      className={cn(
        "nodrag nopan absolute -top-3.5 left-3 z-30 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-[10px] font-medium tracking-wide shadow-sm select-none transition-all duration-150 backdrop-blur-md",
        isActive
          ? "border border-emerald-500/50 bg-surface/95 text-emerald-300 shadow-emerald-950/40 ring-1 ring-emerald-500/20"
          : "group/badge cursor-pointer border border-subtle bg-surface/90 text-text-muted hover:border-emerald-500/60 hover:bg-surface hover:text-text-primary",
        className,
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
      {/* 1-click Activation Check Button */}
      <button
        type="button"
        disabled={isActive}
        aria-label={isActive ? "Active variant" : `Activate ${variantLabel}`}
        onClick={(e) => {
          e.stopPropagation();
          if (!isActive) onActivate?.();
        }}
        className={cn(
          "flex size-3.5 items-center justify-center rounded-full transition-colors",
          isActive
            ? "bg-emerald-500/20 text-emerald-400"
            : "border border-zinc-600 text-transparent hover:border-emerald-400 hover:bg-emerald-500/10 hover:text-emerald-400 group-hover/badge:border-emerald-400 group-hover/badge:text-emerald-400",
        )}
      >
        <Check className="size-2.5 stroke-[2.5]" />
      </button>

      {/* Variant Name & Family Dropdown Trigger */}
      {hasMultiple ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="Choose variant"
              className="flex items-center gap-1 rounded-sm py-0.5 pr-0.5 text-[10px] font-semibold tracking-tight outline-none hover:text-text-primary"
              onClick={(e) => e.stopPropagation()}
            >
              <span>{variantLabel}</span>
              <ChevronDown className="size-2.5 opacity-60 hover:opacity-100" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="bottom"
            align="start"
            className="graph-menu nodrag nopan z-[60] min-w-44"
            onClick={(e) => e.stopPropagation()}
          >
            {versions?.map(({ id, label, status }) => (
              <DropdownMenuItem
                key={id}
                onSelect={() => onSelectVersion?.(id)}
                className="flex items-center justify-between gap-3 text-xs"
              >
                <span className="truncate">{label}</span>
                {status && (
                  <span className="rounded bg-emerald-500/15 px-1 py-0.5 font-mono text-[9px] font-medium text-emerald-400">
                    {status}
                  </span>
                )}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <span className="font-semibold tracking-tight">
          {variantLabel}
        </span>
      )}

      {isActive && <span className="sr-only">Active</span>}
    </div>
  );
}
