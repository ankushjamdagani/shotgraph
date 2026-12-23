import { useEffect, useRef, useState } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  Button,
} from '../ui';
import { apiFetch } from '../../services/api';
import { toast } from '../../services/toastService';

export interface DeletableProject {
  id: string;
  name: string;
  path: string;
}
type Removal = 'trash' | 'list';

/** Fired when a removed project is put back, so an open project list can reload. */
export const PROJECT_RESTORED_EVENT = 'studio:project-restored';

const post = (url: string, body: unknown) => apiFetch(url, {
  method: 'POST',
  errorToast: false,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

async function restoreToList(project: DeletableProject) {
  await post('/api/projects/open', { path: project.path });
  window.dispatchEvent(new Event(PROJECT_RESTORED_EVENT));
  toast.success(project.name, 'Project restored');
}

/** The only way to delete a project, from the Projects page and from inside the project. */
export function DeleteProjectDialog({ project, onClose, beforeRemove, onPendingChange, onRemoved }: {
  project: DeletableProject | null;
  onClose(): void;
  /** Runs before the request; throwing keeps the project and shows the message. */
  beforeRemove?(removal: Removal): Promise<void>;
  onPendingChange?(pending: boolean): void;
  onRemoved(project: DeletableProject): void;
}) {
  const [pending, setPending] = useState<Removal | null>(null);
  const [error, setError] = useState('');
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => setError(''), [project?.id]);

  const remove = async (removal: Removal) => {
    if (!project || pending) return;
    setPending(removal);
    setError('');
    onPendingChange?.(true);
    try {
      await beforeRemove?.(removal);
      await post(`/api/projects/${project.id}/remove`, { moveToTrash: removal === 'trash' });
      onClose();
      onRemoved(project);
      if (removal === 'trash') toast.success(project.name, 'Moved to Trash', 6500);
      else toast.success(project.name, 'Removed from list', 10000, { label: 'Undo', onClick: () => restoreToList(project) });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The project could not be deleted. Its files were kept.');
    } finally {
      setPending(null);
      onPendingChange?.(false);
    }
  };

  return (
    <AlertDialog open={!!project} onOpenChange={(open) => { if (!open && !pending) { setError(''); onClose(); } }}>
      <AlertDialogContent
        aria-busy={!!pending}
        // Radix returns focus to an AlertDialogTrigger only, and this dialog is opened from elsewhere.
        onOpenAutoFocus={() => { opener.current = document.activeElement as HTMLElement | null; }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (opener.current?.isConnected) opener.current.focus();
        }}
      >
        <div className="p-7">
          <div className="mb-5 flex size-11 items-center justify-center rounded-thumbnail bg-danger/10 text-danger">
            <Trash2 className="size-5" />
          </div>
          <AlertDialogTitle>Delete “{project?.name}”?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3">
              <p>
                The project folder, footage and assets will move to Finder Trash. You can restore them until Trash is
                emptied.
              </p>
              <p>To keep the files where they are, remove the project from the list instead.</p>
              <p className="break-all font-mono text-xs">{project?.path}</p>
            </div>
          </AlertDialogDescription>
          {error && <p role="alert" className="mt-4 break-words text-sm text-danger">{error}</p>}
        </div>
        <AlertDialogFooter className="flex-wrap">
          <Button variant="quiet" className="-ml-3 mr-auto max-sm:basis-full max-sm:justify-start" disabled={!!pending} onClick={() => { void remove('list'); }}>
            {pending === 'list' && <Loader2 className="animate-spin" />}
            {pending === 'list' ? 'Removing…' : 'Remove from list'}
          </Button>
          <AlertDialogCancel disabled={!!pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={!!pending}
            onClick={(event) => {
              event.preventDefault();
              void remove('trash');
            }}
          >
            {pending === 'trash' ? <Loader2 className="animate-spin" /> : <Trash2 />}
            {pending === 'trash' ? 'Moving to Trash…' : 'Move to Trash'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
