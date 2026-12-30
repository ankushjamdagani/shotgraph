import { Suspense, lazy, useState } from 'react';
import { Loader2, MoreHorizontal, Trash2 } from 'lucide-react';
import { placeFiles, type BuiltPlace } from '../../../../server/src/domain/builtPlace';
import type { FilmProject, ProjectAsset } from '../../types';
import { formatElapsed } from '../activity/projectJobs';
import { useProjectJobs } from '../activity/useProjectJobs';
import { AiActionButton } from '../ai/AiActionButton';
import { setHasPlan } from '../../../../server/src/domain/builtPlace';
import { camerasToLookAt } from '../../../../server/src/domain/setCameras';
import { ExtendSetDialog } from './ExtendSetDialog';
import { openSetCameras } from '../../services/setCameras';
import { textModelEngine, useAiAction } from '../ai/useAiAction';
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
  Textarea,
} from '../ui';
import {
  alsoUsedByText,
  approvedInSet,
  formatPlaceUserList,
  formatVersionKind,
  locationSceneCounts,
  placeButtonsForState,
  placeJobErrorForAsset,
  placeJobForAsset,
  placeJobPhaseForAsset,
  placeUsers,
  setChangeWords,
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
  const { jobs, cancel, refresh } = useProjectJobs(project.id);
  const aiAction = useAiAction(project, 'place.plan');
  const [viewerOpen, setViewerOpen] = useState(false);
  const [renaming, setRenaming] = useState<{ place: BuiltPlace; value: string } | null>(null);
  const [pickingOther, setPickingOther] = useState(false);
  const [deleting, setDeleting] = useState<BuiltPlace | null>(null);
  const [planningOpen, setPlanningOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([asset.id]);
  const [extending, setExtending] = useState(false);
  const [changingOpen, setChangingOpen] = useState(false);
  const [changeText, setChangeText] = useState('');
  const [buildingConfirmOpen, setBuildingConfirmOpen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [hideJobError, setHideJobError] = useState(false);

  const allPlaces = Object.values(project.builtPlaces ?? {});
  const place = asset.builtPlaceId ? project.builtPlaces?.[asset.builtPlaceId] : undefined;
  const otherPlaces = place ? allPlaces.filter((entry) => entry.id !== place.id) : allPlaces;
  const activeJob = placeJobForAsset(jobs, asset);
  const jobPhase = placeJobPhaseForAsset(jobs, asset);
  const jobError = activeJob || hideJobError ? null : placeJobErrorForAsset(jobs, asset);
  const currentVersion = place?.versions.find((v) => v.id === place.versionId);
  const isPlanVersion = currentVersion?.kind === 'plan';
  const hasPlan = setHasPlan(place);
  const buttons = placeButtonsForState({
    versionKind: currentVersion?.kind,
    hasPlan,
    hasActiveJob: Boolean(activeJob),
  });
  const sceneCounts = locationSceneCounts(project);
  const locationAssets = Object.values(project.assets ?? {}).filter((entry) => entry.category === 'environment');

  const runAction = async <T,>(work: Promise<{ ok: boolean; value?: T; message?: string }>): Promise<boolean> => {
    setProblem(null);
    const result = await work;
    if (!result.ok) setProblem(result.message ?? 'The change could not be saved.');
    return result.ok;
  };

  const openPlanDialog = () => {
    setSelectedIds([asset.id]);
    setProblem(null);
    setPlanningOpen(true);
  };

  const confirmPlan = async () => {
    setHideJobError(true);
    const ok = await runAction(
      actions.planPlace({
        assetIds: selectedIds,
        engine: textModelEngine(aiAction.model?.id),
      }),
    );
    if (ok) {
      setPlanningOpen(false);
      setHideJobError(false);
      void refresh();
    }
  };

  const confirmChangePlan = async () => {
    if (!place) return;
    setHideJobError(true);
    const ok = await runAction(
      actions.planPlace({
        assetIds: [asset.id],
        placeId: place.id,
        change: changeText.trim() || undefined,
        engine: textModelEngine(aiAction.model?.id),
      }),
    );
    if (ok) {
      setChangingOpen(false);
      setChangeText('');
      setHideJobError(false);
      void refresh();
    }
  };

  const confirmBuildDetail = async () => {
    if (!place) return;
    setHideJobError(true);
    const ok = await runAction(actions.buildPlace(place.id, { rounds: 4 }));
    if (ok) {
      setBuildingConfirmOpen(false);
      setHideJobError(false);
      void refresh();
    }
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

  const toLookAt = place ? camerasToLookAt(project, place.id).length : 0;
  const affected = place ? setChangeWords(approvedInSet(project, place.id)) : undefined;
  /** A set brought in as a model has no plan, so no camera can be placed in it until it is made again. */
  const makeAgain = async () => {
    if (!place) return;
    setHideJobError(true);
    if (await runAction(actions.planPlace({ assetIds: [asset.id], placeId: place.id, engine: textModelEngine(aiAction.model?.id) }))) {
      setHideJobError(false);
      void refresh();
    }
  };
  const alsoUsedBy = place ? alsoUsedByText(project, place.id, asset.id) : null;

  return (
    <section aria-label="3D set">
      <h3 className="text-sm font-semibold">3D set</h3>
      <div className="mt-2 space-y-2">
        {activeJob && jobPhase && (
          <div className="flex items-center justify-between gap-2 rounded-md border border-subtle bg-card px-3 py-2">
            <div className="min-w-0 text-xs text-text-secondary">
              <p className="flex items-center gap-2 text-text-primary">
                <Loader2 aria-hidden="true" className="size-3.5 shrink-0 animate-spin motion-reduce:animate-none" />
                <span role="status">{jobPhase}</span>
                <span className="tabular-nums text-text-muted">{formatElapsed(activeJob.startedAt)}</span>
              </p>
              <p className="mt-0.5">You can leave this page.</p>
            </div>
            <Button
              size="sm"
              variant="quiet"
              onClick={() => void cancel(activeJob)}
            >
              Cancel
            </Button>
          </div>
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
                {isPlanVersion && (
                  <p className="mt-0.5 text-xs text-text-secondary">Rough: plain boxes, no detail yet</p>
                )}
                {alsoUsedBy && (
                  <p className="mt-0.5 text-xs text-text-secondary">{alsoUsedBy}</p>
                )}
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="quiet" size="icon" disabled={actions.busy} aria-label="3D set options">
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
                              <span className="block text-sm">
                                {formatVersionKind(version)} · {formatVersionDate(version.createdAt)}
                              </span>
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
                  {buttons.showBuildAgainMenu && (
                    <DropdownMenuItem
                      disabled={actions.busy || buttons.disabled}
                      onSelect={() => {
                        setProblem(null);
                        setBuildingConfirmOpen(true);
                      }}
                    >
                      Add detail again
                    </DropdownMenuItem>
                  )}
                  {buttons.showChangePlanMenu && (
                    <DropdownMenuItem
                      disabled={actions.busy || buttons.disabled}
                      onSelect={() => {
                        setProblem(null);
                        setChangingOpen(true);
                      }}
                    >
                      Change the 3D set
                    </DropdownMenuItem>
                  )}
                  {otherPlaces.length > 0 && (
                    <DropdownMenuItem onSelect={() => setPickingOther(true)}>
                      Use another 3D set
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
            {toLookAt > 0 && !activeJob && (
              <div className="mt-2 space-y-2 rounded-md border border-warning/60 p-3 text-xs text-text-secondary">
                <p>The 3D set changed. {toLookAt} approved {toLookAt === 1 ? 'camera waits' : 'cameras wait'} for a look.</p>
                <Button size="sm" variant="secondary" onClick={() => { if (!openSetCameras(place.id)) setProblem('Open Linear to look at its cameras.'); }}>Look at the {toLookAt === 1 ? 'camera' : 'cameras'}</Button>
              </div>
            )}
            {!hasPlan && !activeJob && (
              <div className="mt-2 space-y-2 rounded-md border border-warning/60 p-3 text-xs text-text-secondary">
                <p>This set has no plan, so no camera can be placed in it. Make it again from your script and shots. {affected}</p>
                <AiActionButton action={aiAction} label="Make the 3D set" size="sm" variant="primary" busy={actions.busy} onClick={() => void makeAgain()} />
              </div>
            )}
            {(hasPlan || buttons.showBuildDetail || buttons.showChangePlanInline) && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {buttons.showBuildDetail && (
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={actions.busy || buttons.disabled}
                    onClick={() => {
                      setProblem(null);
                      setBuildingConfirmOpen(true);
                    }}
                  >
                    Add detail
                  </Button>
                )}
                {hasPlan && (
                  <Button size="sm" variant="secondary" disabled={actions.busy || buttons.disabled} onClick={() => { setProblem(null); setExtending(true); }}>
                    Extend
                  </Button>
                )}
                {buttons.showChangePlanInline && (
                  <AiActionButton
                    action={aiAction}
                    label="Change"
                    size="sm"
                    variant="secondary"
                    busy={Boolean(activeJob)}
                    disabled={actions.busy || buttons.disabled}
                    onClick={() => {
                      setProblem(null);
                      setChangingOpen(true);
                    }}
                  />
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {allPlaces.length === 0 && (
              <p className="text-sm text-text-secondary">No 3D set yet.</p>
            )}
            <AiActionButton
              action={aiAction}
              label="Make the 3D set"
              size="sm"
              variant="primary"
              busy={Boolean(activeJob)}
              disabled={actions.busy || Boolean(activeJob)}
              onClick={openPlanDialog}
            />
            {allPlaces.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs text-text-secondary">Use a 3D set from this project</p>
                <PlacePickerList
                  project={project}
                  places={allPlaces}
                  busy={actions.busy}
                  onSelect={(builtPlaceId) => void runAction(actions.patchAsset(asset.id, { builtPlaceId }))}
                  onRequestDelete={(target) => setDeleting(target)}
                />
              </div>
            )}
          </div>
        )}

        {!planningOpen && !changingOpen && (problem ?? jobError) && (
          <p role="alert" className="text-xs text-danger">
            {problem ?? jobError}
            {!problem && !place && <button type="button" className="ml-2 underline" onClick={openPlanDialog}>Retry</button>}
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
            activeJobPhase={jobPhase}
            busy={actions.busy}
            onRebuildPart={async (zoneId, ask) => {
              setHideJobError(true);
              const res = await actions.rebuildPlacePart(place.id, zoneId, { ask });
              if (res.ok) {
                setHideJobError(false);
                void refresh();
              }
              return res;
            }}
            onSetLocked={(locked) => actions.patchPlace(place.id, { locked })}
            onSaveBookmarks={(bookmarks) => actions.patchPlace(place.id, { bookmarks })}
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
                <AlertDialogTitle>Rename 3D set</AlertDialogTitle>
                <div className="mt-4">
                  <Input
                    aria-label="3D set name"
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
            <DialogTitle>Use another 3D set</DialogTitle>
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

      {planningOpen && (
        <Dialog open onOpenChange={(open) => { if (!open && !actions.busy) setPlanningOpen(false); }}>
          <DialogContent className="max-w-md">
            <DialogTitle>Make the 3D set</DialogTitle>
            <p className="mt-2 text-sm text-text-secondary">
              Tick the locations that are part of the same place, such as a street and its sidewalk. They share one set. This can take a while, and you can keep working.
            </p>
            <ul className="mt-4 max-h-60 space-y-2 overflow-y-auto">
              {locationAssets.map((loc) => {
                const count = sceneCounts.get(loc.id) ?? 0;
                const isCurrent = loc.id === asset.id;
                const checked = isCurrent || selectedIds.includes(loc.id);
                const disabled = isCurrent || count === 0;
                return (
                  <li key={loc.id}>
                    <label className="flex items-center justify-between gap-3 rounded-md border border-subtle bg-card px-3 py-2 text-sm">
                      <span className="flex min-w-0 items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={disabled}
                          onChange={(event) => {
                            if (event.target.checked) {
                              setSelectedIds((prev) => (prev.includes(loc.id) ? prev : [...prev, loc.id]));
                            } else {
                              setSelectedIds((prev) => prev.filter((id) => id !== loc.id));
                            }
                          }}
                        />
                        <span className="truncate font-medium text-text-primary">{loc.name}</span>
                      </span>
                      <span className="shrink-0 text-xs text-text-secondary">
                        {count} {count === 1 ? 'scene' : 'scenes'}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
            {problem && <p role="alert" className="mt-3 text-xs text-danger">{problem}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="quiet" disabled={actions.busy} onClick={() => setPlanningOpen(false)}>
                Cancel
              </Button>
              <Button loading={actions.busy} onClick={() => void confirmPlan()}>
                Make the 3D set
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {extending && place && (
        <ExtendSetDialog project={project} placeId={place.id} locationId={asset.id} onClose={() => setExtending(false)} onStarted={() => { setHideJobError(false); void refresh(); }} />
      )}

      {changingOpen && (
        <Dialog open onOpenChange={(open) => { if (!open && !actions.busy) setChangingOpen(false); }}>
          <DialogContent className="max-w-md">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void confirmChangePlan();
              }}
            >
              <DialogTitle>Change the 3D set</DialogTitle>
              {affected && <p className="mt-2 text-sm text-text-secondary">{affected}</p>}
              <div className="mt-4">
                <Textarea
                  aria-label="What should change?"
                  placeholder="What should change?"
                  maxLength={2000}
                  autoFocus
                  value={changeText}
                  disabled={actions.busy}
                  onChange={(event) => setChangeText(event.target.value)}
                />
              </div>
              <p className="mt-2 text-xs text-text-secondary">Leave it empty to follow the latest script and shots.</p>
              {problem && <p role="alert" className="mt-3 text-xs text-danger">{problem}</p>}
              <div className="mt-5 flex justify-end gap-2">
                <Button type="button" variant="quiet" disabled={actions.busy} onClick={() => setChangingOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" loading={actions.busy}>
                  Change
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {buildingConfirmOpen && (
        <AlertDialog open onOpenChange={(open) => { if (!open && !actions.busy) setBuildingConfirmOpen(false); }}>
          <AlertDialogContent>
            <div className="p-7">
              <AlertDialogTitle>Add detail</AlertDialogTitle>
              <AlertDialogDescription>
                Codex builds the set in up to 4 rounds. It takes about 20 minutes and uses your Codex plan. You can keep working.
                {affected && <span className="mt-2 block">{affected}</span>}
              </AlertDialogDescription>
              {problem && <p role="alert" className="mt-3 text-xs text-danger">{problem}</p>}
            </div>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={actions.busy}>Cancel</AlertDialogCancel>
              <Button loading={actions.busy} onClick={() => void confirmBuildDetail()}>
                Add detail
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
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
