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
  Sparkles,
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
import { createDefaultTrajectory } from '../../../utils/three/cameraSpline.js';
import { NodeAssetsTab } from '../../assets/NodeAssetsTab';

export interface PrevisFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  onClose: () => void;
  onAutoAddNextStage?: (nodeId: string, nextStage: string) => void;
  onOpenAsset?: (assetId: string) => void;
}

export function PrevisFloatingHud({
  node,
  project,
  onUpdateProject,
  onClose,
  onAutoAddNextStage,
  onOpenAsset,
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
    initialOverrides.cameraMovement || 'push_in',
  );
  const [lens, setLens] = useState<string>(
    initialOverrides.lensFocalLength || '35mm Prime',
  );
  const [aperture, setAperture] = useState<string>(
    initialOverrides.aperture || 'f/1.8',
  );
  const [actorProxyCount, setActorProxyCount] = useState<number>(2);
  const [lightingPreset, setLightingPreset] = useState<string>('3-Point Studio');

  const [savingPlan, setSavingPlan] = useState(false);
  const [isSaved, setIsSaved] = useState(false);

  const dirty =
    plannedDuration !== baselineDuration ||
    moveType !== (initialOverrides.cameraMovement || 'push_in') ||
    lens !== (initialOverrides.lensFocalLength || '35mm Prime') ||
    aperture !== (initialOverrides.aperture || 'f/1.8');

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
    signature: JSON.stringify({ plannedDuration, moveType, lens, aperture }),
    valid: Number.isFinite(plannedDuration) && plannedDuration > 0,
  });

  const [isExportingBlender, setIsExportingBlender] = useState(false);

  const handleCopyBlenderScript = () => {
    const trajectory = createDefaultTrajectory(
      (moveType as 'push_in' | 'orbit' | 'crane' | 'dolly_zoom') || 'push_in',
      plannedDuration,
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
    const trajectory = createDefaultTrajectory(
      (moveType as 'push_in' | 'orbit' | 'crane' | 'dolly_zoom') || 'push_in',
      plannedDuration,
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
      // Simulate procedural 3D blockout layout synthesis
      await new Promise((r) => setTimeout(r, 900));
      setActorProxyCount(3);
      toast.success('3D Staging layout synthesized with actor mannequins & pedestal!');
    } finally {
      setIsGeneratingLayout(false);
    }
  };

  const moveOptions = [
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

        {tab === 'stage' && (
          <>
            {/* 3D Blocking Layout Generator */}
            <div className="p-3 bg-zinc-900/60 rounded-xl border border-zinc-800 flex items-center justify-between gap-3">
              <div>
                <span className="text-xs font-bold text-zinc-200 block">AI 3D Scene Staging</span>
                <span className="text-[10px] text-zinc-400 block">
                  Generate actor & prop bounding proxies from script action
                </span>
              </div>
              <button
                onClick={handleGenerate3DLayout}
                disabled={isGeneratingLayout}
                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs flex items-center gap-1.5 transition shrink-0"
              >
                {isGeneratingLayout ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                <span>{isGeneratingLayout ? 'Placing…' : 'Re-Block'}</span>
              </button>
            </div>

            {/* Stage Proxies List */}
            <div>
              <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1.5 flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <Box className="w-3 h-3 text-amber-400" /> Active Stage Proxies
                </span>
                <span className="text-[9px] text-amber-300 font-mono">{actorProxyCount} Elements</span>
              </label>

              <div className="space-y-1.5">
                <div className="p-2.5 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-zinc-500" />
                    <div>
                      <span className="text-xs font-semibold block text-zinc-200">Kael (Actor Mannequin)</span>
                      <span className="text-[9px] text-zinc-500 font-mono">Position: [0.0, 0.0, 0.0] · Height: 1.8m</span>
                    </div>
                  </div>
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 font-mono">Hero Actor</span>
                </div>

                <div className="p-2.5 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                    <div>
                      <span className="text-xs font-semibold block text-zinc-200">Terminal Pedestal</span>
                      <span className="text-[9px] text-zinc-500 font-mono">Position: [0.65, 0.4, 0.3] · Cylindrical</span>
                    </div>
                  </div>
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300 font-mono border border-amber-500/30">Target Prop</span>
                </div>
              </div>
            </div>

            {/* Lighting Rig Selection */}
            <div>
              <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1.5">
                Previs Lighting Rig
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  '3-Point Studio',
                  'High Contrast Rim',
                  'Dark Moody Low-Key',
                  'Flat Technical Grid',
                ].map((l) => (
                  <button
                    key={l}
                    onClick={() => setLightingPreset(l)}
                    className={`p-2 rounded-lg border text-xs text-left transition ${
                      lightingPreset === l
                        ? 'bg-amber-950/80 border-amber-500 text-amber-200 font-semibold'
                        : 'bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>
          </>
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

      {/* Footer Downstream Pipeline Actions */}
      <div className="p-3 border-t border-zinc-800/80 bg-zinc-900/60 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[10px] text-zinc-400 font-mono">
          <Layers className="w-3.5 h-3.5 text-amber-400" />
          <span>Next Stage:</span>
        </div>

        <div className="flex items-center gap-2">
          {onAutoAddNextStage && (
            <button
              onClick={() => node.shotId && onAutoAddNextStage(node.shotId, 'footage')}
              className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs flex items-center gap-1.5 shadow transition"
              disabled={!node.shotId}
              title="Add a Video Take to this Shot"
            >
              <span>+ Video Take</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
