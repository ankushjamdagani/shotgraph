import { Redo2, Undo2 } from 'lucide-react';
import { useEffect } from 'react';
import type { FilmProject } from '../../types';
import { IconButton } from '../ui/button';
import type { ToolHistory } from '../writing/FloatingTools';
import { useProjectUndo } from './useProjectUndo';

/** The undo pair where the side tools are not: in the header of a shot's room and of the node workspace. */
export function UndoButtons({ history }: { history: ToolHistory }) {
  const { undo, redo } = history;
  if (!undo && !redo) return null;
  return (
    <div role="group" aria-label="Undo and redo" className="flex items-center">
      <IconButton size="icon-sm" variant="quiet" label={undo ? `Undo: ${undo.label}` : 'Nothing to undo'} title={undo ? `Undo: ${undo.label}` : 'Nothing to undo'}
        aria-disabled={!undo || undefined} aria-keyshortcuts="Meta+Z Control+Z" className={undo ? undefined : 'opacity-50'} onClick={() => undo?.run()}><Undo2 /></IconButton>
      <IconButton size="icon-sm" variant="quiet" label={redo ? `Redo: ${redo.label}` : 'Nothing to redo'} title={redo ? `Redo: ${redo.label}` : 'Nothing to redo'}
        aria-disabled={!redo || undefined} aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z" className={redo ? undefined : 'opacity-50'} onClick={() => redo?.run()}><Redo2 /></IconButton>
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
