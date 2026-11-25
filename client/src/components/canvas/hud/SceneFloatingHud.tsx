import { timelineScenes } from '../../../../../server/src/domain/timeline';
import { ActiveTimelineContext } from '../../timeline/activeTimeline';
import { useContext, useEffect, useState } from 'react';
import { useHudDraft } from '../graph/HudDraftContext';
import { activeWorkingCutId, type TimelineRequest } from '../workingCuts';
import type { FilmProject, ProductionScene, SceneShot, VersionNode } from '../../../types';
import { apiFetch } from '../../../services/api';
import { toast } from '../../../services/toastService';
import { LayerFields } from './LayerFields';
import { DirectionPanel } from './DirectionPanel';
import {
  Clapperboard,
  X,
  Play,
  Plus,
  Copy,
  Check,
  Film,
  MapPin,
  Clock,
  Sparkles,
} from 'lucide-react';

export function SceneFloatingHud({
  scene,
  node,
  project,
  onUpdateProject,
  onClose,
  pendingTake,
  onAutoAddNextStage,
  onTimelineRequest,
}: {
  scene: ProductionScene;
  node?: VersionNode;
  pendingTake?: { shotId: string; takeId: string };
  project: FilmProject;
  onUpdateProject: (project: FilmProject) => void;
  onClose: () => void;
  onAutoAddNextStage?: (nodeId: string, nextStage: string) => void;
  onTimelineRequest?: (req: TimelineRequest) => void;
}) {
  const visibleTimeline = useContext(ActiveTimelineContext);
  const [cutId] = useState(() => visibleTimeline ?? activeWorkingCutId(project));
  const cut = project.timelines[cutId ?? ''];
  const placement = (cut ? timelineScenes(cut) : []).find((item) => item.sceneId === scene.id);

  // Scene Identity & Anchor states
  const [sceneName, setSceneName] = useState(scene.name || node?.title || 'SCENE 01');
  const [atmosphereText, setAtmosphereText] = useState(
    node?.prompt || node?.artifacts?.textContent || ''
  );
  const [targetDurationSec, setTargetDurationSec] = useState<number>(
    scene.targetDurationSec || node?.plannedDurationSec || 15
  );

  // Placements / Coverage states
  const [shots, setShots] = useState<SceneShot[]>(() => placement?.shots ?? []);
  const [savedSignature, setSavedSignature] = useState(() =>
    JSON.stringify({
      shots: placement?.shots ?? [],
      sceneName: scene.name || node?.title || 'SCENE 01',
      atmosphereText: node?.prompt || node?.artifacts?.textContent || '',
      targetDurationSec: scene.targetDurationSec || node?.plannedDurationSec || 15,
    })
  );
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  const takes = Object.values(project.nodes).filter((n) =>
    cut?.kind === 'motion' ? n.type === 'source.motion' : n.stage === 'footage' && !!n.artifacts.mediaUrl
  );

  // Contained shots belonging to this scene on the canvas
  const sceneShots = Object.values(project.nodes).filter(
    (n) => n.stage === 'shot' && n.sceneId === scene.id
  );

  useEffect(() => {
    if (!pendingTake) return;
    const key = 'videoTakeId';
    setShots((items) =>
      items.map((item) =>
        item.shotId === pendingTake.shotId ? { ...item, [key]: pendingTake.takeId } : item
      )
    );
  }, [pendingTake]);

  const shotFamily = (id: string) => {
    let curr = project.nodes[id];
    const visited = new Set<string>();
    while (curr?.versionOfId && !visited.has(curr.id)) {
      visited.add(curr.id);
      const parent = project.nodes[curr.versionOfId];
      if (parent?.stage !== 'shot' || parent.sceneId !== scene.id) break;
      curr = parent;
    }
    return curr?.id;
  };

  const updateShot = (index: number, changes: Partial<SceneShot>) => {
    setShots((items) => items.map((item, i) => (i === index ? { ...item, ...changes } : item)));
  };

  const moveShot = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    setShots((items) => {
      if (target < 0 || target >= items.length) return items;
      const updated = [...items];
      [updated[index], updated[target]] = [updated[target], updated[index]];
      return updated;
    });
  };

  // Pacing calculations
  const totalDuration = Number(
    shots.reduce((acc, shot) => acc + (shot.durationSec || 0), 0).toFixed(1)
  );
  const coveredCount = shots.filter((s) => Boolean(s.videoTakeId)).length;
  const pacingPercent = Math.min(100, Math.round((totalDuration / (targetDurationSec || 1)) * 100));

  const save = async () => {
    setSaving(true);
    try {
      let updatedProject = project;

      // 1. Update Project Scene metadata if changed
      if (sceneName !== scene.name || targetDurationSec !== scene.targetDurationSec) {
        const updatedScenes = project.scenes.map((s) =>
          s.id === scene.id ? { ...s, name: sceneName, targetDurationSec } : s
        );
        const res = await apiFetch(`/api/projects/${project.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ scenes: updatedScenes }),
        });
        const resData = await res.json();
        if (res.ok && resData.project) {
          updatedProject = resData.project;
        }
      }

      // 2. Update Node details (title, prompt, plannedDurationSec)
      if (node) {
        const nodeRes = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: sceneName,
            prompt: atmosphereText,
            plannedDurationSec: targetDurationSec,
            artifacts: {
              ...node.artifacts,
              textContent: atmosphereText,
            },
          }),
        });
        const nodeData = await nodeRes.json();
        if (nodeRes.ok && nodeData.project) {
          updatedProject = nodeData.project;
        }
      }

      // 3. Update timeline placement shots if placement exists
      if (cutId && placement) {
        const shotRes = await apiFetch(`/api/projects/${project.id}/scenes/${scene.id}/shots`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ shots, cutId, revision: project.revision ?? 0 }),
        });
        const shotResult = await shotRes.json();
        if (shotRes.ok && shotResult.project) {
          updatedProject = shotResult.project;
        }
      }

      onUpdateProject(updatedProject);
      setSavedSignature(
        JSON.stringify({
          shots,
          sceneName,
          atmosphereText,
          targetDurationSec,
        })
      );
      return true;
    } catch (err) {
      console.error('Failed to save scene:', err);
      toast.error('Failed to save scene changes');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const currentSignature = JSON.stringify({
    shots,
    sceneName,
    atmosphereText,
    targetDurationSec,
  });
  const isDirty = currentSignature !== savedSignature;

  useHudDraft(isDirty, save, {
    signature: currentSignature,
    valid: shots.every(
      (shot) =>
        Number.isFinite(shot.durationSec) &&
        shot.durationSec > 0 &&
        Number.isFinite(shot.trimStartSec) &&
        shot.trimStartSec >= 0
    ),
  });

  const handleCopyManifest = () => {
    const text = `SCENE SLUGLINE: ${sceneName}\nSETTING & ATMOSPHERE: ${atmosphereText}\nPACING BUDGET: ${totalDuration}s / ${targetDurationSec}s (${coveredCount}/${shots.length} covered)\nSHOTS:\n${shots
      .map(
        (s, i) =>
          `  ${i + 1}. [${s.placementId ?? s.shotId}] ${project.nodes[s.shotId]?.title ?? 'Shot'} (${s.durationSec}s)${s.videoTakeId ? ' [Covered]' : ' [Pending]'}`
      )
      .join('\n')}`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    toast.success('Scene manifest copied');
    setTimeout(() => setCopied(false), 2000);
  };

  const hasPlayableTakes = shots.some((s) => Boolean(s.videoTakeId));

  return (
    <div className="w-96 rounded-2xl bg-zinc-950/95 backdrop-blur-xl border border-purple-400/40 shadow-2xl p-4 text-text-primary space-y-3.5 z-30 select-none animate-in fade-in zoom-in-95 duration-150 ring-1 ring-purple-400/20">
      {/* HUD Header */}
      <div className="sticky top-0 z-20 -mx-4 -mt-4 flex items-center justify-between rounded-t-2xl border-b border-white/10 bg-zinc-950/95 px-4 pt-3.5 pb-2.5 backdrop-blur-xl">
        <div className="flex items-center gap-2">
          <div className="flex size-6 items-center justify-center rounded-md bg-purple-400/15 border border-purple-400/30 text-purple-400">
            <Clapperboard className="size-3.5" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold font-sans text-purple-300">Scene Setting & Coverage HUD</span>
              <span className="text-[9px] px-1.5 py-0.2 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30 font-mono font-bold">
                STAGE 4
              </span>
            </div>
            <p className="text-[9.5px] text-zinc-400 font-mono">Location anchor & shot pacing budget</p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/10 transition"
          title="Close HUD"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Setting Anchor & Slugline Editor */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[10px] uppercase font-mono text-zinc-400">
          <span className="text-purple-300 font-bold flex items-center gap-1">
            <MapPin className="size-3 text-purple-400" />
            <span>Setting Anchor / Slugline</span>
          </span>
          <span className="text-[9px] text-zinc-500">{scene.id}</span>
        </div>
        <input
          type="text"
          value={sceneName}
          onChange={(e) => setSceneName(e.target.value)}
          placeholder="e.g. EXT. CYBERPUNK WORKSHOP - DUSK"
          className="w-full rounded-xl bg-zinc-900/80 border border-white/10 px-3 py-2 text-xs font-mono font-bold text-zinc-100 placeholder:text-zinc-600 focus:border-purple-400 focus:outline-none focus:ring-1 focus:ring-purple-400/30 tracking-wide uppercase transition"
        />
        {/* Quick Slugline Prefix Pills */}
        <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
          {['INT.', 'EXT.', 'DAY', 'NIGHT', 'DUSK'].map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => {
                if (!sceneName.includes(tag)) {
                  setSceneName((prev) => (prev ? `${tag} ${prev}` : tag));
                }
              }}
              className="px-1.5 py-0.5 rounded bg-zinc-900 hover:bg-white/10 text-zinc-400 hover:text-purple-300 border border-white/5 font-mono text-[8.5px] transition"
            >
              +{tag}
            </button>
          ))}
        </div>
      </div>

      {/* Atmosphere & Lighting Environment */}
      <div>
        <div className="flex items-center justify-between text-[10px] uppercase font-mono text-zinc-400 mb-1">
          <span className="text-purple-300 font-bold flex items-center gap-1">
            <Sparkles className="size-3 text-purple-400" />
            <span>Atmosphere & Lighting Atmosphere</span>
          </span>
        </div>
        <textarea
          rows={2}
          value={atmosphereText}
          onChange={(e) => setAtmosphereText(e.target.value)}
          placeholder="e.g. Overhead rain hits corrugated steel; reflections of amber halogen in puddles..."
          className="w-full p-2.5 rounded-xl bg-zinc-900/80 border border-white/10 text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-purple-400 focus:ring-1 focus:ring-purple-400/30 font-sans leading-relaxed resize-none transition"
        />
      </div>

      {/* Pacing Budget & Progress Bar */}
      <div className="rounded-xl border border-white/10 bg-zinc-900/60 p-2.5 space-y-2">
        <div className="flex items-center justify-between text-[10px] font-mono">
          <span className="text-zinc-400 uppercase font-bold flex items-center gap-1">
            <Clock className="size-3 text-purple-400" />
            <span>Pacing Budget</span>
          </span>
          <div className="flex items-center gap-1.5">
            <input
              type="number"
              min={1}
              max={300}
              step={0.5}
              value={targetDurationSec}
              onChange={(e) => setTargetDurationSec(Number(e.target.value) || 15)}
              className="w-14 rounded bg-zinc-950 border border-white/10 px-1.5 py-0.5 text-right font-mono text-[11px] text-purple-300 focus:border-purple-400 focus:outline-none"
            />
            <span className="text-zinc-500">s target</span>
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[9px] font-mono">
            <span className="text-zinc-400">
              Coverage: {totalDuration}s / {targetDurationSec.toFixed(1)}s
            </span>
            <span className="text-purple-300 font-bold">
              {coveredCount}/{shots.length} COVERED ({pacingPercent}%)
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-900 border border-white/5">
            <div
              className="h-full rounded-full bg-gradient-to-r from-purple-500 to-purple-400 transition-all duration-300 shadow-[0_0_8px_rgba(168,85,247,0.5)]"
              style={{ width: `${pacingPercent}%` }}
            />
          </div>
        </div>
      </div>

      {/* Coverage Manifest & Shot Placements */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[10px] font-mono">
          <span className="font-bold uppercase text-purple-300 flex items-center gap-1">
            <Film className="size-3 text-purple-400" />
            <span>Shot Coverage Placements</span>
          </span>
          {onAutoAddNextStage && (
            <button
              type="button"
              onClick={() => onAutoAddNextStage(node?.id ?? scene.id, 'shot')}
              className="flex items-center gap-1 text-[9px] font-mono text-purple-400 hover:text-purple-300 transition"
              title="Add a new Shot node to this Scene"
            >
              <Plus className="size-2.5" />
              <span>Add Shot</span>
            </button>
          )}
        </div>

        {/* Quick Shot Placer for unplaced shots belonging to this scene */}
        {placement && (
          <div className="flex items-center gap-1.5">
            <select
              aria-label="Place a shot"
              value=""
              onChange={(e) => {
                const shotId = e.target.value;
                if (!shotId) return;
                setShots((items) => [
                  ...items,
                  {
                    shotId,
                    trimStartSec: 0,
                    durationSec: project.nodes[shotId]?.plannedDurationSec ?? 3,
                  },
                ]);
              }}
              className="w-full rounded-lg bg-zinc-900 border border-white/10 px-2 py-1 text-[10px] text-zinc-300 focus:border-purple-400 focus:outline-none cursor-pointer"
            >
              <option value="">+ Place existing shot into cut…</option>
              {Object.values(project.nodes)
                .filter(
                  (n) => n.stage === 'shot' && n.sceneId === scene.id && !shots.some((s) => s.shotId === n.id)
                )
                .map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.title} ({n.plannedDurationSec ?? 3}s)
                  </option>
                ))}
            </select>
          </div>
        )}

        {/* If no timeline placement exists */}
        {!placement && cutId && (
          <div className="rounded-xl border border-white/5 bg-zinc-900/40 p-2.5 space-y-1.5 text-center">
            <p className="text-[10px] font-mono text-zinc-400">
              {sceneShots.length} shot{sceneShots.length === 1 ? '' : 's'} assigned on canvas.
            </p>
            {sceneShots.length > 0 && (
              <div className="space-y-1 text-left">
                {sceneShots.map((shot) => (
                  <div
                    key={shot.id}
                    className="flex items-center justify-between rounded-lg bg-zinc-900/60 border border-white/5 px-2 py-1 text-[10px] font-mono"
                  >
                    <span className="text-zinc-200">{shot.title}</span>
                    <span className="text-purple-300">{shot.plannedDurationSec ?? 3}s</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Placed Shots list */}
        {shots.length > 0 && (
          <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
            {shots.map((shot, index) => (
              <div
                key={shot.placementId ?? shot.shotId}
                className="space-y-2 rounded-xl border border-white/10 bg-zinc-900/60 p-2.5 text-[10px] font-mono"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-purple-300 truncate">
                    {index + 1}. {project.nodes[shot.shotId]?.title ?? 'Shot'}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => moveShot(index, -1)}
                      className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 disabled:opacity-30"
                      title="Move earlier"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      disabled={index === shots.length - 1}
                      onClick={() => moveShot(index, 1)}
                      className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 disabled:opacity-30"
                      title="Move later"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      onClick={() => setShots((items) => items.filter((_, i) => i !== index))}
                      className="px-1.5 py-0.5 rounded bg-red-500/15 hover:bg-red-500/25 text-red-300"
                      title="Remove placement"
                    >
                      ✕
                    </button>
                  </div>
                </div>

                {/* Shot Version selector */}
                <div>
                  <label className="text-[9px] text-zinc-400 block mb-0.5 uppercase">Shot Version</label>
                  <select
                    value={shot.shotId}
                    onChange={(e) =>
                      updateShot(index, { shotId: e.target.value, ...(cutId ? { videoTakeId: undefined } : {}) })
                    }
                    className="w-full rounded bg-zinc-900 border border-white/10 px-1.5 py-1 text-zinc-200 cursor-pointer"
                  >
                    {Object.values(project.nodes)
                      .filter(
                        (item) =>
                          item.stage === 'shot' &&
                          item.sceneId === scene.id &&
                          shotFamily(item.id) === shotFamily(shot.shotId) &&
                          !shots.some((sel, pos) => pos !== index && sel.shotId === item.id)
                      )
                      .map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.title}
                        </option>
                      ))}
                  </select>
                </div>

                {/* Video Take Selector */}
                <div>
                  <label className="text-[9px] text-zinc-400 block mb-0.5 uppercase">Assigned Video Take</label>
                  <select
                    value={shot.videoTakeId ?? 'none'}
                    onChange={(e) =>
                      updateShot(index, { videoTakeId: e.target.value === 'none' ? undefined : e.target.value })
                    }
                    className="w-full rounded bg-zinc-900 border border-white/10 px-1.5 py-1 text-zinc-200 cursor-pointer"
                  >
                    <option value="none">No video take (Awaiting Take)</option>
                    {takes
                      .filter((t) =>
                        cutId ? t.shotId === shot.shotId && t.sceneId === scene.id : t.shotId === shot.shotId || t.artifacts.mediaUrl
                      )
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title} {t.isStale ? '(stale)' : ''}
                        </option>
                      ))}
                  </select>
                </div>

                {/* Timing Trims & Duration */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[9px] text-zinc-400 block mb-0.5">Trim Start (s)</label>
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      aria-label="Trim start (s)"
                      value={shot.trimStartSec}
                      onChange={(e) => updateShot(index, { trimStartSec: Number(e.target.value) || 0 })}
                      className="w-full rounded bg-zinc-900 border border-white/10 px-1.5 py-0.5 text-zinc-200"
                    />
                  </div>
                  <div>
                    <label className="text-[9px] text-zinc-400 block mb-0.5">Cut Duration (s)</label>
                    <input
                      type="number"
                      min={0.1}
                      step={0.1}
                      aria-label="Cut duration (s)"
                      value={shot.durationSec}
                      onChange={(e) => updateShot(index, { durationSec: Number(e.target.value) })}
                      className="w-full rounded bg-zinc-900 border border-white/10 px-1.5 py-0.5 text-zinc-200"
                    />
                  </div>
                </div>

                {/* Layer Fields (Overlays & Audio) */}
                <LayerFields
                  project={project}
                  layers={shot.layers ?? []}
                  duration={shot.durationSec}
                  onChange={(layers) => updateShot(index, { layers })}
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {node && <DirectionPanel node={node} project={project} onUpdateProject={onUpdateProject} />}

      {/* Actions Footer */}
      <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopyManifest}
            className="px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 hover:text-white text-[10px] font-mono font-medium flex items-center gap-1 border border-white/10 transition active:scale-95"
            title="Copy scene manifest"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3 text-purple-400" />}
            <span>{copied ? 'Copied' : 'Manifest'}</span>
          </button>

          {hasPlayableTakes && onTimelineRequest && (
            <button
              type="button"
              onClick={() => onTimelineRequest({ sceneId: scene.id, play: true })}
              className="px-2 py-1.5 rounded-lg bg-purple-500/20 hover:bg-purple-500/30 text-purple-200 text-[10px] font-mono font-bold flex items-center gap-1 border border-purple-500/30 transition active:scale-95"
              title="Play Scene in working cut"
            >
              <Play className="size-2.5 fill-current" />
              <span>Play Cut</span>
            </button>
          )}
        </div>

        <span className="text-[10px] font-mono text-zinc-400">
          {saving ? 'Saving…' : isDirty ? 'Changes auto-save' : '✓ Saved'}
        </span>
      </div>
    </div>
  );
}
