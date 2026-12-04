import { Color, Mesh, PerspectiveCamera, Scene } from 'three';
import { renderPrevisAnimaticToMP4 } from '../../../utils/three/webCodecsExporter';
import type { PrevisLayout } from '../../../../../server/src/services/previsLayout';
import { PrevisViewport3D, type PrevisViewport3DProps } from '../graph/PrevisViewport3D';
import { useState } from 'react';
import { useHudDraft } from '../graph/HudDraftContext';
import { apiFetch } from '../../../services/api';
import type { FilmProject, VersionNode } from '../../../types';
import { toast } from '../../../services/toastService';
import {
  Box,
  Compass,
  X,
  Copy,
  Check,
  Sliders,
  ArrowRight,
  Camera,
  Layers,
  Code,
  RotateCw,
  MoveRight,
  ChevronUp,
  Activity,
  Loader2,
  Clock,
  Share2,
} from 'lucide-react';
import { generateBlenderCameraScript, threeToKlingDelta } from '../../../utils/three/coordinateAdapters.js';
import { createRehearsalTrajectory, setupPrevisScene } from '../../../utils/three/cameraSpline.js';
import { NodeAssetsTab } from '../../assets/NodeAssetsTab';

export interface PrevisFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  onClose: () => void;
  onAutoAddNextStage?: (nodeId: string, nextStage: string) => void;
  onFocusNode?: (nodeId: string) => void;
  onOpenAsset?: (assetId: string) => void;
}

