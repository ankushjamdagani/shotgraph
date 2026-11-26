import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  compileScriptDuration,
  compileScriptNarration,
  type DialogueChannel,
  type ScreenplayScene,
  type ScriptBeat,
} from '../../../../../server/src/domain/screenplay';
import { apiFetch, apiJson, projectRevision } from '../../../services/api';
import { useProjectEditor } from '../../../services/projectEditing';
import { toast } from '../../../services/toastService.js';
import { useSkillGeneration } from '../../../services/useSkillGeneration';
import type { FilmProject, NodeDirection, VersionNode } from '../../../types.js';
import { GenerationFeedback } from '../../ui/generation-feedback';
import { useHudDraft } from '../graph/HudDraftContext';
import { LIGHTING_SUGGESTIONS, PACING_SUGGESTIONS, TONE_SUGGESTIONS } from './directionSuggestions';
import { RefineBar } from './RefineBar';

interface ScriptFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  onClose: () => void;
  onAutoAddNextStage?: (nodeId: string, nextStage: string) => void;
  onOpenVoice?: (voiceNodeId: string) => void;
}

type ScriptTab = 'script' | 'direction';

const makeId = (prefix: string) => `${prefix}_${Math.random().toString(36).slice(2, 8)}`;

function createEmptyBeat(kind: ScriptBeat['kind']): ScriptBeat {
  const id = makeId('b');
  switch (kind) {
    case 'action':
      return { id, kind: 'action', description: '', durationSec: 3 };
    case 'dialogue':
      return { id, kind: 'dialogue', speaker: 'CHARACTER', line: '', channel: 'on_screen', durationSec: 3 };
    case 'silence':
      return { id, kind: 'silence', beatNote: '', durationSec: 2 };
    case 'cue':
      return { id, kind: 'cue', cueType: 'sound', description: '', durationSec: 2 };
  }
}

function createEmptyScene(index: number): ScreenplayScene {
  return {
    id: makeId('sc'),
    slugline: `INT. SCENE ${index + 1} - DAY`,
    objective: '',
    beats: [createEmptyBeat('action')],
  };
}

function normalizeScenes(scenes: ScreenplayScene[]): ScreenplayScene[] {
  return scenes
    .map((scene) => ({
      id: scene.id || makeId('sc'),
      slugline: scene.slugline.trim(),
      objective: scene.objective.trim(),
      ...(scene.emotionalShift?.trim() ? { emotionalShift: scene.emotionalShift.trim() } : {}),
      beats: (scene.beats ?? [])
        .map((beat): ScriptBeat | null => {
          const durationSec = Number.isFinite(beat.durationSec) && beat.durationSec > 0 ? beat.durationSec : 1;
          if (beat.kind === 'action') {
            if (!beat.description.trim()) return null;
            return { id: beat.id || makeId('b'), kind: 'action', description: beat.description.trim(), durationSec };
          }
          if (beat.kind === 'dialogue') {
            if (!beat.line.trim()) return null;
            return {
              id: beat.id || makeId('b'),
              kind: 'dialogue',
              speaker: beat.speaker.trim() || 'SPEAKER',
              line: beat.line.trim(),
              ...(beat.delivery?.trim() ? { delivery: beat.delivery.trim() } : {}),
              channel: beat.channel || 'on_screen',
              durationSec,
            };
          }
          if (beat.kind === 'silence') {
            if (!beat.beatNote.trim()) return null;
            return { id: beat.id || makeId('b'), kind: 'silence', beatNote: beat.beatNote.trim(), durationSec };
          }
          if (!beat.description.trim()) return null;
          return {
            id: beat.id || makeId('b'),
            kind: 'cue',
            cueType: beat.cueType,
            description: beat.description.trim(),
            durationSec,
          };
        })
        .filter((b): b is ScriptBeat => b !== null),
    }))
    .filter((scene) => scene.slugline && scene.beats.length > 0);
}

function cleanDirection(dir: NodeDirection): NodeDirection {
  return Object.fromEntries(
    Object.entries(dir).filter(([, val]) =>
      typeof val === 'string' ? Boolean(val.trim()) : Array.isArray(val) ? val.length > 0 : val !== undefined,
    ),
  );
}

