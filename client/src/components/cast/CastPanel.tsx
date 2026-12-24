import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { FilmProject } from '../../types';
import type { PipelineFlowModel } from '../writing/pipelineFlowModel';
import { AssetStudioModal } from '../assets/AssetStudioModal';
import { CastCard } from './CastCard';
import { CastEditor } from './CastEditor';
import { CastFinder, EMPTY_QUERY } from './CastFinder';
import type { CastActions } from './castApi';
import type { CastScope } from './castModel';

export type CastView =
  | { kind: 'card' | 'editor'; assetId: string }
  | { kind: 'studio'; assetId: string; tab?: 'visuals' | 'voice' }
  | { kind: 'list'; pick?: { sceneNodeId: string; planId: string } }
  | null;

/** Between the panel and whatever it stands beside. */
const GAP = 12;
const WIDTH = { card: 384, list: 480, editor: 640, studio: 760 };

/** The room an open panel takes beside the column. */
export const castPanelSpace = (view: CastView) => (view ? WIDTH[view.kind] + GAP : 0);

/** Which view is open. Leaving the editor waits for what was typed there, and stays when that cannot be saved. */
export function useCastView() {
  const [view, setView] = useState<CastView>(null);
  const guard = useRef<(() => Promise<boolean>) | null>(null);
  const goTo = useCallback((next: CastView) => {
    if (!guard.current) return setView(next);
    void guard.current().then((saved) => { if (saved) setView(next); });
  }, []);
  // What was typed, picked and searched for, kept while the panel is closed or shows something else.
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [picks, setPicks] = useState<Record<string, string | undefined>>({});
  const [query, setQuery] = useState(EMPTY_QUERY);
  return { view, goTo, guard, kept: { typed, setTyped, picks, setPicks, query, setQuery } };
}

export interface CastBodyProps {
  project: FilmProject;
  flow: PipelineFlowModel;
  scope: CastScope;
  view: CastView;
  onView: (view: CastView) => void;
  guard: ReturnType<typeof useCastView>['guard'];
  kept: ReturnType<typeof useCastView>['kept'];
  actions: CastActions & { busy: boolean };
  onUpdateProject: (project: FilmProject) => void;
  onOpenShot?: (sceneIndex: number, planId: string | null) => void;
  onHover?: (assetId: string | null) => void;
  /** Nodes has places to drop them on, and no card: its editor opens instead. */
  draggable?: boolean;
}

/** The card, the full list, the editor or the image and voice studio. */
export function CastBody({ project, flow, scope, view, onView, guard, kept, actions, onUpdateProject, onOpenShot, onHover, draggable }: CastBodyProps) {
  const { typed, setTyped, picks, setPicks, query, setQuery } = kept;

  const assetId = view && view.kind !== 'list' ? view.assetId : null;
  const asset = assetId ? project.assets?.[assetId] : undefined;
  const gone = Boolean(assetId && !asset);
  useEffect(() => {
    if (gone) onView(null);
  }, [gone, onView]);
  if (!view || gone) return null;

  const close = () => onView(null);
  if (!asset) {
    return (
      <CastFinder
        project={project}
        flow={flow}
        scope={scope}
        actions={actions}
        query={query}
        onQuery={setQuery}
        pick={view.kind === 'list' ? view.pick : undefined}
        draggable={draggable}
        onHover={onHover}
        onOpen={(id) => onView({ kind: draggable ? 'editor' : 'card', assetId: id })}
        onOpenShot={onOpenShot}
        onClose={close}
      />
    );
  }
  if (view.kind === 'card') {
    return (
      <CastCard
        key={asset.id}
        project={project}
        flow={flow}
        scope={scope}
        asset={asset}
        actions={actions}
        typed={typed[asset.id] ?? ''}
        onTyped={(text) => setTyped((all) => ({ ...all, [asset.id]: text }))}
        pickedId={picks[asset.id]}
        onPick={(variantId) => setPicks((all) => ({ ...all, [asset.id]: variantId }))}
        onOpen={(kind, tab) => onView(kind === 'studio' ? { kind, assetId: asset.id, tab } : { kind, assetId: asset.id })}
        onClose={() => {
          setTyped((all) => ({ ...all, [asset.id]: '' }));
          setPicks((all) => ({ ...all, [asset.id]: undefined }));
          close();
        }}
        onUpdateProject={onUpdateProject}
      />
    );
  }
  if (view.kind === 'studio') {
    return (
      <div className="flex h-[560px] min-h-0 flex-col overflow-hidden border border-subtle bg-surface [border-radius:inherit]">
        <AssetStudioModal
          key={`${asset.id}:${view.tab}`}
          project={project}
          asset={asset}
          initialTab={view.tab}
          actions={actions}
          guard={guard}
          onUpdateProject={onUpdateProject}
          onBack={() => onView({ kind: 'editor', assetId: asset.id })}
          onClose={close}
        />
      </div>
    );
  }
  return (
    <CastEditor
      key={asset.id}
      project={project}
      flow={flow}
      asset={asset}
      actions={actions}
      guard={guard}
      onOpen={onView}
      onBack={() => onView({ kind: 'list' })}
      onClose={close}
      onOpenShot={onOpenShot}
    />
  );
}

/** One place for every view: left of the column, over the page. */
export function CastPanel({ right, top, bottom, ...body }: CastBodyProps & { right: number; top: number; bottom: number }) {
  const { view, project, onView } = body;
  const assetId = view && view.kind !== 'list' ? view.assetId : null;
  if (!view) return null;
  return (
    <Frame
      kind={view.kind}
      assetId={assetId}
      label={(assetId && project.assets?.[assetId]?.name) || 'All cast and places'}
      onClose={() => onView(null)}
      right={right}
      top={top}
      bottom={bottom}
    >
      <CastBody {...body} />
    </Frame>
  );
}

function Frame({
  kind,
  assetId,
  label,
  onClose,
  right,
  top,
  bottom,
  children,
}: {
  kind: keyof typeof WIDTH;
  assetId: string | null;
  label: string;
  onClose: () => void;
  right: number;
  top: number;
  bottom: number;
  children: ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);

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
  }, [kind, assetId]);

  // Before the shot room and the stage, which close on Escape too but leave a handled one alone.
  const close = useRef(onClose);
  close.current = onClose;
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

  const tall = kind === 'list' || kind === 'editor';
  return (
    <section
      ref={panel}
      tabIndex={-1}
      aria-label={label}
      data-art-exclusion
      data-cast-panel={kind}
      style={{
        right: right + GAP,
        top: top + GAP,
        width: `min(${WIDTH[kind]}px, calc(100% - ${right + GAP * 2}px))`,
        [tall ? 'height' : 'maxHeight']: `calc(100% - ${top + bottom + GAP * 2}px)`,
      }}
      className="absolute z-30 flex flex-col overflow-hidden rounded-2xl text-text-primary shadow-dialog outline-none"
    >
      {children}
    </section>
  );
}
