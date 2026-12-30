import { approvedCameraOf, cameraInUseOf, isUntouched, shotCameraOf, shotLocation } from '../../../../../../server/src/domain/shotCameras';
import { shotInPrevis } from '../../../../../../server/src/domain/activeChoices';
import { useShotSet } from './useShotSet';
import { planChangeWords, useCameraActions } from './CameraBar';
import type { CameraPath } from '../../../../../../server/src/domain/previs/camera';
import { effectiveOptics } from '../../../../../../server/src/domain/previs/camera';
import { cameraReport } from '../../../../../../server/src/domain/cameraReport';
import { previsRenderConfigFor, projectShowTransform } from '../../../../utils/three/previsRenderConfigFor';
import { resolveMediaPreviewSrc } from '../../../../utils/storyboardPreview';
import { shotPlaceId } from '../../../../../../server/src/domain/assets';
import { shotBuiltPlace } from '../../../../../../server/src/domain/placeStaging';
import { previsAt, shotLight } from '../../../../../../server/src/domain/shotSet';
import { effectivePlan, reframe } from '../../../../../../server/src/domain/reframe';
import { rehearsalChange, rehearsalCameraDefaults, rehearsalDuration } from '../../../../../../server/src/domain/shotRehearsal';
import { DEFAULT_PREVIS_DETAIL } from '../../../../../../server/src/domain/previsDetail';
import { rehearsalPanelAspectRatio, rehearsalPanelIntent, seedPrevisShot } from '../../../../../../server/src/domain/rehearsalIntent';
import { inCut, shotViewpointSubject, type ShotPlan } from '../../../../../../server/src/domain/storyboard';
import { shotSpecFromPanel } from '../../../../../../server/src/domain/shotSpec';
import type { PrevisSpecIssue } from '../../../../../../server/src/services/previsLayout';
import { approveRehearsalWithFrames, SpecMismatchError } from '../../../../services/rehearsalApproval';
import { captureMoveClips, moveClipKey, useMoveClipState } from '../../../../services/moveClips';
import { renderRehearsalStills } from '../../../../utils/three/previsFrames.js';
import type { PrevisLayout } from '../../../../../../server/src/services/previsLayout';
import { useCallback, useMemo, useState } from 'react';
import { useHudDraft } from '../../graph/HudDraftContext';
import { invalidActionMarks, type ActionMark } from '../../../../../../server/src/domain/generationTiming';
import { ApiError, apiFetch } from '../../../../services/api';
import { rebasedWrite } from '../../../../services/rebasedWrite';
import type { FilmProject, VersionNode } from '../../../../types';
import type { ShotCamera } from '../../../../../../server/src/services/projectService';
import { useUndoneKey } from '../../../../services/undoneEdits';
import { toast } from '../../../../services/toastService';

/**
 * The key of a camera's editor. The first save makes a camera with the next number, so the editor that made it stays
 * open. Another place, another camera, another set or an undo replaces what the draft was made from: a new key drops
 * the draft, which would otherwise be saved over it.
 */
export function useCameraEditorKey(project: FilmProject, node: VersionNode, plans: ShotPlan[], planId: string | undefined): string {
  const shot = planId ? node.previsShots?.[planId] : undefined;
  const undoneKey = useUndoneKey(project, planId && [
    node.id, shot, plans.find((plan) => plan.id === planId)?.duration, node.previsBlocking, node.lightRig,
  ]);
  if (!planId) return '';
  const inUse = cameraInUseOf(project, node, planId);
  const { placeId, versionId } = inUse?.stagedIn ?? {};
  return [planId, shotLocation(project, node, planId), inUse?.number ?? (shot?.lastNumber ?? 0) + 1, placeId && `${placeId}@${versionId}`, undoneKey].join(':');
}

