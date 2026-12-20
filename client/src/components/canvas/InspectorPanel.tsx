import React, { useCallback, useEffect, useRef } from "react";
import { ChevronRight, Maximize2, Minimize2, Pin, X } from "lucide-react";
import { IconButton } from "../ui/button";
import { Tooltip } from "../ui/tooltip";
import type { InspectorBreadcrumbItem } from "./inspectorBreadcrumb";

export { inspectorBreadcrumb, type InspectorBreadcrumbItem } from "./inspectorBreadcrumb";

export const INSPECTOR_MIN_WIDTH = 340;
export const INSPECTOR_MAX_WIDTH = 720;
export const INSPECTOR_DEFAULT_WIDTH = 420;
const INSPECTOR_KEY_STEP = 24;

export function clampInspectorWidth(width: number): number {
  if (!Number.isFinite(width)) return INSPECTOR_DEFAULT_WIDTH;
  return Math.min(INSPECTOR_MAX_WIDTH, Math.max(INSPECTOR_MIN_WIDTH, Math.round(width)));
}

export interface InspectorPanelProps {
  width: number;
  onWidthChange: (width: number) => void;
  pinned: boolean;
  onTogglePin: () => void;
  onClose: () => void;
  breadcrumb: InspectorBreadcrumbItem[];
  onOpenAncestor: (id: string) => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  inspectorRef?: React.RefObject<HTMLElement | null>;
  /** Offered for nodes with a full-screen workspace (Previs). Expanded, the panel covers the window. */
  expanded?: boolean;
  onToggleExpanded?: () => void;
}

/**
 * The element that scrolls the inspector's content. HUDs that manage their own
 * scrolling mark an inner container with `data-inspector-scroll`; the deepest
 * marker wins over the panel's own body.
 */
export function inspectorScrollBody(root: HTMLElement | null): HTMLElement | null {
  const bodies = root?.querySelectorAll<HTMLElement>("[data-inspector-scroll]");
  return bodies?.length ? bodies[bodies.length - 1] : null;
}

export function InspectorPanel({
  width,
  onWidthChange,
  pinned,
  onTogglePin,
  onClose,
  breadcrumb,
  onOpenAncestor,
  children,
  footer,
  inspectorRef,
  expanded = false,
  onToggleExpanded,
}: InspectorPanelProps) {
  const dragStateRef = useRef<{ startX: number; startWidth: number } | null>(null);

  const stopDragging = useCallback(() => {
    dragStateRef.current = null;
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
  }, []);

  useEffect(() => {
    const handlePointerMove = (event: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag) return;
      const delta = drag.startX - event.clientX;
      onWidthChange(clampInspectorWidth(drag.startWidth + delta));
    };

    const handlePointerUp = () => {
      if (!dragStateRef.current) return;
      stopDragging();
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
      stopDragging();
    };
  }, [onWidthChange, stopDragging]);

  const handleResizePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    dragStateRef.current = { startX: event.clientX, startWidth: width };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  };

  const handleResizeKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      onWidthChange(clampInspectorWidth(width + INSPECTOR_KEY_STEP));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      onWidthChange(clampInspectorWidth(width - INSPECTOR_KEY_STEP));
    }
  };

  const pinLabel = pinned ? "Unpin panel" : "Pin panel";
  const trail = expanded && ["Previs", "Shot"].includes(breadcrumb.at(-1)?.kindLabel ?? "") ? breadcrumb.slice(-2) : breadcrumb;
  const expandLabel = expanded ? "Exit full screen" : "Open full screen";

  useEffect(() => {
    if (!expanded || !onToggleExpanded) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      // Escape inside a field or an open menu belongs to that control.
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true'], [role='listbox'], [role='menu']")) return;
      const exitPreview = document.querySelector<HTMLButtonElement>("[data-exit-preview]");
      if (exitPreview) {
        event.preventDefault();
        event.stopPropagation();
        exitPreview.click();
        return;
      }
      // First Escape leaves full screen; the canvas's own Escape (close the panel) waits for the next one.
      event.preventDefault();
      onToggleExpanded();
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [expanded, onToggleExpanded]);

  return (
    <aside
      ref={inspectorRef}
      role="region"
      aria-label="Selected node inspector"
      data-expanded={expanded || undefined}
      className={expanded
        ? "studio-inspector fixed inset-0 z-40 flex flex-col bg-surface text-text-primary"
        : "studio-inspector relative flex h-full shrink-0 flex-col border-l border-subtle bg-surface text-text-primary"}
      style={expanded ? undefined : { width }}
    >
      {!expanded && <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize panel"
        aria-valuemin={INSPECTOR_MIN_WIDTH}
        aria-valuemax={INSPECTOR_MAX_WIDTH}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={handleResizePointerDown}
        onKeyDown={handleResizeKeyDown}
        className="group absolute inset-y-0 left-0 z-20 w-[6px] -translate-x-1/2 cursor-col-resize touch-none focus-visible:outline-none"
      >
        <span
          aria-hidden="true"
          className="mx-auto block h-full w-px bg-transparent transition-colors group-hover:bg-focus group-focus-visible:bg-focus"
        />
      </div>}

      <header className="sticky top-0 z-10 flex shrink-0 items-center justify-between gap-2 border-b border-subtle bg-surface px-3 py-2">
        <nav
          aria-label="Node path"
          className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden text-xs"
        >
          {trail.map((item, index) => {
            const isLast = index === trail.length - 1;
            return (
              <React.Fragment key={item.id}>
                {index > 0 ? (
                  <ChevronRight aria-hidden="true" className="size-3 shrink-0 text-text-muted" />
                ) : null}
                {isLast ? (
                  <span
                    className="min-w-0 truncate font-medium text-text-primary"
                    title={item.title}
                  >
                    {item.title}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpenAncestor(item.id)}
                    title={item.title}
                    aria-label={`${item.kindLabel}: ${item.title}`}
                    className="shrink-0 rounded-md px-1 py-0.5 text-text-muted transition-colors hover:bg-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
                  >
                    {item.kindLabel}
                  </button>
                )}
              </React.Fragment>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-1">
          {onToggleExpanded && (
            <Tooltip label={expanded ? `${expandLabel} (Esc)` : expandLabel} side="bottom">
              <IconButton label={expandLabel} size="icon-sm" variant="quiet" aria-pressed={expanded} onClick={onToggleExpanded}>
                {expanded ? <Minimize2 /> : <Maximize2 />}
              </IconButton>
            </Tooltip>
          )}
          {!expanded && <Tooltip label={pinLabel} side="bottom">
            <IconButton
              label={pinLabel}
              size="icon-sm"
              variant={pinned ? "soft" : "quiet"}
              aria-pressed={pinned}
              onClick={onTogglePin}
            >
              <Pin className={pinned ? "fill-current" : undefined} />
            </IconButton>
          </Tooltip>}
          <Tooltip label="Close panel" side="bottom">
            <IconButton
              label="Close panel"
              size="icon-sm"
              variant="quiet"
              onClick={onClose}
            >
              <X />
            </IconButton>
          </Tooltip>
        </div>
      </header>

      <div data-inspector-scroll className="min-h-0 flex-1 overflow-y-auto">
        {children}
      </div>

      {footer ? (
        <div className="shrink-0 border-t border-subtle bg-surface px-3 py-2">
          {footer}
        </div>
      ) : null}
    </aside>
  );
}
