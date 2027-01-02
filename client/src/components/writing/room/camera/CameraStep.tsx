import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { cameraInUseOf, shotLocation } from '../../../../../../server/src/domain/shotCameras';
import { apiJson } from '../../../../services/api';
import { createPanelPrevis } from '../../../../services/createPanelPrevis';
import { rebasedWrite } from '../../../../services/rebasedWrite';
import { toast } from '../../../../services/toastService';
import type { FilmProject, VersionNode } from '../../../../types';
import type { ProjectJob } from '../../../activity/projectJobs';
import { useCameraEditorKey } from '../../../canvas/hud/previs/useCameraDraft';
import { useSketchFraming } from './useSketchFraming';
import { AiActionButton } from '../../../ai/AiActionButton';
import { useCameraActions, useMaking } from '../../../canvas/hud/previs/CameraBar';
import type { SceneShotEntry } from '../../pipelineFlowModel';
import { CameraEditor } from './CameraEditor';
import type { LightDraft } from './cameraLight';
import { CameraWaiting } from './CameraWaiting';
import { cameraStepState } from './cameraState';
import { startCameras, withMissingSets } from '../../../../services/missingSets';
import { useAiAction } from '../../../ai/useAiAction';
import { placeJobForAsset } from '../../../places/placeModel';

export interface CameraStepProps {
  project: FilmProject; scene: VersionNode; previs?: VersionNode; shot: SceneShotEntry; planId: string; jobs?: readonly ProjectJob[];
  /** Somebody asked for this shot's camera: it is set up if there is none. One object per opening; nothing when passing by. */
  asked?: object;
  picture: ReactNode;
  onUpdateProject: (project: FilmProject) => void;
  onFlushSave: () => Promise<boolean>;
  onUndo?: () => void; onGoToFrame: () => void; onNoCamera?: () => void; onNeedsCamera: () => Promise<unknown>; onChangeShot: () => void;
}

/** The Camera step: which of its screens is shown, and what starts when it is opened. */
export function CameraStep({ project, scene, previs, shot, planId, jobs, asked, picture, onUpdateProject, onFlushSave, onUndo, onGoToFrame, onNoCamera, onNeedsCamera, onChangeShot }: CameraStepProps) {
  const plans = useMemo(() => scene.shotList ?? [], [scene.shotList]);
  const state = cameraStepState({ project, scene, previs, shot, jobs });
  const sets = useAiAction(project, 'place.plan', onUpdateProject);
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
  const makeCamera = async (previsId: string, how: { ifNone: true } | { byHand: true }) => {
    const result = await rebasedWrite(project.id, (_revision, rebases) => apiJson<{ project: FilmProject }>(
      `/api/projects/${project.id}/nodes/${previsId}/shots/${encodeURIComponent(planId)}/cameras`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(how), errorToast: false, rebases }));
    onUpdateProject(result.project);
  };
  /** Makes the sets of `agreed` first. A set without a plan has to be made again before a camera fits in it, so that is asked. */
  const inSets = (agreed: readonly string[]) => startCameras(project.id, scene.id, [planId], sets, agreed);
  const setUp = () => start(async (previsId) => {
    await withMissingSets([], async (agreed) => { await (agreed.length ? inSets(agreed) : makeCamera(previsId, { ifNone: true })); });
  });
  const myself = () => start((previsId) => makeCamera(previsId, { byHand: true }));
  const placeId = 'place' in state ? state.place.locationId : undefined;
  const makeSet = placeId ? () => start(async () => { await inSets([placeId]); }) : undefined;
  /** Waits for the set that is being made already. */
  const follow = () => start(async () => { await inSets([]); });

  // Asked once per opening. A second render, a reload or passing by starts nothing.
  const answered = useRef<object>(undefined);
  const onAsked = () => state.kind === 'not-set-up' ? setUp() : state.kind === 'making-set' && !state.follows ? follow() : undefined;
  const latest = useRef(onAsked);
  latest.current = onAsked;
  useEffect(() => {
    if (!asked || answered.current === asked) return;
    answered.current = asked;
    void latest.current();
  }, [asked]);

  const key = useCameraEditorKey(project, previs ?? scene, plans, planId);
  const jobId = 'jobId' in state ? state.jobId : undefined;
  const cancel = jobId ? () => void apiJson(`/api/projects/${project.id}/jobs/${jobId}/cancel`, { method: 'POST' })
    .catch((cause: unknown) => toast.error(cause instanceof Error ? cause.message : 'It could not be stopped.')) : undefined;
  const waiting = !['ready', 'done', 'plan-changed', 'set-changed'].includes(state.kind);

  if (!previs || waiting) {
    const shown = waiting && running && ['not-set-up', 'failed'].includes(state.kind) ? { kind: 'setting-up' as const, jobId: reserved?.making } : state;
    return <CameraWaiting sketch={shown.kind === 'not-set-up' && shot.plan?.frame?.mediaUrl && (
      <SketchSetup project={project} scene={scene} shot={shot} planId={planId} onUpdateProject={onUpdateProject}
        busy={starting.has(planId)} start={start} />
    )} state={shown} sets={sets} action={shot.plan?.action} busy={starting.has(planId)} picture={picture} error={error?.planId === planId ? error.message : undefined}
      act={{
        setUp: () => void setUp(), myself: () => void myself(), noCamera: onNoCamera, cancel, toFrame: onGoToFrame,
        makeSet: makeSet && (() => void makeSet()), follow: () => void follow(), choosePlace: onChangeShot,
        afterAll: () => void onNeedsCamera(),
      }} />;
  }
  const locatedAt = shotLocation(project, previs, planId);
  return <CameraEditor key={key} sets={sets} makingSet={Boolean(locatedAt && placeJobForAsset(jobs ?? [], { id: locatedAt }))} project={project} node={previs} scene={scene} plans={plans} planId={planId} light={ownLight} cameraKey={cameraKey} onLight={setLight}
    making={running && reserved && shotLocation(project, previs, planId) === reserved.locationId ? `Making camera ${reserved.number}…` : undefined} setChanged={state.kind === 'set-changed'}
    onUpdateProject={onUpdateProject} onUndo={onUndo} onGoToFrame={onGoToFrame} onNoCamera={onNoCamera} onChangeShot={onChangeShot} />;
}

function SketchSetup({ project, scene, shot, planId, onUpdateProject, busy, start }:
  Pick<CameraStepProps, 'project' | 'scene' | 'shot' | 'planId' | 'onUpdateProject'> & {
    busy: boolean;
    start: (then: (previsId: string) => Promise<void>) => Promise<void>;
  }) {
  const [posting, setPosting] = useState(false);
  const cameraAction = useCameraActions({ project, previsId: '', planId, onUpdateProject, onBusy: setPosting });
  const { framingModel, framingBlocked, applySketchFraming, hasSketch } = useSketchFraming(project, scene, shot.plan, onUpdateProject, cameraAction);
  if (!hasSketch) return null;
  const reason = framingBlocked ?? framingModel.unavailableReason;
  return <>
    <AiActionButton action={framingModel} label="Start from the sketch" busy={busy || posting}
      disabled={Boolean(framingBlocked) || !framingModel.ready} onClick={() => void start(applySketchFraming)} />
    {framingModel.model?.cost && <span className="self-center font-mono text-xs text-text-muted">{framingModel.model.cost}</span>}
    {reason && <p className="w-full text-xs text-text-secondary">{reason}</p>}
  </>;
}
