import { useEffect, useRef, useState } from 'react';
import { Check, MoreHorizontal, Plus } from 'lucide-react';
import { type WritingVariant } from './writingBranches';
import { toast } from '../../services/toastService';
import { IconButton } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '../ui/alert-dialog';

export interface DeletePreview {
  nodes: { id: string; title: string }[];
  sceneIds: string[];
  blocker?: string;
  /** What else changes when it is gone. */
  note?: string;
}

export interface VariantCardsProps {
  stage: 'look' | 'story' | 'script';
  drafts: WritingVariant[];
  current?: WritingVariant;
  busy?: boolean;
  onPick: (draft: WritingVariant) => void;
  onCreate: () => Promise<void>;
  onRename: (draft: WritingVariant, name: string) => Promise<void>;
  onDuplicate: (draft: WritingVariant) => Promise<void>;
  onPreviewDelete: (draft: WritingVariant) => Promise<DeletePreview>;
  onDelete: (draft: WritingVariant) => Promise<void>;
  /** A look is active as soon as it is picked, so it needs neither of these. */
  onActivate?: () => Promise<void>;
  onFlush?: () => Promise<boolean>;
}

export function VariantCards({
  stage,
  drafts,
  current,
  busy = false,
  onPick,
  onCreate,
  onRename,
  onDuplicate,
  onPreviewDelete,
  onDelete,
  onActivate,
  onFlush,
}: VariantCardsProps) {
  const [working, setWorking] = useState(false);
  const disabled = busy || working;

  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const renameInputRef = useRef<HTMLInputElement>(null);
  const suppressCloseFocusRef = useRef(false);
  const committedRenameRef = useRef(false);
  const cancellingRenameRef = useRef(false);

  const [deleteTarget, setDeleteTarget] = useState<{
    draft: WritingVariant;
    preview: DeletePreview;
  } | null>(null);

  useEffect(() => {
    if (!renamingId) return;
    const input = renameInputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, [renamingId]);

  const run = async (task: () => Promise<unknown>) => {
    setWorking(true);
    try {
      await task();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update draft');
    } finally {
      setWorking(false);
    }
  };

  const startRename = (item: WritingVariant) => {
    committedRenameRef.current = false;
    cancellingRenameRef.current = false;
    setRenamingId(item.id);
    setRenameValue(item.name);
  };

  const isDuplicateName = (item: WritingVariant, value: string) => {
    const trimmed = value.trim().toLowerCase();
    return Boolean(trimmed) && drafts.some((d) => d.id !== item.id && d.name.trim().toLowerCase() === trimmed);
  };

  const commitRename = (item: WritingVariant) => {
    if (committedRenameRef.current || cancellingRenameRef.current) return;
    const trimmed = renameValue.trim();
    if (!trimmed || trimmed === item.name) {
      committedRenameRef.current = true;
      setRenamingId(null);
      return;
    }
    if (isDuplicateName(item, trimmed)) return;
    committedRenameRef.current = true;
    setRenamingId(null);
    void run(() => onRename(item, trimmed));
  };

  const startDelete = (item: WritingVariant) =>
    run(async () => {
      const preview = await onPreviewDelete(item);
      setDeleteTarget({ draft: item, preview });
    });

  const story = stage === 'story';
  const kind = stage === 'script' ? 'screenplay' : stage;

  const deleteParts: string[] = [];
  if (deleteTarget) {
    if (story && deleteTarget.draft.scripts.length > 0) {
      const n = deleteTarget.draft.scripts.length;
      deleteParts.push(`${n} ${n === 1 ? 'screenplay' : 'screenplays'}`);
    }
    if (deleteTarget.preview.sceneIds.length > 0) {
      const n = deleteTarget.preview.sceneIds.length;
      deleteParts.push(`${n} ${n === 1 ? 'scene' : 'scenes'}`);
    }
  }
  const deleteDescription = deleteTarget?.preview.blocker
    ? deleteTarget.preview.blocker
    : `${deleteParts.length ? `This also deletes ${deleteParts.join(' and ')}. ` : ''}${deleteTarget?.preview.note ? `${deleteTarget.preview.note} ` : ''}You can restore it from the project’s history.`;

  return (
    <div data-art-exclusion className="relative flex flex-col gap-2">
      <div
        role="group"
        aria-label={{ look: 'Look variants', story: 'Story variants', script: 'Screenplay variants' }[stage]}
        className="flex flex-col gap-1.5"
      >
        <div className="max-h-56 space-y-0.5 overflow-y-auto">
          <button
            type="button"
            disabled={disabled}
            onClick={() => void run(onCreate)}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs font-medium text-text-muted transition-colors duration-fast ease-studio hover:bg-row-hover hover:text-text-primary disabled:opacity-50 focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus"
          >
            <Plus size={13} aria-hidden="true" className="shrink-0" />
            <span>New {kind}</span>
          </button>

          {drafts.map((item) => {
            const chosen = item.id === current?.id;
            const renaming = renamingId === item.id;
            const duplicate = renaming && isDuplicateName(item, renameValue);

            if (renaming) {
              return (
                <div key={item.id} className="px-1 py-0.5">
                  <input
                    ref={renameInputRef}
                    type="text"
                    aria-label={`Rename ${item.name}`}
                    maxLength={100}
                    autoFocus
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitRename(item);
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        cancellingRenameRef.current = true;
                        setRenamingId(null);
                      }
                    }}
                    onBlur={() => {
                      if (cancellingRenameRef.current) {
                        cancellingRenameRef.current = false;
                        return;
                      }
                      commitRename(item);
                    }}
                    className="w-full rounded-md border border-control bg-card px-2 py-1 text-xs text-text-primary outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus"
                  />
                  {duplicate && (
                    <p role="alert" className="mt-1 px-1 text-xs text-warning">
                      Choose a different name.
                    </p>
                  )}
                </div>
              );
            }

            return (
              <div
                key={item.id}
                className={
                  'group/row flex items-center gap-1 rounded-md pr-1 transition-colors duration-fast ease-studio ' +
                  (chosen
                    ? 'bg-card font-medium text-text-primary'
                    : 'text-text-muted hover:bg-row-hover hover:text-text-primary')
                }
              >
                <button
                  type="button"
                  aria-pressed={chosen}
                  aria-label={(stage === 'look' ? 'Use' : 'Open') + ' ' + kind + ' ' + item.name}
                  disabled={disabled}
                  onClick={() => {
                    if (!chosen) onPick(item);
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs disabled:opacity-50 focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus"
                >
                  <span className="flex w-3 shrink-0 items-center justify-center">
                    {item.active ? (
                      <span
                        className="size-1.5 rounded-full bg-success"
                        title="Active"
                        aria-hidden="true"
                      />
                    ) : chosen ? (
                      <Check size={12} className="text-text-primary" aria-hidden="true" />
                    ) : null}
                  </span>
                  {/* Under the name, which would have no room beside it. Nothing is said of an empty one. */}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate" title={item.name}>{item.name}</span>
                    {item.detail && !item.detail.startsWith('0 ') && (
                      <span className="block truncate font-normal text-text-muted">{item.detail}</span>
                    )}
                  </span>
                  {chosen && !item.active && (
                    <span className="shrink-0 rounded bg-hover px-1.5 py-0.5 text-xs font-medium text-text-primary">
                      Preview
                    </span>
                  )}
                </button>

                <DropdownMenu
                  modal={false}
                  open={openMenuId === item.id}
                  onOpenChange={(open) => setOpenMenuId(open ? item.id : null)}
                >
                  <DropdownMenuTrigger asChild>
                    <IconButton
                      label={`Actions for ${item.name}`}
                      variant="ghost"
                      disabled={disabled}
                      className={
                        'size-6 shrink-0 text-text-muted hover:text-text-primary ' +
                        (chosen || openMenuId === item.id
                          ? 'opacity-100'
                          : 'opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 [@media(hover:none)]:opacity-100')
                      }
                    >
                      <MoreHorizontal className="size-3.5" aria-hidden="true" />
                    </IconButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    onCloseAutoFocus={(e) => {
                      if (suppressCloseFocusRef.current) {
                        e.preventDefault();
                        suppressCloseFocusRef.current = false;
                      }
                    }}
                  >
                    <DropdownMenuItem
                      onSelect={() => {
                        suppressCloseFocusRef.current = true;
                        startRename(item);
                      }}
                    >
                      Rename
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void run(() => onDuplicate(item))}>
                      Duplicate
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem destructive onSelect={() => void startDelete(item)}>
                      Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            );
          })}
        </div>

        {current && !current.active && onActivate && (
          <button
            type="button"
            className="h-control-sm w-full rounded-md border border-success/30 bg-success/12 px-2.5 text-center text-xs font-medium text-success transition-colors duration-fast ease-studio hover:bg-success/20 disabled:opacity-50 focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-focus"
            disabled={disabled}
            onClick={() =>
              void run(async () => {
                if (!onFlush || (await onFlush())) await onActivate();
              })
            }
          >
            {story && current.scriptId ? 'Activate story & screenplay' : 'Make active'}
          </button>
        )}
      </div>

      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !working) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <div className="p-7">
            <AlertDialogTitle>Delete “{deleteTarget?.draft.name}”?</AlertDialogTitle>
            <AlertDialogDescription>{deleteDescription}</AlertDialogDescription>
          </div>
          <AlertDialogFooter>
            {deleteTarget?.preview.blocker ? (
              <AlertDialogCancel disabled={working}>Close</AlertDialogCancel>
            ) : (
              <>
                <AlertDialogCancel disabled={working}>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  disabled={working}
                  onClick={(e) => {
                    e.preventDefault();
                    if (!deleteTarget) return;
                    const target = deleteTarget.draft;
                    void run(async () => {
                      await onDelete(target);
                      setDeleteTarget(null);
                    });
                  }}
                >
                  Delete
                </AlertDialogAction>
              </>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
