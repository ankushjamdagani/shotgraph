import { useSkillGeneration } from '../../../services/useSkillGeneration';
import { GenerationFeedback } from '../../ui/generation-feedback';
import { SCRIPT_TEXT_FORMAT, scriptVisualAction } from '../../../../../server/src/domain/scriptText';
import { extractDialogueSpeakers } from '../../../../../server/src/domain/screenplay';
import { useProjectEditor } from '../../../services/projectEditing';
import { useHudDraft } from '../graph/HudDraftContext';
import { apiFetch, apiJson, projectRevision } from '../../../services/api';
import React, { useEffect, useRef, useState } from 'react';
import { VersionNode, FilmProject } from '../../../types.js';
import {
  AudioLines,
  X,
  Loader2,
  Headphones,
  Sparkles,
  ChevronDown,
  ChevronUp,
  FileText,
  Copy,
  Check,
  ArrowRight,
  Compass,
} from 'lucide-react';
import { Input } from '../../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import { toast } from '../../../services/toastService.js';

interface ScriptFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  onClose: () => void;
  onAutoAddNextStage?: (nodeId: string, nextStage: string) => void;
  onOpenVoice?: (voiceNodeId: string) => void;
}

export const ScriptFloatingHud: React.FC<ScriptFloatingHudProps> = ({
  node,
  project,
  onUpdateProject,
  onClose,
  onAutoAddNextStage,
  onOpenVoice,
}) => {
  const editor = useProjectEditor();
  const [modelEngine, setModelEngine] = useState(node.modelEngine);
  const [modelName, setModelName] = useState(node.modelName ?? '');
  const previousModel = useRef({ engine: node.modelEngine, name: node.modelName ?? '' });

  useEffect(() => {
    const previous = previousModel.current;
    setModelEngine((current) => (current === previous.engine ? node.modelEngine : current));
    setModelName((current) => (current === previous.name ? (node.modelName ?? '') : current));
    previousModel.current = { engine: node.modelEngine, name: node.modelName ?? '' };
  }, [node.modelEngine, node.modelName]);

  const [dialogueText, setDialogueText] = useState(node.prompt || '');
  const [actionText, setActionText] = useState(node.artifacts?.textContent || '');
  const [scriptMode, setScriptMode] = useState<'beat' | 'screenplay'>(
    (node.artifacts?.metadata?.scriptMode as 'beat' | 'screenplay') ||
      (project.projectIntent?.mode === 'narrative_film' ? 'screenplay' : 'beat'),
  );
  const [selectedSpeaker, setSelectedSpeaker] = useState(
    node.boundAssetIds?.[0] || ''
  );
  const [isOpeningVoice, setIsOpeningVoice] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  // Direction Overrides State
  const [showDirection, setShowDirection] = useState(false);
  const [direction, setDirection] = useState(node.direction ?? {});

  const generation = useSkillGeneration(modelEngine, 'script');
  const generating = generation.running;
  const [generationError, setGenerationError] = useState('');

  const generateScript = async () => {
    // Check direct parent, or inspect incoming graph edges
    const incomingEdge = Object.values(project.edges ?? {}).find((e) => e.targetNodeId === node.id);
    const parentNode =
      project.nodes[node.parentId ?? ''] ??
      (incomingEdge ? project.nodes[incomingEdge.sourceNodeId] : undefined);
    const context =
      parentNode?.artifacts?.textContent ||
      parentNode?.prompt ||
      actionText ||
      '';

    if (!context.trim()) {
      setGenerationError('Add story or scene context before generating.');
      toast.warning('Please enter story context or connect a parent Story node.');
      return;
    }

    if (editor && !await editor.save(async () => {})) return;
    setGenerationError('');
    if (scriptMode === 'screenplay') {
      const ideaNode =
        (parentNode?.parentId ? project.nodes[parentNode.parentId] : undefined) ??
        Object.values(project.nodes).find((n) => n.stage === 'ideation');
      const storyCharacters = [
        ...(ideaNode?.artifacts?.protagonist?.nameOrRole
          ? [{
              name: ideaNode.artifacts.protagonist.nameOrRole,
              description: [
                ideaNode.artifacts.protagonist.want && `Want: ${ideaNode.artifacts.protagonist.want}`,
                ideaNode.artifacts.protagonist.flaw && `Flaw: ${ideaNode.artifacts.protagonist.flaw}`,
              ].filter(Boolean).join(' · ') || 'Protagonist',
            }]
          : []),
        ...((parentNode?.artifacts?.characters ?? []).map((c) => ({
          name: c.name,
          description: c.role || 'Supporting character',
        }))),
        ...Object.values(project.nodes)
          .filter((n) => n.stage === 'assets' && n.assetMetadata?.category === 'character')
          .map((n) => ({ id: n.id, name: n.title, description: n.prompt })),
      ];
      const storySynopsis = [
        parentNode?.artifacts?.textContent,
        parentNode?.artifacts?.payoff ? `Intended ending payoff: ${parentNode.artifacts.payoff}` : '',
      ].filter(Boolean).join('\n\n');
      const result = await generation.run<{
        result: {
          title?: string;
          compiledDialogueText: string;
          compiledActionText: string;
          speakers?: string[];
          screenplay?: any;
        };
        project?: FilmProject;
        cached?: boolean;
      }>({
        skillId: 'skill-screenplay-writer',
        projectId: project.id,
        targetNodeId: node.id,
        modelEngine,
        modelName: modelName.trim() || undefined,
        input: {
          premise: (parentNode?.prompt || context).slice(0, 4000),
          ...(storySynopsis ? { synopsis: storySynopsis.slice(0, 8000) } : {}),
          ...(storyCharacters.length ? { characters: storyCharacters } : {}),
          title: project.name,
          genre: project.projectIntent?.genre || '',
          language: project.projectIntent?.language || 'en',
          targetDurationSec: node.plannedDurationSec ?? project.targetDurationSec ?? 30,
        },
      });
      if (result?.result) {
        if (result.project) onUpdateProject(result.project);
        setDialogueText(result.result.compiledDialogueText);
        setActionText(result.result.compiledActionText);
        toast.success(result.cached ? 'Reused saved screenplay' : 'Screenplay drafted by AI engine');
      }
      return;
    }

    const result = await generation.run<{ result: { fullSpokenScript: string; beats: Parameters<typeof scriptVisualAction>[0] }; project?: FilmProject; cached?: boolean }>({
      skillId: 'skill-beat-scriptwriter', projectId: project.id, targetNodeId: node.id,
      modelEngine, modelName: modelName.trim() || undefined,
      input: { selectedHook: context.slice(0, 4000), topicOrProduct: project.name, targetDurationSec: node.plannedDurationSec ?? project.targetDurationSec ?? 30 },
    });
    if (result?.result) {
      if (result.project) onUpdateProject(result.project);
      setDialogueText(result.result.fullSpokenScript);
      setActionText(scriptVisualAction(result.result.beats));
      toast.success(result.cached ? 'Reused saved script draft' : 'Script drafted by AI engine');
    }
  };

  // Earshot Foley & Acoustic Cues State
  const [isGeneratingFoley, setIsGeneratingFoley] = useState(false);
  const [isSynthesizingFoley, setIsSynthesizingFoley] = useState(false);
  const [audioPlan, setAudioPlan] = useState<any>(node.artifacts?.metadata?.foleyPlan || null);
  const [showFoleyDetails, setShowFoleyDetails] = useState(false);
  const [castVoiceChoices, setCastVoiceChoices] = useState<Record<string, string>>({});
  const [isCreatingCastVoices, setIsCreatingCastVoices] = useState(false);

  const assets = Object.values(project.nodes).filter(n => n.stage === 'assets');
  const castSpeakers = React.useMemo(
    () => extractDialogueSpeakers(node.artifacts?.metadata?.screenplay, dialogueText),
    [node.artifacts?.metadata?.screenplay, dialogueText],
  );
  const castVoiceNodes = React.useMemo(
    () =>
      Object.values(project.nodes).filter(
        (n) => n.type === 'gen.voice' && n.metadata?.castRole?.scriptNodeId === node.id,
      ),
    [project.nodes, node.id],
  );

  const handleSaveBeat = async () => {
    try {
      const cleanDirection = Object.fromEntries(
        Object.entries(direction).filter(([, val]) =>
          typeof val === 'string' ? Boolean(val.trim()) : Array.isArray(val) ? val.length > 0 : val !== undefined
        )
      );
      const res = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: dialogueText,
          ...(modelEngine !== 'chatgpt' && { modelEngine }),
          modelName,
          boundAssetIds: selectedSpeaker ? [selectedSpeaker] : [],
          direction: cleanDirection,
          artifacts: {
            ...node.artifacts,
            textContent: actionText,
            metadata: {
              ...(node.artifacts?.metadata || {}),
              scriptTextFormat: SCRIPT_TEXT_FORMAT,
              scriptMode,
              speakerCast: selectedSpeaker,
              foleyPlan: audioPlan,
            },
          },
        }),
      });
      const data = await res.json();
      if (data.success && data.node) {
        onUpdateProject(data.project);
        setIsSaved(true);
        setTimeout(() => setIsSaved(false), 2000);
        return true;
      }
    } catch (err: any) {
      console.error('Failed to update script beat:', err);
      toast.error('Failed to save script beat');
    }
    return false;
  };

  const isDirty =
    dialogueText !== (node.prompt || '') ||
    actionText !== (node.artifacts?.textContent || '') ||
    modelEngine !== node.modelEngine ||
    modelName !== (node.modelName ?? '') ||
    selectedSpeaker !== (node.boundAssetIds?.[0] || '') ||
    JSON.stringify(direction) !== JSON.stringify(node.direction ?? {});

  useHudDraft(isDirty, handleSaveBeat, {
    signature: JSON.stringify({
      dialogueText,
      actionText,
      modelEngine,
      modelName,
      selectedSpeaker,
      direction,
    }),
  });

  const handleOpenVoice = async () => {
    if (!dialogueText.trim()) {
      toast.warning('Please enter dialogue text before opening Voice');
      return;
    }

    setIsOpeningVoice(true);
    try {
      const saved = await (editor ? editor.save(async () => { await handleSaveBeat(); }) : handleSaveBeat());
      if (!saved) return;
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
      console.error('Voice open error:', err);
      toast.error(err.message || 'Could not open Voice controller');
    } finally {
      setIsOpeningVoice(false);
    }
  };

  const handleGenerateFoley = async () => {
    const sceneDesc = actionText.trim() || dialogueText.trim() || 'Cinematic character in evocative space';
    setIsGeneratingFoley(true);
    try {
      const res = await apiFetch('/api/skills/earshot/audio-cues', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sceneDescription: sceneDesc,
          dialogueText: dialogueText.trim(),
          durationSec: 5,
        }),
      });
      const data = await res.json();
      if (data.success && data.audioPlan) {
        setAudioPlan(data.audioPlan);
        setShowFoleyDetails(true);
        toast.success(`Earshot generated ${data.audioPlan.foleyCues?.length || 0} foley cues & ambience bed`);

        // Synchronize with node artifacts
        const updatedArtifacts = {
          ...node.artifacts,
          metadata: {
            ...(node.artifacts?.metadata || {}),
            foleyPlan: data.audioPlan,
          },
        };
        apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ artifacts: updatedArtifacts }),
        })
          .then((r) => r.json())
          .then((d) => {
            if (d.success && d.node) {
              onUpdateProject({
                ...project,
                nodes: {
                  ...project.nodes,
                  [node.id]: d.node,
                },
              });
            }
          })
          .catch(() => {});
      } else {
        toast.error('Could not generate Earshot foley cues');
      }
    } catch (err: any) {
      console.error('Earshot error:', err);
      toast.error('Earshot foley generation failed');
    } finally {
      setIsGeneratingFoley(false);
    }
  };

  const handleSynthesizeFoley = async () => {
    const sceneDesc = actionText.trim() || dialogueText.trim() || 'Cinematic character in evocative space';
    setIsSynthesizingFoley(true);
    try {
      const saved = await (editor ? editor.save(async () => { await handleSaveBeat(); }) : handleSaveBeat());
      if (!saved) return;
      const revision = projectRevision(project.id) || project.revision || 0;
      const data = await apiJson<{ node: VersionNode; audioPlan: any; project: FilmProject }>(
        `/api/projects/${project.id}/skills/earshot/synthesize`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision,
            scriptNodeId: node.id,
            sceneDescription: sceneDesc,
            dialogueText: dialogueText.trim(),
            durationSec: node.plannedDurationSec ?? 5,
            genre: project.projectIntent?.genre,
          }),
        },
      );
      setAudioPlan(data.audioPlan);
      setShowFoleyDetails(true);
      onUpdateProject(data.project);
      toast.success(`Created procedural Foley audio node: ${data.node.title}`);
    } catch (err: any) {
      toast.error(err.message || 'Procedural Foley synthesis failed');
    } finally {
      setIsSynthesizingFoley(false);
    }
  };

  const handleCreateCastVoices = async () => {
    if (castSpeakers.length === 0) return;
    setIsCreatingCastVoices(true);
    try {
      const saved = await (editor ? editor.save(async () => { await handleSaveBeat(); }) : handleSaveBeat());
      if (!saved) return;
      const revision = projectRevision(project.id) || project.revision || 0;
      const defaultVoiceCycle = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Aoede'];
      const data = await apiJson<{ nodes: VersionNode[]; project: FilmProject }>(
        `/api/projects/${project.id}/voice-nodes/cast-lines`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision,
            scriptNodeId: node.id,
            speakers: castSpeakers.map((sp, idx) => ({
              characterName: sp.characterName,
              text: sp.compiledText,
              settings: {
                voiceId: castVoiceChoices[sp.characterName] ?? defaultVoiceCycle[idx % defaultVoiceCycle.length],
                ...(sp.deliveryHint ? { directionText: sp.deliveryHint } : {}),
              },
            })),
          }),
        },
      );
      onUpdateProject(data.project);
      toast.success(`Synced ${data.nodes.length} character Voice controller(s)`);
    } catch (err: any) {
      toast.error(err.message || 'Could not create cast Voice controllers');
    } finally {
      setIsCreatingCastVoices(false);
    }
  };

  const handleCopyScript = () => {
    const text = `DIALOGUE: "${dialogueText}"\nACTION: ${actionText}\nSPEAKER: ${selectedSpeaker || 'Narrator'}`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    toast.success('Script beat copied');
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="w-92 rounded-2xl bg-zinc-950/95 backdrop-blur-xl border border-emerald-400/40 shadow-2xl p-4 text-text-primary space-y-3 z-30 select-none animate-in fade-in zoom-in-95 duration-150 ring-1 ring-emerald-400/20">
      {/* HUD Header */}
      <div className="sticky top-0 z-20 -mx-4 -mt-4 flex items-center justify-between rounded-t-2xl border-b border-white/10 bg-zinc-950/95 px-4 pt-3.5 pb-2.5 backdrop-blur-xl">
        <div className="flex items-center gap-2">
          <div className="flex size-6 items-center justify-center rounded-md bg-emerald-400/15 border border-emerald-400/30 text-emerald-400">
            <FileText className="size-3.5" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold font-sans text-emerald-300">Screenplay & Voiceover HUD</span>
              <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-mono font-bold">
                STAGE 3
              </span>
            </div>
            <p className="text-[9.5px] text-zinc-400 font-mono">Dialogue lines & vocal stem synthesis</p>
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

      <GenerationFeedback {...generation} onStop={generation.stop} />
      {/* Model Engine Selector & AI Scriptwriter */}
      <div className="rounded-xl border border-white/10 bg-zinc-900/60 p-2.5 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[9px] font-mono uppercase text-zinc-400 font-bold">Script Language Engine</span>
          <button
            type="button"
            disabled={generating}
            onClick={() => void generateScript()}
            className="flex items-center gap-1 text-[9px] font-mono text-emerald-400 hover:text-emerald-300 transition disabled:opacity-50"
          >
            {generating ? <Loader2 className="size-2.5 animate-spin" /> : <Sparkles className="size-2.5" />}
            <span>{generating ? 'Drafting…' : generation.error ? 'Retry script' : 'Draft with AI'}</span>
          </button>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <Select
            value={modelEngine}
            onValueChange={(value) => {
              setModelEngine(value as VersionNode['modelEngine']);
              setModelName('');
            }}
          >
            <SelectTrigger aria-label="Script language engine" className="h-7 text-[10px] bg-zinc-900 border-white/10 text-zinc-200">
              <SelectValue placeholder="Choose engine" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="antigravity-cli">Antigravity CLI</SelectItem>
              <SelectItem value="codex-cli">Codex CLI</SelectItem>
              <SelectItem value="claude-cli">Claude</SelectItem>
              <SelectItem value="ollama">Ollama</SelectItem>
              <SelectItem value="external">Manual / None</SelectItem>
            </SelectContent>
          </Select>

          <Input
            aria-label="Script model identifier"
            placeholder="Model ID (optional)"
            value={modelName}
            onChange={(event) => setModelName(event.target.value)}
            className="h-7 text-[10px] bg-zinc-900 border-white/10 text-zinc-200"
          />
        </div>
        {generationError && <p role="alert" className="text-[9px] text-red-400 font-mono">{generationError}</p>}
      </div>

      {/* Spoken Dialogue Line */}
      <div>
        <div className="flex items-center justify-between text-[10px] uppercase font-mono text-zinc-400 mb-1">
          <span className="text-emerald-300 font-bold">Spoken Dialogue / Voiceover Line</span>
          <span>{dialogueText.length} chars</span>
        </div>
        <textarea
          rows={2}
          disabled={generating}
          value={dialogueText}
          onChange={(e) => setDialogueText(e.target.value)}
          placeholder="e.g. 'Style isn't what is added. It's what cannot be stripped away.'"
          className="w-full p-2.5 rounded-xl bg-zinc-900/80 border border-white/10 text-xs text-emerald-200 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-400 focus:ring-1 focus:ring-emerald-400/30 font-sans italic resize-none leading-relaxed transition"
        />
      </div>

      {/* Scene Visual Action */}
      <div>
        <div className="flex items-center justify-between text-[10px] uppercase font-mono text-zinc-400 mb-1">
          <span className="text-emerald-300 font-bold">Scene Visual Action</span>
        </div>
        <textarea
          rows={2}
          disabled={generating}
          value={actionText}
          onChange={(e) => setActionText(e.target.value)}
          placeholder="e.g. Anya walks across concrete atrium in morning light..."
          className="w-full p-2 rounded-xl bg-zinc-900/80 border border-white/10 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-400 focus:ring-1 focus:ring-emerald-400/30 font-mono resize-none leading-relaxed transition"
        />
      </div>

      {/* Speaker Casting */}
      <div>
        <label className="block text-[9px] uppercase font-mono text-zinc-400 mb-1 font-bold">Speaker Cast</label>
        <select
          value={selectedSpeaker}
          onChange={(e) => setSelectedSpeaker(e.target.value)}
          className="w-full p-1.5 rounded-lg bg-zinc-900 border border-white/10 text-xs text-zinc-200 font-mono focus:outline-none focus:border-emerald-400 cursor-pointer truncate"
        >
          <option value="">(Auto Narrator)</option>
          {assets.length > 0 ? (
            assets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))
          ) : null}
        </select>
      </div>

      {castSpeakers.length > 0 && (
        <div className="p-2.5 rounded-xl bg-zinc-900/60 border border-white/10 space-y-2" aria-label="Cast dialogue mapping">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold font-mono text-zinc-200 uppercase tracking-wide">
              Cast Voices ({castSpeakers.length})
            </span>
            <button
              type="button"
              onClick={() => void handleCreateCastVoices()}
              disabled={isCreatingCastVoices}
              className="px-2 py-0.5 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-[10px] font-mono font-bold transition disabled:opacity-50"
            >
              {isCreatingCastVoices ? 'Syncing…' : 'Create Cast Voices'}
            </button>
          </div>
          <div className="space-y-1.5 max-h-28 overflow-y-auto pr-0.5">
            {castSpeakers.map((sp, idx) => {
              const existingVoice = castVoiceNodes.find(
                (vn) =>
                  String(vn.metadata?.castRole?.characterName ?? '').toLowerCase() ===
                  sp.characterName.toLowerCase(),
              );
              const defaultVoice = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Aoede'][idx % 5];
              return (
                <div key={sp.characterName} className="flex items-center justify-between gap-2 text-[10px] font-mono">
                  <span className="text-zinc-200 truncate">
                    {sp.characterName} <span className="text-zinc-500">({sp.lineCount}L)</span>
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <select
                      aria-label={`Voice for ${sp.characterName}`}
                      value={castVoiceChoices[sp.characterName] ?? existingVoice?.voiceController?.settings.voiceId ?? defaultVoice}
                      onChange={(e) =>
                        setCastVoiceChoices((prev) => ({ ...prev, [sp.characterName]: e.target.value }))
                      }
                      className="rounded bg-zinc-950 border border-white/10 px-1.5 py-0.5 text-[9.5px] text-zinc-200"
                    >
                      {['Kore', 'Puck', 'Charon', 'Fenrir', 'Aoede'].map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                    {existingVoice && onOpenVoice && (
                      <button
                        type="button"
                        onClick={() => onOpenVoice(existingVoice.id)}
                        className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-emerald-300 text-[9px]"
                      >
                        Open
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Earshot Foley Sound Design */}
      <div className="p-2.5 rounded-xl bg-zinc-900/60 border border-white/10 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5">
            <Headphones className="w-3.5 h-3.5 text-emerald-400" />
            <span className="text-[10px] font-bold font-mono text-zinc-200 uppercase tracking-wide">
              Earshot Foley Engine
            </span>
            <span className="text-[8px] px-1 py-0.2 rounded bg-zinc-800 text-emerald-400 font-mono border border-white/5">
              {audioPlan?.sourceStatus === 'synthesized_procedural' ? 'wav stem' : 'cue sheet'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              aria-label="Script format mode"
              value={scriptMode}
              onChange={(e) => setScriptMode(e.target.value as 'beat' | 'screenplay')}
              className="rounded bg-zinc-900 border border-white/10 px-1.5 py-0.5 text-[9.5px] font-mono text-zinc-200"
            >
              <option value="beat">Timed Beats</option>
              <option value="screenplay">Screenplay</option>
            </select>
            <button
              type="button"
              onClick={handleGenerateFoley}
              disabled={isGeneratingFoley}
              className="px-2 py-0.5 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-[10px] font-mono font-bold flex items-center gap-1 transition disabled:opacity-50"
            >
              {isGeneratingFoley ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Sparkles className="w-3 h-3" />
              )}
              <span>{isGeneratingFoley ? 'Analyzing...' : 'Generate Cues'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSynthesizeFoley()}
              disabled={isSynthesizingFoley}
              className="px-2 py-0.5 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 text-[10px] font-mono font-bold flex items-center gap-1 transition disabled:opacity-50"
              title="Render procedural room-tone & Foley WAV stem as a Sound node"
            >
              {isSynthesizingFoley && <Loader2 className="w-3 h-3 animate-spin" />}
              <span>{isSynthesizingFoley ? 'Rendering…' : 'Synthesize Foley (.wav)'}</span>
            </button>
          </div>
        </div>

        {audioPlan ? (
          <div className="space-y-1.5 text-[9px] font-mono">
            <div className="p-1.5 rounded-lg bg-zinc-900/90 border border-white/5 text-zinc-300">
              <span className="text-emerald-400 font-bold">Bed:</span> {audioPlan.ambienceBed}
            </div>
            {audioPlan.disclaimer && (
              <div className="text-[8.5px] text-amber-300/90 leading-snug">
                {audioPlan.disclaimer}
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowFoleyDetails(!showFoleyDetails)}
              className="w-full flex items-center justify-between text-zinc-400 hover:text-zinc-200 pt-0.5"
            >
              <span>{audioPlan.foleyCues?.length || 0} Foley Hitpoints</span>
              {showFoleyDetails ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>

            {showFoleyDetails && audioPlan.foleyCues && (
              <div className="max-h-24 overflow-y-auto space-y-1 pr-1">
                {audioPlan.foleyCues.map((c: any, i: number) => (
                  <div key={i} className="p-1 rounded bg-zinc-900/60 border border-white/5 flex items-center justify-between">
                    <span className="text-emerald-400 font-bold">{c.timecode}</span>
                    <span className="text-zinc-200 truncate mx-1">{c.soundType}</span>
                    <span className="text-[8px] text-zinc-400 shrink-0">{c.intensity}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="text-[9px] font-mono text-zinc-500 italic">
            Procedural acoustic scene analysis & cut-synced foley cues ready to generate.
          </div>
        )}
      </div>

      {/* Integrated Direction Overrides (Mood / Look / Notes) */}
      <div className="rounded-xl border border-white/5 bg-zinc-900/40 p-2 space-y-2">
        <button
          type="button"
          onClick={() => setShowDirection(!showDirection)}
          className="w-full flex items-center justify-between text-[9.5px] font-mono text-zinc-400 hover:text-zinc-200"
        >
          <span className="flex items-center gap-1.5">
            <Compass className="size-3 text-emerald-400" />
            <span className="uppercase font-bold">Direction Overrides (Mood & Look)</span>
          </span>
          {showDirection ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
        </button>

        {showDirection && (
          <div className="space-y-1.5 pt-1 text-[10px] font-mono">
            <div>
              <label className="text-zinc-400 block mb-0.5">Atmospheric Mood</label>
              <input
                type="text"
                value={direction.mood ?? ''}
                placeholder="e.g. Electric dusk, tension high..."
                onChange={(e) => setDirection({ ...direction, mood: e.target.value })}
                className="w-full rounded bg-zinc-900 border border-white/10 px-2 py-1 text-zinc-200 focus:border-emerald-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="text-zinc-400 block mb-0.5">Visual Look & Grade</label>
              <input
                type="text"
                value={direction.look ?? ''}
                placeholder="e.g. 35mm anamorphic, tungsten glow..."
                onChange={(e) => setDirection({ ...direction, look: e.target.value })}
                className="w-full rounded bg-zinc-900 border border-white/10 px-2 py-1 text-zinc-200 focus:border-emerald-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="text-zinc-400 block mb-0.5">Director Notes</label>
              <input
                type="text"
                value={direction.notes ?? ''}
                placeholder="e.g. Emphasize silence before the line..."
                onChange={(e) => setDirection({ ...direction, notes: e.target.value })}
                className="w-full rounded bg-zinc-900 border border-white/10 px-2 py-1 text-zinc-200 focus:border-emerald-400 focus:outline-none"
              />
            </div>
          </div>
        )}
      </div>

      {/* Action Triggers Footer */}
      <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopyScript}
            className="px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 hover:text-white text-[10px] font-mono font-medium flex items-center gap-1 border border-white/10 transition active:scale-95"
            title="Copy Dialogue line"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3 text-emerald-400" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>

          {onAutoAddNextStage && (
            <button
              type="button"
              onClick={() => onAutoAddNextStage(node.id, 'scene')}
              className="px-2 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-[10px] font-mono font-medium flex items-center gap-1 border border-emerald-500/30 transition active:scale-95"
              title="Add Scene from Script"
            >
              <span>+ Scene</span>
              <ArrowRight className="size-2.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[10px] font-mono text-zinc-400">
            {isSaved ? '✓ Saved' : 'Auto-saves'}
          </span>

          <button
            type="button"
            onClick={() => void handleOpenVoice()}
            disabled={isOpeningVoice || !dialogueText.trim()}
            className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-black font-bold text-[10px] flex items-center gap-1.5 shadow-md transition font-mono active:scale-95"
          >
            {isOpeningVoice ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <AudioLines className="w-3 h-3" />
            )}
            <span>{isOpeningVoice ? 'Opening…' : 'Generate voice'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
