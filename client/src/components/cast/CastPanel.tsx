import { useEffect, useLayoutEffect, useRef } from 'react';
import type { FilmProject } from '../../types';
import { AssetPanel } from '../assets/AssetPanel';

export type CastView =
  | { kind: 'card' | 'editor' | 'studio'; assetId: string }
  | { kind: 'list'; pick?: { sceneNodeId: string; planId: string } }
  | null;

/** Between the panel and whatever it stands beside. */
const GAP = 12;
const WIDTH = { card: 760, list: 760, editor: 760, studio: 760 };

/** The room an open panel takes beside the column. */
export const castPanelSpace = (view: CastView) => (view ? WIDTH[view.kind] + GAP : 0);

/** One place for the card, the full list and the editor: left of the column, over the page. */
export function CastPanel({
  project,
  view,
  onView,
  selectedNodeId,
  onUpdateProject,
  right,
  bottom,
}: {
  project: FilmProject;
  view: NonNullable<CastView>;
  onView: (view: CastView) => void;
  selectedNodeId?: string | null;
  onUpdateProject: (project: FilmProject) => void;
  right: number;
  bottom: number;
}) {
  const panel = useRef<HTMLElement>(null);
  const assetId = view.kind === 'list' ? null : view.assetId;
  const label = (assetId && project.assets?.[assetId]?.name) || 'Cast and places';

  // Focus moves in when it opens and back to the face, or to what opened it, when it closes.
  const current = useRef(assetId);
  current.current = assetId;
  useLayoutEffect(() => {
    const opener = document.activeElement;
    const element = panel.current;
    return () => {
      if (!element?.contains(document.activeElement)) return;
      const face = current.current
        ? document.querySelector<HTMLElement>(`[data-cast-item="${CSS.escape(current.current)}"]`)
        : null;
      (face ?? (opener instanceof HTMLElement && opener.isConnected ? opener : null))?.focus();
    };
  }, []);
  useEffect(() => {
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus({ preventScroll: true });
  }, [view.kind, assetId]);

  // Before the shot room and the stage, which close on Escape too but leave a handled one alone.
  const close = useRef(() => onView(null));
  close.current = () => onView(null);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      if (document.querySelector('[role="menu"],[role="listbox"],[role="dialog"],[role="alertdialog"]')) return;
      event.preventDefault();
      close.current();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  return (
    <section
      ref={panel}
      tabIndex={-1}
      aria-label={label}
      data-art-exclusion
      data-cast-panel={view.kind}
      style={{
        right: right + GAP,
        width: `min(${WIDTH[view.kind]}px, calc(100% - ${right + GAP * 2}px))`,
        maxHeight: `calc(100% - ${bottom + GAP * 2}px)`,
      }}
      className="absolute top-3 z-30 flex flex-col overflow-hidden rounded-2xl text-text-primary shadow-dialog outline-none"
    >
      <AssetPanel
        project={project}
        activeAssetId={assetId}
        selectedNodeId={selectedNodeId}
        onUpdateProject={onUpdateProject}
        onSelectAsset={(id) => onView(id ? { kind: 'studio', assetId: id } : { kind: 'list' })}
        onClose={() => onView(null)}
      />
    </section>
  );
}