export const ScriptFloatingHud: React.FC<ScriptFloatingHudProps> = ({
  node,
  project,
  onUpdateProject,
  onClose,
  onOpenVoice,
}) => {
  const editor = useProjectEditor();
  const [activeTab, setActiveTab] = useState<ScriptTab>('script');

  const initialScenes = useMemo<ScreenplayScene[]>(
    () => (Array.isArray(node.artifacts?.scenes) ? node.artifacts.scenes : []),
    [node.artifacts?.scenes],
  );
  const initialDirection = useMemo<NodeDirection>(() => node.direction ?? {}, [node.direction]);

  const [scenes, setScenes] = useState<ScreenplayScene[]>(initialScenes);
  const [direction, setDirection] = useState<NodeDirection>(initialDirection);
  const [refinePrompt, setRefinePrompt] = useState('');
  const [copied, setCopied] = useState(false);
  const [justApplied, setJustApplied] = useState(false);
  const [isOpeningVoice, setIsOpeningVoice] = useState(false);
  const [collapsedScenes, setCollapsedScenes] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    if (initialScenes.length > 1) {
      initialScenes.slice(1).forEach((s) => {
        initial[s.id] = true;
      });
    }
    return initial;
  });

  const previousNodeId = useRef(node.id);
  useEffect(() => {
    if (previousNodeId.current !== node.id) {
      previousNodeId.current = node.id;
      setActiveTab('script');
      setRefinePrompt('');
      const nextCollapsed: Record<string, boolean> = {};
      if (initialScenes.length > 1) {
        initialScenes.slice(1).forEach((s) => {
          nextCollapsed[s.id] = true;
        });
      }
      setCollapsedScenes(nextCollapsed);
    }
    setScenes(initialScenes);
    setDirection(initialDirection);
  }, [node.id, initialScenes, initialDirection]);

  const effectiveEngine = node.modelEngine === 'external' ? 'antigravity-cli' : node.modelEngine;
  const generation = useSkillGeneration(effectiveEngine, 'script');
  const generating = generation.running;

  const narrationPreview = useMemo(() => compileScriptNarration(scenes), [scenes]);

  const isDirty = useMemo(() => {
    return (
      JSON.stringify(scenes) !== JSON.stringify(initialScenes) ||
      JSON.stringify(cleanDirection(direction)) !== JSON.stringify(cleanDirection(initialDirection))
    );
  }, [scenes, initialScenes, direction, initialDirection]);

  const handleSave = async (): Promise<boolean> => {
    const cleanedScenes = normalizeScenes(scenes);
    if (scenes.length > 0 && cleanedScenes.length === 0) {
      toast.warning('Each scene needs a slugline and at least one non-empty beat.');
      return false;
    }

    try {
      const res = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          direction: cleanDirection(direction),
          artifacts: {
            ...node.artifacts,
            scenes: cleanedScenes,
          },
        }),
      });
      const data = await res.json();
      if (data.success && data.node) {
        onUpdateProject(data.project);
        setScenes(cleanedScenes);
        setJustApplied(true);
        setTimeout(() => setJustApplied(false), 1800);
        return true;
      }
      toast.error(data.error || 'Failed to save script');
    } catch (err: any) {
      console.error('Failed to update script:', err);
      toast.error('Failed to save script');
    }
    return false;
  };

  useHudDraft(isDirty, handleSave);

  const handleCancel = () => {
    setScenes(initialScenes);
    setDirection(initialDirection);
  };

  const resolveStoryParent = () => {
    const incomingEdge = Object.values(project.edges ?? {}).find((e) => e.targetNodeId === node.id);
    return (
      project.nodes[node.parentId ?? ''] ??
      (incomingEdge ? project.nodes[incomingEdge.sourceNodeId] : undefined)
    );
  };

  const handleDraftFromStory = async () => {
    const parentNode = resolveStoryParent();
    const premise = parentNode?.prompt?.trim() || '';
    const synopsis = parentNode?.artifacts?.textContent?.trim() || '';
    const context = synopsis || premise;
    if (!context) {
      toast.warning('Connect a Story node with a premise or synopsis before drafting.');
      return;
    }

    if (editor && !(await editor.save(async () => {}))) return;

    const ideaNode =
      (parentNode?.parentId ? project.nodes[parentNode.parentId] : undefined) ??
      Object.values(project.nodes).find((n) => n.stage === 'ideation');
    const storyCharacters = [
      ...(ideaNode?.artifacts?.protagonist?.nameOrRole
        ? [
            {
              name: ideaNode.artifacts.protagonist.nameOrRole,
              description:
                [
                  ideaNode.artifacts.protagonist.want && `Want: ${ideaNode.artifacts.protagonist.want}`,
                  ideaNode.artifacts.protagonist.flaw && `Flaw: ${ideaNode.artifacts.protagonist.flaw}`,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Protagonist',
            },
          ]
        : []),
      ...(parentNode?.artifacts?.characters ?? []).map((c) => ({
        name: c.name,
        description: c.role || 'Supporting character',
      })),
      ...Object.values(project.nodes)
        .filter((n) => n.stage === 'assets' && n.assetMetadata?.category === 'character')
        .map((n) => ({ id: n.id, name: n.title, description: n.prompt })),
    ];
    const fullSynopsis = [
      synopsis,
      parentNode?.artifacts?.payoff ? `Intended ending payoff: ${parentNode.artifacts.payoff}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const targetSec = project.targetDurationSec || 45;
    const result = await generation.run<{
      result: { scenes: ScreenplayScene[] };
      project?: FilmProject;
      cached?: boolean;
    }>({
      skillId: 'skill-screenplay-writer',
      projectId: project.id,
      targetNodeId: node.id,
      modelEngine: effectiveEngine,
      modelName: node.modelName?.trim() || undefined,
      input: {
        premise: (premise || context).slice(0, 4000),
        ...(fullSynopsis ? { synopsis: fullSynopsis.slice(0, 8000) } : {}),
        ...(storyCharacters.length ? { characters: storyCharacters } : {}),
        title: project.name,
        mode: project.projectIntent?.mode ?? 'narrative_film',
        genre: project.projectIntent?.genre || '',
        language: project.projectIntent?.language || 'en',
        targetDurationSec: targetSec,
      },
    });
    if (result?.result?.scenes) {
      if (result.project) onUpdateProject(result.project);
      setScenes(result.result.scenes);
      toast.success(result.cached ? 'Reused saved screenplay' : 'Screenplay drafted');
    }
  };

  const handleRefineScript = async () => {
    const instruction = refinePrompt.trim();
    if (!instruction) return;
    if (isDirty) {
      const saved = await handleSave();
      if (!saved) return;
    }

    const parentNode = resolveStoryParent();
    const storyContext = [parentNode?.prompt, parentNode?.artifacts?.textContent].filter(Boolean).join('\n\n');
    const targetSec = project.targetDurationSec;

    const result = await generation.run<{
      result: { scenes: ScreenplayScene[] };
      project?: FilmProject;
    }>({
      skillId: 'skill-script-refine',
      projectId: project.id,
      targetNodeId: node.id,
      modelEngine: effectiveEngine,
      modelName: node.modelName?.trim() || undefined,
      input: {
        instruction,
        scenes,
        ...(targetSec ? { targetDurationSec: targetSec } : {}),
        ...(storyContext ? { storyContext: storyContext.slice(0, 4000) } : {}),
        language: project.projectIntent?.language || 'en',
      },
    });
    if (result?.result?.scenes) {
      if (result.project) onUpdateProject(result.project);
      setScenes(result.result.scenes);
      setRefinePrompt('');
      toast.success('Screenplay refined');
    }
  };

  const handleOpenNarration = async () => {
    if (!narrationPreview.trim()) {
      toast.warning('Add screenplay scenes before creating Narration.');
      return;
    }
    setIsOpeningVoice(true);
    try {
      if (isDirty && !(await handleSave())) return;
      const revision = projectRevision(project.id) || project.revision || 0;
      const data = await apiJson<{ node: VersionNode; project: FilmProject }>(
        `/api/projects/${project.id}/voice-nodes`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision,
            scriptNodeId: node.id,
          }),
        },
      );
      onUpdateProject(data.project);
      onOpenVoice?.(data.node.id);
    } catch (err: any) {
      toast.error(err.message || 'Could not open Narration Voice controller');
    } finally {
      setIsOpeningVoice(false);
    }
  };

  const handleCopy = () => {
    if (!narrationPreview.trim()) return;
    navigator.clipboard.writeText(narrationPreview);
    setCopied(true);
    toast.success('Script read-through copied');
    setTimeout(() => setCopied(false), 1800);
  };

  // Scene & beat mutators
  const updateScene = (sceneIdx: number, patch: Partial<ScreenplayScene>) => {
    setScenes((prev) => prev.map((s, idx) => (idx === sceneIdx ? { ...s, ...patch } : s)));
  };

  const removeScene = (sceneIdx: number) => {
    setScenes((prev) => prev.filter((_, idx) => idx !== sceneIdx));
  };

  const updateBeat = (sceneIdx: number, beatIdx: number, updater: (b: ScriptBeat) => ScriptBeat) => {
    setScenes((prev) =>
      prev.map((s, sIdx) =>
        sIdx === sceneIdx
          ? { ...s, beats: s.beats.map((b, bIdx) => (bIdx === beatIdx ? updater(b) : b)) }
          : s,
      ),
    );
  };

  const changeBeatKind = (sceneIdx: number, beatIdx: number, nextKind: ScriptBeat['kind']) => {
    updateBeat(sceneIdx, beatIdx, (prev) => {
      if (prev.kind === nextKind) return prev;
      const fresh = createEmptyBeat(nextKind);
      return { ...fresh, id: prev.id, durationSec: prev.durationSec } as ScriptBeat;
    });
  };

  const addBeat = (sceneIdx: number, kind: ScriptBeat['kind']) => {
    setScenes((prev) =>
      prev.map((s, sIdx) =>
        sIdx === sceneIdx ? { ...s, beats: [...s.beats, createEmptyBeat(kind)] } : s,
      ),
    );
  };

  const moveBeat = (sceneIdx: number, beatIdx: number, dir: -1 | 1) => {
    setScenes((prev) =>
      prev.map((s, sIdx) => {
        if (sIdx !== sceneIdx) return s;
        const target = beatIdx + dir;
        if (target < 0 || target >= s.beats.length) return s;
        const next = [...s.beats];
        [next[beatIdx], next[target]] = [next[target], next[beatIdx]];
        return { ...s, beats: next };
      }),
    );
  };

  const removeBeat = (sceneIdx: number, beatIdx: number) => {
    setScenes((prev) =>
      prev.map((s, sIdx) =>
        sIdx === sceneIdx ? { ...s, beats: s.beats.filter((_, bIdx) => bIdx !== beatIdx) } : s,
      ),
    );
  };

  return (
    <div className="w-[400px] max-h-[82vh] flex flex-col overflow-hidden rounded-2xl bg-surface border border-subtle shadow-2xl text-text-primary select-none z-30 animate-in fade-in zoom-in-95 duration-150">
      {/* Sticky HUD Header & Tabs */}
      <div className="shrink-0 bg-surface border-b border-subtle">
        <div className="flex items-center justify-between px-4 pt-3.5 pb-2.5 border-b border-subtle">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex size-6 shrink-0 items-center justify-center rounded-md bg-card border border-subtle text-text-primary">
              <FileText className="size-3.5" />
            </div>
            <span className="text-xs font-semibold text-text-primary truncate">Script</span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleCopy}
              disabled={!narrationPreview.trim()}
              className="p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-card transition disabled:opacity-40"
              title="Copy script read-through"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-card transition"
              title="Close HUD"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Clean Underline Tabs */}
        <div className="grid grid-cols-2">
          {(['script', 'direction'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`py-2 text-xs font-medium border-b-2 -mb-px transition ${
                activeTab === tab
                  ? 'border-text-primary text-text-primary'
                  : 'border-transparent text-text-muted hover:text-text-primary'
              }`}
            >
              {tab === 'script' ? 'Script' : 'Direction'}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
        {scenes.length > 0 && <GenerationFeedback {...generation} onStop={generation.stop} />}

        {activeTab === 'script' ? (
          <>
            {/* Scenes & Beats */}
            {scenes.length === 0 ? (
              <div className="rounded-xl border border-dashed border-subtle bg-canvas/40 px-4 py-6 text-center space-y-2.5">
                <div className="mx-auto flex size-8 items-center justify-center rounded-lg bg-card border border-subtle text-text-muted">
                  {generating ? (
                    <Loader2 className="size-4 animate-spin text-text-primary" />
                  ) : (
                    <FileText className="size-4" />
                  )}
                </div>
                {generating ? (
                  <>
                    <div role="status" className="space-y-0.5">
                      <p className="text-xs font-medium text-text-primary">Drafting screenplay…</p>
                      <p className="text-[11px] font-mono text-text-muted">
                        {generation.elapsedSec}s elapsed
                        {generation.timeoutMs ? ` · ${Math.round(generation.timeoutMs / 1000)}s budget` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={generation.stop}
                      className="h-7 px-3 rounded-lg bg-card hover:bg-surface border border-subtle text-[11px] font-mono text-text-muted hover:text-text-primary inline-flex items-center transition"
                    >
                      Stop waiting
                    </button>
                  </>
                ) : (
                  <>
                    <div className="space-y-0.5">
                      <p className="text-xs font-medium text-text-primary">No screenplay scenes yet</p>
                      <p className="text-[11px] text-text-muted">
                        Generate a screenplay draft from your Story node.
                      </p>
                      {generation.error && (
                        <p role="alert" className="text-[11px] text-red-400 pt-1">
                          {generation.error}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDraftFromStory()}
                      className="h-7 px-3 rounded-lg bg-card hover:bg-surface border border-subtle text-[11px] font-mono text-text-primary inline-flex items-center gap-1.5 transition"
                    >
                      <Sparkles className="size-3" />
                      <span>{generation.error ? 'Retry Draft from Story' : 'Draft from Story'}</span>
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {scenes.map((scene, sceneIdx) => {
                  const sceneSec = compileScriptDuration([scene]);
                  const isCollapsed = Boolean(collapsedScenes[scene.id]);
                  return (
                    <div key={scene.id} className="rounded-xl border border-subtle bg-canvas/50 p-2.5 space-y-2">
                      {/* Scene Header */}
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedScenes((prev) => ({ ...prev, [scene.id]: !prev[scene.id] }))
                          }
                          className="p-0.5 rounded text-text-muted hover:text-text-primary transition shrink-0"
                          title={isCollapsed ? 'Expand scene' : 'Collapse scene'}
                        >
                          {isCollapsed ? <ChevronDown className="size-3.5" /> : <ChevronUp className="size-3.5" />}
                        </button>
                        <span className="text-[10px] font-mono font-semibold text-emerald-400 shrink-0">
                          S{sceneIdx + 1}
                        </span>
                        <input
                          type="text"
                          value={scene.slugline}
                          onChange={(e) => updateScene(sceneIdx, { slugline: e.target.value })}
                          placeholder="INT. LOCATION - NIGHT"
                          className="flex-1 min-w-0 h-7 rounded-md bg-surface border border-subtle px-2 text-xs font-mono font-medium text-text-primary focus:outline-none focus:border-emerald-400"
                        />
                        <span className="text-[10px] font-mono text-text-muted shrink-0">
                          {isCollapsed ? `${scene.beats.length}b · ` : ''}
                          {sceneSec}s
                        </span>
                        <button
                          type="button"
                          onClick={() => removeScene(sceneIdx)}
                          className="p-1 rounded text-text-muted hover:text-red-400 transition"
                          title="Remove scene"
                        >
                          <Trash2 className="size-3" />
                        </button>
                      </div>

                      {!isCollapsed && (
                        <>
                          <div className="grid grid-cols-1 gap-1.5">
                            <input
                              type="text"
                              value={scene.objective}
                              onChange={(e) => updateScene(sceneIdx, { objective: e.target.value })}
                              placeholder="Dramatic objective (what changes in this scene)..."
                              className="w-full h-7 rounded-md bg-surface border border-subtle px-2 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-emerald-400"
                            />
                            <input
                              type="text"
                              value={scene.emotionalShift ?? ''}
                              onChange={(e) => updateScene(sceneIdx, { emotionalShift: e.target.value })}
                              placeholder="Emotional shift (optional, e.g. guarded -> resolved)"
                              className="w-full h-7 rounded-md bg-surface border border-subtle px-2 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-emerald-400"
                            />
                          </div>

                      {/* Beats */}
                      <div className="space-y-1.5 pt-1">
                        {scene.beats.map((beat, beatIdx) => (
                          <div
                            key={beat.id}
                            className="rounded-lg border border-subtle bg-surface p-2 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <div className="flex items-center gap-1.5">
                                <select
                                  value={beat.kind}
                                  onChange={(e) =>
                                    changeBeatKind(sceneIdx, beatIdx, e.target.value as ScriptBeat['kind'])
                                  }
                                  className="h-6 rounded bg-canvas border border-subtle px-1.5 text-xs font-medium text-text-primary focus:outline-none focus:border-emerald-400"
                                >
                                  <option value="action">Action</option>
                                  <option value="dialogue">Dialogue</option>
                                  <option value="silence">Silence</option>
                                  <option value="cue">Cue</option>
                                </select>
                                <div className="flex items-center gap-1">
                                  <input
                                    type="number"
                                    min={0.5}
                                    step={0.5}
                                    value={beat.durationSec}
                                    onChange={(e) => {
                                      const val = Number(e.target.value);
                                      updateBeat(sceneIdx, beatIdx, (b) => ({
                                        ...b,
                                        durationSec: Number.isFinite(val) && val > 0 ? val : 1,
                                      }));
                                    }}
                                    className="w-12 h-6 rounded bg-canvas border border-subtle px-1.5 text-xs font-mono text-text-primary focus:outline-none focus:border-emerald-400"
                                  />
                                  <span className="text-[10px] font-mono text-text-muted">s</span>
                                </div>
                              </div>

                              <div className="flex items-center gap-0.5">
                                <button
                                  type="button"
                                  disabled={beatIdx === 0}
                                  onClick={() => moveBeat(sceneIdx, beatIdx, -1)}
                                  className="p-0.5 rounded text-text-muted hover:text-text-primary disabled:opacity-30"
                                  title="Move up"
                                >
                                  <ChevronUp className="size-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={beatIdx === scene.beats.length - 1}
                                  onClick={() => moveBeat(sceneIdx, beatIdx, 1)}
                                  className="p-0.5 rounded text-text-muted hover:text-text-primary disabled:opacity-30"
                                  title="Move down"
                                >
                                  <ChevronDown className="size-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={scene.beats.length <= 1}
                                  onClick={() => removeBeat(sceneIdx, beatIdx)}
                                  className="p-0.5 rounded text-text-muted hover:text-red-400 disabled:opacity-30"
                                  title="Delete beat"
                                >
                                  <Trash2 className="size-3" />
                                </button>
                              </div>
                            </div>

                            {beat.kind === 'action' && (
                              <textarea
                                rows={2}
                                value={beat.description}
                                onChange={(e) =>
                                  updateBeat(sceneIdx, beatIdx, (b) =>
                                    b.kind === 'action' ? { ...b, description: e.target.value } : b,
                                  )
                                }
                                placeholder="Visual blocking and physical behavior..."
                                className="w-full rounded-md bg-canvas border border-subtle p-1.5 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-emerald-400 resize-none"
                              />
                            )}

                            {beat.kind === 'dialogue' && (
                              <div className="space-y-1.5">
                                <div className="grid grid-cols-12 gap-1.5">
                                  <input
                                    type="text"
                                    value={beat.speaker}
                                    onChange={(e) =>
                                      updateBeat(sceneIdx, beatIdx, (b) =>
                                        b.kind === 'dialogue' ? { ...b, speaker: e.target.value } : b,
                                      )
                                    }
                                    placeholder="SPEAKER"
                                    className="col-span-5 h-7 rounded-md bg-canvas border border-subtle px-2 text-xs font-medium text-text-primary focus:outline-none focus:border-emerald-400"
                                  />
                                  <select
                                    value={beat.channel ?? 'on_screen'}
                                    onChange={(e) =>
                                      updateBeat(sceneIdx, beatIdx, (b) =>
                                        b.kind === 'dialogue'
                                          ? { ...b, channel: e.target.value as DialogueChannel }
                                          : b,
                                      )
                                    }
                                    className="col-span-4 h-7 rounded-md bg-canvas border border-subtle px-1.5 text-xs text-text-primary focus:outline-none focus:border-emerald-400"
                                  >
                                    <option value="on_screen">On-screen</option>
                                    <option value="off_screen">Off-screen</option>
                                    <option value="voice_over">Voice-over</option>
                                  </select>
                                  <input
                                    type="text"
                                    value={beat.delivery ?? ''}
                                    onChange={(e) =>
                                      updateBeat(sceneIdx, beatIdx, (b) =>
                                        b.kind === 'dialogue' ? { ...b, delivery: e.target.value } : b,
                                      )
                                    }
                                    placeholder="Tone"
                                    className="col-span-3 h-7 rounded-md bg-canvas border border-subtle px-2 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-emerald-400"
                                  />
                                </div>
                                <textarea
                                  rows={2}
                                  value={beat.line}
                                  onChange={(e) =>
                                    updateBeat(sceneIdx, beatIdx, (b) =>
                                      b.kind === 'dialogue' ? { ...b, line: e.target.value } : b,
                                    )
                                  }
                                  placeholder="Spoken dialogue line..."
                                  className="w-full rounded-md bg-canvas border border-subtle p-1.5 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-emerald-400 resize-none"
                                />
                              </div>
                            )}

                            {beat.kind === 'silence' && (
                              <input
                                type="text"
                                value={beat.beatNote}
                                onChange={(e) =>
                                  updateBeat(sceneIdx, beatIdx, (b) =>
                                    b.kind === 'silence' ? { ...b, beatNote: e.target.value } : b,
                                  )
                                }
                                placeholder="What happens in the quiet pause..."
                                className="w-full h-7 rounded-md bg-canvas border border-subtle px-2 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-emerald-400"
                              />
                            )}

                            {beat.kind === 'cue' && (
                              <div className="grid grid-cols-12 gap-1.5">
                                <select
                                  value={beat.cueType}
                                  onChange={(e) =>
                                    updateBeat(sceneIdx, beatIdx, (b) =>
                                      b.kind === 'cue'
                                        ? { ...b, cueType: e.target.value as 'sound' | 'music' | 'title' | 'vfx' }
                                        : b,
                                    )
                                  }
                                  className="col-span-4 h-7 rounded-md bg-canvas border border-subtle px-1.5 text-xs text-text-primary focus:outline-none focus:border-emerald-400"
                                >
                                  <option value="sound">Sound</option>
                                  <option value="music">Music</option>
                                  <option value="title">Title</option>
                                  <option value="vfx">VFX</option>
                                </select>
                                <input
                                  type="text"
                                  value={beat.description}
                                  onChange={(e) =>
                                    updateBeat(sceneIdx, beatIdx, (b) =>
                                      b.kind === 'cue' ? { ...b, description: e.target.value } : b,
                                    )
                                  }
                                  placeholder="Cue description..."
                                  className="col-span-8 h-7 rounded-md bg-canvas border border-subtle px-2 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-emerald-400"
                                />
                              </div>
                            )}
                          </div>
                        ))}
                      </div>

                      {/* Add Beat Buttons */}
                      <div className="flex flex-wrap items-center gap-1 pt-0.5">
                        {(['action', 'dialogue', 'silence', 'cue'] as const).map((kind) => (
                          <button
                            key={kind}
                            type="button"
                            onClick={() => addBeat(sceneIdx, kind)}
                            className="px-2 py-0.5 rounded-md bg-surface hover:bg-canvas border border-subtle text-[11px] text-text-muted hover:text-text-primary inline-flex items-center gap-1 transition"
                          >
                            <Plus className="size-2.5" />
                            <span className="capitalize">{kind}</span>
                          </button>
                        ))}
                      </div>
                        </>
                      )}
                    </div>
                  );
                })}

                <button
                  type="button"
                  onClick={() => setScenes((prev) => [...prev, createEmptyScene(prev.length)])}
                  className="w-full py-1.5 rounded-lg border border-dashed border-subtle hover:border-emerald-400/50 text-xs text-text-muted hover:text-text-primary inline-flex items-center justify-center gap-1 transition"
                >
                  <Plus className="size-3.5" />
                  <span>Add Scene</span>
                </button>
              </div>
            )}
          </>
        ) : (
          /* Direction Tab */
          <div className="space-y-3">
            <div>
              <label className="block text-[11px] font-medium text-text-muted mb-1">Scene Rhythm Override</label>
              <input
                type="text"
                value={direction.pacing ?? ''}
                onChange={(e) => setDirection({ ...direction, pacing: e.target.value })}
                placeholder="e.g. Measured, lingering on pauses"
                className="w-full h-8 rounded-lg bg-canvas border border-subtle px-2.5 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-emerald-400"
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                {PACING_SUGGESTIONS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setDirection({ ...direction, pacing: item })}
                    className="px-2 py-0.5 rounded-full bg-canvas hover:bg-surface border border-subtle text-[10px] text-text-muted hover:text-text-primary transition"
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-text-muted mb-1">Atmospheric Mood</label>
              <input
                type="text"
                value={direction.mood ?? ''}
                onChange={(e) => setDirection({ ...direction, mood: e.target.value })}
                placeholder="e.g. Electric dusk, quiet tension"
                className="w-full h-8 rounded-lg bg-canvas border border-subtle px-2.5 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-emerald-400"
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                {TONE_SUGGESTIONS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setDirection({ ...direction, mood: item })}
                    className="px-2 py-0.5 rounded-full bg-canvas hover:bg-surface border border-subtle text-[10px] text-text-muted hover:text-text-primary transition"
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-text-muted mb-1">Visual Look & Grade</label>
              <input
                type="text"
                value={direction.look ?? ''}
                onChange={(e) => setDirection({ ...direction, look: e.target.value })}
                placeholder="e.g. 35mm anamorphic, tungsten glow"
                className="w-full h-8 rounded-lg bg-canvas border border-subtle px-2.5 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-emerald-400"
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                {LIGHTING_SUGGESTIONS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setDirection({ ...direction, look: item })}
                    className="px-2 py-0.5 rounded-full bg-canvas hover:bg-surface border border-subtle text-[10px] text-text-muted hover:text-text-primary transition"
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-text-muted mb-1">Director Notes</label>
              <textarea
                rows={3}
                value={direction.notes ?? ''}
                onChange={(e) => setDirection({ ...direction, notes: e.target.value })}
                placeholder="e.g. Let silence carry the turn before the final line..."
                className="w-full rounded-lg bg-canvas border border-subtle p-2.5 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-emerald-400 resize-none"
              />
            </div>
          </div>
        )}
      </div>

      {/* Refine Bar (Script tab when scenes exist) */}
      {activeTab === 'script' && scenes.length > 0 && (
        <div className="shrink-0 px-4 py-2 border-t border-subtle bg-surface">
          <RefineBar
            mode="refine"
            prompt={refinePrompt}
            onPromptChange={setRefinePrompt}
            placeholder="Steer script (e.g. tighten dialogue, add pause)..."
            onSubmit={() => void handleRefineScript()}
            running={generating}
            disabled={!refinePrompt.trim()}
            submitLabel="Refine"
            runningLabel="Refining…"
          />
        </div>
      )}

      {/* Sticky Footer */}
      <div className="shrink-0 flex items-center justify-between gap-2 bg-surface px-4 py-2.5 border-t border-subtle">
        {scenes.length > 0 ? (
          <button
            type="button"
            onClick={() => void handleOpenNarration()}
            disabled={isOpeningVoice || !narrationPreview.trim()}
            className="h-7 px-2.5 rounded-lg bg-card hover:bg-surface border border-subtle text-[11px] font-mono text-text-primary inline-flex items-center gap-1.5 transition disabled:opacity-40"
            title="Open writer table-read Narration voice"
          >
            {isOpeningVoice ? <Loader2 className="size-3 animate-spin" /> : <AudioLines className="size-3 text-emerald-400" />}
            <span>Narration</span>
          </button>
        ) : (
          <span />
        )}

        <div className="flex items-center gap-1.5">
          {isDirty ? (
            <>
              <button
                type="button"
                onClick={handleCancel}
                className="h-7 px-2.5 rounded-lg bg-card hover:bg-surface border border-subtle text-[11px] font-mono text-text-muted hover:text-text-primary transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSave()}
                className="h-7 px-2.5 rounded-lg bg-text-primary hover:opacity-90 text-surface text-[11px] font-mono font-medium inline-flex items-center gap-1 transition"
              >
                <Check className="size-3" />
                <span>Apply</span>
              </button>
            </>
          ) : (
            <span className="text-[11px] font-mono text-text-muted">
              {justApplied ? '✓ Applied' : 'Up to date'}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
