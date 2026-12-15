import { storyboardPanelForPrevis } from '../../../../../server/src/domain/variantFamilies';
import { previsRenderConfig } from '../../../../../server/src/domain/lightingRig';
import { previsRenderConfigFor, projectShowTransform } from '../../../utils/three/previsRenderConfigFor';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import { resolveMediaPreviewSrc } from '../../../utils/storyboardPreview';
import { rehearsalCameraDefaults } from '../../../../../server/src/domain/shotRehearsal';
import { currentGenerationRehearsal } from '../../../../../server/src/services/rehearsalContext';
import { Tabs } from 'radix-ui';
import { DEFAULT_PREVIS_DETAIL, PREVIS_DETAIL_LEVELS, type PrevisDetailLevel } from '../../../../../server/src/domain/previsDetail';
import { REHEARSAL_MOVES, rehearsalPanelAspectRatio, rehearsalPanelIntent, storyboardRehearsalCamera } from '../../../../../server/src/domain/rehearsalIntent';
import { formatStoryboardCamera } from '../../../../../server/src/domain/storyboard';
import { lookMeaning, travelMeaning, shotSpecFromPanel, specAperture } from '../../../../../server/src/domain/shotSpec';
import type { PrevisSpecIssue } from '../../../../../server/src/services/previsLayout';
import { approveRehearsalWithFrames, SpecMismatchError } from '../../../services/rehearsalApproval';
import { renderRehearsalStills } from '../../../utils/three/previsFrames.js';
import { PerspectiveCamera, Scene } from 'three';
import { renderPrevisAnimaticToMP4 } from '../../../utils/three/webCodecsExporter';
import type { PrevisLayout } from '../../../../../server/src/services/previsLayout';
import { PrevisViewport3D, type PrevisViewport3DProps } from '../graph/PrevisViewport3D';
import { useId, useMemo, useState } from 'react';
import { useHudDraft } from '../graph/HudDraftContext';
import { apiFetch } from '../../../services/api';
import { useAppliedDrafts } from '../../../services/useSkillGeneration';
import type { FilmProject, VersionNode } from '../../../types';
import { toast } from '../../../services/toastService';
import {
  Box,
  X,
  Copy,
  Check,
  ArrowRight,
  Layers,
  Code,
  Loader2,
  Share2,
} from 'lucide-react';
import { generateBlenderCameraScript, threeToKlingDelta } from '../../../utils/three/coordinateAdapters.js';
import { createRehearsalTrajectory, disposePrevisScene, setupPrevisScene } from '../../../utils/three/cameraSpline.js';
import { NodeAssetsTab } from '../../assets/NodeAssetsTab';

const detailOptions = {
  blocking: { label: 'Blocking', description: 'Simple shapes for timing and camera movement.' },
  staging: { label: 'Staging', description: 'Recognizable stand-ins and set pieces for scale and gaze direction.' },
  look: { label: 'Look', description: 'Materials, lighting, and shadows for visual continuity.' },
} satisfies Record<PrevisDetailLevel, { label: string; description: string }>;

export interface PrevisFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  onClose: () => void;
  onCreateVariant?: () => void;
  onAutoAddNextStage?: (nodeId: string, nextStage: string) => void;
  onFocusNode?: (nodeId: string) => void;
  onOpenAsset?: (assetId: string) => void;
}

