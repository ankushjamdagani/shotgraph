import { useEffect, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { cameraInUseOf, camerasHere, planChanges, shotLocation, type PlanFacts } from '../../../../../../server/src/domain/shotCameras';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import type { ShotCamera } from '../../../../../../server/src/services/projectService';
import { ApiError, apiJson } from '../../../../services/api';
import { listWords } from '../../../../services/cameraMoves';
import { projectSaveState } from '../../../../services/projectSaveState';
import { rebasedWrite } from '../../../../services/rebasedWrite';
import { toast } from '../../../../services/toastService';
import type { FilmProject, VersionNode } from '../../../../types';
import { Button } from '../../../ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '../../../ui/dropdown-menu';

const FACT_WORDS: Record<keyof PlanFacts, string> = {
  action: 'action', shotType: 'size', seenFrom: 'viewpoint', lens: 'lens', movement: 'camera move', look: 'look', lookTarget: 'look target', travel: 'travel',
  duration: 'length', notes: 'notes', subjectAssetIds: 'people and things', locationId: 'place',
};

/** "The action and the length changed after camera 2 was made." Nothing when the camera still fits its plan. */
export function planChangeWords(camera: ShotCamera, plan: ShotPlan): string | undefined {
  const changed = planChanges(camera, plan).map((key) => `the ${FACT_WORDS[key]}`);
  if (!changed.length) return undefined;
  const words = listWords(changed);
  return `${words[0].toUpperCase()}${words.slice(1)} changed after camera ${camera.number} was made.`;
}

/** Saves every open draft to the camera it was made for, then asks the server to change the shot's cameras. */
export function useCameraActions({ project, previsId, planId, onUpdateProject, onBusy }: {
  project: FilmProject; previsId: string; planId: string; onUpdateProject: (project: FilmProject) => void; onBusy: (busy: boolean) => void;
}) {
  /** `at` is the Previs when it was made just before and is not on screen yet. */
  return async (path: string, body: object = {}, at = previsId): Promise<{ job?: { id: string } } | undefined> => {
    const drafts = projectSaveState(project.id);
    onBusy(true);
    try {
      if (drafts.hasUnsavedChanges() && (!(await drafts.save(async () => {})) || drafts.hasUnsavedChanges())) {
        toast.warning('Save or discard your changes first.');
        return undefined;
      }
      const result = await rebasedWrite(project.id, (_revision, rebases) =>
        apiJson<{ project: FilmProject; job?: { id: string } }>(
          `/api/projects/${project.id}/nodes/${at}/shots/${encodeURIComponent(planId)}/cameras${path}`,
          { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), errorToast: false, rebases },
        ));
      onUpdateProject(result.project);
      return result;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not change the camera.');
      return undefined;
    } finally {
      onBusy(false);
    }
  };
}

/** Whether the job that makes a camera still runs. A camera left by a job that ended with the server is not shown. */
export function useMaking(projectId: string, jobId: string | undefined): boolean {
  const [state, setState] = useState<{ jobId: string; running: boolean }>();
  useEffect(() => {
    if (!jobId) return;
    const stop = new AbortController();
    let timer: number | undefined;
    const look = async () => {
      try {
        const { job } = await apiJson<{ job: { status: string; error?: string } }>(
          `/api/projects/${projectId}/previs-batch/${jobId}`, { errorToast: false, signal: stop.signal });
        const running = job.status === 'queued' || job.status === 'running';
        setState({ jobId, running });
        if (job.status === 'failed') toast.error(job.error ?? 'The camera could not be made.');
        if (!running) return;
      } catch (error) {
        if (stop.signal.aborted) return;
        if (error instanceof ApiError && error.status === 404) return setState({ jobId, running: false });
      }
      timer = window.setTimeout(() => void look(), 1500);
    };
    void look();
    return () => { stop.abort(); window.clearTimeout(timer); };
  }, [projectId, jobId]);
  return Boolean(jobId && state?.jobId === jobId && state.running);
}

/** Which of the shot's cameras is open, and the way to the others. */
export function CameraBar({ project, node, planId, disabled, act }: {
  project: FilmProject; node: VersionNode; planId: string; disabled: boolean; act: ReturnType<typeof useCameraActions>;
}) {
  const shot = node.previsShots?.[planId];
  const location = shotLocation(project, node, planId);
  const here = camerasHere(shot, location);
  const inUse = cameraInUseOf(project, node, planId);
  const reserved = shot?.cameras.find(({ making }) => making);
  const making = useMaking(project.id, reserved?.making);
  const placeName = (id: string | undefined) => project.assets?.[id ?? '']?.name ?? 'another place';
  const elsewhere = (shot?.cameras ?? []).filter((camera) => !camera.making && !here.includes(camera));
  const index = here.findIndex(({ id }) => id === inUse?.id);
  if (!shot?.cameras.length || (!here.length && !elsewhere.length && !making)) return null;
  const use = (camera: ShotCamera | undefined) => { if (camera && camera.id !== inUse?.id) void act(`/${camera.id}/use`); };
  // Numbers are never used again, so after a deletion they can run past the count.
  const inOrder = here.every(({ number }, i) => number === i + 1);
  const title = !inUse ? `No camera at ${placeName(location)}` : inOrder ? `Camera ${inUse.number} of ${here.length}` : `Camera ${inUse.number} (${index + 1} of ${here.length})`;
  const approved = here.find(({ id, approvedRehearsal }) => id === shot.approved && approvedRehearsal);
  return (
    <div role="group" aria-label="Cameras of this shot" className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-subtle px-3 py-1.5 text-xs">
      {here.length > 1 && <Button size="sm" variant="ghost" aria-label="Previous camera" disabled={disabled || index <= 0} onClick={() => use(here[index - 1])}><ChevronLeft className="size-4" /></Button>}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="ghost" disabled={disabled}>{title}<ChevronDown className="size-3.5" aria-hidden="true" /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuRadioGroup value={inUse?.id ?? ''} onValueChange={(id) => use(here.find((camera) => camera.id === id))}>
            {[...here, ...elsewhere].sort((a, b) => a.number - b.number).map((camera) => {
              const away = !here.includes(camera);
              return (
                <DropdownMenuRadioItem key={camera.id} value={camera.id} disabled={away} className="data-[disabled]:text-text-muted">
                  Camera {camera.number}
                  <span className="text-xs text-text-muted">{away ? placeName(camera.locationId) : camera.id === approved?.id ? 'Approved' : ''}</span>
                </DropdownMenuRadioItem>
              );
            })}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {here.length > 1 && <Button size="sm" variant="ghost" aria-label="Next camera" disabled={disabled || index < 0 || index >= here.length - 1} onClick={() => use(here[index + 1])}><ChevronRight className="size-4" /></Button>}
      {approved && inUse && approved.id !== inUse.id && <span className="text-text-muted">Camera {approved.number} is approved</span>}
      {making && reserved && <span role="status" className="flex items-center gap-1.5 text-text-secondary"><Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />Making camera {reserved.number}…</span>}
      {inUse && <Button size="sm" variant="ghost" className="ml-auto" disabled={disabled} onClick={() => void act('', { copyOf: inUse.id })}>Try another</Button>}
    </div>
  );
}