type CameraSettings = NonNullable<ShotCamera['camera']>;
type Settings = {
  path: CameraPath | undefined; cameraBody: CameraSettings['cameraBody']; plannedDuration: number; shotType: CameraSettings['shotType']; moveType: string;
  lens: string; aperture: string; cameraOffset: [number, number, number]; targetOffset: [number, number, number]; actionMarks: ActionMark[];
};
/** What the editor shows for a camera. Empty fields fall back to the plan (lens, then a stop that suits it), as on the server. */
function settingsOf(panel: ShotPlan, record: Partial<ShotCamera>, seed: CameraSettings): Settings {
  const saved: CameraSettings = record.camera ?? seed;
  const defaults = rehearsalCameraDefaults(panel, saved);
  return {
    path: saved.path, cameraBody: saved.cameraBody, plannedDuration: rehearsalDuration(panel, record) ?? 3.5, shotType: saved.shotType, moveType: saved.cameraMovement || 'static',
    lens: saved.lensFocalLength || defaults.lens || '35mm Prime', aperture: saved.aperture || defaults.aperture || 'f/2.8',
    cameraOffset: saved.cameraOffset ?? [0, 0, 0], targetOffset: saved.targetOffset ?? [0, 0, 0], actionMarks: record.actionMarks ?? [],
  };
}
/** Tells whether somebody else changed a camera meanwhile. A job may save another one: this draft still stands then. */
const savedSettings = (camera: ShotCamera | undefined) => JSON.stringify([camera?.id, camera?.camera, camera?.plannedDurationSec, camera?.actionMarks]);
export const CHANGED_ELSEWHERE = 'This camera was changed somewhere else. Retry to save yours over it.';

/**
 * One shot's camera while somebody works on it: the draft, its saving, its approval and where it stands. The node
 * canvas and the shot room draw it differently, so what it does is decided here.
 */
