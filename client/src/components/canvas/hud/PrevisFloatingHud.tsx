import { approvedCameraOf, cameraInUseOf, isUntouched, shotCameraOf, shotLocation } from '../../../../../server/src/domain/shotCameras';
import { shotInPrevis } from '../../../../../server/src/domain/activeChoices';
import { useShotSet } from './previs/useShotSet';
import { CameraBar, planChangeWords, useCameraActions } from './previs/CameraBar';
import { PrevisTabs } from './previs/PrevisTabs';
import { SimpleCamera } from './previs/SimpleCamera';
import { RoomLayout } from '../../writing/room/RoomLayout';
import { Button } from '../../ui/button';
import { VirtualCamera } from './VirtualCamera';
import type { CameraPath } from '../../../../../server/src/domain/previs/camera';
import { CAMERA_LABELS, type CameraBody } from '../../../../../server/src/domain/cameraPackage';
import { LightRigEditor } from './LightRigEditor';
import { effectiveOptics } from '../../../../../server/src/domain/previs/camera';
import { cameraReport, cameraReportText } from '../../../../../server/src/domain/cameraReport';
import { boardDifferences, BoardProposal } from './BoardProposal';
import { SetAndPeople } from './previs/SetAndPeople';
import { StageMap } from './BlockingEditor';
import { previsRenderConfigFor, projectShowTransform } from '../../../utils/three/previsRenderConfigFor';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import { resolveMediaPreviewSrc } from '../../../utils/storyboardPreview';
import { shotPlaceId } from '../../../../../server/src/domain/assets';
import { PerspectiveCamera, Vector3 } from 'three';
import { shotBuiltPlace } from '../../../../../server/src/domain/placeStaging';
import { isPerformer, previsAt } from '../../../../../server/src/domain/shotSet';
import { createRehearsalTrajectory } from '../../../../../server/src/domain/previs/trajectory';
import { samplePrevisObject, samplePrevisStance } from '../../../../../server/src/domain/previs/motion';
import { PREVIS_STANCES, type PrevisStance } from '../../../../../server/src/services/previsLayout';
import type { PlaceBookmark } from '../../../../../server/src/domain/builtPlace';
import type { PlaceStandInPose } from '../../../../../server/places-runtime/loadPlace.js';
import { applyScoutPoseToPath, type ScoutPose } from '../../places/scoutCamera';
import { effectivePlan, reframe } from '../../../../../server/src/domain/reframe';
import { rehearsalChange, rehearsalCameraDefaults, rehearsalDuration } from '../../../../../server/src/domain/shotRehearsal';
import { currentGenerationRehearsal } from '../../../../../server/src/services/rehearsalContext';
import { Tabs } from 'radix-ui';
import { DEFAULT_PREVIS_DETAIL, PREVIS_DETAIL_LEVELS, type PrevisDetailLevel } from '../../../../../server/src/domain/previsDetail';
import { REHEARSAL_MOVES, rehearsalPanelAspectRatio, rehearsalPanelIntent, seedPrevisShot, storyboardRehearsalCamera } from '../../../../../server/src/domain/rehearsalIntent';
import { inCut, shotViewpointSubject, type ShotPlan } from '../../../../../server/src/domain/storyboard';
import { shotSpecFromPanel } from '../../../../../server/src/domain/shotSpec';
import type { PrevisSpecIssue } from '../../../../../server/src/services/previsLayout';
import { approveRehearsalWithFrames, SpecMismatchError } from '../../../services/rehearsalApproval';
import { captureMoveClips, moveClipKey, useMoveClipState } from '../../../services/moveClips';
import { renderRehearsalStills } from '../../../utils/three/previsFrames.js';
import type { PrevisLayout } from '../../../../../server/src/services/previsLayout';
import { PrevisViewport3D, type PrevisViewport3DProps } from '../graph/PrevisViewport3D';
import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useHudDraft } from '../graph/HudDraftContext';
import { markAtPlayhead } from './ActionMarksEditor';
import { sortActionMarks, invalidActionMarks, type ActionMark } from '../../../../../server/src/domain/generationTiming';
import { apiFetch } from '../../../services/api';
import { rebasedWrite } from '../../../services/rebasedWrite';
import type { FilmProject, VersionNode } from '../../../types';
import type { ShotCamera } from '../../../../../server/src/services/projectService';
import { toast } from '../../../services/toastService';
import { ArrowRight, Box, ChevronDown } from 'lucide-react';
import { useUndoneKey } from '../../../services/undoneEdits';

const PlaceViewer = lazy(() => import('../../places/PlaceViewer'));

const detailOptions = {
  blocking: { label: 'Blocking', description: 'Simple shapes for timing and camera movement.' },
  staging: { label: 'Staging', description: 'Recognizable stand-ins and set pieces for scale and gaze direction.' },
  look: { label: 'Look', description: 'Materials, lighting, and shadows for visual continuity.' },
} satisfies Record<PrevisDetailLevel, { label: string; description: string }>;

export interface PrevisFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  initialTab?: string;
  /** Changes on every request to show `initialTab`, so a repeat request still switches. */
  tabRequestId?: number;
  /** The shot plan to open, e.g. from the Scene's shot list. */
  focusPlanId?: string;
  /** The user picked another shot inside this panel. */
  onPlanChange?: (planId: string) => void;
  onCreateVariant?: () => void;
  onFocusNode?: (nodeId: string, tab?: string) => void;
  /** `workspace`: the full-screen layout, a large viewport over the scene's shot strip beside the controls. */
  onExpand?:()=>void;
  layout?: 'panel' | 'workspace' | 'room';
  onGoToFrame?:()=>void;
  /** The room only: shoot from the plan, without this camera. */
  onNoCamera?:()=>void;
}

type ShotState = 'Approved' | 'Stale' | 'Draft' | 'Not started';

/** Where a shot stands in this Previs, for the shot picker. */
function previsShotState(project: FilmProject, previs: VersionNode, planId: string): ShotState {
  const record = shotCameraOf(project, previs, planId);
  if (approvedCameraOf(project, previs, planId)) return currentGenerationRehearsal(project, previs, planId) ? 'Approved' : 'Stale';
  return record?.changes || record?.camera ? 'Draft' : 'Not started';
}

/**
 * The Scene's Previs: one set and light rig, and a camera per shot plan. A shot picker switches the shot being
 * rehearsed; approving a shot creates or updates its Shot.
 */
export function PrevisFloatingHud(props: PrevisFloatingHudProps) {
  const { node, project, focusPlanId, initialTab, tabRequestId } = props;
  const [tool, setTab] = useState(initialTab ?? 'spline');
  const [preview,setPreview] = useState(false);
  const [collapsed,setCollapsed] = useState(false);
  useEffect(()=>{if(props.layout==='panel') setPreview(false);},[props.layout]);
  useEffect(() => { if (initialTab) setTab(initialTab); }, [initialTab, tabRequestId]);
  const scene = project.nodes[node.parentId ?? ''];
  const plans = useMemo(() => scene?.shotList ?? [], [scene?.shotList]);
  const firstPlan = (plans.find(inCut) ?? plans[0])?.id;
  const [planId, setPlanId] = useState(() => plans.some(plan => plan.id === focusPlanId) ? focusPlanId : firstPlan);
  // Follow a new focus request only: later project updates keep the shot the user picked.
  const plansRef = useRef(plans);
  plansRef.current = plans;
  useEffect(() => {
    if (focusPlanId && plansRef.current.some(plan => plan.id === focusPlanId)) setPlanId(focusPlanId);
  }, [focusPlanId]);
  const activePlanId = plans.some(plan => plan.id === planId) ? planId : firstPlan;
  // An unsaved light belongs to the place it was set in, not to the shot opened next.
  const locationId = plans.find(plan => plan.id === activePlanId)?.locationId;
  const [light, setLight] = useState<{ locationId?: string; rig: VersionNode['lightRig'] } | null>(null);
  const sharedDraft: [VersionNode['lightRig'] | null, (value: VersionNode['lightRig'] | null) => void] = [
    light && light.locationId === locationId ? light.rig : null,
    rig => setLight(rig === null ? null : { locationId, rig }),
  ];
  // Where the next shot starts playing when the user jumps to it on the scene strip or plays through.
  const [entry, setEntry] = useState<{ sec: number; play: boolean }>({ sec: 0, play: false });
  const selectPlan = (id: string, next: { sec?: number; play?: boolean } = {}) => {
    setEntry({ sec: next.sec ?? 0, play: next.play ?? false });
    setPlanId(id);
    props.onPlanChange?.(id);
  };
  const undoneKey = useUndoneKey(props.project, activePlanId && [
    node.id, node.previsShots?.[activePlanId], plans.find(plan => plan.id === activePlanId)?.duration,
    node.previsBlocking, node.lightRig, node.previsDetailLevel,
  ]);
  if (!scene || !activePlanId) {
    return (
      <div className="flex h-full min-h-0 w-full flex-col overflow-y-auto bg-surface p-4 text-xs text-text-primary">
        <p className="mb-4 text-text-secondary">Add a shot plan in the Scene's Shots to rehearse it here.</p>
        {scene && props.onFocusNode && <button onClick={()=>props.onFocusNode?.(scene.id,'shots')}>Open Scene shots</button>}
      </div>
    );
  }
  // Staging a shot in a 3D set, or an undo, replaces its camera on the server. A new key drops the old draft, which would otherwise be saved over it.
  const inUse = cameraInUseOf(project, node, activePlanId);
  const { placeId, versionId } = inUse?.stagedIn ?? {};
  // The first save makes a camera with the next number, so the editor that made it stays open.
  const cameraKey = `${shotLocation(project, node, activePlanId)}#${inUse?.number ?? (node.previsShots?.[activePlanId]?.lastNumber ?? 0) + 1}`;
  const stagedIn = placeId ? `${placeId}@${versionId}` : '';
  return <PrevisShotWorkspace clean={preview && props.layout!=="panel"} setClean={setPreview} collapsed={collapsed} setCollapsed={setCollapsed} tool={tool} setTab={setTab} sharedDraft={sharedDraft} key={`${activePlanId}:${cameraKey}:${stagedIn}:${undoneKey}`} {...props} scene={scene} plans={plans} planId={activePlanId} onSelectPlan={selectPlan} entry={entry} />;
}