export function PrevisFloatingHud({
  node,
  project,
  onUpdateProject,
  onClose,
  onCreateVariant,
  onAutoAddNextStage,
  onOpenAsset,
  onFocusNode,
}: PrevisFloatingHudProps) {
  const detailFieldId = useId();
  const [tab, setTab] = useState('board');
  const [copiedBlender, setCopiedBlender] = useState(false);
  const [copiedDelta, setCopiedDelta] = useState(false);
  const [isGeneratingLayout, setIsGeneratingLayout] = useState(false);

  const baselineDuration =
    node.plannedDurationSec ??
    project.scenes.find((scene) => scene.id === node.sceneId)?.targetDurationSec ??
    3.5;
  const [plannedDuration, setPlannedDuration] = useState<number>(baselineDuration);

  const savedDetailLevel = node.previsDetailLevel ?? DEFAULT_PREVIS_DETAIL;
  const [detailLevel, setDetailLevel] = useState<PrevisDetailLevel>(savedDetailLevel);
  const initialOverrides = node.shotContextOverrides ?? {};
  // Empty camera fields fall back to the panel spec (lens, then a lens-appropriate stop), as the server does.
  const cameraDefaults = rehearsalCameraDefaults(storyboardPanelForPrevis(project.nodes, node), initialOverrides);
  const defaultLens = initialOverrides.lensFocalLength || cameraDefaults.lens || '35mm Prime';
  const defaultAperture = initialOverrides.aperture || cameraDefaults.aperture || 'f/2.8';
  const [shotType, setShotType] = useState(initialOverrides.shotType);
  const [moveType, setMoveType] = useState<string>(
    initialOverrides.cameraMovement || 'static',
  );
  const [lens, setLens] = useState<string>(
    defaultLens,
  );
  const [cameraOffset, setCameraOffset] = useState<[number, number, number]>(node.shotContextOverrides?.cameraOffset ?? [0, 0, 0]);
  const [targetOffset, setTargetOffset] = useState<[number, number, number]>(node.shotContextOverrides?.targetOffset ?? [0, 0, 0]);
  const [aperture, setAperture] = useState<string>(
    defaultAperture,
  );
  const board = project.nodes[node.parentId ?? ''];
  const renderConfig = useMemo(() => previsRenderConfigFor(project, node), [project, node]);
  const scene = project.nodes[board?.parentId ?? ''];
  const [blocking, setBlocking] = useState<PrevisLayout>();
  const [blockingRevision, setBlockingRevision] = useState(0);
  // The stored layout this edit started from. The server accepts the save if that layout is unchanged,
  // even when unrelated work (frame renders, other nodes) has bumped the project revision meanwhile.
  const [blockingBase, setBlockingBase] = useState<PrevisLayout | null>(null);
  const [blockingScope, setBlockingScope] = useState<'shot' | 'scene'>('shot');
  const effectiveBlocking = node.previsBlocking ?? scene?.previsBlocking;
  const framing = (blocking ?? effectiveBlocking)?.camera;
  const editFraming = (patch: Partial<NonNullable<PrevisLayout['camera']>>) => {
    if (!blocking?.camera) return;
    setBlocking({ ...blocking, camera: { ...blocking.camera, ...patch } });
  };
  const [savingBlocking, setSavingBlocking] = useState(false);
  const [playing, setPlaying] = useState(false);
  const blockingDrafts = useAppliedDrafts();
  const affectedPanels = Object.values(project.nodes).filter(candidate => candidate.stage === 'previs' && candidate.sceneId === node.sceneId).length;
  const saveBlocking = async (
    layout = blocking, scope = blockingScope, revision = blockingRevision, base = blockingBase,
  ): Promise<boolean> => {
    const target = scope === 'shot' ? node : scene;
    if (!layout || !target) return false;
    setSavingBlocking(true);
    try {
      const appliedDrafts = blockingDrafts.list();
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${target.id}/previs-blocking`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ blocking: layout, revision, base, ...(appliedDrafts.length ? { appliedDrafts } : {}) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Check the stand-in names and positions.');
      blockingDrafts.clear();
      onUpdateProject(result.project);
      setBlocking(undefined);
      toast.success(scope === 'shot' ? 'Shot blocking saved' : 'Scene blocking saved');
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save scene blocking.');
      return false;
    } finally {
      setSavingBlocking(false);
    }
  };
  useHudDraft(Boolean(blocking), () => saveBlocking(), { reviewOnClose: true });

  const changeStageBlocking = (layout: PrevisLayout) => {
    setBlocking(layout);
    if (blocking) return;
    const revision = project.revision ?? 0;
    const base = node.previsBlocking ?? null;
    setBlockingScope('shot');
    setBlockingRevision(revision);
    setBlockingBase(base);
    void saveBlocking(layout, 'shot', revision, base);
  };

  const [savingPlan, setSavingPlan] = useState(false);
  const [isSaved, setIsSaved] = useState(false);

  const dirty =
    detailLevel !== savedDetailLevel || plannedDuration !== baselineDuration || shotType !== initialOverrides.shotType ||
    moveType !== (initialOverrides.cameraMovement || 'static') ||
    lens !== defaultLens ||
    aperture !== defaultAperture ||
    cameraOffset.some((value, index) => value !== (node.shotContextOverrides?.cameraOffset?.[index] ?? 0)) ||
    targetOffset.some((value, index) => value !== (node.shotContextOverrides?.targetOffset?.[index] ?? 0));

  const savePlan = async () => {
    if (!Number.isFinite(plannedDuration) || plannedDuration <= 0 || plannedDuration > 300) return false;
    setSavingPlan(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          previsDetailLevel: detailLevel,
          plannedDurationSec: plannedDuration,
          shotContextOverrides: {
            ...initialOverrides,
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
      if (!response.ok) return false;
      onUpdateProject(result.project);
      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 2000);
      return true;
    } finally {
      setSavingPlan(false);
    }
  };

  useHudDraft(dirty, savePlan, {
    signature: JSON.stringify({ detailLevel, plannedDuration, moveType, lens, aperture, cameraOffset, targetOffset, shotType }),
    valid: Number.isFinite(plannedDuration) && plannedDuration > 0 && plannedDuration <= 300,
  });

  const [approving, setApproving] = useState(false);
  const [warnings, setWarnings] = useState<PrevisSpecIssue[]>([]);
  const [specFailure, setSpecFailure] = useState<{ reasons: string[]; issues: PrevisSpecIssue[]; signature: string }>();
  const approvalSignature = JSON.stringify({ detailLevel, plannedDuration, moveType, lens, aperture, cameraOffset, targetOffset, shotType, blocking: effectiveBlocking });
  // Approval stays blocked until the previs changes: the same inputs would be refused for the same reasons.
  const specBlocked = Boolean(specFailure && specFailure.signature === approvalSignature);
  const approve = async () => {
    setApproving(true);
    try {
      if (dirty && !await savePlan()) throw new Error('Could not save rehearsal changes.');
      const updated = await approveRehearsalWithFrames({
        projectId: project.id, previsId: node.id,
        apiFetch: async (url, init) => {
          const response = await apiFetch(url, init);
          if (url.endsWith('/approve-rehearsal') && response.ok) {
            setWarnings((await response.clone().json()).warnings ?? []);
          }
          return response;
        },
        // The start (t = 0) and end (t = duration) frames come from the same pure render path as the viewport.
        capture: fresh => {
          const approved = fresh.nodes[node.id]?.approvedRehearsal;
          if (!approved) throw new Error('The approved rehearsal is missing.');
          return Promise.resolve(renderRehearsalStills(approved, projectShowTransform(fresh)));
        },
      });
      setSpecFailure(undefined);
      onUpdateProject(updated);
      toast.success('Rehearsal approved');
    } catch (error) {
      if (error instanceof SpecMismatchError) {
        setSpecFailure({ reasons: error.reasons, issues: error.issues, signature: approvalSignature });
        setTab('board');
      } else toast.error(error instanceof Error ? error.message : 'Could not approve the rehearsal.');
    } finally {
      setApproving(false);
    }
  };

  const cut = project.timelines?.[project.activeWorkingCutId ?? ''];
  const panel = storyboardPanelForPrevis(project.nodes, node);
  const shot = project.nodes[panel?.linkedShotId ?? ''];
  const isShotSource = shot?.parentId === node.id && shot.sourceRehearsal?.id === node.approvedRehearsal?.id;
  const [applying, setApplying] = useState(false);
  const applyToShot = async () => {
    if (!shot || !node.approvedRehearsal) return;
    setApplying(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${shot.id}/pull-rehearsal`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rehearsalId: node.approvedRehearsal.id, previsId: node.id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not update the Shot.');
      onUpdateProject(result.project);
      toast.success('Shot updated from this rehearsal');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update the Shot.');
    } finally {
      setApplying(false);
    }
  };
  const aspectRatio = rehearsalPanelAspectRatio(panel, initialOverrides.aspectRatio ?? board?.artifacts.metadata?.aspectRatio, project.aspectRatio);
  const [aspectWidth, aspectHeight] = aspectRatio.split(':').map(Number);
  const viewAspect = aspectWidth / aspectHeight || 16 / 9;
  const intent = panel && rehearsalPanelIntent(panel, aspectRatio);
  // Current means a Shot can use it: approved for this panel and still matching its scene and assets.
  const isCurrent = Boolean(currentGenerationRehearsal(project, node));
  const approvedIntent = node.approvedRehearsal?.context?.panel;
  const boardChanged = Boolean(approvedIntent && (approvedIntent.signature !== intent?.signature || approvedIntent.referenceUrl !== intent?.referenceUrl));
  const referenceSrc = resolveMediaPreviewSrc(project.id, intent?.referenceUrl);
  const resetCameraFromPanel = () => {
    if (!panel) return;
    const camera = storyboardRehearsalCamera(panel);
    setShotType(camera.shotType);
    setMoveType(camera.cameraMovement);
    setLens(camera.lensFocalLength ?? '35mm Prime');
    setAperture(rehearsalCameraDefaults(panel, {}).aperture ?? 'f/2.8');
    setPlannedDuration(panel.duration ?? 4);
    setCameraOffset([0, 0, 0]);
    setTargetOffset([0, 0, 0]);
  };
  const placements = cut?.sequence.filter(clip => {
    const origin = project.nodes[clip.sourceId ?? '']?.filmTimelineSource;
    return (panel && origin?.ownerId === board.id && origin.itemId === panel.id) || (shot && clip.shotId === shot.id);
  }) ?? [];
  const [placementId, setPlacementId] = useState('');
  const [rendering, setRendering] = useState(false);
  const selectedPlacement = placements.length === 1 ? placements[0].id : placementId;
  const placeRehearsal = async () => {
    const approved = node.approvedRehearsal;
    if (!approved || !selectedPlacement || !cut) return;
    setRendering(true);
    const stage = new Scene();
    try {
      setupPrevisScene(stage, approved.blocking, approved.detailLevel,
        previsRenderConfig(approved.context?.scene?.environment?.lightRig, projectShowTransform(project)));
      const [x, y] = approved.aspectRatio.split(':').map(Number);
      const ratio = Number.isFinite(x / y) && x / y > 0 ? x / y : cut.width / cut.height;
      const width = Math.max(2, 2 * Math.round(320 * Math.min(1, ratio)));
      const height = Math.max(2, 2 * Math.round(width / ratio / 2));
      const fps = approved.fps;
      const camera = new PerspectiveCamera(42.5, width / height, 0.1, 2000);
      const trajectory = createRehearsalTrajectory(approved.camera.cameraMovement as PrevisViewport3DProps['moveType'], approved.durationSec, approved.camera.lensFocalLength, approved.camera.cameraOffset, approved.camera.targetOffset, approved.camera.shotType, approved.blocking, width / height);
      const media = await renderPrevisAnimaticToMP4(stage, camera, trajectory, approved.durationSec, fps, width, height, approved.camera.lensFocalLength, approved.camera.aperture);
      if (media.type !== 'video/mp4') throw new Error('This browser could not encode the rehearsal as MP4.');
      const query = new URLSearchParams({ placementId: selectedPlacement, rehearsalId: approved.id, revision: String(project.revision ?? 0) });
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/place-rehearsal?${query}`, {
        method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: media,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not place the rehearsal.');
      onUpdateProject(result.project);
      toast.success('Approved rehearsal placed in the timeline');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not place the rehearsal.');
    } finally {
      disposePrevisScene(stage);
      setRendering(false);
    }
  };

  const [isExportingBlender, setIsExportingBlender] = useState(false);

  const handleCopyBlenderScript = () => {
    const trajectory = createRehearsalTrajectory(
      moveType as PrevisViewport3DProps['moveType'],
      plannedDuration,
      lens,
      cameraOffset,
      targetOffset,
      shotType,
      blocking ?? effectiveBlocking,
      viewAspect,
    );
    const script = generateBlenderCameraScript(trajectory.keyframes, project.fps || 24, {
      durationSec: plannedDuration,
    });
    navigator.clipboard.writeText(script);
    setCopiedBlender(true);
    toast.success(`Copied Blender Python camera script (${project.fps || 24} fps, ${plannedDuration}s)!`);
    setTimeout(() => setCopiedBlender(false), 2000);
  };

  const handleExportBlenderBundle = async () => {
    setIsExportingBlender(true);
    try {
      const trajectory = createRehearsalTrajectory(moveType as PrevisViewport3DProps['moveType'], plannedDuration, lens, cameraOffset, targetOffset, shotType, blocking ?? effectiveBlocking, viewAspect);
      const res = await apiFetch('/api/export/blender', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: project.id,
          shotId: node.id,
          cameraKeyframes: trajectory.keyframes,
          blockingProxies: (blocking ?? effectiveBlocking)?.objects.map(item => ({
            name: item.name, kind: 'prop', position: item.position, endPosition: item.endPosition, dimensions: item.size,
          })),
          durationSec: plannedDuration,
          aspectRatio,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Blender bundle export failed');
      toast.success(`Blender bundle saved to ${data.bundlePath}`);
    } catch (err: any) {
      toast.error(err?.message || 'Blender bundle export failed');
    } finally {
      setIsExportingBlender(false);
    }
  };

  const handleCopyDeltaMatrix = () => {
    const trajectory = createRehearsalTrajectory(
      moveType as PrevisViewport3DProps['moveType'],
      plannedDuration,
      lens,
      cameraOffset,
      targetOffset,
      shotType,
      blocking ?? effectiveBlocking,
      viewAspect,
    );
    const kfs = trajectory.keyframes;
    if (kfs.length >= 2) {
      const delta = threeToKlingDelta(kfs[kfs.length - 1], kfs[0]);
      navigator.clipboard.writeText(JSON.stringify(delta, null, 2));
      setCopiedDelta(true);
      toast.success('Copied Kling / Runway camera delta matrix!');
      setTimeout(() => setCopiedDelta(false), 2000);
    }
  };

  const handleGenerate3DLayout = async () => {
    setIsGeneratingLayout(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/previs-layout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ detailLevel }),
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

  const editBlocking = (scope: 'shot' | 'scene') => {
    blockingDrafts.clear();
    setBlockingScope(scope);
    setBlocking(scope === 'shot' ? effectiveBlocking ?? { objects: [] } : scene?.previsBlocking ?? { objects: [] });
    setBlockingRevision(project.revision ?? 0);
    setBlockingBase((scope === 'shot' ? node.previsBlocking : scene?.previsBlocking) ?? null);
  };
  const panelSpec = panel ? shotSpecFromPanel(panel, { lens: initialOverrides.lensFocalLength, aperture: initialOverrides.aperture }) : undefined;
  const specRows: [string, string][] = panelSpec ? [
    ['Shot size', panelSpec.shotSize ?? 'Not set'],
    ['Lens', panelSpec.lensMm ? `${panelSpec.lensMm}mm · ${specAperture(panelSpec)}` : 'Not set'],
    ['Move', panelSpec.movement.replaceAll('_', ' ')],
    ['Travel', panelSpec.travel ? travelMeaning(panelSpec.travel) : 'Not set'],
    ['Look target', panelSpec.lookTarget ?? 'Not set'],
    ['Look', panelSpec.look ? `${panelSpec.look} (${lookMeaning(panelSpec.look)})` : 'Not set'],
  ] : [];
  const lenses = ['18mm', '24mm', '35mm Prime', '50mm', '85mm', '135mm'];
  const panelFields = [
    ['Action', intent?.beat], ['Composition', intent?.composition], ['Look', intent?.look], ['Look target', intent?.lookTarget], ['Travel', intent?.travel],
    ['Dialogue cue', intent?.dialogueCue], ['Editorial transition', intent?.transition],
  ];

  return (
    <Tabs.Root value={tab} onValueChange={setTab} className="z-30 flex max-h-[85vh] w-[min(570px,92vw)] min-h-0 flex-col overflow-hidden rounded-xl border border-subtle bg-surface text-text-primary shadow-2xl">
      <header className="flex shrink-0 items-center gap-3 border-b border-subtle px-4 py-3">
        <Box className="size-4 shrink-0 text-text-secondary" />
        <div className="min-w-0 flex-1">
          <div className="text-xs text-text-muted">Previs</div>
          <h3 className="truncate text-sm font-semibold">{node.title}</h3>
        </div>
        <span role="status" className="text-xs text-text-secondary">
          {savingPlan ? 'Saving…' : dirty ? 'Unsaved changes' : boardChanged ? 'Panel changed' : isSaved ? 'Saved' : isCurrent ? 'Approved' : node.approvedRehearsal ? 'Review changes' : 'Draft'}
        </span>
        {panel && onCreateVariant && (
          <button type="button" disabled={Boolean(blocking) || approving || savingPlan} onClick={onCreateVariant}
            className="rounded border border-subtle px-2 py-1 text-xs disabled:opacity-50">Create variant</button>
        )}
        <button type="button" onClick={onClose} aria-label="Close HUD" className="rounded-md p-2 hover:bg-canvas">
          <X className="size-4" />
        </button>
      </header>
      <Tabs.List aria-label="Previs workspace" className="flex shrink-0 flex-wrap border-b border-subtle px-3">
        {([['board', 'Board'], ['spline', 'Camera'], ['stage', 'Blocking'], ['assets', 'Assets'], ['export', 'Export']] as const).map(([id, label]) => (
          <Tabs.Trigger key={id} value={id} className="border-b-2 border-transparent px-3 py-2 text-xs text-text-secondary hover:text-text-primary data-[state=active]:border-current data-[state=active]:font-semibold data-[state=active]:text-text-primary">
            {label}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      <Tabs.Content value={tab} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-xs">
        {tab === 'board' && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <figure>
                <figcaption className="mb-2 font-medium">Storyboard reference</figcaption>
                {referenceSrc ? <img src={referenceSrc} alt="Storyboard reference for this shot" className="w-full rounded-lg border border-subtle bg-black object-contain" style={{ aspectRatio: aspectRatio.replace(':', '/') }} />
                  : <div className="grid min-h-24 place-items-center rounded-lg border border-dashed border-subtle text-text-muted">No current frame</div>}
              </figure>
              <figure>
                <figcaption className="mb-2 font-medium">Rehearsal camera</figcaption>
                <PrevisViewport3D renderConfig={renderConfig} blocking={effectiveBlocking} detailLevel={detailLevel} moveType={moveType as PrevisViewport3DProps['moveType']}
                  durationSec={Math.max(0.1, plannedDuration)} lensLabel={lens} shotType={shotType}
                  cameraOffset={cameraOffset} targetOffset={targetOffset} aspectRatio={aspectRatio} showOverlay={false} />
              </figure>
            </div>
            {panelSpec && (
              <section aria-label="Panel spec" className="space-y-1 rounded-lg border border-subtle p-2.5">
                <h4 className="font-medium">Panel spec the previs must satisfy</h4>
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                  {specRows.map(([label, value]) => <div key={label} className="contents"><dt className="text-text-muted">{label}</dt><dd>{value}</dd></div>)}
                </dl>
                {panelSpec.unparsed.length > 0 && <p className="text-text-secondary">Could not read: {panelSpec.unparsed.join(', ')}. Fix these on the storyboard panel.</p>}
              </section>
            )}
            {specFailure && (
              <div role="alert" className="space-y-1 rounded-lg border border-danger p-2.5 text-danger">
                <p className="font-medium">Spec cannot be satisfied. Change the camera or blocking, or edit the panel.</p>
                <ul className="list-disc space-y-0.5 pl-4">{specFailure.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
              </div>
            )}
            {intent?.staleFrame && <p className="text-text-secondary">The generated board frame is out of date. Refresh it in Storyboard to use it for this rehearsal.</p>}
            {boardChanged && <p className="text-text-secondary">The storyboard changed after approval. Review the panel and approve a new revision.</p>}
            <div className="flex flex-wrap items-center justify-between gap-2 border-y border-subtle py-2">
              <span className="text-text-secondary">{panel ? formatStoryboardCamera(panel) : 'Storyboard panel unavailable'} · {aspectRatio} · {plannedDuration}s</span>
              <button type="button" disabled={!panel} onClick={resetCameraFromPanel} className="rounded border border-subtle px-2 py-1">Use panel camera and timing</button>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
              {panelFields.map(([label, value]) => value && <div key={label} className="contents">
                <dt className="text-text-muted">{label}</dt><dd className="whitespace-pre-wrap">{value}</dd>
              </div>)}
            </dl>
          </>
        )}
        {(tab === 'spline' || tab === 'stage') && (
          <div className="space-y-2">
            <PrevisViewport3D renderConfig={renderConfig} blocking={blocking ?? effectiveBlocking} detailLevel={detailLevel}
              moveType={moveType as PrevisViewport3DProps['moveType']} durationSec={Math.max(0.1, plannedDuration || 0.1)}
              cameraOffset={cameraOffset} targetOffset={targetOffset}
              aspectRatio={aspectRatio} isPlaying={tab === 'spline' && playing} lensLabel={lens} apertureLabel={aperture} shotType={shotType}
              viewMode={tab === 'stage' ? 'god_view' : 'viewfinder'}
              onBlockingChange={tab === 'stage' && !savingBlocking && !isGeneratingLayout ? changeStageBlocking : undefined} showScrubber />
            {tab === 'spline' && (
              <div className="grid gap-3">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <label className="grid gap-1">Duration (s)
                    <input type="number" min="0.1" max="300" step="0.1" value={plannedDuration}
                      onChange={event => setPlannedDuration(Number(event.target.value))} className="rounded border border-subtle bg-canvas p-2" />
                  </label>
                  {([
                    ['Lens', lens, setLens, lenses],
                    ['Aperture', aperture, setAperture, ['f/1.4', 'f/1.8', 'f/2', 'f/2.8', 'f/4.0', 'f/5.6', 'f/8.0', 'f/11']],
                    ['Movement', moveType, setMoveType, REHEARSAL_MOVES],
                  ] as const).map(([label, value, update, options]) => (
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
              </div>
            )}
            {tab === 'spline' && <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setPlaying(value => !value)} className="rounded border border-subtle px-2 py-1">{playing ? 'Pause rehearsal' : 'Play rehearsal'}</button>
              <button type="button" disabled={!dirty || savingPlan || Boolean(blocking)} onClick={() => void savePlan().catch(error => toast.error(error.message))} className="rounded border border-subtle px-2 py-1 disabled:opacity-50">Save camera</button>
            </div>}
          </div>
        )}

        {tab === 'stage' && (
          <div className="space-y-3">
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
            </div>
            <p className="text-xs text-text-secondary">{blocking
              ? blockingScope === 'shot' ? 'Editing this shot’s marks.' : 'Editing the shared scene layout.'
              : node.previsBlocking ? 'This shot has its own blocking.' : `This shot uses the shared layout for ${affectedPanels} ${affectedPanels === 1 ? 'panel' : 'panels'}.`}</p>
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
                {blocking.objects.map((proxy, index) => (
                  <div key={index} className="space-y-2 rounded-lg border border-subtle bg-canvas p-2">
                    <div className="flex items-center gap-2">
                      <input aria-label={`Stand-in ${index + 1} name`} value={proxy.name} className="min-w-0 flex-1 bg-surface p-1 text-xs"
                        onChange={event => setBlocking({ ...blocking, objects: blocking.objects.map((item, i) => i === index ? { ...item, name: event.target.value } : item) })} />
                      <button type="button" className="text-xs" onClick={() => setBlocking({ ...blocking, objects: blocking.objects.filter((_, i) => i !== index) })}>Remove</button>
                    </div>
                    {proxy.motion?.map((mark, markIndex) => (
                      <fieldset key={markIndex} className="grid grid-cols-4 gap-2">
                        <legend className="text-text-secondary">Action mark {markIndex + 1} (m)</legend>
                        <label className="text-text-muted">Time (s)
                          <input type="number" step="0.01" min="0" max={plannedDuration} disabled={markIndex === 0}
                            value={Number((mark.at * plannedDuration).toFixed(2))}
                            className="w-full bg-surface p-1 text-text-primary"
                            onChange={event => {
                              const at = Number(event.target.value) / plannedDuration;
                              if (!Number.isFinite(at) || at <= proxy.motion![markIndex - 1].at || at > 1 || at >= (proxy.motion![markIndex + 1]?.at ?? 2)) return;
                              setBlocking({ ...blocking, objects: blocking.objects.map((item, i) => i === index
                                ? { ...item, motion: proxy.motion!.map((frame, f) => f === markIndex ? { ...frame, at } : frame) }
                                : item) });
                            }} />
                        </label>
                        {(['X', 'Y', 'Z'] as const).map((axis, axisIndex) => (
                          <label key={axis} className="text-text-muted">{axis}
                            <input type="number" step="0.1" min="-100" max="100" value={mark.position[axisIndex]}
                              className="w-full bg-surface p-1 text-text-primary"
                              onChange={event => {
                                const value = Number(event.target.value);
                                if (!Number.isFinite(value) || value < -100 || value > 100) return;
                                const position = [...mark.position] as typeof mark.position;
                                position[axisIndex] = value;
                                setBlocking({ ...blocking, objects: blocking.objects.map((item, i) => i === index
                                  ? { ...item, ...(markIndex === 0 ? { position } : {}), motion: proxy.motion!.map((frame, f) => f === markIndex ? { ...frame, position } : frame) }
                                  : item) });
                              }} />
                          </label>
                        ))}
                      </fieldset>
                    ))}
                    {!proxy.motion && ([
                      ['Start mark', 'position', proxy.position],
                      ['End mark', 'endPosition', proxy.endPosition],
                    ] as const).map(([label, key, coordinates]) => coordinates && (
                      <fieldset key={key} className="grid grid-cols-3 gap-2">
                        <legend className="text-text-secondary">{label} (m)</legend>
                        {(['X', 'Y', 'Z'] as const).map((axis, axisIndex) => (
                          <label key={axis} className="text-text-muted">{axis}
                            <input type="number" step="0.1" min="-100" max="100" value={coordinates[axisIndex]}
                              className="w-full bg-surface p-1 text-text-primary"
                              onChange={event => {
                                const value = Number(event.target.value);
                                if (!Number.isFinite(value) || value < -100 || value > 100) return;
                                const next = [...coordinates] as typeof proxy.position;
                                next[axisIndex] = value;
                                setBlocking({ ...blocking, objects: blocking.objects.map((item, i) => i === index ? { ...item, [key]: next } : item) });
                              }} />
                          </label>
                        ))}
                      </fieldset>
                    ))}
                    {blockingScope === 'shot' && !proxy.motion && <button type="button" className="rounded border border-subtle px-2 py-1"
                      onClick={() => setBlocking({ ...blocking, objects: blocking.objects.map((item, i) => i === index
                        ? { ...item, endPosition: item.endPosition ? undefined : [...item.position] }
                        : item) })}>
                      {proxy.endPosition ? 'Remove end mark' : 'Add end mark'}
                    </button>}
                  </div>
                ))}
                <div className="flex flex-wrap gap-2 text-xs">
                  <button type="button" disabled={blocking.objects.length >= 40} onClick={() => setBlocking({ ...blocking, objects: [...blocking.objects, { name: 'Stand-in', kind: 'actor', shape: 'box', color: '#94a3b8', position: [0, 0.9, 0], size: [0.5, 1.8, 0.4] }] })}>Add stand-in</button>
                  {blockingScope === 'shot' && <button type="button" onClick={() => void handleGenerate3DLayout()} disabled={isGeneratingLayout}>{isGeneratingLayout ? 'Suggesting…' : 'Suggest from storyboard'}</button>}
                  <button type="button" disabled={savingBlocking || isGeneratingLayout} onClick={() => { blockingDrafts.clear(); setBlocking(undefined); }}>Cancel</button>
                  <button type="button" disabled={savingBlocking || isGeneratingLayout} onClick={() => void saveBlocking()} className="rounded border border-subtle px-2 py-1">{blockingScope === 'shot' ? 'Save shot blocking' : 'Save scene blocking'}</button>
                </div>
              </>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => editBlocking('shot')} className="rounded border border-subtle px-2 py-1">Edit shot blocking</button>
                <button type="button" disabled={!scene} onClick={() => editBlocking('scene')} className="rounded border border-subtle px-2 py-1">Edit scene blocking</button>
              </div>
            )}
          </div>
        )}

        {tab === 'export' && (
          <>
            {/* Blender Python Camera Script Export */}
            <div className="p-3 bg-zinc-900/60 rounded-xl border border-zinc-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-zinc-200 flex items-center gap-1.5">
                  <Code className="w-3.5 h-3.5 text-amber-400" /> Blender 4.x Camera Script
                </span>
                <span className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 font-mono">
                  bpy.data.cameras
                </span>
              </div>
              <p className="text-[10px] text-zinc-400 leading-relaxed">
                Generates complete Python script setting up camera focal length, sensor size, target tracking constraint, and interpolated timeline keyframes.
              </p>
              <button
                onClick={handleCopyBlenderScript}
                className="w-full py-2 px-3 rounded-lg bg-amber-500/20 border border-amber-400/40 hover:bg-amber-500/30 text-amber-200 font-semibold text-xs flex items-center justify-center gap-1.5 transition"
              >
                {copiedBlender ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedBlender ? 'Copied to Clipboard!' : `Copy Blender Script (${project.fps || 24}fps)`}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleExportBlenderBundle()}
                disabled={isExportingBlender}
                className="w-full py-1.5 px-3 rounded-lg bg-zinc-800 border border-zinc-700 hover:bg-zinc-700 text-zinc-200 font-semibold text-xs flex items-center justify-center gap-1.5 transition disabled:opacity-50"
              >
                {isExportingBlender ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Code className="w-3.5 h-3.5 text-amber-400" />}
                <span>{isExportingBlender ? 'Exporting Bundle…' : 'Write Project Blender Bundle (.py)'}</span>
              </button>
            </div>

            {/* Kling / Runway Normalized Camera Delta */}
            <div className="p-3 bg-zinc-900/60 rounded-xl border border-zinc-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-zinc-200 flex items-center gap-1.5">
                  <Share2 className="w-3.5 h-3.5 text-amber-400" /> Kling / Runway Camera Delta
                </span>
                <span className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 font-mono">
                  [dx, dy, dz, pitch, yaw, roll]
                </span>
              </div>
              <p className="text-[10px] text-zinc-400 leading-relaxed">
                Computes normalized camera movement vector delta matrix for AI video generation prompts.
              </p>
              <button
                onClick={handleCopyDeltaMatrix}
                className="w-full py-2 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-semibold text-xs flex items-center justify-center gap-1.5 border border-zinc-700 transition"
              >
                {copiedDelta ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedDelta ? 'Copied Delta Matrix!' : 'Copy Camera Delta Vector'}</span>
              </button>
            </div>
          </>
        )}

        {tab === 'assets' && (
          <NodeAssetsTab
            node={node}
            project={project}
            onUpdateProject={onUpdateProject}
            onOpenAsset={onOpenAsset}
          />
        )}
      </Tabs.Content>

      {node.approvedRehearsal && placements.length > 0 && (
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-subtle px-3 py-2 text-xs">
          <span className="mr-auto text-text-secondary">Approved detail · {detailOptions[node.approvedRehearsal.detailLevel ?? DEFAULT_PREVIS_DETAIL].label}</span>
          {placements.length > 1 && <select aria-label="Timeline placement" value={placementId} onChange={event => setPlacementId(event.target.value)} className="bg-surface">
            <option value="">Choose placement</option>
            {placements.map(placement => <option key={placement.id} value={placement.id}>Clip {cut!.sequence.indexOf(placement) + 1}</option>)}
          </select>}
          <button type="button" onClick={() => void placeRehearsal()} disabled={rendering || !selectedPlacement} className="rounded border border-subtle px-2 py-1 disabled:opacity-50">
            {rendering ? 'Rendering rehearsal…' : 'Use in timeline'}
          </button>
        </div>
      )}

      {isCurrent && !dirty && warnings.map(issue =>
        <p role="status" key={issue.code} className="px-4 py-2 text-xs text-amber-500">{issue.message}</p>)}
      {/* Footer Downstream Pipeline Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-subtle px-4 py-3">
        <div className="flex items-center gap-1.5 text-[10px] text-zinc-400 font-mono">
          <Layers className="w-3.5 h-3.5 text-amber-400" />
          <span>Shot handoff</span>
        </div>

        <div className="flex items-center gap-2">
          <button type="button" onClick={() => void approve()} disabled={approving || savingPlan || Boolean(blocking) || specBlocked}
            aria-describedby={specBlocked ? `${detailFieldId}-spec-blocked` : undefined}
            className="rounded-lg border border-subtle px-2.5 py-1.5 text-xs disabled:opacity-50">
            {approving ? 'Approving and capturing frames…' : isCurrent && !dirty ? 'Approved · recapture frames' : node.approvedRehearsal ? 'Approve new revision' : 'Approve rehearsal'}
          </button>
          {specBlocked && <span id={`${detailFieldId}-spec-blocked`} className="text-danger">Blocked by the panel spec</span>}
          {shot && !isShotSource && (
            <button type="button" disabled={applying || !isCurrent || dirty || Boolean(blocking)}
              onClick={() => void applyToShot()} className="rounded-lg border border-subtle px-2.5 py-1.5 text-xs disabled:opacity-50">
              {applying ? 'Updating Shot…' : 'Use this rehearsal in Shot'}
            </button>
          )}
          {(shot || onAutoAddNextStage) && (
            <button type="button" disabled={approving || (!shot && (!isCurrent || dirty || Boolean(blocking)))}
              onClick={() => shot ? onFocusNode?.(shot.id) : onAutoAddNextStage?.(node.id, 'shot')}
              className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">
              {shot ? 'Open Shot' : 'Create Shot'}
              <ArrowRight className="size-3" />
            </button>
          )}
        </div>
      </div>
    </Tabs.Root>
  );
}
