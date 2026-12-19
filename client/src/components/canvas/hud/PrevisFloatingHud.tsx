import { VirtualCamera } from './VirtualCamera';
import type { CameraPath } from '../../../../../server/src/domain/previs/camera';
import { CAMERA_LABELS, type CameraBody } from '../../../../../server/src/domain/cameraPackage';
import { LightRigEditor } from './LightRigEditor';
import { effectiveOptics } from '../../../../../server/src/domain/previs/camera';
import { cameraReport, cameraReportText } from '../../../../../server/src/domain/cameraReport';
import { BoardProposal } from './BoardProposal';
import { BlockingEditor, updateGaze } from './BlockingEditor';
import { previsRenderConfigFor, projectShowTransform } from '../../../utils/three/previsRenderConfigFor';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import { resolveMediaPreviewSrc } from '../../../utils/storyboardPreview';
import { rehearsalCameraDefaults, rehearsalDuration } from '../../../../../server/src/domain/shotRehearsal';
import { currentGenerationRehearsal } from '../../../../../server/src/services/rehearsalContext';
import { Tabs } from 'radix-ui';
import { DEFAULT_PREVIS_DETAIL, PREVIS_DETAIL_LEVELS, type PrevisDetailLevel } from '../../../../../server/src/domain/previsDetail';
import { REHEARSAL_MOVES, rehearsalPanelAspectRatio, rehearsalPanelIntent, seedPrevisShot, storyboardRehearsalCamera } from '../../../../../server/src/domain/rehearsalIntent';
import { formatStoryboardCamera, inCut, shotViewpointSubject, type ShotPlan } from '../../../../../server/src/domain/storyboard';
import { lookMeaning, travelMeaning, shotSpecFromPanel, specAperture } from '../../../../../server/src/domain/shotSpec';
import type { PrevisSpecIssue } from '../../../../../server/src/services/previsLayout';
import { approveRehearsalWithFrames, SpecMismatchError } from '../../../services/rehearsalApproval';
import { renderRehearsalStills } from '../../../utils/three/previsFrames.js';
import type { PrevisLayout } from '../../../../../server/src/services/previsLayout';
import { PrevisViewport3D, type PrevisViewport3DProps } from '../graph/PrevisViewport3D';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useHudDraft } from '../graph/HudDraftContext';
import { ActionMarksEditor } from './ActionMarksEditor';
import type { ActionMark } from '../../../../../server/src/domain/generationTiming';
import { apiFetch } from '../../../services/api';
import { useAppliedDrafts } from '../../../services/useSkillGeneration';
import type { FilmProject, VersionNode } from '../../../types';
import type { PrevisShot } from '../../../../../server/src/services/projectService';
import { toast } from '../../../services/toastService';
import { ArrowRight, Box, Camera, Move3d, Sun } from 'lucide-react';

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
  onCreateVariant?: () => void;
  onFocusNode?: (nodeId: string, tab?: string) => void;
  /** `workspace`: the full-screen layout, a large viewport over the scene's shot strip beside the controls. */
  layout?: 'panel' | 'workspace';
}

type ShotState = 'Approved' | 'Stale' | 'Draft' | 'Not started';

/** Where a shot stands in this Previs, for the shot picker. */
function previsShotState(project: FilmProject, previs: VersionNode, planId: string): ShotState {
  const record = previs.previsShots?.[planId];
  if (record?.approvedRehearsal) return currentGenerationRehearsal(project, previs, planId) ? 'Approved' : 'Stale';
  return record?.blocking || record?.camera ? 'Draft' : 'Not started';
}

/**
 * The Scene's Previs: one set and light rig, and a camera per shot plan. A shot picker switches the shot being
 * rehearsed; approving a shot creates or updates its Shot.
 */
export function PrevisFloatingHud(props: PrevisFloatingHudProps) {
  const { node, project, focusPlanId } = props;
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
  // Where the next shot starts playing when the user jumps to it on the scene strip or plays through.
  const [entry, setEntry] = useState<{ sec: number; play: boolean }>({ sec: 0, play: false });
  const selectPlan = (id: string, next: { sec?: number; play?: boolean } = {}) => {
    setEntry({ sec: next.sec ?? 0, play: next.play ?? false });
    setPlanId(id);
  };
  if (!scene || !activePlanId) {
    return (
      <div className="flex h-full min-h-0 w-full flex-col overflow-y-auto bg-surface p-4 text-xs text-text-primary">
        <p className="mb-4 text-text-secondary">Add a shot plan in the Scene's Shots to rehearse it here.</p>
        <LightRigEditor key={node.id} project={project} previsNode={node} onUpdateProject={props.onUpdateProject} />
      </div>
    );
  }
  return <PrevisShotWorkspace key={activePlanId} {...props} scene={scene} plans={plans} planId={activePlanId} onSelectPlan={selectPlan} entry={entry} />;
}