export function useCameraDraft({ project, node, scene, plans, planId, entry, sharedDraft, onUpdateProject, onRefused }: {
  project: FilmProject; node: VersionNode; scene: VersionNode; plans: ShotPlan[]; planId: string;
  /** Where the shot starts playing. */
  entry: { sec: number; play: boolean };
  /** A light nobody saved yet. It outlives a change of shot, so whoever holds the shots holds it. */
  sharedDraft: [VersionNode['lightRig'] | null, (value: VersionNode['lightRig'] | null) => void];
  onUpdateProject: (project: FilmProject) => void;
  /** The plan refused the camera. */
  onRefused?: () => void;
}) {
  const panel = plans.find(plan => plan.id === planId)!;
  // A shot not yet opened in this Previs starts from the same seed the server stores for it.
  const seed = useMemo(() => seedPrevisShot(panel, scene.artifacts.metadata?.aspectRatio, project.aspectRatio),
    [panel, scene.artifacts.metadata?.aspectRatio, project.aspectRatio]);
  const inUse = cameraInUseOf(project, node, planId);
  // Every save goes to the camera this editor was opened for. Without one, the first save makes it.
  const cameraId = inUse?.id ?? 'in-use';
  const record: Partial<ShotCamera> = inUse ?? seed;
  const [recording, setRecording] = useState(false);
  const [isGeneratingLayout, setIsGeneratingLayout] = useState(false);

  const initialOverrides: NonNullable<ShotCamera['camera']> = record.camera ?? seed.camera;
  const stored = settingsOf(panel, record, seed.camera);
  // What the draft was made from. A change that is not in it came from somewhere else.
  const [base, setBase] = useState({ values: stored, settings: savedSettings(inUse), revision: project.revision ?? 0 });
  const [plannedDuration, setPlannedDuration] = useState(stored.plannedDuration);
  const [actionMarks, setActionMarks] = useState<ActionMark[]>(stored.actionMarks);
  const [playheadSec, setPlayheadSec] = useState(entry.sec);
  const [seekRequest, setSeekRequest] = useState(() => entry.sec > 0 ? { sec: entry.sec, id: 1 } : undefined);

  const detailLevel = DEFAULT_PREVIS_DETAIL;
  const [path, setPath] = useState<CameraPath | undefined>(stored.path);
  const [history, setHistory] = useState<(CameraPath | undefined)[]>([]);
  const changePath = (next?: CameraPath) => {
    setHistory(old => [...old.slice(-29), path]);
    // Match the persisted schema's field order so a saved preset conversion stays clean.
    setPath(next && { easing: next.easing, keys: next.keys.map(({ at, position, target, fov, roll, near }) =>
      ({ at, position, target, fov, roll, near })) });
  };
  const [cameraBody, setCameraBody] = useState(stored.cameraBody);
  const [shotType, setShotType] = useState(stored.shotType);
  const [moveType, setMoveType] = useState(stored.moveType);
  const [lens, setLens] = useState(stored.lens);
  const [cameraOffset, setCameraOffset] = useState(stored.cameraOffset);
  const [targetOffset, setTargetOffset] = useState(stored.targetOffset);
  const [aperture, setAperture] = useState(stored.aperture);
  const [lightDraft] = sharedDraft;
  const { locationId } = panel;
  const placeName = locationId && project.assets?.[locationId]?.name;
  const place = locationId && placeName ? { id: locationId, name: placeName } : undefined;
  const shotsHere = plans.filter(plan => plan.locationId === locationId).length;
  const lit = useMemo(() => previsAt(node, locationId), [node, locationId]);
  const lightPreview = JSON.stringify(lightDraft) === JSON.stringify(lit.lightRig) ? null : lightDraft;
  const placeLight = lightDraft === null ? shotLight(node, locationId, inUse) : lightDraft;
  const renderConfig = useMemo(() => previsRenderConfigFor(project, placeLight), [project, placeLight]);
  const [playing, setPlaying] = useState(entry.play);
  const seekTo = useCallback((sec: number) => {
    setPlaying(false);
    setPlayheadSec(sec);
    setSeekRequest(old => ({ sec, id: (old?.id ?? 0) + 1 }));
  }, []);
  const stage = useShotSet(project,node,plans,planId,onUpdateProject);
  const {effective:effectiveBlocking,saving:savingBlocking,error:blockingError,change:changeStageBlocking} = stage;
  const draft: Settings = { path, cameraBody, plannedDuration, shotType, moveType, lens, aperture, cameraOffset, targetOffset, actionMarks };
  const shotDirty = JSON.stringify(draft) !== JSON.stringify(base.values);
  const [savingPlan, setSavingPlan] = useState(false);
  // Changed in another tab while nothing was being changed here: show that, or the old values would be saved over it.
  if (!shotDirty && !savingPlan && !recording && (project.revision ?? 0) > base.revision && JSON.stringify(stored) !== JSON.stringify(base.values)) {
    setBase({ values: stored, settings: savedSettings(inUse), revision: project.revision ?? 0 });
    setPath(stored.path); setHistory([]); setCameraBody(stored.cameraBody); setPlannedDuration(stored.plannedDuration); setShotType(stored.shotType);
    setMoveType(stored.moveType); setLens(stored.lens); setAperture(stored.aperture); setCameraOffset(stored.cameraOffset); setTargetOffset(stored.targetOffset);
    setActionMarks(stored.actionMarks);
  }
  const draftCamera = useMemo(() => ({ shotType, lensFocalLength: lens, cameraMovement: moveType }), [shotType, lens, moveType]);
  const stageLayout = useMemo(() => {
    const layout = stage.layout;
    if (!shotDirty || !layout?.camera) return layout;
    const camera = reframe(layout, panel, initialOverrides, draftCamera);
    return camera === layout.camera ? layout : { ...layout, camera };
  }, [stage.layout, shotDirty, panel, initialOverrides, draftCamera]);
  const blockingDirty = !!stage.draft;
  const framing:PrevisLayout['camera'] = stageLayout?.camera ?? (stageLayout?.objects.length ? {
    subjects:stageLayout.objects.slice(0,4).map(o=>o.name),angle:'eye' as const,side:'front' as const,
  } : undefined);
  const editFraming = (patch:Partial<NonNullable<PrevisLayout['camera']>>) => {
    if (stageLayout && framing) changeStageBlocking({...stageLayout,camera:{...framing,...patch}},true);
  };
  const [posting,setPosting] = useState(false);
  const [failure,setFailure] = useState<{message:string;retry:()=>void}>();
  const post = async (action:string, body:object={}) => {
    setFailure(undefined); setPosting(true);
    try {
      const response = await apiFetch('/api/projects/'+project.id+'/nodes/'+node.id+'/shots/'+encodeURIComponent(planId)+'/cameras/'+cameraId+'/'+action,{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not save changes.');
      onUpdateProject(result.project);
    } catch(e) {setFailure({message:e instanceof Error ? e.message : 'Could not save changes.',retry:()=>void post(action,body)});}
    finally {setPosting(false);}
  };
  const [saveError, setSaveError] = useState('');
  const [isSaved, setIsSaved] = useState(false);

  const dirty = shotDirty;

  /** `over` saves this draft although the camera was changed somewhere else meanwhile: the user read that and pressed Retry. */
  const savePlan = async (over?: unknown) => {
    if (invalidActionMarks(actionMarks,plannedDuration).length) return false;
    if (!Number.isFinite(plannedDuration) || plannedDuration <= 0 || plannedDuration > 300) return false;
    setSaveError('');
    setSavingPlan(true);
    try {
      // What the draft was made from. Only a second try, after `unchanged` looked, may use the newest revision.
      let draftRevision: number | undefined = over === true ? undefined : project.revision ?? 0;
      const stands = (camera: ShotCamera | undefined) => over === true || savedSettings(camera) === base.settings
        // A first save of the people makes the camera, with the values this draft was made from.
        || Boolean(camera && JSON.stringify(settingsOf(panel, camera, seed.camera)) === JSON.stringify(base.values));
      if (!stands(inUse)) throw new Error(CHANGED_ELSEWHERE);
      if (shotDirty) {
        const { cameraBody: _savedBody, ...savedCamera } = initialOverrides;
        // A job may save another camera meanwhile. The draft still stands as long as this one is as it was.
        const unchanged = (fresh: FilmProject) => {
          const previs = fresh.nodes[node.id];
          return stands(inUse ? shotCameraOf(fresh, previs, planId, inUse.id) : cameraInUseOf(fresh, previs, planId));
        };
        const settingsToSave = {
          plannedDurationSec: plannedDuration,
          actionMarks,
          camera: { ...savedCamera, path, ...(cameraBody ? { cameraBody } : {}), ...draftCamera, aperture, cameraOffset, targetOffset },
        };
        const response = await rebasedWrite(project.id, (newest, rebases) => {
          const revision = draftRevision ?? newest;
          draftRevision = undefined;
          return apiFetch(`/api/projects/${project.id}/nodes/${node.id}/shots/${encodeURIComponent(planId)}/cameras/${cameraId}`, {
            method: 'PATCH', headers: { 'Content-Type': 'application/json' }, rebases,
            body: JSON.stringify({ revision, ...settingsToSave }),
          });
        }, unchanged);
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not save the shot camera.');
        const kept = inUse ? shotCameraOf(result.project, result.project.nodes[node.id], planId, inUse.id) : cameraInUseOf(result.project, result.project.nodes[node.id], planId);
        if (kept) setBase({ values: settingsOf(panel, kept, seed.camera), settings: savedSettings(kept), revision: result.project.revision ?? 0 });
        onUpdateProject(result.project);
      }
      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 2000);
      return true;
    } catch (error) {
      setSaveError(error instanceof ApiError && error.status === 409 ? CHANGED_ELSEWHERE : error instanceof Error ? error.message : 'Save failed');
      return false;
    } finally {
      setSavingPlan(false);
    }
  };

  useHudDraft(dirty, savePlan, {
    rebases: true,
    signature: JSON.stringify({ plannedDuration, actionMarks, path, moveType, cameraBody, lens, aperture, cameraOffset, targetOffset, shotType }),
    valid: !invalidActionMarks(actionMarks, plannedDuration).length && Number.isFinite(plannedDuration) && plannedDuration > 0 && plannedDuration <= 300,
  });

  const [approving, setApproving] = useState(false);
  const [warnings, setWarnings] = useState<PrevisSpecIssue[]>([]);
  const [specFailure, setSpecFailure] = useState<{ reasons: string[]; issues: PrevisSpecIssue[]; signature: string }>();
  const approvalSignature = JSON.stringify({ panel, plannedDuration, actionMarks, path, moveType, cameraBody, lens, aperture, cameraOffset, targetOffset, shotType, blocking: effectiveBlocking });
  // Approval stays blocked until the previs changes: the same inputs would be refused for the same reasons.
  const specBlocked = Boolean(specFailure && specFailure.signature === approvalSignature);
  const [captureError, setCaptureError] = useState('');
  const approve = async () => {
    setCaptureError('');setFailure(undefined);
    let approvedProject: FilmProject | undefined;
    setApproving(true);
    try {
      if (dirty && !await savePlan()) throw new Error('Could not save rehearsal changes.');
      const updated = await approveRehearsalWithFrames({
        projectId: project.id, previsId: node.id, planId, cameraId,
        existing: isCurrent && shot ? { project, shotId: shot.id } : undefined,
        apiFetch: async (url, init) => {
          const response = await apiFetch(url, init);
          if (url.endsWith('/approve') && response.ok) {
            setWarnings((await response.clone().json()).warnings ?? []);
          }
          return response;
        },
        // The start (t = 0) and end (t = duration) frames come from the same pure render path as the viewport.
        capture: fresh => {
          approvedProject = fresh;
          const approved = approvedCameraOf(fresh, fresh.nodes[node.id], planId)?.approvedRehearsal;
          if (!approved) throw new Error('The approved rehearsal is missing.');
          return renderRehearsalStills(approved, projectShowTransform(fresh), { projectId: fresh.id });
        },
      });
      setSpecFailure(undefined);
      onUpdateProject(updated.project);
      const approved = approvedCameraOf(updated.project, updated.project.nodes[node.id], planId)?.approvedRehearsal;
      if (approved) {
        void captureMoveClips({
          projectId: updated.project.id,
          previsId: node.id,
          planId,
          rehearsal: approved,
          transform: projectShowTransform(updated.project),
          apiFetch,
          onUpdateProject,
        });
      }
      toast.success(shot ? 'Rehearsal approved' : 'Rehearsal approved · Shot created');
      return true;
    } catch (error) {
      if (approvedProject) {
        onUpdateProject(approvedProject);
        setCaptureError('Approved. Frame capture failed. Check the viewport and retry.');
      } else if (error instanceof SpecMismatchError) {
        setSpecFailure({ reasons: error.reasons, issues: error.issues, signature: approvalSignature });
        onRefused?.();
      } else setFailure({message:error instanceof Error ? error.message : 'Could not approve the rehearsal.',retry:()=>void approve()});
    } finally {
      setApproving(false);
    }
  };

  const proposalBlocking = stageLayout;
  const shot = shotInPrevis(project, node.id, panel.id);
  const aspectRatio = rehearsalPanelAspectRatio(panel, initialOverrides.aspectRatio ?? scene?.artifacts.metadata?.aspectRatio, project.aspectRatio);
  const [aspectWidth, aspectHeight] = aspectRatio.split(':').map(Number);
  const viewAspect = aspectWidth / aspectHeight || 16 / 9;
  const optics = useMemo(() => effectiveOptics(project.camera, cameraBody, viewAspect, lens),
    [project.camera, cameraBody, viewAspect, lens]);
  const approvedCamera = approvedCameraOf(project, node, planId);
  const approvedRehearsal = approvedCamera?.id === record.id ? approvedCamera?.approvedRehearsal : undefined;
  const moveClipState = useMoveClipState(moveClipKey(project.id, node.id, planId));
  const startMoveClip = () => {
    if (!approvedRehearsal) return;
    void captureMoveClips({
      projectId: project.id,
      previsId: node.id,
      planId,
      rehearsal: approvedRehearsal,
      transform: projectShowTransform(project),
      apiFetch,
      onUpdateProject,
    });
  };
  const report = useMemo(() => approvedRehearsal && cameraReport(approvedRehearsal), [approvedRehearsal]);
  const intent = panel && rehearsalPanelIntent(panel);
  // Current means a Shot can use it: approved for this panel and still matching its scene and assets.
  const status = useMemo(()=>rehearsalChange(project,node,planId,record.id),[project,node,planId,record.id]);
  const isCurrent = status === 'current' && !shotDirty;
  const planChanged = inUse && planChangeWords(inUse, panel);
  const cameraAction = useCameraActions({ project, previsId: node.id, planId, onUpdateProject, onBusy: setPosting });
  const referenceSrc = resolveMediaPreviewSrc(project.id, intent?.referenceUrl);
  const handleGenerate3DLayout = async (set:boolean) => {
    setFailure(undefined); setIsGeneratingLayout(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/${set ? 'set/suggest' : 'previs-layout'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(set ? { locationId } : { planId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not suggest scene blocking.');
      stage.suggest(result.layout,set,result.draftId ?? result.traceId);
    } catch (error) {
      setFailure({message:error instanceof Error ? error.message : 'Could not suggest scene blocking.',retry:()=>void handleGenerate3DLayout(set)});
    } finally {
      setIsGeneratingLayout(false);
    }
  };

  const effective = effectivePlan(panel, draftCamera, plannedDuration);
  const panelSpec = shotSpecFromPanel(effective, { aperture, viewpointSubject: shotViewpointSubject(project.assets, effective) });
  const lenses = ['8mm fisheye', '18mm', '24mm', '35mm Prime', '50mm', '85mm', '135mm'];
  const panelFields = [
    ['Action', intent?.action], ['Composition', intent?.composition], ['Look', intent?.look], ['Look target', intent?.lookTarget], ['Travel', intent?.travel],
    ['Editorial transition', intent?.transition],
  ];

  const locked = lightPreview !== null || recording || dirty || blockingDirty || posting || approving || savingPlan || savingBlocking || isGeneratingLayout;
  const cut = plans.filter(inCut);
  const nextPlan = inCut(panel) ? cut[cut.indexOf(panel) + 1] : undefined;
  const stagedPlaceRef = useMemo(() => shotBuiltPlace(project, node, panel, record.id), [project, node, panel, record.id]);
  const viewportPlace = useMemo(
    () => (stagedPlaceRef ? { projectId: project.id, ...stagedPlaceRef } : undefined),
    [project.id, stagedPlaceRef],
  );
  const panelLocationId = shotPlaceId(project, scene, panel);
  const panelPlaceAsset = panelLocationId ? project.assets?.[panelLocationId] : undefined;
  const panelBuiltPlace = panelPlaceAsset?.builtPlaceId ? project.builtPlaces?.[panelPlaceAsset.builtPlaceId] : undefined;
  const hasBuiltPlacePlan = Boolean(panelBuiltPlace?.versions.some((version) => version.kind === 'plan'));
  const hasPlaceLights = Boolean(
    stagedPlaceRef &&
      panelBuiltPlace &&
      (panelBuiltPlace.versions.find((version) => version.id === stagedPlaceRef.versionId)?.cost.lights ?? 0) > 0,
  );
  const beingMade = Boolean(node.previsShots?.[planId]?.cameras.some(({making})=>making));
  const [viewerOpen, setViewerOpen] = useState(false);
  const [confirmSetUp, setConfirmSetUp] = useState(false);

  // A camera somebody worked on stays, and the new one stands beside it.
  const setUpInSet = () => {
    if (inUse && !isUntouched(inUse, panel)) return setConfirmSetUp(true);
    void cameraAction('', { ifNone: true });
  };

  return {
    panel, inUse, record, recording, setRecording, isGeneratingLayout, plannedDuration, setPlannedDuration, actionMarks,
    setActionMarks, playheadSec, setPlayheadSec, seekRequest, seekTo, detailLevel, path, setPath,
    history, setHistory, changePath, cameraBody, setCameraBody, shotType, setShotType, moveType, setMoveType, lens, setLens,
    cameraOffset, setCameraOffset, targetOffset, setTargetOffset, aperture, setAperture, locationId, place, shotsHere,
    lightPreview, placeLight, renderConfig, playing, setPlaying, stage, savingBlocking, blockingError, changeStageBlocking,
    shotDirty, stageLayout, blockingDirty, framing, editFraming, posting, failure, post, savingPlan, saveError, isSaved,
    dirty, savePlan, approving, warnings, specFailure, specBlocked, captureError, approve, proposalBlocking, shot,
    aspectRatio, viewAspect, optics, approvedRehearsal, moveClipState, startMoveClip, report, intent, status, isCurrent,
    planChanged, cameraAction, referenceSrc, handleGenerate3DLayout, effective, panelSpec, lenses,
    panelFields, locked, cut, nextPlan, stagedPlaceRef, viewportPlace, panelBuiltPlace, hasBuiltPlacePlan, hasPlaceLights,
    beingMade, viewerOpen, setViewerOpen, confirmSetUp, setConfirmSetUp, setUpInSet,
  };
}
