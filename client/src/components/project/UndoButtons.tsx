import { Redo2, Undo2 } from 'lucide-react';
import { useEffect } from 'react';
import type { FilmProject } from '../../types';
import { IconButton } from '../ui/button';
import type { ToolHistory } from '../writing/FloatingTools';
import { useProjectUndo } from './useProjectUndo';

/** The undo pair where the side tools are not: in the header of a shot's room and of the node workspace. */
export function UndoButtons({ history, hideRedo, always = hideRedo, disabledReason }: { history: ToolHistory; hideRedo?: boolean; /** Also with nothing to undo. */ always?: boolean; disabledReason?: string }) {
  const { undo, redo } = history;
  if (!always && !undo && !redo) return null;
  const undoDisabled = !undo || Boolean(disabledReason);
  const undoLabel = undo ? `Undo: ${undo.label}` : 'Nothing to undo';
  return (
    <div role="group" aria-label={hideRedo ? 'Undo' : 'Undo and redo'} className="flex items-center">
      <IconButton size="icon-sm" variant="quiet" label={undoLabel} title={disabledReason ?? undoLabel}
        aria-disabled={undoDisabled || undefined} aria-keyshortcuts={disabledReason ? undefined : 'Meta+Z Control+Z'}
        className={hideRedo ? 'phone:size-11 aria-disabled:opacity-50' : undoDisabled ? 'opacity-50' : undefined} onClick={() => { if (!undoDisabled) undo?.run(); }}><Undo2 /></IconButton>
      {!hideRedo && (
        <IconButton size="icon-sm" variant="quiet" label={redo ? `Redo: ${redo.label}` : 'Nothing to redo'} title={redo ? `Redo: ${redo.label}` : 'Nothing to redo'}
          aria-disabled={!redo || Boolean(disabledReason) || undefined} aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z" className={redo && !disabledReason ? undefined : 'opacity-50'} onClick={() => { if (!disabledReason) redo?.run(); }}><Redo2 /></IconButton>
      )}
    </div>
  );
}

/** The pair with its keys, for a page that has no undo of its own. */
export function ProjectUndo({ project, flush, onUpdate, onBusy }: {
  project: FilmProject;
  flush: () => Promise<boolean>;
  onUpdate: (project: FilmProject) => void;
  onBusy: (busy: boolean) => void;
}) {
  const { history, busy } = useProjectUndo({ project, flush, onUpdate });
  useEffect(() => {
    onBusy(busy);
    return () => onBusy(false);
  }, [busy, onBusy]);
  return <UndoButtons history={history} />;
}