const stateMark: Record<ShotState, string> = {
  Approved: 'bg-success', Stale: 'bg-warning', Draft: 'bg-text-muted', 'Not started': 'bg-transparent',
};

/**
 * The scene as one strip: each shot a segment as long as its duration, with its state and the playhead.
 * Clicking a segment picks that shot at that moment.
 */
function SceneStrip({ project, node, plans, planId, locked, playheadSec, onSelect, onSeek }: {
  project: FilmProject; node: VersionNode; plans: ShotPlan[]; planId: string; locked: boolean; playheadSec: number;
  onSelect: (planId: string, sec: number) => void; onSeek: (sec: number) => void;
}) {
  const durations = plans.map(plan => rehearsalDuration(plan, node.previsShots?.[plan.id]) ?? 4);
  const total = durations.reduce((sum, value) => sum + value, 0);
  const activeIndex = plans.findIndex(plan => plan.id === planId);
  const sceneSec = durations.slice(0, activeIndex).reduce((sum, value) => sum + value, 0) + playheadSec;
  return (
    <nav aria-label="Shots in this Previs" data-testid="previs-shots" className="shrink-0 space-y-1.5 border-t border-subtle px-4 pb-3 pt-2">
      <div className="flex items-baseline justify-between text-xs tabular-nums text-text-muted">
        <span>Scene · {plans.length} {plans.length === 1 ? 'shot' : 'shots'}</span>
        <span><span className="text-text-primary">{sceneSec.toFixed(1)}s</span> / {total.toFixed(1)}s</span>
      </div>
      <div className="flex gap-0.5 overflow-x-auto custom-scrollbar">
        {plans.map((plan, index) => {
          const active = plan.id === planId;
          const state = previsShotState(project, node, plan.id);
          const duration = durations[index];
          return (
            <button key={plan.id} type="button" aria-pressed={active} disabled={locked && !active}
              title={locked && !active ? 'Save or discard this shot\'s changes first' : `${plan.label || `Shot ${index + 1}`} · ${duration.toFixed(1)}s · ${state}`}
              style={{ flexGrow: duration, flexBasis: 0 }}
              onClick={event => {
                const box = event.currentTarget.getBoundingClientRect();
                const sec = box.width > 0 ? Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1) * duration : 0;
                if (active) onSeek(sec); else onSelect(plan.id, sec);
              }}
              className={`group relative min-w-24 overflow-hidden rounded-md border px-2 pb-2 pt-1.5 text-left text-xs transition-colors disabled:opacity-50 ${active ? 'border-text-primary bg-card text-text-primary' : 'border-subtle text-text-secondary hover:bg-card'}`}>
              <span className="flex min-w-0 items-baseline gap-1.5">
                <span className="tabular-nums text-text-muted">{String(index + 1).padStart(2, '0')}</span>
                <span className="truncate">{plan.label || `Shot ${index + 1}`}</span>
              </span>
              <span className={`block truncate ${state === 'Stale' ? 'text-warning' : 'text-text-muted'}`}>{duration.toFixed(1)}s · {state}</span>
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
            <span className={state === 'Stale' ? 'text-amber-500' : 'text-text-muted'}>· {state}</span>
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
  initialTab,
  tabRequestId,
  onCreateVariant,
  onFocusNode,
  scene,
  plans,
  planId,
  onSelectPlan,
  entry,
  layout = 'panel',
}: PrevisFloatingHudProps & {
  scene: VersionNode; plans: ShotPlan[]; planId: string;
  onSelectPlan: (planId: string, entry?: { sec?: number; play?: boolean }) => void;
  entry: { sec: number; play: boolean };
}) {
  const wide = layout === 'workspace';
  const panel = plans.find(plan => plan.id === planId)!;
  // A shot not yet opened in this Previs starts from the same seed the server stores for it.
  const record: PrevisShot = node.previsShots?.[planId] ?? seedPrevisShot(panel, scene.artifacts.metadata?.aspectRatio, project.aspectRatio);
  const detailFieldId = useId();
  const [tool, setTab] = useState(initialTab ?? 'spline');
  const tab = tool === 'plan' ? 'spline' : tool;
  const [recording, setRecording] = useState(false);
  useEffect(() => { if (!wide) setRecording(false); }, [wide]);
  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab, tabRequestId]);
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
  const initialOverrides = record?.camera ?? {};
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
  const [lightPreview, setLightPreview] = useState<VersionNode['lightRig'] | null>(null);
  const renderConfig = useMemo(() => previsRenderConfigFor(project,
    lightPreview === null ? node : { ...node, lightRig: lightPreview }), [project, node, lightPreview]);
  const [blocking, setBlocking] = useState<PrevisLayout>();
  const [blockingRevision, setBlockingRevision] = useState(0);
  // The stored layout this edit started from. The server accepts the save if that layout is unchanged,
  // even when unrelated work (frame renders, other nodes) has bumped the project revision meanwhile.
  const [blockingBase, setBlockingBase] = useState<PrevisLayout | null>(null);
  const [blockingScope, setBlockingScope] = useState<'shot' | 'set'>('shot');
  const effectiveBlocking = record?.blocking ?? node.previsBlocking;
  const framing = (blocking ?? effectiveBlocking)?.camera;
  const editFraming = (patch: Partial<NonNullable<PrevisLayout['camera']>>) => {
    if (!blocking?.camera) return;
    setBlocking({ ...blocking, camera: { ...blocking.camera, ...patch } });
  };
  const [savingBlocking, setSavingBlocking] = useState(false);
  const [playing, setPlaying] = useState(entry.play);
  const blockingDrafts = useAppliedDrafts();
  const affectedPanels = plans.length;
  const saveBlocking = async (
    layout = blocking, scope = blockingScope, revision = blockingRevision, base = blockingBase,
  ): Promise<boolean> => {
    if (!layout) return false;
    setSavingBlocking(true);
    try {
      const appliedDrafts = blockingDrafts.list();
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/previs-blocking`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ blocking: layout, revision, base, ...(scope === 'shot' ? { planId } : {}), ...(appliedDrafts.length ? { appliedDrafts } : {}) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Check the stand-in names and positions.');
      blockingDrafts.clear();
      onUpdateProject(result.project);
      setBlocking(undefined);
      toast.success(scope === 'shot' ? 'Shot blocking saved' : 'Set saved');
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save the blocking.');
      return false;
    } finally {
      setSavingBlocking(false);
    }
  };
  useHudDraft(Boolean(blocking), () => saveBlocking(), { reviewOnClose: true });

  const changeStageBlocking = (next: PrevisLayout) => {
    const layout = updateGaze(blocking ?? effectiveBlocking, next);
    setBlocking(layout);
    if (blocking) return;
    const revision = project.revision ?? 0;
    const base = record?.blocking ?? null;
    setBlockingScope('shot');
    setBlockingRevision(revision);
    setBlockingBase(base);
    void saveBlocking(layout, 'shot', revision, base);
  };

  const [savingPlan, setSavingPlan] = useState(false);
  const [isSaved, setIsSaved] = useState(false);

  const shotDirty = JSON.stringify(path) !== JSON.stringify(initialOverrides.path) ||
    cameraBody !== initialOverrides.cameraBody || plannedDuration !== baselineDuration || shotType !== initialOverrides.shotType ||
    JSON.stringify(actionMarks) !== JSON.stringify(savedMarks) ||
    moveType !== (initialOverrides.cameraMovement || 'static') ||
    lens !== defaultLens ||
    aperture !== defaultAperture ||
    cameraOffset.some((value, index) => value !== (initialOverrides.cameraOffset?.[index] ?? 0)) ||
    targetOffset.some((value, index) => value !== (initialOverrides.targetOffset?.[index] ?? 0));
  const dirty = shotDirty || detailLevel !== savedDetailLevel;

  const savePlan = async () => {
    if (!Number.isFinite(plannedDuration) || plannedDuration <= 0 || plannedDuration > 300) return false;
    setSavingPlan(true);
    try {
      let revision = project.revision ?? 0;
      if (detailLevel !== savedDetailLevel) {
        const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ previsDetailLevel: detailLevel }),
        });
        const result = await response.json();
        if (!response.ok) return false;
        onUpdateProject(result.project);
        revision = result.project.revision ?? revision;
      }
      if (shotDirty) {
        const { cameraBody: _savedBody, ...savedCamera } = initialOverrides;
        const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/shots/${encodeURIComponent(planId)}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision,
            plannedDurationSec: plannedDuration,
            actionMarks,
            camera: {
              ...savedCamera,
              path,
              ...(cameraBody ? { cameraBody } : {}),
              cameraMovement: moveType,
              shotType,
              lensFocalLength: lens,
              aperture,
              cameraOffset,
              targetOffset,
            },
          }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not save the shot camera.');
        onUpdateProject(result.project);
      }
      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 2000);
      return true;
    } finally {
      setSavingPlan(false);
    }
  };

  useHudDraft(dirty, savePlan, {
    signature: JSON.stringify({ detailLevel, plannedDuration, actionMarks, path, moveType, cameraBody, lens, aperture, cameraOffset, targetOffset, shotType }),
    valid: Number.isFinite(plannedDuration) && plannedDuration > 0 && plannedDuration <= 300,
  });

  const [approving, setApproving] = useState(false);
  const [warnings, setWarnings] = useState<PrevisSpecIssue[]>([]);
  const [specFailure, setSpecFailure] = useState<{ reasons: string[]; issues: PrevisSpecIssue[]; signature: string }>();
  const approvalSignature = JSON.stringify({ panel, detailLevel, plannedDuration, actionMarks, path, moveType, cameraBody, lens, aperture, cameraOffset, targetOffset, shotType, blocking: effectiveBlocking });
  // Approval stays blocked until the previs changes: the same inputs would be refused for the same reasons.
  const specBlocked = Boolean(specFailure && specFailure.signature === approvalSignature);
  const approve = async () => {
    setApproving(true);
    try {
      if (dirty && !await savePlan()) throw new Error('Could not save rehearsal changes.');
      const updated = await approveRehearsalWithFrames({
        projectId: project.id, previsId: node.id, planId,
        apiFetch: async (url, init) => {
          const response = await apiFetch(url, init);
          if (url.endsWith('/approve') && response.ok) {
            setWarnings((await response.clone().json()).warnings ?? []);
          }
          return response;
        },
        // The start (t = 0) and end (t = duration) frames come from the same pure render path as the viewport.
        capture: fresh => {
          const approved = fresh.nodes[node.id]?.previsShots?.[planId]?.approvedRehearsal;
          if (!approved) throw new Error('The approved rehearsal is missing.');
          return Promise.resolve(renderRehearsalStills(approved, projectShowTransform(fresh)));
        },
      });
      setSpecFailure(undefined);
      onUpdateProject(updated.project);
      toast.success(shot ? 'Rehearsal approved' : 'Rehearsal approved · Shot created');
    } catch (error) {
      if (error instanceof SpecMismatchError) {
        setSpecFailure({ reasons: error.reasons, issues: error.issues, signature: approvalSignature });
        setTab('plan');
      } else toast.error(error instanceof Error ? error.message : 'Could not approve the rehearsal.');
    } finally {
      setApproving(false);
    }
  };

  const proposalBlocking = blocking && blockingScope === 'shot' ? blocking : effectiveBlocking;
  const shot = project.nodes[panel.linkedShotId ?? ''];
  const aspectRatio = rehearsalPanelAspectRatio(panel, initialOverrides.aspectRatio ?? scene?.artifacts.metadata?.aspectRatio, project.aspectRatio);
  const [aspectWidth, aspectHeight] = aspectRatio.split(':').map(Number);
  const viewAspect = aspectWidth / aspectHeight || 16 / 9;
  const optics = useMemo(() => effectiveOptics(project.camera, cameraBody, viewAspect, lens),
    [project.camera, cameraBody, viewAspect, lens]);
  const approvedRehearsal = record?.approvedRehearsal;
  const report = useMemo(() => approvedRehearsal && cameraReport(approvedRehearsal), [approvedRehearsal]);
  const intent = panel && rehearsalPanelIntent(panel, aspectRatio);
  // Current means a Shot can use it: approved for this panel and still matching its scene and assets.
  const isCurrent = Boolean(currentGenerationRehearsal(project, node, planId));
  const approvedIntent = approvedRehearsal?.context?.panel;
  const planChanged = Boolean(approvedIntent && (approvedIntent.signature !== intent?.signature || approvedIntent.referenceUrl !== intent?.referenceUrl));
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
  const handleGenerate3DLayout = async () => {
    setIsGeneratingLayout(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/${blockingScope === 'set' ? 'set/suggest' : 'previs-layout'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(blockingScope === 'set' ? {} : { detailLevel, planId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not suggest scene blocking.');
      blockingDrafts.set(result.draftId ?? result.traceId);
      setBlocking(result.layout);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not suggest scene blocking.');
    } finally {
      setIsGeneratingLayout(false);
    }
  };

  const editBlocking = (scope: 'shot' | 'set') => {
    blockingDrafts.clear();
    setBlockingScope(scope);
    setBlocking(scope === 'shot' ? effectiveBlocking ?? { objects: [] } : node.previsBlocking ?? { objects: [] });
    setBlockingRevision(project.revision ?? 0);
    setBlockingBase((scope === 'shot' ? record?.blocking : node.previsBlocking) ?? null);
  };
  const panelSpec = shotSpecFromPanel(panel, { lens: initialOverrides.lensFocalLength, aperture: initialOverrides.aperture,
    viewpointSubject: shotViewpointSubject(project.assets, panel) });
  const specRows: [string, string][] = [
    ['Shot size', panelSpec.shotSize ?? 'Not set'],
    ['Lens', panelSpec.lensMm ? `${panelSpec.lensMm}mm · ${specAperture(panelSpec)}` : 'Not set'],
    ['Move', panelSpec.movement.replaceAll('_', ' ')],
    ['Travel', panelSpec.travel ? travelMeaning(panelSpec.travel) : 'Not set'],
    ['Look target', panelSpec.lookTarget ?? 'Not set'],
    ['Look', panelSpec.look ? `${panelSpec.look} (${lookMeaning(panelSpec.look)})` : 'Not set'],
  ];
  const lenses = ['8mm fisheye', '18mm', '24mm', '35mm Prime', '50mm', '85mm', '135mm'];
  const panelFields = [
    ['Action', intent?.action], ['Composition', intent?.composition], ['Look', intent?.look], ['Look target', intent?.lookTarget], ['Travel', intent?.travel],
    ['Editorial transition', intent?.transition],
  ];

  const locked = lightPreview !== null || recording || dirty || Boolean(blocking) || approving || savingPlan;
  const nextPlan = plans[plans.findIndex(plan => plan.id === planId) + 1];
  const seekTo = (sec: number) => {
    setPlaying(false);
    setPlayheadSec(sec);
    setSeekRequest(old => ({ sec, id: (old?.id ?? 0) + 1 }));
  };
  const tools = (
    <Tabs.List aria-label="Previs workspace" className="flex shrink-0 items-center gap-1 p-1">
      {([['spline', 'Camera', Camera], ['stage', 'Blocking', Move3d], ['lighting', 'Lighting', Sun]] as const).map(([id, label, Icon]) => (
        <Tabs.Trigger disabled={recording || (lightPreview !== null && id !== tab)} key={id} value={id}
          className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-xs text-text-secondary hover:bg-card hover:text-text-primary disabled:opacity-60 data-[state=active]:bg-amber-500/10 data-[state=active]:font-medium data-[state=active]:text-amber-400">
          <Icon className="size-3.5" />{label}
        </Tabs.Trigger>
      ))}
    </Tabs.List>
  );
  const controls = (
    <>
      {!wide && tools}
      <Tabs.Content value={tab} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-xs">
        <details open={specBlocked || tool === 'plan' || undefined} className="space-y-3 border-b border-subtle pb-3">
          <summary className="cursor-pointer font-medium">Shot brief · {panel.label || 'Untitled shot'}</summary>

            {referenceSrc && <figure>
              <figcaption className="mb-2 font-medium">Sketch reference</figcaption>
              <img src={referenceSrc} alt="Sketch reference for this shot" className="max-h-44 w-full rounded-md bg-black object-contain" />
            </figure>}
            {<BoardProposal key={panel.id} project={project} scene={scene} panel={panel} onUpdateProject={onUpdateProject}
              plan={{ id: node.id, durationSec: plannedDuration, fps: project.fps, aspectRatio, blocking: proposalBlocking,
                camera: { path, cameraMovement: moveType, lensFocalLength: lens, cameraOffset, targetOffset, shotType } }} />}
            <section aria-label="Shot plan spec" className="space-y-1 rounded-lg border border-subtle p-2.5">
              <h4 className="font-medium">Scene shot plan</h4>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                {specRows.map(([label, value]) => <div key={label} className="contents"><dt className="text-text-muted">{label}</dt><dd>{value}</dd></div>)}
              </dl>
              {panelSpec.unparsed.length > 0 && <p className="text-text-secondary">Could not read: {panelSpec.unparsed.join(', ')}. Fix these on the shot plan.</p>}
            </section>
            {specFailure && specBlocked && (
              <div role="alert" className="space-y-1 rounded-lg border border-danger p-2.5 text-danger">
                <p className="font-medium">Spec cannot be satisfied. Change the camera or blocking, or edit the shot plan.</p>
                <ul className="list-disc space-y-0.5 pl-4">{specFailure.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
              </div>
            )}
            {intent?.staleFrame && <p className="text-text-secondary">The generated scene frame is out of date. Refresh it in Shots to use it for this rehearsal.</p>}
            {planChanged && <p className="text-text-secondary">The shot plan changed after approval. Review the plan and approve a new revision.</p>}
            <div className="flex flex-wrap items-center justify-between gap-2 border-y border-subtle py-2">
              <span className="text-text-secondary">{formatStoryboardCamera(panel)} · {aspectRatio} · {plannedDuration}s</span>
              <button type="button" onClick={resetCameraFromPanel} className="rounded border border-subtle px-2 py-1">Use plan camera and timing</button>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
              {panelFields.map(([label, value]) => value && <div key={label} className="contents">
                <dt className="text-text-muted">{label}</dt><dd className="whitespace-pre-wrap">{value}</dd>
              </div>)}
            </dl>
        </details>
        {(tab === 'spline' || tab === 'stage') && (
          <div className="space-y-2">
            {tab === 'spline' && <details className="space-y-2"><summary className="cursor-pointer text-text-secondary">Camera body and report</summary>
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
            {report && <section aria-label="Camera report" className="text-xs leading-5">
              <strong>Approved camera{!isCurrent || dirty ? ' (previous plan)' : ''}</strong>
              <p>{cameraReportText(report)}</p>
              <p>Gate {report.gate.widthMm.toFixed(2)} × {report.gate.heightMm.toFixed(2)} mm · Distance to lead ({report.lead}) {report.start.distanceM.toFixed(1)} → {report.end.distanceM.toFixed(1)} m</p>
            </section>}
            </details>}
            {!wide && tab === 'spline' && <p className="text-xs leading-5 text-text-secondary">Open full screen to fly the camera, record a move or edit keyframes.</p>}
            {!wide && <PrevisViewport3D path={path} optics={optics} renderConfig={renderConfig} blocking={blocking ?? effectiveBlocking} detailLevel={detailLevel}
              moveType={moveType as PrevisViewport3DProps['moveType']} durationSec={Math.max(0.1, plannedDuration || 0.1)}
              cameraOffset={cameraOffset} targetOffset={targetOffset}
              aspectRatio={aspectRatio} isPlaying={tab === 'spline' && playing} lensLabel={lens} apertureLabel={aperture} shotType={shotType}
              viewMode={tab === 'stage' ? 'god_view' : 'viewfinder'}
              onBlockingChange={tab === 'stage' && !savingBlocking && !isGeneratingLayout ? changeStageBlocking : undefined} showScrubber
              onProgress={(_, sec) => setPlayheadSec(Math.round(sec * (playing ? 10 : 100)) / (playing ? 10 : 100))} />}
            {tab === 'spline' && (
              <div className="grid gap-3">
                <div className="grid grid-cols-2 gap-2">
                  <label className="grid min-w-0 gap-1">Duration (s)
                    <input type="number" min="0.1" max="300" step="0.1" value={plannedDuration}
                      onChange={event => {
                        const duration = Number(event.target.value);
                        setPlannedDuration(duration);
                        seekTo(plannedDuration > 0 ? playheadSec * duration / plannedDuration : 0);
                      }} className="w-full min-w-0 rounded border border-subtle bg-canvas p-2" />
                  </label>
                  {([
                    ['Lens', lens, setLens, lenses],
                    ['Aperture', aperture, setAperture, ['f/1.4', 'f/1.8', 'f/2', 'f/2.8', 'f/4.0', 'f/5.6', 'f/8.0', 'f/11']],
                    ['Movement', moveType, setMoveType, REHEARSAL_MOVES],
                  ] as const).filter(([label]) => !path || label === 'Aperture').map(([label, value, update, options]) => (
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
                {path ? <p className="text-text-secondary">Custom path · {path.keys.length} keys. {wide ? 'Select a diamond, then Edit key to adjust the camera.' : 'Open full screen to edit this move.'}</p> :
                <details className="space-y-2">
                  <summary className="cursor-pointer text-text-secondary">Advanced offsets</summary>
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
              </div>
            )}
            {tab === 'spline' && <ActionMarksEditor marks={actionMarks} durationSec={plannedDuration} playheadSec={playheadSec}
              disabled={savingPlan} onChange={setActionMarks} />}
            {tab === 'spline' && <div className="flex flex-wrap gap-2">
              {!wide && <button type="button" onClick={() => setPlaying(value => !value)} className="rounded border border-subtle px-2 py-1">{playing ? 'Pause rehearsal' : 'Play rehearsal'}</button>}
              <button type="button" disabled={!dirty || savingPlan || Boolean(blocking)} onClick={() => void savePlan().catch(error => toast.error(error.message))} className="rounded border border-subtle px-2 py-1 disabled:opacity-50">Save camera</button>
            </div>}
          </div>
        )}

        {tab === 'stage' && (
          <div className="space-y-3">
            <details className="space-y-2"><summary className="cursor-pointer text-text-secondary">Stage detail</summary>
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
              <button type="button" disabled={!dirty || savingPlan || approving || Boolean(blocking)}
                onClick={() => void savePlan().then(saved => { if (!saved) toast.error('Could not save rehearsal changes.'); }).catch(error => toast.error(error.message))}
                className="rounded border border-subtle px-2 py-1 disabled:opacity-50">Save rehearsal settings</button>
            </div></details>
            <p className="text-xs text-text-secondary">{blocking
              ? blockingScope === 'shot' ? 'Editing this shot’s marks.' : `Editing the set shared by ${affectedPanels} ${affectedPanels === 1 ? 'shot' : 'shots'}.`
              : record?.blocking ? 'This shot has its own blocking.' : `This shot uses the set shared by ${affectedPanels} ${affectedPanels === 1 ? 'shot' : 'shots'}.`}</p>
            {framing && (
              <div className="space-y-2 rounded-lg border border-subtle p-2.5">
                <p className="text-text-secondary">
                  Camera aims at {framing.subjects.join(', ')} · {framing.angle} angle
                  {framing.anchor === 'tail_light' ? ' · Tail light' : ''}
                  {framing.reveal ? ` · Reveal near ${(framing.reveal.at * plannedDuration).toFixed(1)}s` : ''}
                </p>
                {blocking?.camera && (
                  <div className="grid grid-cols-2 gap-2">
                    <Select value={framing.angle} onValueChange={(angle: NonNullable<PrevisLayout['camera']>['angle']) => editFraming({ angle })}>
                      <SelectTrigger aria-label="Camera angle" className="h-8 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {(['overhead', 'high', 'eye', 'low'] as const).map(angle => (
                          <SelectItem key={angle} value={angle}>{angle} angle</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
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
            {blocking ? (
              <>
                <BlockingEditor blocking={blocking} blockingScope={blockingScope} plannedDuration={plannedDuration} onChange={setBlocking} />
                <div className="flex flex-wrap gap-2 text-xs">
                  <button type="button" onClick={() => void handleGenerate3DLayout()} disabled={isGeneratingLayout}>{isGeneratingLayout ? 'Suggesting…' : blockingScope === 'set' ? 'Suggest set' : 'Suggest from plan'}</button>
                  <button type="button" disabled={savingBlocking || isGeneratingLayout} onClick={() => { blockingDrafts.clear(); setBlocking(undefined); }}>Cancel</button>
                  <button type="button" disabled={savingBlocking || isGeneratingLayout} onClick={() => void saveBlocking()} className="rounded border border-subtle px-2 py-1">{blockingScope === 'shot' ? 'Save shot blocking' : 'Save set'}</button>
                </div>
              </>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => editBlocking('shot')} className="rounded border border-subtle px-2 py-1">Edit shot blocking</button>
                <button type="button" onClick={() => editBlocking('set')} className="rounded border border-subtle px-2 py-1">Edit set</button>
              </div>
            )}
          </div>
        )}

        {tab === 'lighting' && (
          <LightRigEditor key={node.id} onPreview={setLightPreview} project={project} previsNode={node} onUpdateProject={onUpdateProject} />
        )}
      </Tabs.Content>

      {isCurrent && !dirty && warnings.map(issue =>
        <p role="status" key={issue.code} className="px-4 py-2 text-xs text-amber-500">{issue.message}</p>)}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-subtle px-4 py-3">
        {specBlocked && <span id={`${detailFieldId}-spec-blocked`} className="mr-auto text-danger">Blocked by the shot plan spec</span>}
        {shot && (
          <button type="button" disabled={recording || approving} onClick={() => onFocusNode?.(shot.id, 'frames')}
            className="inline-flex items-center gap-1 rounded-lg border border-subtle px-2.5 py-1.5 text-xs disabled:opacity-50">
            Open Shot <ArrowRight className="size-3" />
          </button>
        )}
        <button type="button" onClick={() => void approve()} disabled={lightPreview !== null || recording || approving || savingPlan || Boolean(blocking) || specBlocked}
          aria-describedby={specBlocked ? `${detailFieldId}-spec-blocked` : undefined}
          className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">
          {approving ? 'Approving and capturing frames…' : isCurrent && !dirty ? 'Approved · recapture frames' : approvedRehearsal ? 'Approve new revision' : shot ? 'Approve rehearsal' : 'Approve · create Shot'}
        </button>
      </div>
    </>
  );

  return (
    <Tabs.Root value={tab} onValueChange={setTab} className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-surface text-text-primary">
      <header className="flex shrink-0 items-center gap-3 border-b border-subtle px-4 py-3">
        <Box className="size-4 shrink-0 text-text-secondary" />
        <div className="min-w-0 flex-1">
          <div className="text-xs text-text-muted">Previs</div>
          <h3 className="truncate text-sm font-semibold">{wide ? panel.label || scene.title : scene.title}</h3>
        </div>
        {wide && tools}
        <span role="status" className="text-xs text-text-secondary">
          {recording ? 'Recording' : savingPlan ? 'Saving…' : dirty ? 'Unsaved changes' : planChanged ? 'Plan changed' : isSaved ? 'Saved' : isCurrent ? 'Approved' : approvedRehearsal ? 'Review changes' : 'Draft'}
        </span>
        {onCreateVariant && (
          <button type="button" disabled={recording || Boolean(blocking) || approving || savingPlan} onClick={onCreateVariant}
            className="rounded border border-subtle px-2 py-1 text-xs disabled:opacity-50">Create variant</button>
        )}
      </header>
      {wide ? (
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_clamp(285px,29vw,380px)]">
          <section aria-label="Previs viewport" className="flex min-h-0 min-w-0 flex-col border-r border-subtle bg-canvas">
            <VirtualCamera sec={playheadSec} onPath={changePath} recording={recording} onRecording={setRecording}
              onSeek={seekTo}
              onUndo={history.length ? () => { setPath(history[history.length - 1]); setHistory(history.slice(0,-1)); } : undefined}
              view={{
                path, optics, renderConfig, detailLevel, cameraOffset, targetOffset, shotType,
                blocking: tab === 'stage' ? blocking ?? effectiveBlocking : proposalBlocking,
                moveType: moveType as PrevisViewport3DProps['moveType'],
                durationSec: Math.max(0.1, plannedDuration || 0.1),
                aspectRatio, lensLabel: lens, apertureLabel: aperture, isPlaying: playing,
                viewMode: tab === 'stage' ? 'god_view' : 'viewfinder',
                onBlockingChange: tab === 'stage' && !playing && !savingBlocking && !isGeneratingLayout ? changeStageBlocking : undefined,
                seek: seekRequest,
                onProgress: (_, sec) => setPlayheadSec(playing ? Math.round(sec * 100) / 100 : sec),
                onEnded: () => { if (nextPlan && !locked) onSelectPlan(nextPlan.id, { play: true }); else setPlaying(false); },
              }} />
            <div className="flex shrink-0 items-center gap-3 px-4 pb-1 text-xs">
              <button type="button" disabled={recording} onClick={() => {
                if (!playing && playheadSec >= plannedDuration - 0.05) seekTo(0);
                setPlaying(value => !value);
              }} className="rounded-md border border-subtle px-2.5 py-1 font-medium hover:bg-card">
                {playing ? 'Pause' : 'Play scene from here'}
              </button>
              <span className="min-w-0 truncate tabular-nums text-text-muted">{panel.label || 'This shot'} · {Math.min(playheadSec, plannedDuration).toFixed(1)}s / {plannedDuration.toFixed(1)}s</span>
              <span className="ml-auto hidden text-text-muted lg:block">{path ? 'Drag keys to retime' : 'Preset · ' + moveType.replaceAll('_', ' ')}</span>
            </div>
            <SceneStrip project={project} node={node} plans={plans} planId={planId} locked={locked} playheadSec={playheadSec}
              onSelect={(id, sec) => onSelectPlan(id, { sec })}
              onSeek={sec => { if (!recording) seekTo(sec); }} />
          </section>
          <div className="flex min-h-0 min-w-0 flex-col" inert={recording}>{controls}</div>
        </div>
      ) : (
        <>
      <ShotPicker project={project} node={node} plans={plans} planId={planId} locked={locked} onSelect={onSelectPlan} />
          {controls}
        </>
      )}
    </Tabs.Root>
  );
}
