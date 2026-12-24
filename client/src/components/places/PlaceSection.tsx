import { Suspense, lazy, useState } from 'react';
import { MoreHorizontal, Trash2 } from 'lucide-react';
import { placeFiles, type BuiltPlace } from '../../../../server/src/domain/builtPlace';
import type { FilmProject, ProjectAsset } from '../../types';
import { useProjectJobs } from '../activity/useProjectJobs';
import type { CastActions } from '../cast/castApi';
import { mediaUrl } from '../timeline/productionAssembly';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  Input,
} from '../ui';
import {
  alsoUsedByText,
  formatPlaceUserList,
  placeJobPhaseForAsset,
  placeUsers,
} from './placeModel';

const PlaceViewer = lazy(() => import('./PlaceViewer'));

function formatVersionDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function PlacePickerList({
  project,
  places,
  busy,
  onSelect,
  onRequestDelete,
}: {
  project: FilmProject;
  places: BuiltPlace[];
  busy: boolean;
  onSelect: (placeId: string) => void;
  onRequestDelete?: (place: BuiltPlace) => void;
}) {
  return (
    <ul className="space-y-2">
      {places.map((candidate) => {
        const users = placeUsers(project, candidate.id).map((entry) => entry.name);
        const usedText = users.length > 0 ? `Used by ${formatPlaceUserList(users)}` : 'Not used';
        const still = placeFiles(candidate.id, candidate.versionId).still;
        return (
          <li
            key={candidate.id}
            className="flex items-center gap-2 rounded-md border border-subtle bg-card p-1.5"
          >
            <button
              type="button"
              disabled={busy}
              onClick={() => onSelect(candidate.id)}
              className="flex min-w-0 flex-1 items-center gap-3 rounded text-left hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50"
            >
              <img
                src={mediaUrl(project.id, still)}
                alt=""
                loading="lazy"
                draggable={false}
                className="aspect-video w-20 shrink-0 rounded bg-app object-cover"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-text-primary">{candidate.name}</span>
                <span className="block truncate text-xs text-text-secondary">{usedText}</span>
              </span>
            </button>
            {onRequestDelete && users.length === 0 && (
              <Button
                variant="quiet"
                size="icon"
                disabled={busy}
                aria-label={`Delete ${candidate.name}`}
                onClick={() => onRequestDelete(candidate)}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function PlaceSection({
  project,
  asset,
  actions,
}: {
  project: FilmProject;
  asset: ProjectAsset;
  actions: CastActions & { busy: boolean };
}) {
  const { jobs } = useProjectJobs(project.id);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [renaming, setRenaming] = useState<{ place: BuiltPlace; value: string } | null>(null);
  const [pickingOther, setPickingOther] = useState(false);
  const [deleting, setDeleting] = useState<BuiltPlace | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const allPlaces = Object.values(project.builtPlaces ?? {});
  const place = asset.builtPlaceId ? project.builtPlaces?.[asset.builtPlaceId] : undefined;
  const otherPlaces = place ? allPlaces.filter((entry) => entry.id !== place.id) : allPlaces;
  const jobPhase = placeJobPhaseForAsset(jobs, asset, place);

  const runAction = async (work: Promise<{ ok: boolean; message?: string }>): Promise<boolean> => {
    setProblem(null);
    const result = await work;
    if (!result.ok) setProblem(result.message ?? 'The change could not be saved.');
    return result.ok;
  };

  const confirmRename = async () => {
    if (!renaming) return;
    const trimmed = renaming.value.trim();
    if (!trimmed) {
      setProblem('A name is needed.');
      return;
    }
    if (await runAction(actions.patchPlace(renaming.place.id, { name: trimmed }))) {
      setRenaming(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    if (await runAction(actions.deletePlace(deleting.id))) {
      setDeleting(null);
    }
  };

  const alsoUsedBy = place ? alsoUsedByText(project, place.id, asset.id) : null;

  return (
    <section aria-label="3D place">
      <h3 className="text-sm font-semibold">3D place</h3>
      <div className="mt-2 space-y-2">
        {jobPhase && (
          <p role="status" className="text-xs text-text-secondary">
            {jobPhase}
          </p>
        )}

        {place ? (
          <div>
            <button
              type="button"
              aria-label={`Look around ${place.name}`}
              onClick={() => setViewerOpen(true)}
              className="group relative block aspect-video w-full overflow-hidden rounded-md border border-subtle bg-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              <img
                src={mediaUrl(project.id, placeFiles(place.id, place.versionId).still)}
                alt=""
                loading="lazy"
                draggable={false}
                className="size-full object-cover transition-opacity group-hover:opacity-90"
              />
            </button>
            <div className="mt-2 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{place.name}</p>
                {alsoUsedBy && (
                  <p className="mt-0.5 text-xs text-text-secondary">{alsoUsedBy}</p>
                )}
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="quiet" size="icon" disabled={actions.busy} aria-label="3D place options">
                    <MoreHorizontal aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setRenaming({ place, value: place.name })}>
                    Rename
                  </DropdownMenuItem>
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger>Earlier versions</DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      <DropdownMenuRadioGroup
                        value={place.versionId}
                        onValueChange={(versionId) => {
                          if (versionId !== place.versionId) {
                            void runAction(actions.patchPlace(place.id, { versionId }));
                          }
                        }}
                      >
                        {[...place.versions].reverse().map((version) => (
                          <DropdownMenuRadioItem key={version.id} value={version.id}>
                            <span className="min-w-0">
                              <span className="block text-sm">{formatVersionDate(version.createdAt)}</span>
                              {version.note && (
                                <span className="block max-w-52 truncate text-xs text-text-secondary">
                                  {version.note}
                                </span>
                              )}
                            </span>
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                  {otherPlaces.length > 0 && (
                    <DropdownMenuItem onSelect={() => setPickingOther(true)}>
                      Use another 3D place
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={() => void runAction(actions.patchAsset(asset.id, { builtPlaceId: null }))}
                  >
                    Remove from this location
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        ) : allPlaces.length > 0 ? (
          <div className="space-y-2">
            <p className="text-xs text-text-secondary">Use a 3D place from this project</p>
            <PlacePickerList
              project={project}
              places={allPlaces}
              busy={actions.busy}
              onSelect={(builtPlaceId) => void runAction(actions.patchAsset(asset.id, { builtPlaceId }))}
              onRequestDelete={(target) => setDeleting(target)}
            />
          </div>
        ) : (
          <p className="text-sm text-text-secondary">No 3D place yet.</p>
        )}

        {problem && (
          <p role="alert" className="text-xs text-danger">
            {problem}
          </p>
        )}
      </div>

      {viewerOpen && place && (
        <Suspense fallback={null}>
          <PlaceViewer
            open={viewerOpen}
            onOpenChange={setViewerOpen}
            projectId={project.id}
            place={place}
          />
        </Suspense>
      )}

      {renaming && (
        <AlertDialog open onOpenChange={(open) => { if (!open && !actions.busy) setRenaming(null); }}>
          <AlertDialogContent>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void confirmRename();
              }}
            >
              <div className="p-7">
                <AlertDialogTitle>Rename 3D place</AlertDialogTitle>
                <div className="mt-4">
                  <Input
                    aria-label="3D place name"
                    maxLength={120}
                    autoFocus
                    value={renaming.value}
                    disabled={actions.busy}
                    onChange={(event) => setRenaming({ ...renaming, value: event.target.value })}
                  />
                </div>
              </div>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={actions.busy}>Cancel</AlertDialogCancel>
                <Button type="submit" loading={actions.busy}>Rename</Button>
              </AlertDialogFooter>
            </form>
          </AlertDialogContent>
        </AlertDialog>
      )}

      {pickingOther && (
        <Dialog open onOpenChange={(open) => { if (!open && !actions.busy) setPickingOther(false); }}>
          <DialogContent className="max-w-md">
            <DialogTitle>Use another 3D place</DialogTitle>
            <div className="mt-4">
              <PlacePickerList
                project={project}
                places={otherPlaces}
                busy={actions.busy}
                onSelect={async (builtPlaceId) => {
                  if (await runAction(actions.patchAsset(asset.id, { builtPlaceId }))) {
                    setPickingOther(false);
                  }
                }}
              />
            </div>
          </DialogContent>
        </Dialog>
      )}

      {deleting && (
        <AlertDialog open onOpenChange={(open) => { if (!open && !actions.busy) setDeleting(null); }}>
          <AlertDialogContent>
            <div className="p-7">
              <AlertDialogTitle>Delete {deleting.name}?</AlertDialogTitle>
              <AlertDialogDescription>
                Nothing uses it. It moves to the Trash.
              </AlertDialogDescription>
            </div>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={actions.busy}>Cancel</AlertDialogCancel>
              <Button variant="destructive" loading={actions.busy} onClick={() => void confirmDelete()}>
                Delete
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </section>
  );
}