const stateMark: Record<ShotState, string> = {
  Approved: 'bg-success', Stale: 'bg-warning', Draft: 'bg-text-muted', 'Not started': 'bg-transparent',
};

/**
 * The scene as one strip: each shot a segment as long as its duration, with its state and the playhead.
 * Selection starts at frame zero. The ruler owns seeking.
 */
function SceneStrip({ project, node, plans, planId, locked, playheadSec, onSelect, onSeek }: {
  project: FilmProject; node: VersionNode; plans: ShotPlan[]; planId: string; locked: boolean; playheadSec: number;
  onSelect: (planId: string, sec: number) => void; onSeek: (sec: number) => void;
}) {
  const durations = plans.map(plan => rehearsalDuration(plan, shotCameraOf(project, node, plan.id)) ?? 4);
  const activeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { activeRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [planId]);
  const total = durations.reduce((sum, value,i) => sum + (inCut(plans[i])? value:0), 0);
  const activeIndex = plans.findIndex(plan => plan.id === planId);
  const sceneSec = durations.slice(0, activeIndex).reduce((sum, value,i) => sum + (inCut(plans[i]) ? value:0), 0) + playheadSec;
  return (
    <nav aria-label="Shots in this Previs" data-testid="previs-shots" className="shrink-0 space-y-1.5 border-t border-subtle px-4 pb-3 pt-2">
      <div className="flex items-baseline justify-between text-xs tabular-nums text-text-muted">
        <span>Scene · {plans.filter(inCut).length} in cut</span>
        {plans.some(p=>!inCut(p)) && <select aria-label="Alternate angles" className="max-w-36 bg-card" disabled={locked} value={plans[activeIndex] && !inCut(plans[activeIndex]) ? planId : ''} onChange={e=>onSelect(e.target.value,0)}>
          <option disabled value="">Alternate angles</option>
          {plans.map((p,i)=>!inCut(p) && <option key={p.id} value={p.id}>{plans.findIndex(lead=>inCut(lead)&&lead.coverageGroupId===p.coverageGroupId)+1} · {p.label||i+1}</option>)}
        </select>}
        <span><span className="text-text-primary">{plans[activeIndex] && inCut(plans[activeIndex]) ? sceneSec.toFixed(2)+"s" : "Alternate"}</span> / {total.toFixed(2)}s</span>
      </div>
      <div className="flex gap-0.5 overflow-x-auto custom-scrollbar">
        {plans.map((plan, index) => {
          const active = plan.id === planId;
          const state = previsShotState(project, node, plan.id);
          if (!active && !inCut(plan)) return null;
          const duration = durations[index];
          return (
            <button key={plan.id} type="button" aria-pressed={active} disabled={locked && !active}
              title={locked && !active ? 'Save or discard this shot\'s changes first' : `${plan.label || `Shot ${index + 1}`} · ${duration.toFixed(2)}s · ${state}`}
              style={{ flexGrow: duration, flexBasis: 0 }}
              ref={active ? activeRef : undefined}
              onClick={() => active ? onSeek(0) : onSelect(plan.id, 0)}
              className={`group relative min-w-24 overflow-hidden rounded-md border px-2 pb-2 pt-1.5 text-left text-xs transition-colors disabled:opacity-50 ${active ? 'border-text-primary bg-card text-text-primary' : 'border-subtle text-text-secondary hover:bg-card'}`}>
              <span className="flex min-w-0 items-baseline gap-1.5">
                <span className="tabular-nums text-text-muted">{String(index + 1).padStart(2, '0')}</span>
                <span className="tabular-nums">{duration.toFixed(2)}s</span>
                <span className="sr-only">{plan.label || `Shot ${index + 1}`}</span>
              </span>
              <span className={`block truncate ${state === 'Stale' ? 'text-warning' : 'text-text-muted'}`}>{state}</span>
              <span aria-hidden="true" className={`absolute inset-x-0 bottom-0 h-0.5 ${stateMark[state]}`} />
              {active && <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-px bg-text-primary"
                style={{ left: `${Math.min(playheadSec / duration, 1) * 100}%` }} />}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

function ShotPicker({ project, node, plans, planId, locked, onSelect }: {
  project: FilmProject; node: VersionNode; plans: ShotPlan[]; planId: string; locked: boolean; onSelect: (planId: string) => void;
}) {
  const activeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { activeRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [planId]);
  return (
    <nav aria-label="Shots in this Previs" data-testid="previs-shots" className="flex shrink-0 gap-1 overflow-x-auto border-b border-subtle px-3 py-2">
      {plans.map((plan, index) => {
        const active = plan.id === planId;
        const state = previsShotState(project, node, plan.id);
        return (
          <button key={plan.id} ref={active ? activeRef : undefined} type="button" aria-pressed={active} disabled={locked && !active}
            title={locked && !active ? 'Save or discard this shot\'s changes first' : undefined}
            onClick={() => onSelect(plan.id)}
            className={`flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 text-xs disabled:opacity-50 ${active ? 'border-text-primary bg-card text-text-primary' : 'border-subtle text-text-secondary hover:bg-card'}`}>
            <span className="tabular-nums text-text-muted">{String(index + 1).padStart(2, '0')}</span>
            <span className="max-w-40 truncate">{plan.label || `Shot ${index + 1}`}</span>
            <span className={state === 'Stale' ? 'text-warning' : 'text-text-muted'}>· {state}</span>
          </button>
        );
      })}
    </nav>
  );
}

function PrevisShotWorkspace({
  node,
  project,
  onUpdateProject,
  onGoToFrame, onNoCamera, onExpand, clean, setClean, collapsed, setCollapsed, tool, setTab, sharedDraft,
  onCreateVariant,
  onFocusNode,
  scene,
  plans,
  planId,
  onSelectPlan,
  entry,
  layout = 'panel',
}: PrevisFloatingHudProps & {
  clean:boolean; setClean:(v:boolean)=>void; collapsed:boolean; setCollapsed:(v:boolean)=>void;
  tool: string; setTab: (value: string) => void;
  sharedDraft: [VersionNode['lightRig'] | null, (value: VersionNode['lightRig'] | null) => void];
  scene: VersionNode; plans: ShotPlan[]; planId: string;
  onSelectPlan: (planId: string, entry?: { sec?: number; play?: boolean }) => void;
  entry: { sec: number; play: boolean };
}) {
  const room = layout === 'room';
  const wide = room || layout === 'workspace';
  const panel = plans.find(plan => plan.id === planId)!;
  // A shot not yet opened in this Previs starts from the same seed the server stores for it.
  const seed = useMemo(() => seedPrevisShot(panel, scene.artifacts.metadata?.aspectRatio, project.aspectRatio),
    [panel, scene.artifacts.metadata?.aspectRatio, project.aspectRatio]);
  const inUse = cameraInUseOf(project, node, planId);
  // Every save goes to the camera this editor was opened for. Without one, the first save makes it.
  const cameraId = inUse?.id ?? 'in-use';
  const record: Partial<ShotCamera> = inUse ?? seed;
  const detailFieldId = useId();
  const tab = tool === 'plan' ? 'spline' : tool;
  const [recording, setRecording] = useState(false);
  useEffect(() => { if (!wide) setRecording(false); }, [wide]);
  const [isGeneratingLayout, setIsGeneratingLayout] = useState(false);

  const baselineDuration = rehearsalDuration(panel, record) ?? 3.5;
  const [plannedDuration, setPlannedDuration] = useState<number>(baselineDuration);
  const savedMarks = useMemo(() => record?.actionMarks ?? [], [record?.actionMarks]);
  const [actionMarks, setActionMarks] = useState<ActionMark[]>(savedMarks);
  useEffect(() => setActionMarks(savedMarks), [savedMarks]);
  const [playheadSec, setPlayheadSec] = useState(entry.sec);
  const [seekRequest, setSeekRequest] = useState(() => entry.sec > 0 ? { sec: entry.sec, id: 1 } : undefined);

  const savedDetailLevel = node.previsDetailLevel ?? DEFAULT_PREVIS_DETAIL;
  const [detailLevel, setDetailLevel] = useState<PrevisDetailLevel>(savedDetailLevel);
  const initialOverrides: NonNullable<ShotCamera['camera']> = record.camera ?? seed.camera;
  // Empty camera fields fall back to the panel spec (lens, then a lens-appropriate stop), as the server does.
  const cameraDefaults = rehearsalCameraDefaults(panel, initialOverrides);
  const defaultLens = initialOverrides.lensFocalLength || cameraDefaults.lens || '35mm Prime';
  const defaultAperture = initialOverrides.aperture || cameraDefaults.aperture || 'f/2.8';
  const [path, setPath] = useState<CameraPath | undefined>(initialOverrides.path);
  const [history, setHistory] = useState<(CameraPath | undefined)[]>([]);
  const changePath = (next?: CameraPath) => {
    setHistory(old => [...old.slice(-29), path]);
    // Match the persisted schema's field order so a saved preset conversion stays clean.
    setPath(next && { easing: next.easing, keys: next.keys.map(({ at, position, target, fov, roll, near }) =>
      ({ at, position, target, fov, roll, near })) });
  };
  const [cameraBody, setCameraBody] = useState(initialOverrides.cameraBody);
  const [shotType, setShotType] = useState(initialOverrides.shotType);
  const [moveType, setMoveType] = useState<string>(
    initialOverrides.cameraMovement || 'static',
  );
  const [lens, setLens] = useState<string>(
    defaultLens,
  );
  const [cameraOffset, setCameraOffset] = useState<[number, number, number]>(initialOverrides.cameraOffset ?? [0, 0, 0]);
  const [targetOffset, setTargetOffset] = useState<[number, number, number]>(initialOverrides.targetOffset ?? [0, 0, 0]);
  const [aperture, setAperture] = useState<string>(
    defaultAperture,
  );
  const [lightDraft] = sharedDraft;
  const { locationId } = panel;
  const placeName = locationId && project.assets?.[locationId]?.name;
  const place = locationId && placeName ? { id: locationId, name: placeName } : undefined;
  const shotsHere = plans.filter(plan => plan.locationId === locationId).length;
  const lit = useMemo(() => previsAt(node, locationId), [node, locationId]);
  const lightPreview = JSON.stringify(lightDraft) === JSON.stringify(lit.lightRig) ? null : lightDraft;
  const placeLight = lightPreview === null ? lit.lightRig : lightPreview;
  const renderConfig = useMemo(() => previsRenderConfigFor(project,
    lightPreview === null ? lit : { ...lit, lightRig: lightPreview }), [project, lit, lightPreview]);
  const [playing, setPlaying] = useState(entry.play);
  const stage = useShotSet(project,node,plans,planId,onUpdateProject);
  const {effective:effectiveBlocking,saving:savingBlocking,error:blockingError,change:changeStageBlocking} = stage;
  const shotDirty = JSON.stringify(path) !== JSON.stringify(initialOverrides.path) ||
    cameraBody !== initialOverrides.cameraBody || plannedDuration !== baselineDuration || shotType !== initialOverrides.shotType ||
    JSON.stringify(actionMarks) !== JSON.stringify(savedMarks) ||
    moveType !== (initialOverrides.cameraMovement || 'static') ||
    lens !== defaultLens ||
    aperture !== defaultAperture ||
    cameraOffset.some((value, index) => value !== (initialOverrides.cameraOffset?.[index] ?? 0)) ||
    targetOffset.some((value, index) => value !== (initialOverrides.targetOffset?.[index] ?? 0));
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
  const [tray,setTray] = useState<HTMLDivElement|null>(null);
  useEffect(()=>{
    if (!clean) return;
    const leave = (e:KeyboardEvent) => {
      if (e.key==='Escape') {e.preventDefault();e.stopImmediatePropagation();setClean(false);}
    };
    window.addEventListener('keydown',leave,true);
    return ()=>window.removeEventListener('keydown',leave,true);
  },[clean,setClean]);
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
  const [savingPlan, setSavingPlan] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [isSaved, setIsSaved] = useState(false);

  const dirty = shotDirty || detailLevel !== savedDetailLevel;

  const savePlan = async () => {
    if (invalidActionMarks(actionMarks,plannedDuration).length) return false;
    if (!Number.isFinite(plannedDuration) || plannedDuration <= 0 || plannedDuration > 300) return false;
    setSaveError('');
    setSavingPlan(true);
    try {
      // What the draft was made from. Only a second try, after `unchanged` looked, may use the newest revision.
      let draftRevision: number | undefined = project.revision ?? 0;
      if (detailLevel !== savedDetailLevel) {
        const response = await rebasedWrite(project.id, (_revision, rebases) => apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, rebases,
          body: JSON.stringify({ previsDetailLevel: detailLevel }),
        }));
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not save settings');
        onUpdateProject(result.project);
        if (result.project.revision === draftRevision + 1) draftRevision = result.project.revision;
      }
      if (shotDirty) {
        const { cameraBody: _savedBody, ...savedCamera } = initialOverrides;
        // A job may save another camera meanwhile. The draft still stands as long as this one is as it was.
        const settings = (camera?: ShotCamera) => JSON.stringify([camera?.id, camera?.camera, camera?.plannedDurationSec, camera?.actionMarks]);
        const unchanged = (fresh: FilmProject) => {
          const previs = fresh.nodes[node.id];
          return settings(inUse ? shotCameraOf(fresh, previs, planId, inUse.id) : cameraInUseOf(fresh, previs, planId)) === settings(inUse);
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
        onUpdateProject(result.project);
      }
      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 2000);
      return true;
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Save failed');
      return false;
    } finally {
      setSavingPlan(false);
    }
  };

  useHudDraft(dirty, savePlan, {
    rebases: true,
    signature: JSON.stringify({ detailLevel, plannedDuration, actionMarks, path, moveType, cameraBody, lens, aperture, cameraOffset, targetOffset, shotType }),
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
    } catch (error) {
      if (approvedProject) {
        onUpdateProject(approvedProject);
        setCaptureError('Approved. Frame capture failed. Check the viewport and retry.');
      } else if (error instanceof SpecMismatchError) {
        setSpecFailure({ reasons: error.reasons, issues: error.issues, signature: approvalSignature });
        setTab('plan');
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
  const resetCameraFromPanel = () => {
    const camera = storyboardRehearsalCamera(panel);
    if (path) changePath();
    setShotType(camera.shotType);
    setMoveType(camera.cameraMovement);
    setLens(camera.lensFocalLength ?? '35mm Prime');
    setAperture(rehearsalCameraDefaults(panel, {}).aperture ?? 'f/2.8');
    setPlannedDuration(panel.duration ?? 4);
    setCameraOffset([0, 0, 0]);
    setTargetOffset([0, 0, 0]);
  };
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
  const qualifyingShotIds = useMemo(
    () =>
      cut
        .filter((item) => {
          const locId = shotPlaceId(project, scene, item);
          const bpId = locId ? project.assets?.[locId]?.builtPlaceId : undefined;
          const bp = bpId ? project.builtPlaces?.[bpId] : undefined;
          return Boolean(bp?.versions.some((v) => v.kind === 'plan')) && !cameraInUseOf(project, node, item.id)?.stagedIn;
        })
        .map((item) => item.id),
    [cut, project, scene, node],
  );
  const [stagingBusy, setStagingBusy] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [pendingStageConfirm, setPendingStageConfirm] = useState<{ planIds: string[]; replaceCount: number } | null>(null);

  const executeStageInPlace = async (planIds: string[], replace: boolean) => {
    setStagingBusy(true);
    setPendingStageConfirm(null);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/stage-in-place`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planIds, replace, revision: project.revision ?? 0 }),
      });
      const result = (await response.json()) as {
        project?: FilmProject;
        staged?: string[];
        skipped?: Array<{ planId: string; reason: string }>;
        error?: string;
      };
      if (!response.ok) throw new Error(result.error || 'Could not stage in 3D set.');
      if (result.project) onUpdateProject(result.project);
      if (result.skipped?.length) {
        const reasons = [...new Set(result.skipped.map((item) => item.reason))];
        toast.info(reasons.join(' '));
      } else if (result.staged?.length) {
        toast.success(result.staged.length === 1 ? `Staged in ${panelBuiltPlace?.name ?? '3D set'}` : `Staged ${result.staged.length} shots`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not stage in 3D set.');
    } finally {
      setStagingBusy(false);
    }
  };

  const requestStageInPlace = (planIds: string[]) => {
    const replaceCount = planIds.filter((id) => {
      const shotRecord = cameraInUseOf(project, node, id);
      const plan = plans.find((item) => item.id === id);
      return Boolean(shotRecord && plan && !isUntouched(shotRecord, plan));
    }).length;
    if (replaceCount > 0) {
      setPendingStageConfirm({ planIds, replaceCount });
      return;
    }
    void executeStageInPlace(planIds, false);
  };

  const leaveBuiltPlace = async () => {
    setStagingBusy(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/shots/${encodeURIComponent(planId)}/cameras/${cameraId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: project.revision ?? 0, stagedIn: null }),
      });
      const result = (await response.json()) as { project?: FilmProject; error?: string };
      if (!response.ok) throw new Error(result.error || 'Could not leave the 3D set.');
      if (result.project) onUpdateProject(result.project);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not leave the 3D set.');
    } finally {
      setStagingBusy(false);
    }
  };

  const placeStagingControls = panelBuiltPlace && hasBuiltPlacePlan ? (
    <div className="space-y-2 rounded-lg border border-subtle p-2.5 text-xs">
      {stagedPlaceRef ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium text-text-primary">In {panelBuiltPlace.name}</span>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" size="sm" disabled={stagingBusy} onClick={() => { setPlaying(false); setViewerOpen(true); }}>
              Look around
            </Button>
            <Button type="button" variant="secondary" size="sm" disabled={stagingBusy || locked} onClick={() => void leaveBuiltPlace()}>
              Leave the 3D set
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="secondary" size="sm" disabled={stagingBusy || locked} onClick={() => requestStageInPlace([planId])}>
            Stage in {panelBuiltPlace.name}
          </Button>
          {qualifyingShotIds.length > 1 && (
            <Button type="button" variant="secondary" size="sm" disabled={stagingBusy || locked} onClick={() => requestStageInPlace(qualifyingShotIds)}>
              Stage all {qualifyingShotIds.length} shots
            </Button>
          )}
        </div>
      )}
      {pendingStageConfirm && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-t border-subtle pt-2">
          <span className="text-text-secondary">
            {pendingStageConfirm.replaceCount === 1 ? 'One shot already has' : `${pendingStageConfirm.replaceCount} shots already have`} a camera. This adds another one in the 3D set and uses it.
          </span>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" size="sm" disabled={stagingBusy} onClick={() => setPendingStageConfirm(null)}>
              Cancel
            </Button>
            <Button type="button" size="sm" disabled={stagingBusy} onClick={() => void executeStageInPlace(pendingStageConfirm.planIds, true)}>
              Add camera
            </Button>
          </div>
        </div>
      )}
    </div>
  ) : null;
  const [playScene, setPlayScene] = useState(true);
  const shotState = previsShotState(project, node, planId);
  const complete = !captureError && isCurrent && Boolean(approvedRehearsal?.frames?.startUrl);
  const sharedSet = !!stage.draft?.set;
  const beingMade = Boolean(node.previsShots?.[planId]?.cameras.some(({making})=>making));
  const pending = recording || posting || approving || savingPlan || savingBlocking || isGeneratingLayout;

  const seekTo = (sec: number) => {
    setPlaying(false);
    setPlayheadSec(sec);
    setSeekRequest(old => ({ sec, id: (old?.id ?? 0) + 1 }));
  };
  // The room opens on a few choices. Work that lives further in brings the rest with it.
  const [fineTune, setFineTune] = useState(false);
  const mustShow = tab !== 'spline' || recording || lightPreview !== null || blockingDirty && !!stage.draft?.set || specBlocked;
  const fine = !room || fineTune || mustShow;
  const tools = <PrevisTabs recording={recording} tab={tab} locked={lightPreview!==null || blockingDirty || savingBlocking || isGeneratingLayout}/>;
  const snapshot = useMemo(() => ({ id: node.id, durationSec: plannedDuration, fps: project.fps, aspectRatio, detailLevel: 'look' as const, blocking: proposalBlocking,
                camera: { path, cameraMovement: moveType, lensFocalLength: lens, aperture, cameraOffset, targetOffset, shotType } }),
    [node.id,plannedDuration,project.fps,aspectRatio,proposalBlocking,path,moveType,lens,aperture,cameraOffset,targetOffset,shotType]);
  const differences = useMemo(()=>Object.keys(boardDifferences(panel, snapshot)),[panel,snapshot]);
  const [keyPanel,setKeyPanel] = useState<HTMLDivElement|null>(null);
  const [names,setNames]=useState<'auto'|'all'|'hidden'>('auto');
  const [hovered,setHovered]=useState<number>();
  const links=useMemo(()=>Object.values(project.assets ?? {}).map(asset=>({
    id:asset.id,name:asset.name,image:resolveMediaPreviewSrc(project.id,asset.variants.find(v=>v.media?.mediaUrl)?.media?.mediaUrl)
  })),[project.id,project.assets]);
  const [actor,setActor] = useState(0);
  const [top,setTop] = useState(false);
  const [failed,setFailed] = useState(false);
  const [retry,setRetry] = useState(0);
  const [guides,setGuides] = useState(true);
  const [beatId,setBeatId] = useState('');
  const beat = invalidActionMarks(actionMarks,plannedDuration)[0] ?? actionMarks.find(m=>m.id===beatId);
  const selected = Math.max(0,Math.min(actor,(stageLayout?.objects.length ?? 1)-1));
  const standIn = stageLayout?.objects[selected];
  const points = standIn?.motion ?? (standIn?.endPosition ? [{at:0},{at:1}] : []);
  const point = points.reduce((best,item,i)=>Math.abs(item.at*plannedDuration-playheadSec)<Math.abs(points[best].at*plannedDuration-playheadSec)?i:best,0);
  const selectActor = (i:number) => {setCollapsed(false);setActor(i);};
  const tracks = <>
    {tab === 'stage' && points.length>0 && <div className="relative mx-1 h-4 border-b border-subtle text-center text-text-muted">{standIn?.name}
      {points.map((item,i)=><button key={i} aria-label={`Position ${i+1} at ${(item.at*plannedDuration).toFixed(2)}s`} aria-pressed={i===point}
        className="absolute top-0 -translate-x-1/2 aria-pressed:text-warning" style={{left:item.at*100+'%'}} onClick={()=>{selectActor(selected);seekTo(item.at*plannedDuration);}}>●</button>)}
    </div>}
    {actionMarks.length>0 && <div className="relative mx-1 h-4 border-b border-subtle">
      {actionMarks.map(m=><button key={m.id} title={m.label} aria-label={`Beat ${m.label} at ${m.atSec}s`} className="absolute -translate-x-1/2 text-focus"
        style={{left:Math.min(1,m.atSec/(plannedDuration||1))*100+'%'}} onClick={()=>{setCollapsed(false);setBeatId(m.id);seekTo(Math.min(plannedDuration,m.atSec));}}>⚑</button>)}
    </div>}
  </>;
  const durationField = <label className="flex shrink-0 items-center gap-1" title="Duration also updates the scene plan"><span className={room?"":"sr-only"}>{room?"Seconds":"Duration (s)"}</span>
                    <input type="number" min="0.1" max="300" step="0.01" disabled={recording || playing} value={plannedDuration}
                      onChange={event => {
                        const duration = Number(event.target.value);
                        setPlannedDuration(duration);
                        seekTo(plannedDuration > 0 ? playheadSec * duration / plannedDuration : 0);
                      }} className="w-16 rounded border border-control bg-surface p-1 text-xs text-text-primary" />
                  s</label>;
  const detailControls = <details className="space-y-2"><summary className="cursor-pointer text-text-secondary">{wide ? 'Preview quality' : 'Stage detail'}</summary>
            <p>Preview only. Approved frames and move clips always use Look.</p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-y border-subtle py-3">
              <div className="min-w-32">
                <label htmlFor={detailFieldId} className="mb-1 block font-medium">Detail level</label>
                <Select value={detailLevel} onValueChange={(value: PrevisDetailLevel) => setDetailLevel(value)} disabled={savingPlan || approving || isGeneratingLayout}>
                  <SelectTrigger id={detailFieldId} aria-describedby={`${detailFieldId}-description`} className="h-8 px-2 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PREVIS_DETAIL_LEVELS.map(level => <SelectItem key={level} value={level}>{detailOptions[level].label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <p id={`${detailFieldId}-description`} className="min-w-44 flex-1 text-text-secondary">{detailOptions[detailLevel].description}</p>
            </div></details>;

  const approvalFooter = <>
      {isCurrent && warnings.map(issue =>
        <p role="status" key={issue.code} className="px-4 py-2 text-xs text-warning">{issue.message}</p>)}
      {captureError && <p role="alert" className="p-2 text-xs text-danger">{captureError} <button className="underline" onClick={()=>void approve()}>Retry</button></p>}
      {saveError && <p role="alert" className="p-2 text-xs text-danger">{saveError} <button className="underline" onClick={() => void savePlan()}>Retry</button></p>}
      {blockingError && <p role="alert" className="text-danger">{blockingError} <button className="underline" onClick={()=>void stage.save()}>Retry</button> <button className="underline" onClick={stage.discard}>Discard</button></p>}
      {failure && <p role="alert" className="text-danger">{failure.message} <button className="underline" onClick={failure.retry}>Retry</button></p>}
      {inUse && planChanged && <div role="status" className="space-y-2 rounded border border-warning/40 bg-card p-2 text-xs">
        <p>{planChanged}</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" disabled={pending || beingMade} title="Makes a new camera from the plan. This one stays in the list."
            onClick={()=>void cameraAction('',{fromPlan:true})}>Update the camera</Button>
          <Button size="sm" variant="secondary" disabled={pending} onClick={()=>void cameraAction(`/${inUse.id}/keep`)}>Keep camera {inUse.number}</Button>
        </div>
      </div>}
      {status==='scene' && !planChanged && !shotDirty && <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded border border-warning/40 bg-card p-2 text-xs">
        <span>The scene changed since you approved this camera.</span>
        <Button size="sm" variant="secondary" disabled={pending || blockingDirty || lightPreview!==null} onClick={()=>void post('keep')}>Keep camera</Button>
      </div>}
      {(status==='shot' || (approvedRehearsal && shotDirty)) && <p className="text-xs text-warning">You changed this shot since approving it.</p>}
      {isCurrent && approvedRehearsal && (
        <div className="space-y-1.5 border-t border-subtle px-2 py-2 text-xs">
          {moveClipState?.kind === 'waiting' || moveClipState?.kind === 'working' ? (
            <p role="status" className="text-text-secondary">
              Saving move clip… {Math.round((moveClipState.kind === 'working' ? moveClipState.progress : 0) * 100)}%
            </p>
          ) : moveClipState?.kind === 'failed' ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-danger">
              <span className="min-w-0 flex-1 break-words">{moveClipState.message}</span>
              <Button size="sm" variant="secondary" onClick={startMoveClip}>Retry move clip</Button>
            </div>
          ) : approvedRehearsal.clips ? (
            <video
              src={resolveMediaPreviewSrc(project.id, approvedRehearsal.clips.standInsUrl)}
              muted
              loop
              autoPlay
              playsInline
              aria-label="Move clip with stand-ins"
              className="max-h-32 w-full rounded border border-subtle bg-black object-contain"
            />
          ) : (
            <div className="flex items-center justify-between gap-2">
              <span className="text-text-muted">No move clip yet.</span>
              <Button size="sm" variant="secondary" onClick={startMoveClip}>Capture move clip</Button>
            </div>
          )}
        </div>
      )}
      {room && !recording && (isCurrent && !captureError ?
        <Button className="w-full" disabled={locked || lightPreview!==null} onClick={onGoToFrame}>Go to the frame</Button> :
        <Button className="w-full" disabled={pending || failed || blockingDirty || lightPreview!==null || specBlocked || !!invalidActionMarks(actionMarks,plannedDuration).length} onClick={()=>void approve()}>{approving?'Approving…':'Approve camera'}</Button>)}
      {room && !recording && !approvedRehearsal && onNoCamera && <Button className="w-full" variant="ghost" disabled={locked} onClick={onNoCamera}>No camera needed</Button>}
      {(room || recording || blockingDirty || sharedSet || lightPreview !== null) ? null :
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-subtle px-4 py-3">
        {specBlocked && <span id={`${detailFieldId}-spec-blocked`} className="mr-auto text-danger">Blocked by the shot plan spec</span>}
        {shot && complete && (
          <button type="button" disabled={recording || approving} onClick={() => onFocusNode?.(shot.id, 'frames')}
            className="inline-flex items-center gap-1 rounded-lg border border-subtle px-2.5 py-1.5 text-xs disabled:opacity-50 data-[primary=true]:bg-text-primary data-[primary=true]:text-surface" data-primary={complete}>
            Open Shot <ArrowRight className="size-3" />
          </button>
        )}
        {(!complete || !shot) && <button type="button" onClick={() => void approve()} disabled={failed || invalidActionMarks(actionMarks,plannedDuration).length>0 || lightPreview !== null || pending || blockingDirty || specBlocked}
          aria-describedby={specBlocked ? `${detailFieldId}-spec-blocked` : undefined}
          className="rounded-lg bg-text-primary px-3 py-1.5 text-xs font-semibold text-surface disabled:opacity-50">
          {approving ? 'Approving and capturing frames…' : isCurrent ? captureError ? 'Retry capture' : 'Capture frames' : approvedRehearsal ? 'Approve new revision' : shot ? 'Approve rehearsal' : 'Approve · create Shot'}
        </button>}
      </div>}
  </>;
  const scoutStart = useMemo(() => {
    if (!viewerOpen || !stagedPlaceRef) return undefined;
    const trajectory = createRehearsalTrajectory(
      moveType as PrevisViewport3DProps['moveType'],
      plannedDuration,
      lens,
      cameraOffset,
      targetOffset,
      shotType,
      stageLayout,
      viewAspect,
      optics,
      path,
    );
    const cam = new PerspectiveCamera();
    const dist = trajectory.evaluate(playheadSec, cam);
    const target = cam.getWorldDirection(new Vector3()).multiplyScalar(dist).add(cam.position);
    const start: ScoutPose = {
      position: cam.position.toArray() as [number, number, number],
      target: target.toArray() as [number, number, number],
      fov: cam.fov,
    };
    const progress = plannedDuration > 0 ? Math.max(0, Math.min(1, playheadSec / plannedDuration)) : 0;
    const people: PlaceStandInPose[] = (stageLayout?.objects ?? [])
      .filter(isPerformer)
      .map((obj) => {
        const sampled = samplePrevisObject(obj, progress);
        const stanceWeights = samplePrevisStance(obj, progress, plannedDuration);
        const stance = PREVIS_STANCES.reduce<PrevisStance>(
          (best, cand) => (stanceWeights[cand] > stanceWeights[best] ? cand : best),
          'stand',
        );
        const height = obj.size[1];
        return {
          name: obj.name,
          height,
          position: [
            sampled.position.x,
            sampled.position.y - height / 2,
            sampled.position.z,
          ] as [number, number, number],
          ...(obj.body ? { body: obj.body } : {}),
          stance,
          facingDeg: (sampled.yaw * 180) / Math.PI,
        };
      });
    return { start, people, keyframes: trajectory.keyframes };
  }, [viewerOpen, stagedPlaceRef, moveType, plannedDuration, lens, cameraOffset, targetOffset, shotType, stageLayout,
    viewAspect, optics, path, playheadSec]);
  const placeViewerShot = scoutStart && {
    label: panel.label ?? 'Shot',
    aspect: viewAspect,
    optics,
    start: scoutStart.start,
    people: scoutStart.people,
    playheadSec,
    lightRig: placeLight,
    disabled: playing || recording || approving,
    onUse: (pose: ScoutPose, how: 'replace' | 'key') => changePath(applyScoutPoseToPath({
      pose, how, playheadSec, durationSec: plannedDuration, path, trajectoryKeyframes: scoutStart.keyframes,
    })),
  };

  const placeViewerDialog = viewerOpen && panelBuiltPlace ? (
    <Suspense fallback={null}>
      <PlaceViewer
        open={viewerOpen}
        onOpenChange={setViewerOpen}
        projectId={project.id}
        place={panelBuiltPlace}
        shot={placeViewerShot}
        onSaveBookmarks={async (bookmarks: PlaceBookmark[]) => {
          try {
            const response = await apiFetch(
              `/api/projects/${project.id}/built-places/${encodeURIComponent(panelBuiltPlace.id)}`,
              {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ revision: project.revision ?? 0, bookmarks }),
              },
            );
            const result = (await response.json()) as { project?: FilmProject; error?: string };
            if (result.project) onUpdateProject(result.project);
            return { ok: true };
          } catch (error) {
            return {
              ok: false,
              message: error instanceof Error ? error.message : 'Could not save view.',
            };
          }
        }}
      />
    </Suspense>
  ) : null;

  const controls = (
    <>
      <Tabs.Content value={tab} className={room?'space-y-5 text-sm':'min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-xs'}>
        {!room && (tab === 'spline' || tab === 'stage') && placeStagingControls}
        {wide && beat && !recording && <section className="space-y-2">
          <div className="flex justify-between"><strong>Beat · {beat.atSec.toFixed(2)}s</strong>
          <button onClick={()=>setActionMarks(actionMarks.filter(m=>m!==beat))}>Delete beat</button></div>
          <input aria-label="Beat name" className="w-full rounded bg-card p-2" value={beat.label} onChange={e=>setActionMarks(actionMarks.map(m=>m===beat?{...m,label:e.target.value}:m))}/>
          {beat.atSec>plannedDuration && <button className="text-warning" onClick={()=>setActionMarks(sortActionMarks(actionMarks.map(m=>m===beat?{...m,atSec:plannedDuration}:m)))}>Outside shot · Move to end</button>}
        </section>}
        {tab==="spline" && <details open={specBlocked || tool === 'plan' || undefined} className="space-y-3 border-b border-subtle pb-3">
          <summary className="cursor-pointer font-medium">Shot brief{wide ? differences.length ? ' · '+differences.length+' differences' : '' : ' · '+panel.label}</summary>

            {wide && intent?.action && <p>{intent.action}</p>}
            {referenceSrc && <figure>
              <figcaption className="mb-2 font-medium">Sketch reference</figcaption>
              <img src={referenceSrc} alt="Sketch reference for this shot" className="max-h-44 w-full rounded-md bg-canvas object-contain" />
            </figure>}
            {<BoardProposal key={panel.id} project={project} scene={scene} panel={panel} onUpdateProject={onUpdateProject}
              plan={snapshot} />}
            {wide && panelSpec.unparsed.length>0 && <p>Check scene plan · {panelSpec.unparsed.join(", ")}</p>}
            {specFailure && specBlocked && (
              <div role="alert" className="space-y-1 rounded-lg border border-danger p-2.5 text-danger">
                <p className="font-medium">Spec cannot be satisfied. Change the camera or blocking, or edit the shot plan.</p>
                <p>{specFailure.reasons[0]}</p>
                {specFailure.reasons.length>1 && <details><summary>Other issues</summary><ul className="list-disc space-y-0.5 pl-4">{specFailure.reasons.slice(1).map(reason => <li key={reason}>{reason}</li>)}</ul></details>}
              </div>
            )}
            {intent?.staleFrame && <p className="text-text-secondary">The generated scene frame is out of date. Refresh it in Shots to use it for this rehearsal.</p>}
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
              {panelFields.filter(([label])=>!wide || label==="Composition").map(([label, value]) => value && <div key={label} className="contents">
                <dt className="text-text-muted">{label}</dt><dd className="whitespace-pre-wrap">{value}</dd>
              </div>)}
            </dl>
        </details>}
        {tab === 'spline' && (
          <div className="space-y-2">
            {tab === 'spline' && (
              <div className="grid gap-3">
                <div className="grid grid-cols-2 gap-2">
                  {wide && !room && !path && <label className="grid gap-1">Movement<select className="h-8 min-w-0 rounded border border-control bg-surface px-1 text-xs capitalize text-text-primary" value={moveType} onChange={e=>setMoveType(e.target.value)}>
                    {Object.entries({Still:['static'],Direction:['push_in','pull_out','pan_left','pan_right','tilt_up','tilt_down','crane_up','crane_down'],Following:['tracking','orbit','chase'],Effects:['handheld','dolly_zoom','whip_pan','crash_zoom','drone_dive']}).map(([group,moves])=>
                      <optgroup key={group} label={group}>{moves.map(m=><option key={m} value={m}>{m.replaceAll('_',' ')}</option>)}</optgroup>)}
                  </select></label>}
                  {([
                    ['Lens', lens, setLens, lenses],
                    ['Aperture', aperture, setAperture, ['f/1.4', 'f/1.8', 'f/2', 'f/2.8', 'f/4.0', 'f/5.6', 'f/8.0', 'f/11']],
                    ['Movement', moveType, setMoveType, REHEARSAL_MOVES],
                  ] as const).filter(([label]) => !(room && label==='Lens') && (label === 'Aperture' ? !wide : !path && (!wide || label!=='Movement'))).map(([label, value, update, options]) => (
                    <div key={label} className="grid min-w-0 gap-1">
                      <span>{label}</span>
                      <Select value={value} onValueChange={update}>
                        <SelectTrigger aria-label={label} className="h-8 min-w-0 gap-1 px-2 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {[...new Set([value, ...options])].map(option => (
                            <SelectItem key={option} value={option}>{option.replaceAll('_', ' ')}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

            {framing && !path && (wide ? tab==="spline" : tab==="stage") && (
              <div className="space-y-2 rounded-lg border border-subtle p-2.5">
                <p className="text-text-secondary">
                  Camera aims at {framing.subjects.join(', ')} · {framing.angle} angle
                  {framing.anchor === 'tail_light' ? ' · Tail light' : ''}
                  {framing.reveal ? ` · Reveal near ${(framing.reveal.at * plannedDuration).toFixed(2)}s` : ''}
                </p>
                {(stageLayout?.camera || wide) && (
                  <div className="grid grid-cols-2 gap-2">
                    {!room && <Select value={framing.angle} onValueChange={(angle: NonNullable<PrevisLayout['camera']>['angle']) => editFraming({ angle })}>
                      <SelectTrigger aria-label="Camera angle" className="h-8 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {(['overhead', 'high', 'eye', 'low'] as const).map(angle => (
                          <SelectItem key={angle} value={angle}>{angle} angle</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>}
                    <Select value={framing.side} onValueChange={(side: NonNullable<PrevisLayout['camera']>['side']) => editFraming({ side })}>
                      <SelectTrigger aria-label="Camera side" className="h-8 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {(['front', 'rear', 'left', 'right', 'front_three_quarter', 'rear_three_quarter'] as const).map(side => (
                          <SelectItem key={side} value={side}>{side.replace('_three_quarter', ' three-quarter')}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
            )}
        {tab==='spline' && <div className="flex flex-wrap items-center justify-between gap-2">{durationField}
          <Button variant="secondary" onClick={resetCameraFromPanel}>Restore from plan</Button>
        </div>}
        {tab==='spline' && <details open={!!path || undefined} className="space-y-3"><summary className="cursor-pointer font-medium">More camera</summary>
        {path && <div className="max-h-40 overflow-y-auto">
          <table aria-label="Camera keys" className="w-full text-left text-xs tabular-nums">
            <thead><tr><th>Seconds</th><th>Position (m)</th><th>Field of view</th></tr></thead>
            <tbody>{path.keys.map(key=><tr key={key.at}>
              <td><button className="py-1 underline" onClick={()=>seekTo(key.at*plannedDuration)}>{(key.at*plannedDuration).toFixed(2)}</button></td>
              <td>{key.position.map(n=>n.toFixed(1)).join(', ')}</td><td>{key.fov.toFixed(1)}°</td>
            </tr>)}</tbody>
          </table>
        </div>}
        <div className="empty:hidden" ref={setKeyPanel}/>
            {tab === 'spline' && <details className="space-y-2"><summary className="cursor-pointer text-text-secondary">{wide ? 'Optics · '+aperture : 'Camera body and report'}</summary>
              {wide && <label className="flex items-center justify-between">Aperture<select className="rounded bg-card p-1" value={aperture} onChange={e=>setAperture(e.target.value)}>
                {[...new Set([aperture,'f/1.4','f/1.8','f/2','f/2.8','f/4.0','f/5.6','f/8.0','f/11'])].map(f=><option key={f}>{f}</option>)}
              </select></label>}
            <label className="block space-y-1 text-xs">Camera body
              <Select value={cameraBody ?? 'project'} onValueChange={value => setCameraBody(value === 'project' ? undefined : value as CameraBody)}>
                <SelectTrigger aria-label="Camera body"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="project">Project · {CAMERA_LABELS[project.camera?.body ?? 'super35']}</SelectItem>
                  {Object.entries(CAMERA_LABELS).map(([id, label]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}
                </SelectContent>
              </Select>
            </label>
            {optics.projection === 'fisheye' && <p>Fisheye · approximate (barrel distortion over wide rectilinear)</p>}
            </details>}
            {tab === 'spline' && report && <details><summary className="cursor-pointer text-text-secondary">Approval history</summary>
            <section aria-label="Camera report" className="text-xs leading-5">
              <strong>Approved camera{!isCurrent ? ' (previous plan)' : ''}</strong>
              <p>{cameraReportText(report)}</p>
              <p>Gate {report.gate.widthMm.toFixed(2)} × {report.gate.heightMm.toFixed(2)} mm · Distance to lead ({report.lead}) {report.start.distanceM.toFixed(2)} → {report.end.distanceM.toFixed(2)} m</p>
            </section>
            </details>}
                {path ? <p className="text-text-secondary">Custom path · {path.keys.length} keys. {wide ? 'Select a diamond for precision.' : 'Open full screen to edit this move.'}</p> :
                <details className="space-y-2">
                  <summary className="cursor-pointer text-text-secondary">Relative offsets (m)</summary><button onClick={()=>{setCameraOffset([0,0,0]);setTargetOffset([0,0,0]);}}>Reset offsets</button>
                {([
                  ['Camera offset', cameraOffset, setCameraOffset],
                  ['Aim offset', targetOffset, setTargetOffset],
                ] as const).map(([title, coordinates, update]) => (
                  <fieldset key={title} className="grid grid-cols-3 gap-2 rounded border border-subtle p-2 text-xs">
                    <legend className="px-1">{title} (m)</legend>
                    {(['X', 'Y', 'Z'] as const).map((axis, index) => <label key={axis}>{axis}
                      <input type="number" min="-10" max="10" step="0.1" value={coordinates[index]} className="w-full bg-surface p-1"
                        onChange={event => {
                          const value = Number(event.target.value);
                          if (!Number.isFinite(value) || value < -10 || value > 10) return;
                          const next = [...coordinates] as typeof coordinates;
                          next[index] = value;
                          update(next);
                        }} />
                    </label>)}
                  </fieldset>
                ))}
                </details>}
        {detailControls}
        {isCurrent && <button disabled={failed || locked || lightPreview!==null} onClick={()=>void approve()}>Recapture frames</button>}
        </details>}
        {tab==='stage' && place && <p className="mb-3 text-xs text-text-secondary">At {place.name}. This set is shared by {shotsHere === 1 ? 'this shot only' : `${shotsHere} shots`}.</p>}
        {tab==='stage' && <SetAndPeople stage={stage} pending={pending} links={links} setHovered={setHovered}
          selected={selected} setActor={setActor} point={point} plannedDuration={plannedDuration}
          changes={record.changes} count={shotsHere} visibility={hideSet=>void post('set-visibility',{hideSet})}
          isGeneratingLayout={isGeneratingLayout} suggest={handleGenerate3DLayout}/>}
        {tab === 'lighting' && (
          <LightRigEditor key={node.id + (locationId ?? '')} sharedDraft={sharedDraft} place={place} hasPlaceLights={hasPlaceLights} shotCount={wide ? shotsHere : undefined} project={project} previsNode={node} onUpdateProject={onUpdateProject} />
        )}
      </Tabs.Content>

      {!room && approvalFooter}
    </>
  );

  const previousWide=useRef(wide);
  useEffect(()=>{
    if (wide === previousWide.current) return;
    previousWide.current=wide;
    seekTo(playheadSec);
  },[wide,playheadSec]);

  if (!wide) {
    const approved=cut.filter(p=>previsShotState(project,node,p.id)==='Approved').length;
    const subjects=(stageLayout?.objects ?? []).filter(o=>o.kind!=='building');
    return <section aria-label="Previs review" className="flex h-full min-h-0 flex-col bg-surface text-xs text-text-primary">
      <header className="space-y-1 px-4 py-3">
        <div className="flex items-center justify-between text-text-muted"><span>Previs · {cut.length} in cut</span><span>{approved} approved</span></div>
        <h2 className="truncate text-sm font-semibold">{scene.title}</h2>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="h-[clamp(150px,27vh,320px)] bg-canvas">
          <PrevisViewport3D key={retry} fill showOverlay={false} names="auto" onUnavailable={setFailed}
            place={viewportPlace} placeLight={placeLight}
            viewMode="viewfinder" path={path} optics={optics} renderConfig={renderConfig} blocking={stageLayout}
            detailLevel={detailLevel} moveType={moveType as PrevisViewport3DProps['moveType']} durationSec={plannedDuration}
            cameraOffset={cameraOffset} targetOffset={targetOffset} shotType={shotType} aspectRatio={aspectRatio}
            lensLabel={lens} apertureLabel={aperture} isPlaying={playing} seek={seekRequest}
            onProgress={(_,sec)=>setPlayheadSec(sec)} onEnded={()=>setPlaying(false)} />
        </div>
        <div className="flex items-center gap-3 px-4 py-2 tabular-nums">
          {failed ? <button onClick={()=>setRetry(retry+1)}>Retry 3D</button> :
          <button onClick={()=>{if(playheadSec>=plannedDuration)seekTo(0);setPlaying(!playing);}}>{playing?'Pause':'Play shot'}</button>}
          <input className="min-w-0 flex-1 accent-focus" type="range" aria-label="Rehearsal playhead" step=".01" min={0} max={plannedDuration} value={playheadSec} onChange={e=>seekTo(e.target.valueAsNumber)}/>
          <span>{playheadSec.toFixed(2)} / {plannedDuration.toFixed(2)}s</span>
        </div>
        <ShotPicker project={project} node={node} plans={plans} planId={planId} locked={locked} onSelect={id=>id===planId?seekTo(0):onSelectPlan(id)} />
        <div className="space-y-3 px-4 py-3">
          <div className="flex items-baseline justify-between gap-2"><h3 className="text-sm font-medium">{String(plans.indexOf(panel)+1).padStart(2,'0')} · {panel.label || 'Untitled shot'}</h3><span className="shrink-0 text-text-secondary">{shotState}</span></div>
          {intent?.action && <p className="leading-5 text-text-secondary">{intent.action}</p>}
          <p className="text-text-muted">{[effective.shotType,lens,path?'Custom path':moveType.replaceAll('_',' '),aspectRatio].filter(Boolean).join(' · ')}</p>
          {!!subjects.length && <div className="flex flex-wrap gap-2">{subjects.map(o=>{
            const asset=links.find(a=>a.id===o.subjectId);
            return <span key={o.name} className="flex items-center gap-1.5 rounded bg-card px-2 py-1">
              {asset?.image?<img className="size-5 rounded object-cover" alt="" src={asset.image}/>:<span className="size-2 rounded-full" style={{background:o.color}}/>}
              {asset?.name || o.name}
            </span>;
          })}</div>}
          <details><summary className="cursor-pointer py-1">Shot brief</summary>
            {referenceSrc && <img src={referenceSrc} alt="Sketch reference" className="max-h-40 w-full object-contain"/>}
            {panelFields.slice(1).map(([label,value])=>value && <p key={label} className="mt-2"><span className="text-text-muted">{label} · </span>{value}</p>)}
          </details>
          {!!differences.length && <details><summary className="cursor-pointer py-1">Changes from plan · {differences.length}</summary>
            {Object.entries(boardDifferences(panel,snapshot)).map(([k,v])=><p className="mt-1 capitalize" key={k}>{k} · {String(panel[k as keyof ShotPlan] ?? 'Unset')} → {String(v)}</p>)}
          </details>}
          {specBlocked && <p role="alert" className="text-danger">{specFailure?.reasons[0]}</p>}
          {(blockingDirty || lightPreview!==null) && <p className="text-warning">Return to the workspace to apply or discard your edits.</p>}
          <button className="w-full rounded-md border border-subtle py-2 hover:bg-card" onClick={onExpand}>Open Previs workspace ↗</button>
          {placeStagingControls}
        </div>
      </div>
      {approvalFooter}
      {placeViewerDialog}
    </section>;
  }
  const playback = (
    <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 pb-1 text-xs">
              <button type="button" aria-label={playing ? 'Pause' : playScene && inCut(panel) && !locked ? 'Play scene from here' : 'Play shot'} disabled={failed || recording} onClick={() => {
                if (!playing && playheadSec >= plannedDuration - 0.05) seekTo(0);
                setPlaying(value => !value);
              }} className="rounded-md border border-subtle px-2.5 py-1 font-medium hover:bg-card">
                {playing ? 'Pause' : playScene && inCut(panel) && !locked ? 'Play' : 'Play shot'}
              </button>
              {clean ? <button data-exit-preview onClick={()=>setClean(false)}>Exit preview</button> : !fine ? <span className="tabular-nums">{playheadSec.toFixed(2)}s</span> : <>
              {!recording && <select aria-label="Playback scope" className="rounded bg-card p-1" value={playScene ? 'scene' : 'shot'} onChange={e => setPlayScene(e.target.value === 'scene')}>
                <option value="scene">Scene</option><option value="shot">Shot</option>
              </select>}
              <span className="tabular-nums">{playheadSec.toFixed(2)}s{!room && tab==='spline' && !recording && ' /'}</span>
              {!room && tab==='spline' && !recording && durationField}
              {!recording && <>
                {tab==='spline' && <button disabled={!plannedDuration} onClick={()=>{
                  setCollapsed(false);
                  const marks=markAtPlayhead(actionMarks,plannedDuration,playheadSec);
                  setBeatId(marks.find(m=>!actionMarks.includes(m))?.id ?? '');setActionMarks(marks);
                }}>+ Beat</button>}
                {tab==='stage' ? <button disabled={!stageLayout || playing} aria-pressed={top} onClick={()=>setTop(!top)}>{top?'3D stage':'Top down'}</button>
                  : <button aria-pressed={guides} className="ml-auto aria-pressed:text-warning" onClick={()=>setGuides(!guides)}>Guides</button>}
              </>}
              {!recording && <button onClick={()=>setClean(true)}>Clean preview</button>}
              </>}
            </div>
);
  const picture = (
    <section aria-label="Previs viewport" className="flex min-h-0 min-w-0 flex-col border-r border-subtle bg-canvas">
            {!clean && !recording && <CameraBar project={project} node={node} planId={planId} disabled={posting || approving || isGeneratingLayout} act={cameraAction}/>}
            {fine && !clean && !playing && !recording && <div className="flex items-center justify-between gap-2 px-3 pt-2 text-xs text-text-secondary">
              <span>{tab==='stage' ? 'Double-click to focus' : tab==='lighting'? (place ? `${place.name} lighting` : 'Scene lighting') : 'Shot camera'}</span>
              <label>Names <select aria-label="Names" className="rounded bg-card px-1 py-0.5" value={names} onChange={e=>setNames(e.target.value as typeof names)}>
                <option value="auto">Auto</option><option value="all">All</option><option value="hidden">Hidden</option>
              </select></label>
            </div>}
            {failed && <button className="p-2 text-xs text-warning" onClick={()=>{setFailed(false);setRetry(n=>n+1);}}>Enable WebGL, then retry 3D</button>}
            <VirtualCamera tray={room?tray:null} key={retry} clean={clean} fps={project.fps || 24} takeId={JSON.stringify([project.id,node.id,planId])}
              selected={Boolean(standIn)} reveal={()=>setCollapsed(false)} onStage={()=>{setTop(false);setTab('stage');}} unavailable={failed} inspector={keyPanel} tracks={tracks}
              map={!clean && top && tab==='stage' && stageLayout && !playing && !savingBlocking && !isGeneratingLayout ? <StageMap layout={stageLayout} select={selectActor} change={changeStageBlocking}/> : undefined}
              lighting={tab === 'lighting'} sec={playheadSec} onPath={changePath} recording={recording} onRecording={setRecording}
              onSeek={seekTo}
              onUndo={history.length ? () => { setPath(history[history.length - 1]); setHistory(history.slice(0,-1)); } : undefined}
              view={{
                names:clean || recording || playing ? undefined : names, hoveredObject:tab==='stage'?hovered:undefined,
                place: viewportPlace, placeLight,
                onUnavailable:setFailed, selectedObject: tab==='stage' ? selected : undefined, onSelectObject:selectActor,
                showOverlay: !clean && guides && tab !== 'stage',
                path, optics, renderConfig, detailLevel, cameraOffset, targetOffset, shotType,
                blocking: tab === 'stage' ? stageLayout : proposalBlocking,
                moveType: moveType as PrevisViewport3DProps['moveType'],
                durationSec: Math.max(0.1, plannedDuration || 0.1),
                aspectRatio, lensLabel: lens, apertureLabel: aperture, isPlaying: playing,
                viewMode: !clean && tab === 'stage' ? 'god_view' : 'viewfinder',
                onBlockingChange: !clean && tab === 'stage' && !playing && !dirty && !savingBlocking && !isGeneratingLayout ? changeStageBlocking : undefined,
                seek: seekRequest,
                onProgress: (_, sec) => setPlayheadSec(playing ? Math.round(sec * 100) / 100 : sec),
                onEnded: () => { if (playScene && nextPlan && !locked) onSelectPlan(nextPlan.id, { play: true }); else setPlaying(false); },
              }} />
            {(!room || clean) && playback}
            {!room && <>            {!clean && !recording && <SceneStrip project={project} node={node} plans={plans} planId={planId} locked={locked} playheadSec={playheadSec}
              onSelect={(id, sec) => onSelectPlan(id, { sec })}
              onSeek={sec => { if (!recording) seekTo(sec); }} />}
</>}
          </section>);
  if (room) return <Tabs.Root value={tab} onValueChange={value=>{setTop(false);setTab(value);}} className="h-full min-h-0 bg-surface text-text-primary">
    <RoomLayout picture={<div className={clean?'fixed inset-0 z-50 grid bg-canvas':'absolute inset-0 grid'}>{picture}</div>}
      tray={<><div ref={setTray} hidden={!fine} className="space-y-2"/>{!clean && playback}</>}
      fields={<>
        {placeStagingControls}
        <SimpleCamera size={shotType} lens={lens} height={framing?.angle} move={moveType} customMove={!!path} disabled={pending || recording}
          onSize={value=>setShotType(value as typeof shotType)} onLens={setLens} onMove={setMoveType}
          onHeight={angle=>editFraming({angle})} onSimpleMove={()=>changePath()}/>
        <div className="border-t border-subtle pt-2">
          <button type="button" aria-expanded={fine} disabled={mustShow}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-text-secondary hover:text-text-primary disabled:opacity-60"
            onClick={()=>setFineTune(!fineTune)}>
            <ChevronDown className={`size-4 transition-transform ${fine ? 'rotate-180' : ''}`} aria-hidden="true" />Fine-tune
          </button>
        </div>
        <div hidden={!fine} className="space-y-5">{tools}<div inert={recording}>{controls}</div></div>
      </>} action={approvalFooter}/>
      {placeViewerDialog}
  </Tabs.Root>;
  return (
    <Tabs.Root value={tab} onValueChange={value => {
      setTop(false);setCollapsed(false);setTab(value);
    }} className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-surface text-text-primary">
      <header className={clean ? "hidden" : "flex shrink-0 items-center gap-3 border-b border-subtle px-4 py-3"}>
        <Box className="size-4 shrink-0 text-text-secondary" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs text-text-muted">{wide ? `Shot ${String(plans.indexOf(panel)+1).padStart(2,"0")} · ${scene.title}` : "Previs"}</div>
          <h3 className="truncate text-sm font-semibold">{wide ? panel.label || scene.title : scene.title}</h3>
        </div>
        {wide && tools}
        <span role="status" className="text-xs text-text-secondary">
          {wide ? <>{shotState}<span className="ml-2 text-text-muted">{recording ? 'Recording' : savingPlan || savingBlocking ? 'Saving…' : saveError || blockingError ? 'Save failed' : dirty || blockingDirty || lightPreview !== null ? 'Unsaved' : isSaved ? 'Saved' : ''}</span></> : savingPlan ? 'Saving…' : dirty ? 'Unsaved changes' : planChanged ? 'Plan changed' : isSaved ? 'Saved' : isCurrent ? 'Approved' : approvedRehearsal ? 'Review changes' : 'Draft'}
        </span>
        {wide && !recording && <button className="text-xs" aria-expanded={!collapsed} onClick={()=>setCollapsed(!collapsed)}>{collapsed?'Show inspector':'Hide inspector'}</button>}
        {wide && <details className="relative shrink-0">
          <summary aria-label="More shot actions" className="cursor-pointer list-none rounded px-2 py-1 hover:bg-card">•••</summary>
          <div className="absolute right-0 z-30 grid w-48 gap-1 rounded-md border border-subtle bg-surface p-2 text-left text-xs shadow-lg">
                {onCreateVariant && <button disabled={locked || lightPreview !== null} className="p-2 text-left hover:bg-card" onClick={onCreateVariant}>Duplicate scene Previs</button>}

            {shot && !complete && <button disabled={locked || lightPreview !== null} className="p-2 text-left hover:bg-card" onClick={() => onFocusNode?.(shot.id, 'frames')}>Open Shot</button>}
          </div>
        </details>}
      </header>
        <div className={clean ? "fixed inset-0 z-50 grid bg-canvas" : collapsed || recording ? "grid min-h-0 flex-1 grid-cols-1" : "grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_clamp(285px,29vw,380px)]"}>
          {picture}
          <div className={clean || collapsed || recording ? "hidden" : "flex min-h-0 min-w-0 flex-col"} inert={recording}>{controls}</div>
        </div>
        {placeViewerDialog}
    </Tabs.Root>
  );
}