export function PrevisFloatingHud({
  node,
  project,
  onUpdateProject,
  onClose,
  onAutoAddNextStage,
  onOpenAsset,
  onFocusNode,
}: PrevisFloatingHudProps) {
  const [tab, setTab] = useState<'spline' | 'stage' | 'export' | 'assets'>('spline');
  const [copiedBlender, setCopiedBlender] = useState(false);
  const [copiedDelta, setCopiedDelta] = useState(false);
  const [isGeneratingLayout, setIsGeneratingLayout] = useState(false);

  const baselineDuration =
    node.plannedDurationSec ??
    project.scenes.find((scene) => scene.id === node.sceneId)?.targetDurationSec ??
    3.5;
  const [plannedDuration, setPlannedDuration] = useState<number>(baselineDuration);

  const initialOverrides = (node.shotContextOverrides as Record<string, string>) ?? {};
  const [moveType, setMoveType] = useState<string>(
    initialOverrides.cameraMovement || 'static',
  );
  const [lens, setLens] = useState<string>(
    initialOverrides.lensFocalLength || '35mm Prime',
  );
  const [cameraOffset, setCameraOffset] = useState<[number, number, number]>(node.shotContextOverrides?.cameraOffset ?? [0, 0, 0]);
  const [targetOffset, setTargetOffset] = useState<[number, number, number]>(node.shotContextOverrides?.targetOffset ?? [0, 0, 0]);
  const [aperture, setAperture] = useState<string>(
    initialOverrides.aperture || 'f/1.8',
  );
  const board = project.nodes[node.parentId ?? ''];
  const scene = project.nodes[board?.parentId ?? ''];
  const [blocking, setBlocking] = useState<PrevisLayout>();
  const [blockingRevision, setBlockingRevision] = useState(0);
  const [savingBlocking, setSavingBlocking] = useState(false);
  const [playing, setPlaying] = useState(false);
  const affectedPanels = Object.values(project.nodes).filter(candidate => candidate.stage === 'previs' && candidate.sceneId === node.sceneId).length;
  const saveBlocking = async () => {
    if (!blocking || !scene) return;
    setSavingBlocking(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${scene.id}/previs-blocking`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json', 'x-project-revision': String(blockingRevision) },
        body: JSON.stringify({ blocking, revision: blockingRevision }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Check the stand-in names and positions.');
      onUpdateProject(result.project);
      setBlocking(undefined);
      toast.success('Scene blocking saved');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save scene blocking.');
    } finally {
      setSavingBlocking(false);
    }
  };

  const [savingPlan, setSavingPlan] = useState(false);
  const [isSaved, setIsSaved] = useState(false);

  const dirty =
    plannedDuration !== baselineDuration ||
    moveType !== (initialOverrides.cameraMovement || 'static') ||
    lens !== (initialOverrides.lensFocalLength || '35mm Prime') ||
    aperture !== (initialOverrides.aperture || 'f/1.8') ||
    cameraOffset.some((value, index) => value !== (node.shotContextOverrides?.cameraOffset?.[index] ?? 0)) ||
    targetOffset.some((value, index) => value !== (node.shotContextOverrides?.targetOffset?.[index] ?? 0));

  const savePlan = async () => {
    if (!Number.isFinite(plannedDuration) || plannedDuration <= 0) return false;
    setSavingPlan(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plannedDurationSec: plannedDuration,
          shotContextOverrides: {
            ...initialOverrides,
            cameraMovement: moveType,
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
    signature: JSON.stringify({ plannedDuration, moveType, lens, aperture, cameraOffset, targetOffset }),
    valid: Number.isFinite(plannedDuration) && plannedDuration > 0,
  });

  const shot = Object.values(project.nodes).find(candidate => candidate.stage === 'shot' && candidate.parentId === node.id);
  const [approving, setApproving] = useState(false);
  const approve = async () => {
    setApproving(true);
    try {
      if (dirty && !await savePlan()) throw new Error('Could not save rehearsal changes.');
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/approve-rehearsal`, { method: 'POST' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not approve the rehearsal.');
      onUpdateProject(result.project);
      toast.success('Rehearsal approved');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not approve the rehearsal.');
    } finally {
      setApproving(false);
    }
  };

  const cut = project.timelines?.[project.activeWorkingCutId ?? ''];
  const panel = board?.storyboardPanels?.find(entry => entry.linkedPrevisId === node.id);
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
    stage.background = new Color(0x0a0c10);
    try {
      setupPrevisScene(stage, approved.blocking);
      const [x, y] = approved.aspectRatio.split(':').map(Number);
      const ratio = Number.isFinite(x / y) && x / y > 0 ? x / y : cut.width / cut.height;
      const width = Math.max(2, 2 * Math.round(320 * Math.min(1, ratio)));
      const height = Math.max(2, 2 * Math.round(width / ratio / 2));
      const fps = approved.fps;
      const camera = new PerspectiveCamera(42.5, width / height, 0.1, 100);
      const trajectory = createRehearsalTrajectory(approved.camera.cameraMovement as PrevisViewport3DProps['moveType'], approved.durationSec, approved.camera.lensFocalLength, approved.camera.cameraOffset, approved.camera.targetOffset);
      const media = await renderPrevisAnimaticToMP4(stage, camera, trajectory, approved.durationSec, fps, width, height);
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
      stage.traverse(object => {
        if (!(object instanceof Mesh)) return;
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) material.dispose();
      });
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
      const res = await apiFetch('/api/export/blender', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: project.id,
          previsNodeId: node.id,
          fps: project.fps || 24,
          durationSec: plannedDuration,
          aspectRatio: project.aspectRatio,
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
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/previs-layout`, { method: 'POST' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not suggest scene blocking.');
      setBlocking(result.layout);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not suggest scene blocking.');
    } finally {
      setIsGeneratingLayout(false);
    }
  };

  const moveOptions = [
    { id: 'static', label: 'Locked camera', icon: Camera, desc: 'Hold the framing for the panel duration' },
    { id: 'push_in', label: 'Push-In Z', icon: MoveRight, desc: 'Dynamic forward dolly towards subject' },
    { id: 'orbit', label: 'Orbit 360', icon: RotateCw, desc: '180° / 360° cylindrical subject sweep' },
    { id: 'crane', label: 'Crane Boom', icon: ChevronUp, desc: 'High overhead pedestal down-tilt' },
    { id: 'dolly_zoom', label: 'Dolly Zoom', icon: Activity, desc: 'Vertigo counter-zoom perspective warp' },
  ];

  return (
    <div className="w-[420px] max-h-[85vh] min-h-0 flex flex-col rounded-2xl bg-zinc-950/95 border border-amber-500/40 shadow-2xl backdrop-blur-xl text-zinc-100 z-30 select-none overflow-hidden animate-in fade-in zoom-in-95 duration-150 ring-1 ring-amber-500/20">
      {/* Header */}
      <div className="shrink-0 px-4 py-3 border-b border-zinc-800/80 bg-amber-500/10 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-amber-500/20 border border-amber-400/30 text-amber-300">
            <Box className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono uppercase tracking-wider text-amber-400 font-semibold">
                Stage 7 · Previs
              </span>
              <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono">
                Three.js 3D Simulator
              </span>
            </div>
            <h3 className="text-xs font-bold text-zinc-100 font-mono">3D Camera Staging & Spline HUD</h3>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[10px] text-zinc-400 font-mono">
            {savingPlan ? 'Saving…' : isSaved ? '✓ Saved' : dirty ? 'Unsaved' : 'Saved'}
          </span>
          <button
            onClick={onClose}
            aria-label="Close HUD"
            title="Close HUD"
            className="p-1 rounded-lg text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="shrink-0 flex items-center border-b border-zinc-800/80 bg-zinc-900/40 px-3 py-1.5 gap-1">
        <button
          onClick={() => setTab('spline')}
          className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-mono transition ${
            tab === 'spline'
              ? 'bg-amber-500 text-black shadow-sm font-bold'
              : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
          }`}
        >
          <Compass className="w-3.5 h-3.5" />
          Camera Spline
        </button>
        <button
          onClick={() => setTab('stage')}
          className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-mono transition ${
            tab === 'stage'
              ? 'bg-amber-500 text-black shadow-sm font-bold'
              : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
          }`}
        >
          <Box className="w-3.5 h-3.5" />
          3D Stage Staging
        </button>
        <button
          onClick={() => setTab('export')}
          className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-mono transition ${
            tab === 'export'
              ? 'bg-amber-500 text-black shadow-sm font-bold'
              : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
          }`}
        >
          <Code className="w-3.5 h-3.5" />
          Export Adapters
        </button>
        <button
          onClick={() => setTab('assets')}
          className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-mono transition ${
            tab === 'assets'
              ? 'bg-amber-500 text-black shadow-sm font-bold'
              : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          Assets
        </button>
      </div>

      {/* Scrollable Content Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 text-xs font-mono custom-scrollbar">
        {tab === 'spline' && (
          <>
            {/* Planned Duration, Lens & Aperture Row */}
            <div className="grid grid-cols-3 gap-2 bg-zinc-900/60 p-3 rounded-xl border border-zinc-800/60">
              <div>
                <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1 flex items-center gap-1">
                  <Clock className="w-3 h-3 text-amber-400" /> Duration
                </label>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min="1.0"
                    max="30.0"
                    step="0.5"
                    value={plannedDuration}
                    onChange={(e) => setPlannedDuration(parseFloat(e.target.value) || 1.0)}
                    className="w-full px-2 py-1 bg-zinc-950 border border-zinc-700 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-amber-400"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1 flex items-center gap-1">
                  <Camera className="w-3 h-3 text-amber-400" /> Lens
                </label>
                <select
                  value={lens}
                  onChange={(e) => setLens(e.target.value)}
                  className="w-full px-2 py-1 bg-zinc-950 border border-zinc-700 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-amber-400"
                >
                  <option value="18mm Ultra-Wide">18mm</option>
                  <option value="24mm Wide">24mm</option>
                  <option value="35mm Prime">35mm</option>
                  <option value="50mm Standard">50mm</option>
                  <option value="85mm Portrait">85mm</option>
                </select>
              </div>

              <div>
                <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1 flex items-center gap-1">
                  <Sliders className="w-3 h-3 text-amber-400" /> Aperture
                </label>
                <select
                  value={aperture}
                  onChange={(e) => setAperture(e.target.value)}
                  className="w-full px-2 py-1 bg-zinc-950 border border-zinc-700 rounded-lg text-xs font-mono text-zinc-100 focus:outline-none focus:border-amber-400"
                >
                  <option value="f/1.4">f/1.4</option>
                  <option value="f/1.8">f/1.8</option>
                  <option value="f/2.8">f/2.8</option>
                  <option value="f/4.0">f/4.0</option>
                  <option value="f/8.0">f/8.0</option>
                </select>
              </div>
            </div>

            {/* Camera Motion Trajectory Presets */}
            <div>
              <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1.5 flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <Compass className="w-3 h-3 text-amber-400" /> Spline Move Trajectory
                </span>
                <span className="text-[9px] text-amber-300 font-mono">Cubic Ease-In-Out</span>
              </label>
              <div className="grid grid-cols-2 gap-2">
                {moveOptions.map((opt) => {
                  const Icon = opt.icon;
                  const isSelected = moveType === opt.id;
                  return (
                    <button
                      key={opt.id}
                      onClick={() => setMoveType(opt.id)}
                      className={`p-2.5 rounded-xl border text-left transition flex flex-col justify-between ${
                        isSelected
                          ? 'bg-amber-950/80 border-amber-500 text-amber-200 font-semibold ring-1 ring-amber-500/50 shadow-[0_0_12px_rgba(245,158,11,0.2)]'
                          : 'bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 mb-1">
                        <Icon className={`w-3.5 h-3.5 ${isSelected ? 'text-amber-400' : 'text-zinc-500'}`} />
                        <span className="text-xs font-bold">{opt.label}</span>
                      </div>
                      <p className="text-[9px] text-zinc-500 line-clamp-2 leading-tight">
                        {opt.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Keyframe Telemetry Readout */}
            <div className="bg-zinc-900/40 p-3 rounded-xl border border-zinc-800/80 space-y-1.5 text-[10px]">
              <div className="flex items-center justify-between text-zinc-400">
                <span>Waypoint Interpolation:</span>
                <span className="text-amber-300 font-bold">Catmull-Rom Hermite</span>
              </div>
              <div className="flex items-center justify-between text-zinc-400">
                <span>Coordinate System:</span>
                <span className="text-zinc-200">Right-Handed Y-Up (Three.js standard)</span>
              </div>
              <div className="flex items-center justify-between text-zinc-400">
                <span>Target Tracking Point:</span>
                <span className="text-zinc-200">(0.0, 1.2m, 0.0) Mannequin Chest</span>
              </div>
            </div>
          </>
        )}

        {(tab === 'spline' || tab === 'stage') && (
          <div className="space-y-2">
            <PrevisViewport3D blocking={blocking ?? scene?.previsBlocking}
              moveType={moveType as PrevisViewport3DProps['moveType']} durationSec={Math.max(0.1, plannedDuration || 0.1)}
              cameraOffset={cameraOffset} targetOffset={targetOffset}
              aspectRatio={project.aspectRatio} isPlaying={playing} lensLabel={lens} apertureLabel={aperture}
              viewMode={tab === 'stage' ? 'god_view' : 'viewfinder'} />
            {tab === 'spline' && (
              <div className="grid gap-2">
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
            {tab === 'spline' && <button type="button" onClick={() => setPlaying(value => !value)} className="rounded border border-subtle px-2 py-1 text-xs">{playing ? 'Pause rehearsal' : 'Play rehearsal'}</button>}
          </div>
        )}

        {tab === 'stage' && (
          <div className="space-y-3">
            <p className="text-xs text-text-secondary">Scene blocking is shared by {affectedPanels} {affectedPanels === 1 ? 'panel' : 'panels'}.</p>
            {blocking ? (
              <>
                {blocking.objects.map((proxy, index) => (
                  <div key={index} className="space-y-2 rounded-lg border border-subtle bg-canvas p-2">
                    <div className="flex items-center gap-2">
                      <input aria-label={`Stand-in ${index + 1} name`} value={proxy.name} className="min-w-0 flex-1 bg-surface p-1 text-xs"
                        onChange={event => setBlocking({ objects: blocking.objects.map((item, i) => i === index ? { ...item, name: event.target.value } : item) })} />
                      <button type="button" className="text-xs" onClick={() => setBlocking({ objects: blocking.objects.filter((_, i) => i !== index) })}>Remove</button>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {(['X', 'Y', 'Z'] as const).map((axis, axisIndex) => (
                        <label key={axis} className="text-xs text-text-muted">{axis}
                          <input type="number" step="0.1" min="-100" max="100" value={proxy.position[axisIndex]}
                            className="w-full bg-surface p-1 text-text-primary"
                            onChange={event => {
                              const position = [...proxy.position] as typeof proxy.position;
                              position[axisIndex] = Number(event.target.value);
                              setBlocking({ objects: blocking.objects.map((item, i) => i === index ? { ...item, position } : item) });
                            }} />
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
                <div className="flex flex-wrap gap-2 text-xs">
                  <button type="button" disabled={blocking.objects.length >= 40} onClick={() => setBlocking({ objects: [...blocking.objects, { name: 'Stand-in', shape: 'box', color: '#94a3b8', position: [0, 0.9, 0], size: [0.5, 1.8, 0.4] }] })}>Add stand-in</button>
                  <button type="button" onClick={() => void handleGenerate3DLayout()} disabled={isGeneratingLayout}> {isGeneratingLayout ? 'Suggesting…' : 'Suggest setup'}</button>
                  <button type="button" disabled={savingBlocking || isGeneratingLayout} onClick={() => setBlocking(undefined)}>Cancel</button>
                  <button type="button" disabled={savingBlocking || isGeneratingLayout} onClick={() => void saveBlocking()} className="rounded border border-subtle px-2 py-1">Save scene blocking</button>
                </div>
              </>
            ) : (
              <button type="button" disabled={!scene} onClick={() => {
                setBlocking(scene?.previsBlocking ?? { objects: [] });
                setBlockingRevision(project.revision ?? 0);
              }} className="rounded border border-subtle px-2 py-1 text-xs">Edit scene blocking</button>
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
      </div>

      {node.approvedRehearsal && placements.length > 0 && (
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-subtle px-3 py-2 text-xs">
          {placements.length > 1 && <select aria-label="Timeline placement" value={placementId} onChange={event => setPlacementId(event.target.value)} className="bg-surface">
            <option value="">Choose placement</option>
            {placements.map(placement => <option key={placement.id} value={placement.id}>Clip {cut!.sequence.indexOf(placement) + 1}</option>)}
          </select>}
          <button type="button" onClick={() => void placeRehearsal()} disabled={rendering || !selectedPlacement} className="rounded border border-subtle px-2 py-1 disabled:opacity-50">
            {rendering ? 'Rendering rehearsal…' : 'Use in timeline'}
          </button>
        </div>
      )}

      {/* Footer Downstream Pipeline Actions */}
      <div className="p-3 border-t border-zinc-800/80 bg-zinc-900/60 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[10px] text-zinc-400 font-mono">
          <Layers className="w-3.5 h-3.5 text-amber-400" />
          <span>Next Stage:</span>
        </div>

        <div className="flex items-center gap-2">
          <button type="button" onClick={() => void approve()} disabled={approving || savingPlan || Boolean(blocking)}
            className="rounded-lg border border-subtle px-2.5 py-1.5 text-xs disabled:opacity-50">
            {approving ? 'Approving…' : node.approvedRehearsal ? 'Approve new revision' : 'Approve rehearsal'}
          </button>
          {onAutoAddNextStage && (
            <button type="button" disabled={approving || (!shot && (!node.approvedRehearsal || dirty))}
              onClick={() => shot ? onFocusNode?.(shot.id) : onAutoAddNextStage(node.id, 'shot')}
              className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">
              {shot ? 'Open Shot' : 'Create Shot'}
              <ArrowRight className="size-3" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
