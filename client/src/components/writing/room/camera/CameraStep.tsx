import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { cameraInUseOf, shotLocation } from '../../../../../../server/src/domain/shotCameras';
import { apiJson } from '../../../../services/api';
import { createPanelPrevis } from '../../../../services/createPanelPrevis';
import { rebasedWrite } from '../../../../services/rebasedWrite';
import { toast } from '../../../../services/toastService';
import type { FilmProject, VersionNode } from '../../../../types';
import type { ProjectJob } from '../../../activity/projectJobs';
import { useCameraEditorKey } from '../../../canvas/hud/previs/useCameraDraft';
import { useMaking } from '../../../canvas/hud/previs/CameraBar';
import type { SceneShotEntry } from '../../pipelineFlowModel';
import { CameraEditor, type CameraDial } from './CameraEditor';
import type { LightDraft } from './LightPanel';
import { CameraWaiting } from './CameraWaiting';
import { cameraStepState } from './cameraState';

export interface CameraStepProps {
  project: FilmProject; scene: VersionNode; previs?: VersionNode; shot: SceneShotEntry; planId: string; jobs?: readonly ProjectJob[];
  /** Somebody asked for this shot's camera: it is set up if there is none. One object per opening; nothing when passing by. */
  asked?: object;
  picture: ReactNode; next?: ReactNode;
  onUpdateProject: (project: FilmProject) => void;
  onFlushSave: () => Promise<boolean>;
  onUndo?: () => void; onGoToFrame: () => void; onNoCamera?: () => void; onNeedsCamera: () => Promise<unknown>; onOpenPlace?: (assetId: string) => void; onChangeShot: () => void;
}

/** The Camera step: which of its screens is shown, and what starts when it is opened. */
export function CameraStep({ project, scene, previs, shot, planId, jobs, asked, picture, next, onUpdateProject, onFlushSave, onUndo, onGoToFrame, onNoCamera, onNeedsCamera, onOpenPlace, onChangeShot }: CameraStepProps) {
  const plans = useMemo(() => scene.shotList ?? [], [scene.shotList]);
  const state = cameraStepState({ project, scene, previs, shot, jobs });
  const [dial, setDial] = useState<CameraDial>('close');
  const [mine, setMine] = useState<string>();
  const [starting, setStarting] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<{ planId: string; message: string }>();
  // Between the answer and the next look at the list of jobs, the job just started is not on it yet.
  const reserved = previs?.previsShots?.[planId]?.cameras.find(({ making }) => making);
  const running = useMaking(project.id, reserved?.making);

  const locationId = plans.find((plan) => plan.id === planId)?.locationId;
  const inUse = previs && cameraInUseOf(project, previs, planId);
  // The first save makes the camera with the next number, so its editor keeps this key.
  const cameraKey = `${planId}:${inUse?.number ?? (previs?.previsShots?.[planId]?.lastNumber ?? 0) + 1}`;
  const [light, setLight] = useState<LightDraft | null>(null);
  const ownLight = light && light.locationId === locationId && (light.cameraKey === cameraKey || (light.scope === 'all' && light.rig !== null && !inUse?.lightRig)) ? light : null;

  // Two shots opened one after the other share the one that is being made.
  const previsBeingMade = useRef<ReturnType<typeof createPanelPrevis>>(undefined);
  /** The Previs holds the cameras of all shots of the scene, so the first one opened makes it. */
  const withPrevis = async (): Promise<{ project: FilmProject; previsId: string } | undefined> => {
    if (previs) return { project, previsId: previs.id };
    if (!shot.plan) return undefined;
    const first = !previsBeingMade.current;
    previsBeingMade.current ??= createPanelPrevis(project, scene, shot.plan, undefined, project.aspectRatio);
    const made = await previsBeingMade.current.catch((cause: unknown) => { previsBeingMade.current = undefined; throw cause; });
    if (first) onUpdateProject(made.project);
    return { project: made.project, previsId: made.node.id };
  };
  const start = async (then: (previsId: string) => Promise<void>) => {
    if (starting.has(planId)) return;
    setStarting((now) => new Set(now).add(planId));
    setError(undefined);
    try {
      if (!(await onFlushSave())) return;
      const at = await withPrevis();
      if (at) await then(at.previsId);
    } catch (cause) {
      setError({ planId, message: cause instanceof Error ? cause.message : 'The camera could not be set up.' });
    } finally {
      setStarting((now) => new Set([...now].filter((id) => id !== planId)));
    }
  };
  const setUp = () => start(async (previsId) => {
    const result = await rebasedWrite(project.id, (_revision, rebases) => apiJson<{ project: FilmProject }>(
      `/api/projects/${project.id}/nodes/${previsId}/shots/${encodeURIComponent(planId)}/cameras`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ifNone: true }), errorToast: false, rebases }));
    onUpdateProject(result.project);
    // A set that was brought in as a model says nothing about where its walls are, so no camera is placed in it.
    if (!result.project.nodes[previsId]?.previsShots?.[planId]?.cameras.length) throw new Error('No camera can be placed in this 3D set by itself. Set it up yourself.');
  });
  const myself = () => start(async () => setMine(planId));

  // Asked once per opening. A second render, a reload or passing by starts nothing.
  const answered = useRef<object>(undefined);
  const latest = useRef(setUp);
  latest.current = setUp;
  useEffect(() => {
    if (!asked || answered.current === asked) return;
    answered.current = asked;
    if (state.kind === 'not-set-up') void latest.current();
  }, [asked, state.kind]);

  const key = useCameraEditorKey(project, previs ?? scene, plans, planId);
  const jobId = 'jobId' in state ? state.jobId : undefined;
  const cancel = jobId ? () => void apiJson(`/api/projects/${project.id}/jobs/${jobId}/cancel`, { method: 'POST' })
    .catch((cause: unknown) => toast.error(cause instanceof Error ? cause.message : 'It could not be stopped.')) : undefined;
  const waiting = !['ready', 'done', 'plan-changed', 'set-changed'].includes(state.kind);
  const byHand = mine === planId && ['no-set', 'making-set', 'set-failed', 'not-set-up', 'failed'].includes(state.kind);

  if (!previs || (waiting && !byHand)) {
    const shown = waiting && running && ['not-set-up', 'failed'].includes(state.kind) ? { kind: 'setting-up' as const, jobId: reserved?.making } : state;
    const place = 'place' in state ? state.place.locationId : undefined;
    return <CameraWaiting state={shown} action={shot.plan?.action} busy={starting.has(planId)} picture={picture} next={next} error={error?.planId === planId ? error.message : undefined}
      act={{
        setUp: () => void setUp(), myself: () => void myself(), noCamera: onNoCamera, cancel, toFrame: onGoToFrame,
        makeSet: place && onOpenPlace ? () => onOpenPlace(place) : undefined,
        afterAll: () => void onNeedsCamera(),
      }} />;
  }
  return <CameraEditor key={key} project={project} node={previs} scene={scene} plans={plans} planId={planId} dial={dial} onDial={setDial} light={ownLight} cameraKey={cameraKey} onLight={setLight}
    making={running && reserved && shotLocation(project, previs, planId) === reserved.locationId ? `Making camera ${reserved.number}…` : undefined} setChanged={state.kind === 'set-changed'} next={next}
    onUpdateProject={onUpdateProject} onUndo={onUndo} onGoToFrame={onGoToFrame} onNoCamera={onNoCamera} onOpenPlace={onOpenPlace} onChangeShot={onChangeShot} />;
}
