import { usePromptReferences } from './usePromptReferences';
import { takeMediaInfo } from '../../../../../server/src/domain/mediaInfo';
import React, { useState } from 'react';
import { activeWorkingCutId, updateWorkingCut } from '../workingCuts';
import { apiFetch } from '../../../services/api';
import type { FilmProject, ModelEngine, VersionNode } from '../../../types.js';
import { toast } from '../../../services/toastService.js';
import { useHudDraft } from '../graph/HudDraftContext';
import { NodeAssetsTab } from '../../assets/NodeAssetsTab';
import {
  Film,
  Star,
  X,
  Upload,
  Sparkles,
  Copy,
  Check,
  Play,
  Pause,
  Dices,
  ArrowRight,
  Clock,
  Layers,
  Loader2,
  Video,
  Sliders,
  CheckCircle2,
} from 'lucide-react';

export interface TakeFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  onClose: () => void;
  onMediaDrop?: (nodeId: string, file: File) => void;
  onAutoAddNextStage?: (nodeId: string, nextStage: string) => void;
  onOpenAsset?: (assetId: string) => void;
}

export const TakeFloatingHud: React.FC<TakeFloatingHudProps> = ({
  node,
  project,
  onUpdateProject,
  onClose,
  onMediaDrop,
  onAutoAddNextStage,
  onOpenAsset,
}) => {
  const [tab, setTab] = useState<'inspector' | 'coverage' | 'prompt' | 'assets'>('inspector');
  const [coverageType, setCoverageType] = useState<string>(
    (node.artifacts?.metadata?.coverageType as string) ||
      ((node.shotContextOverrides as any)?.coverageType as string) ||
      'Master Angle',
  );
  const [activeSkills, setActiveSkills] = useState<string[]>(['take-one', 'video-director']);
  const baselineDuration =
    node.plannedDurationSec ??
    (node.artifacts?.metadata?.durationSec as number) ??
    4.0;
  const [plannedDuration, setPlannedDuration] = useState<number>(baselineDuration);
  const [modelEngine, setModelEngine] = useState<ModelEngine>(
    node.modelEngine || 'external',
  );
  const [motionBucket, setMotionBucket] = useState<number>(
    Number(node.artifacts?.metadata?.motionBucket ?? 6),
  );
  const [seed, setSeed] = useState<number>(
    Number(node.artifacts?.metadata?.seed ?? 42891),
  );
  const [promptDraft, setPromptDraft] = useState<string>(
    node.prompt || 'Cinematic footage take',
  );

  const [copied, setCopied] = useState(false);
  const [isEnriching, setIsEnriching] = useState(false);
  const [savingPlan, setSavingPlan] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);

  const cutId = activeWorkingCutId(project);
  const cut = project.timelines[cutId ?? ''];
  const placements = cut?.sequence.filter((p) => p.shotId === node.shotId) ?? [];
  const key = 'sourceId';
  const isActiveCut = placements.some((p) => p[key] === node.id);

  const isDirty =
    promptDraft !== (node.prompt || '') ||
    plannedDuration !== baselineDuration ||
    modelEngine !== node.modelEngine ||
    coverageType !==
      ((node.artifacts?.metadata?.coverageType as string) ||
        ((node.shotContextOverrides as any)?.coverageType as string) ||
        'Master Angle') ||
    motionBucket !== Number(node.artifacts?.metadata?.motionBucket ?? 6) ||
    seed !== Number(node.artifacts?.metadata?.seed ?? 42891);

  const savePlan = async () => {
    if (!Number.isFinite(plannedDuration) || plannedDuration <= 0) return false;
    setSavingPlan(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: promptDraft,
          modelEngine,
          plannedDurationSec: plannedDuration,
          shotContextOverrides: {
            ...((node.shotContextOverrides as Record<string, any>) ?? {}),
            coverageType,
            motionBucket,
            seed,
          },
          ...(!node.artifacts.mediaUrl ? { artifacts: {
            ...node.artifacts,
            metadata: {
              ...(node.artifacts?.metadata ?? {}),
              coverageType,
              seed,
              motionBucket,
            },
          } } : {}),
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

  useHudDraft(isDirty, savePlan, {
    signature: JSON.stringify({
      promptDraft,
      plannedDuration,
      modelEngine,
      coverageType,
      motionBucket,
      seed,
    }),
    valid: Number.isFinite(plannedDuration) && plannedDuration > 0,
  });

  const verified = usePromptReferences(project.id, node.id, project.revision);
  const referenceFlags = verified.references[0] ? ` --sref ${verified.references[0]} --sw 100` : '';
  const directionText = Object.entries(verified.direction).map(([key, value]) => `${key}: ${value}`).join(', ');
  const richSynthesizedPrompt = `${promptDraft}, ${coverageType.toLowerCase()} coverage, motion rate ${motionBucket}, ${directionText}, seed ${seed}${referenceFlags}`;

  const handleCopyEnrichedPrompt = () => {
    navigator.clipboard.writeText(richSynthesizedPrompt);
    setCopied(true);
    toast.success('Take prompt copied to clipboard');
    setTimeout(() => setCopied(false), 2000);
  };

  const handleEnrichPrompt = async () => {
    setIsEnriching(true);
    try {
      const res = await apiFetch('/api/skills/enrich-prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: `${promptDraft} [Coverage: ${coverageType}]`,
          stage: 'take',
          activeSkillIds: activeSkills,
        }),
      });
      const data = await res.json();
      if (data.success && data.enrichedPrompt) {
        setPromptDraft(data.enrichedPrompt);
        toast.success('Prompt enriched with Take-One consistency!');
      }
    } catch {
      toast.error('Failed to enrich prompt');
    } finally {
      setIsEnriching(false);
    }
  };

  const handleMakeActiveCut = async () => {
    if (!cutId || !cut || placements.length !== 1) {
      toast.warning(
        placements.length > 1
          ? 'Choose the target shot placement in the timeline.'
          : 'Add this Shot to the Timeline first.',
      );
      return;
    }
    const next = structuredClone(cut);
    const target = next.sequence.find((p) => p.shotId === node.shotId);
    if (target) {
      target[key] = node.id;
      try {
        const updated = await updateWorkingCut(project, cutId, { cut: next });
        onUpdateProject(updated);
        toast.success('Take set as Timeline Hero Cut!');
      } catch {
        toast.error('Failed to update timeline cut');
      }
    }
  };

  const handleRandomizeSeed = () => {
    setSeed(Math.floor(Math.random() * 900000) + 100000);
  };

  const media = takeMediaInfo(node.artifacts);
  const fps = project.fps;

  return (
    <div className="w-[420px] max-h-[85vh] min-h-0 flex flex-col rounded-2xl bg-zinc-950/95 border border-rose-500/40 shadow-2xl backdrop-blur-xl text-zinc-100 z-30 select-none overflow-hidden animate-in fade-in zoom-in-95 duration-150 ring-1 ring-rose-500/20">
      {/* Header */}
      <div className="shrink-0 p-3.5 border-b border-zinc-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="size-7 rounded-lg bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400">
            <Film className="size-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-bold text-zinc-100">Video Take HUD</span>
              <span className="px-1.5 py-0.5 rounded text-[8.5px] font-mono font-bold bg-rose-500/20 border border-rose-500/30 text-rose-300">
                STAGE 8
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-[10px] text-zinc-400 font-mono mt-0.5">
              <span>{node.title}</span>
              <span>·</span>
              {savingPlan ? (
                <span className="flex items-center gap-1 text-rose-400">
                  <Loader2 className="w-2.5 h-2.5 animate-spin" /> Saving...
                </span>
              ) : isSaved ? (
                <span className="flex items-center gap-1 text-emerald-400">
                  <CheckCircle2 className="w-2.5 h-2.5" /> Saved
                </span>
              ) : isDirty ? (
                <span className="flex items-center gap-1 text-amber-400">
                  <Clock className="w-2.5 h-2.5" /> Unsaved changes
                </span>
              ) : (
                <span className="text-zinc-500">Auto-saved</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="px-2 py-0.5 rounded-full text-[9px] font-mono font-bold bg-zinc-900 border border-rose-400/40 text-rose-300">
            {media.formatLabel}
          </span>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition"
            title="Close Take HUD"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="shrink-0 grid grid-cols-4 border-b border-zinc-800 bg-zinc-900/40 text-[11px] font-mono font-semibold">
        <button
          onClick={() => setTab('inspector')}
          className={`py-2 px-3 border-b-2 flex items-center justify-center gap-1.5 transition ${
            tab === 'inspector'
              ? 'border-rose-500 text-rose-300 bg-rose-500/10'
              : 'border-transparent text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Video className="w-3.5 h-3.5" />
          <span>Inspector</span>
        </button>

        <button
          onClick={() => setTab('coverage')}
          className={`py-2 px-3 border-b-2 flex items-center justify-center gap-1.5 transition ${
            tab === 'coverage'
              ? 'border-rose-500 text-rose-300 bg-rose-500/10'
              : 'border-transparent text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
          <span>Take-One</span>
        </button>

        <button
          onClick={() => setTab('prompt')}
          className={`py-2 px-3 border-b-2 flex items-center justify-center gap-1.5 transition ${
            tab === 'prompt'
              ? 'border-rose-500 text-rose-300 bg-rose-500/10'
              : 'border-transparent text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Prompt & AI</span>
        </button>

        <button
          onClick={() => setTab('assets')}
          className={`py-2 px-3 border-b-2 flex items-center justify-center gap-1.5 transition ${
            tab === 'assets'
              ? 'border-rose-500 text-rose-300 bg-rose-500/10'
              : 'border-transparent text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Assets</span>
        </button>
      </div>

      {/* Tab Content */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
        {/* Tab 1: Take Inspector & Playback */}
        {tab === 'inspector' && (
          <>
            {/* Viewport Monitor */}
            <div className="relative aspect-video rounded-xl bg-black border border-zinc-800 overflow-hidden group/vid">
              {node.artifacts?.mediaUrl ? (
                <video
                  controls
                  playsInline
                  className="size-full object-cover"
                  src={`/api/projects/${project.id}/media/${node.artifacts.mediaUrl}`}
                />
              ) : (
                <div className="relative size-full">
                  <img
                    src="/look-previews/cyber-noir.jpg"
                    alt={node.title}
                    className="size-full object-cover opacity-75"
                    onError={(e) => {
                      (e.target as HTMLElement).style.display = 'none';
                    }}
                  />
                  <div
                    onClick={() => setIsPreviewPlaying((p) => !p)}
                    className="absolute inset-0 flex items-center justify-center cursor-pointer bg-black/40 backdrop-blur-xs group-hover/vid:bg-black/20 transition"
                  >
                    <div className="size-11 rounded-full bg-rose-500/20 border border-rose-400/50 flex items-center justify-center text-rose-300 shadow-xl backdrop-blur-md group-hover/vid:scale-110 transition">
                      {isPreviewPlaying ? (
                        <Pause className="size-4" />
                      ) : (
                        <Play className="size-4 fill-current ml-0.5" />
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Top Telemetry overlay */}
              <div className="absolute top-2 inset-x-3 flex items-center justify-between pointer-events-none font-mono text-[9px]">
                <div className="flex items-center gap-1.5 bg-black/80 px-2 py-0.5 rounded-full border border-rose-400/30 text-rose-300">
                  <span className="size-1.5 rounded-full bg-rose-400 animate-pulse" />
                  <span>{modelEngine.toUpperCase()}</span>
                </div>
                <div className="bg-black/80 px-2 py-0.5 rounded-full border border-white/10 text-zinc-300">
                  <span>{media.durationLabel} · {media.fpsLabel}</span>
                </div>
              </div>
            </div>

            {/* Telemetry Stats Grid */}
            <div className="grid grid-cols-2 gap-2 text-xs font-mono">
              <div className="p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 space-y-1">
                <span className="text-[9.5px] uppercase text-zinc-500 tracking-wider">Video Format</span>
                <p className="text-zinc-200 font-semibold truncate">{media.formatLabel}</p>
                <p className="text-[10px] text-zinc-400">{media.aspectLabel} · {media.fpsLabel}</p>
              </div>

              <div className="p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 space-y-1">
                <span className="text-[9.5px] uppercase text-zinc-500 tracking-wider">Planned Duration</span>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    max="30"
                    value={plannedDuration}
                    onChange={(e) => setPlannedDuration(parseFloat(e.target.value) || 4.0)}
                    className="w-16 px-1.5 py-0.5 bg-black border border-zinc-700 rounded text-rose-300 font-mono font-bold text-xs"
                  />
                  <span className="text-zinc-400 text-[10px]">seconds</span>
                </div>
                <p className="text-[9px] text-zinc-500">Planned: {Math.round(plannedDuration * fps)} frames @ {fps} FPS</p>
              </div>
            </div>

            {/* Replacement Video Upload Dropzone */}
            {onMediaDrop && (
              <label className="block p-3 rounded-xl border border-dashed border-zinc-800 hover:border-rose-400/50 bg-zinc-900/50 hover:bg-rose-500/5 text-center text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer transition">
                <Upload className="w-4 h-4 mx-auto mb-1 text-rose-400" />
                <span className="font-semibold">Import replacement video file</span>
                <p className="text-[10px] text-zinc-500 mt-0.5 font-mono">MP4, MOV, WebM up to 4K</p>
                <input
                  className="sr-only"
                  aria-label="Import replacement video"
                  type="file"
                  accept="video/*"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) onMediaDrop(node.id, file);
                    event.target.value = '';
                  }}
                />
              </label>
            )}
          </>
        )}

        {/* Tab 2: Take-One Consistency & Coverage */}
        {tab === 'coverage' && (
          <>
            {/* Coverage Angle Selector */}
            <div>
              <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1.5 font-mono font-bold">
                Camera Coverage Angle
              </label>
              <select
                value={coverageType}
                onChange={(e) => setCoverageType(e.target.value)}
                className="w-full p-2 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-100 font-mono text-xs focus:outline-none focus:border-rose-400"
              >
                <option value="Master Angle">Master Angle (Full Scene Establishing)</option>
                <option value="OTS Over-the-Shoulder">OTS (Over-the-Shoulder Subject Lock)</option>
                <option value="Medium Close-Up">Medium Close-Up (Dialogue & Emotion)</option>
                <option value="Choker Macro">Choker Macro (Intense Focus / Eyes)</option>
                <option value="Dutch Angle">Dutch Angle (Psychological Tension)</option>
                <option value="Tracking POV">Tracking POV (First-Person Immersion)</option>
              </select>
            </div>

            {/* Creative Skills Multi-Select */}
            <div>
              <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1.5 font-mono font-bold">
                Consistency Skills
              </label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'take-one', label: '🎯 Seed Consistency', desc: 'Lock actor facial landmarks' },
                  { id: 'video-director', label: '🎬 Optics Rigging', desc: 'Match focal length & bokeh' },
                  { id: 'rossark-motion', label: '🏎️ Motion Flow', desc: 'Continuous camera speed vector' },
                  { id: 'color-match', label: '🎨 Color Harmony', desc: 'Master anchor color grading' },
                ].map((s) => {
                  const isAct = activeSkills.includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setActiveSkills((prev) =>
                          isAct ? prev.filter((id) => id !== s.id) : [...prev, s.id],
                        );
                      }}
                      className={`p-2 rounded-xl border text-left transition ${
                        isAct
                          ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                          : 'bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <div className="font-mono text-[10.5px] font-bold">{s.label}</div>
                      <div className="text-[9px] text-zinc-500 mt-0.5">{s.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Motion & Seed Parameters */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className="text-zinc-400">Motion Rate</span>
                  <span className="text-rose-400 font-bold">{motionBucket}/10</span>
                </div>
                <input
                  type="range"
                  min="1"
                  max="10"
                  value={motionBucket}
                  onChange={(e) => setMotionBucket(parseInt(e.target.value, 10))}
                  className="w-full accent-rose-500 h-1 bg-zinc-800 rounded-lg cursor-pointer"
                />
                <span className="text-[8.5px] text-zinc-500 font-mono block">
                  {motionBucket < 4 ? 'Subtle ambient' : motionBucket < 8 ? 'Dynamic cinematic' : 'High action'}
                </span>
              </div>

              <div className="p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className="text-zinc-400">Generation Seed</span>
                  <button
                    onClick={handleRandomizeSeed}
                    className="text-zinc-400 hover:text-rose-300 transition"
                    title="Randomize seed"
                  >
                    <Dices className="size-3" />
                  </button>
                </div>
                <input
                  type="number"
                  value={seed}
                  onChange={(e) => setSeed(parseInt(e.target.value, 10) || 0)}
                  className="w-full px-2 py-1 bg-black border border-zinc-700 rounded-lg font-mono text-xs text-rose-300"
                />
                <span className="text-[8.5px] text-zinc-500 font-mono block truncate">
                  Pinned to actor identity
                </span>
              </div>
            </div>
          </>
        )}

        {/* Tab 3: Prompt & AI Synthesis */}
        {tab === 'prompt' && (
          <>
            {/* Model Engine Selector */}
            <div>
              <label className="text-[10px] text-zinc-400 uppercase tracking-wider block mb-1.5 font-mono font-bold">
                Generation Model Engine
              </label>
              <div className="grid grid-cols-2 gap-2">
                {([
                  { id: 'antigravity-cli', label: 'Antigravity CLI' },
                  { id: 'codex-cli', label: 'Codex CLI' },
                  { id: 'claude-cli', label: 'Claude CLI' },
                  { id: 'ollama', label: 'Ollama' },
                  { id: 'hyperframes', label: 'HyperFrames' },
                  { id: 'external', label: 'External' },
                ] as const).map((engine) => (
                  <button
                    key={engine.id}
                    type="button"
                    onClick={() => setModelEngine(engine.id)}
                    className={`p-2 rounded-xl border text-center font-mono text-xs font-semibold transition ${
                      modelEngine === engine.id
                        ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                        : 'bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {engine.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Prompt Draft Editor */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[10px] text-zinc-400 uppercase tracking-wider font-mono font-bold">
                  Take Generation Prompt
                </label>
                <button
                  type="button"
                  onClick={handleEnrichPrompt}
                  disabled={isEnriching}
                  className="px-2 py-0.5 rounded-md bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-[10px] font-mono font-bold flex items-center gap-1 transition"
                >
                  <Sparkles className="w-3 h-3 text-rose-400" />
                  <span>{isEnriching ? 'Enriching...' : 'AI Enrich'}</span>
                </button>
              </div>
              <textarea
                rows={3}
                value={promptDraft}
                onChange={(e) => setPromptDraft(e.target.value)}
                placeholder="Cinematic footage take prompt..."
                className="w-full p-2.5 bg-zinc-900 border border-zinc-800 rounded-xl text-xs font-mono text-zinc-100 focus:outline-none focus:border-rose-400 placeholder:text-zinc-600 resize-none"
              />
            </div>

            {/* Synthesized Prompt Box with Copy */}
            <div className="p-3 rounded-xl bg-black border border-zinc-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono font-bold text-rose-300 uppercase tracking-wider">
                  Full Pipeline Prompt (--sref continuity)
                </span>
                <button
                  type="button"
                  onClick={handleCopyEnrichedPrompt}
                  className="px-2 py-1 rounded bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 text-[10px] font-mono font-bold flex items-center gap-1 transition"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <p className="text-[10.5px] font-mono text-zinc-400 leading-relaxed break-words">
                {richSynthesizedPrompt}
              </p>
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

      {/* Footer Actions */}
      <div className="p-3.5 border-t border-zinc-800/80 bg-zinc-900/60 flex items-center justify-between gap-3">
        {/* Timeline Hero Cut Toggle */}
        <button
          onClick={handleMakeActiveCut}
          className={`flex-1 py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-lg transition font-mono ${
            isActiveCut
              ? 'bg-rose-600 hover:bg-rose-500 text-white border border-rose-400/50'
              : 'bg-zinc-900 hover:bg-zinc-800 text-rose-300 border border-rose-500/30'
          }`}
        >
          <Star className={`w-3.5 h-3.5 ${isActiveCut ? 'fill-current' : 'text-rose-400'}`} />
          <span>{isActiveCut ? 'Hero Cut in Timeline' : 'Make Timeline Hero Cut'}</span>
        </button>

        {/* Downstream Stage Action */}
        {onAutoAddNextStage && (
          <button
            onClick={() => onAutoAddNextStage(node.id, 'assembly')}
            className="px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 font-semibold text-xs flex items-center gap-1.5 transition shrink-0"
            title="Send to Assembly Sequence"
          >
            <span>+ Assembly</span>
            <ArrowRight className="w-3 h-3 text-zinc-400" />
          </button>
        )}
      </div>
    </div>
  );
};
