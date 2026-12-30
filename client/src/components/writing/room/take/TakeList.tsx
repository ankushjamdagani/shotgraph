import { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, MoreHorizontal } from 'lucide-react';
import { takeFlag } from '../../../../../../server/src/domain/takeFreshness';
import { isActiveVariant } from '../../../../../../server/src/domain/activeChoices';
import { saveOpenEdits } from '../../../../services/switchVariant';
import { toast } from '../../../../services/toastService';
import { canDelete, deleteVariant, describeDeletion, previewDeletion, renameVariant } from '../../../../services/variants';
import type { FilmProject, VersionNode } from '../../../../types';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle } from '../../../ui/alert-dialog';
import { Button, IconButton } from '../../../ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../../ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger, SheetTitle } from '../../../ui/popover';
import { Still } from '../layout/WhatIsSent';

/** "Take 2 of 3" on the picture, and behind it every take of the shot with what can be done to it. */
export function TakeList({ project, shot, takes, shown, inFilmId, approvedCameraId, nameOf, srcOf, busy, archivedCount, showArchived, onShow, onUse, onArchive, onShowArchived, onUpdateProject }: {
  project: FilmProject; shot: VersionNode; takes: VersionNode[]; shown?: VersionNode; inFilmId?: string; approvedCameraId?: string;
  nameOf: (take: VersionNode) => string; srcOf: (take: VersionNode) => string | undefined; busy: boolean;
  archivedCount: number; showArchived: boolean;
  onShow: (id: string) => void; onUse: (id: string) => void; onArchive: (id: string, archived: boolean) => void; onShowArchived: () => void;
  onUpdateProject: (project: FilmProject) => void;
}) {
  const [open, setOpen] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; name: string }>();
  const [deleting, setDeleting] = useState<{ take: VersionNode; text: string; blocked?: boolean }>();
  const [working, setWorking] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const at = takes.findIndex(({ id }) => id === shown?.id);
  const name = shown ? nameOf(shown) : 'Takes';
  const disabled = busy || working;

  const run = async (work: () => Promise<unknown>) => {
    setWorking(true);
    try {
      if (!(await saveOpenEdits(project.id))) throw new Error('Save the current edit first.');
      await work();
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The take could not be changed.');
      return false;
    } finally { setWorking(false); }
  };
  const taken = renaming && takes.some((take) => take.id !== renaming.id && nameOf(take).toLowerCase() === renaming.name.trim().toLowerCase());
  const finishRename = () => {
    if (!renaming || taken) return;
    const take = project.nodes[renaming.id], to = renaming.name.trim();
    setRenaming(undefined);
    if (take && to && to !== nameOf(take)) void run(async () => onUpdateProject(await renameVariant(project.id, take, to)));
  };
  const askDelete = (take: VersionNode) => run(async () => setDeleting({ take, ...describeDeletion(project, take.id, await previewDeletion(project.id, take.id), {
    active: isActiveVariant(project, take.id) === true,
    nameOf: (id) => project.nodes[id] ? nameOf(project.nodes[id]) : '',
  }) }));

  return <>
    <div role="group" aria-label="Takes of this shot" className="flex h-9 items-center gap-1 rounded-lg border border-subtle bg-surface px-1.5 text-xs max-sm:h-11 max-sm:[&_button]:min-h-11 max-sm:[&_button[aria-label]]:min-w-11 max-sm:text-sm [@container_(min-width:900px)]:absolute [@container_(min-width:900px)]:right-3 [@container_(min-width:900px)]:top-3">
      {takes.length > 1 && <IconButton size="icon-sm" variant="quiet" label="Previous take" disabled={at <= 0} onClick={() => onShow(takes[at - 1].id)}><ChevronLeft /></IconButton>}
      <Popover open={open} onOpenChange={(to) => { if (to || !renaming) setOpen(to); }}>
        <PopoverTrigger className="h-7 max-w-48 truncate rounded px-1.5 font-medium tabular-nums text-text-primary hover:bg-hover focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus">
          {name}{takes.length > 1 && at >= 0 && <span className="text-text-secondary">{/ \d+$/.test(name) ? ` of ${takes.length}` : ` (${at + 1} of ${takes.length})`}</span>}
        </PopoverTrigger>
        <PopoverContent sheet side="bottom" align="end" aria-label="Takes of this shot" className="w-[380px] p-1.5 text-xs" onEscapeKeyDown={(event) => { if (renaming) { event.preventDefault(); setRenaming(undefined); } }}>
          <SheetTitle>Takes</SheetTitle>
          <ul aria-label="Takes" className="overflow-y-auto sm:max-h-[55vh] max-sm:[&_button]:min-h-11 max-sm:[&_button]:min-w-11">
            {takes.map((take) => {
              const seconds = Number(take.artifacts.metadata?.durationSec);
              const inFilm = take.id === inFilmId, src = srcOf(take);
              const made = take.generatedAgainst as { cameraId?: string; cameraNumber?: number } | undefined;
              const facts = [
                take.videoTakeArchived ? 'Archived' : inFilm ? 'In the film' : 'Not in the film',
                ...(Number.isFinite(seconds) && seconds > 0 ? [`${Number(seconds.toFixed(1))}s`] : []),
                ...(made?.cameraNumber && approvedCameraId && made.cameraId !== approvedCameraId ? [`made with camera ${made.cameraNumber}`] : []),
              ].join(', ');
              const old = ['frame_changed', 'camera_changed'].includes(takeFlag(shot, take));
              return <li key={take.id} aria-label={nameOf(take)} className={`flex items-center gap-1 rounded-lg pr-1.5 ${take.id === shown?.id ? 'bg-card' : ''}`}>
                {renaming?.id === take.id ? <span className="min-w-0 flex-1 p-2">
                  <input ref={field} autoFocus aria-label={`Rename ${nameOf(take)}`} aria-invalid={taken} maxLength={100} value={renaming.name} onFocus={(event) => event.target.select()}
                    onChange={(event) => setRenaming({ id: take.id, name: event.target.value })} onBlur={finishRename}
                    onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); finishRename(); } }}
                    className="h-9 w-full rounded-md border border-control bg-surface px-2 text-sm focus:outline-focus" />
                  {taken && <span role="alert" className="text-danger">Choose a different name.</span>}
                </span> : <button type="button" aria-pressed={take.id === shown?.id} onClick={() => onShow(take.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg p-1.5 text-left hover:bg-hover focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-focus">
                  <span className="h-11 w-[78px] shrink-0 overflow-hidden rounded bg-canvas"><Still src={src} className="size-full object-contain" /></span>
                  <span className="min-w-0"><span className="block truncate text-sm font-medium">{nameOf(take)}</span><span className="block text-text-secondary">{facts}</span>{old && <span className="block text-warning">Needs a look</span>}</span>
                </button>}
                {!inFilm && src && !take.videoTakeArchived && <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onUse(take.id)}>Use in the film</Button>}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><IconButton size="icon-sm" variant="quiet" label={`More for ${nameOf(take)}`} disabled={disabled}><MoreHorizontal /></IconButton></DropdownMenuTrigger>
                  <DropdownMenuContent align="end" onCloseAutoFocus={(event) => { if (field.current) event.preventDefault(); }}>
                    <DropdownMenuItem onSelect={() => setRenaming({ id: take.id, name: nameOf(take) })}>Rename</DropdownMenuItem>
                    {src && <DropdownMenuItem asChild><a download href={src}>Download</a></DropdownMenuItem>}
                    <DropdownMenuItem onSelect={() => onArchive(take.id, !take.videoTakeArchived)}>{take.videoTakeArchived ? 'Restore' : 'Archive'}</DropdownMenuItem>
                    {canDelete(take, takes.length) && <DropdownMenuItem onSelect={() => void askDelete(take)}>Delete</DropdownMenuItem>}
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>;
            })}
          </ul>
          {archivedCount > 0 && <Button size="sm" variant="ghost" className="mt-1 w-full justify-start" onClick={onShowArchived}>{showArchived ? 'Hide archived' : 'Archived'} ({archivedCount})</Button>}
        </PopoverContent>
      </Popover>
      {takes.length > 1 && <IconButton size="icon-sm" variant="quiet" label="Next take" disabled={at < 0 || at >= takes.length - 1} onClick={() => onShow(takes[at + 1].id)}><ChevronRight /></IconButton>}
    </div>
    <AlertDialog open={Boolean(deleting)} onOpenChange={(to) => { if (!to) setDeleting(undefined); }}>
      <AlertDialogContent>
        <div className="p-7">
          <AlertDialogTitle>Delete “{deleting && nameOf(deleting.take)}”?</AlertDialogTitle>
          <AlertDialogDescription>{deleting?.text}</AlertDialogDescription>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={working}>{deleting?.blocked ? 'Close' : 'Cancel'}</AlertDialogCancel>
          {deleting && !deleting.blocked && <AlertDialogAction disabled={working} onClick={(event) => {
            event.preventDefault();
            void run(async () => onUpdateProject(await deleteVariant(project.id, deleting.take.id))).then((done) => { if (done) setDeleting(undefined); });
          }}>Delete</AlertDialogAction>}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}
