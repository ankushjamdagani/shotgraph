import { useHudDraft } from '../graph/HudDraftContext';
import { apiFetch } from '../../../services/api';
import React, { useRef, useState } from 'react';
import { useProjectEditor } from '../../../services/projectEditing';
import { VersionNode, FilmProject } from '../../../types.js';
import { Lightbulb, Copy, Check, X, Sparkles, Loader2, ArrowRight } from 'lucide-react';
import { toast } from '../../../services/toastService.js';

interface IdeaFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  onClose: () => void;
  onAutoAddNextStage?: (nodeId: string, nextStage: string) => void;
}

interface HookCandidate {
  id: string;
  spokenWords: string;
  visualAction: string;
  onScreenText: string;
  sfxCue: string;
  retentionAngle: string;
}

export const IdeaFloatingHud: React.FC<IdeaFloatingHudProps> = ({
  node,
  project,
  onUpdateProject,
  onClose,
  onAutoAddNextStage,
}) => {
  const [promptText, setPromptText] = useState(node.prompt || '');
  const [thesisText, setThesisText] = useState(node.artifacts?.textContent || '');
  const [copied, setCopied] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [audience, setAudience] = useState(
    node.artifacts?.metadata?.audience || 'creative_pro'
  );
  const [tone, setTone] = useState(
    node.artifacts?.metadata?.tone || 'high_energy'
  );
  const [isGenerating, setIsGenerating] = useState(false);
  const [hookCandidates, setHookCandidates] = useState<HookCandidate[]>([]);

  const editor = useProjectEditor();
  const draft = { promptText, thesisText, audience, tone };
  const currentDraft = useRef(draft);
  currentDraft.current = draft;
  const generatedFrom = useRef<string | undefined>(undefined);
  const attachmentConflict = useRef(false);

  const handleSaveIdea = async () => {
    try {
      const res = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: promptText,
          artifacts: {
            ...node.artifacts,
            textContent: thesisText,
            metadata: {
              ...(node.artifacts?.metadata || {}),
              audience,
              tone,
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
    } catch (err) {
      console.error('Failed to update idea:', err);
      toast.error('Failed to save idea changes');
    }
    return false;
  };

  const isDirty =
    promptText !== (node.prompt || '') ||
    thesisText !== (node.artifacts?.textContent || '') ||
    audience !== (node.artifacts?.metadata?.audience || 'creative_pro') ||
    tone !== (node.artifacts?.metadata?.tone || 'high_energy');

  useHudDraft(isDirty, handleSaveIdea, {
    signature: JSON.stringify({ promptText, thesisText, audience, tone }),
  });

  const handleCopy = () => {
    const text = `CREATIVE PREMISE:\n${promptText}\n\nNARRATIVE THESIS:\n${thesisText}\n\nTARGET AUDIENCE: ${audience.toUpperCase()} · TONE: ${tone.toUpperCase()}`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    toast.success('Premise copied to clipboard');
    setTimeout(() => setCopied(false), 2000);
  };

  const handleGenerateHooks = async () => {
    setHookCandidates([]);
    setIsGenerating(true);
    try {
      if (!await (editor ? editor.save(async () => {}) : handleSaveIdea())) {
        toast.error('Save your Idea changes before generating hooks.');
        return;
      }
      const snapshot = currentDraft.current;
      generatedFrom.current = JSON.stringify(snapshot);
      attachmentConflict.current = false;
      const toneMap: Record<string, string> = {
        high_energy: 'punchy_bold',
        cinematic: 'curiosity_gap',
        conversational: 'conversational',
        suspense: 'curiosity_gap',
      };

      const response = await apiFetch('/api/skills/execute', {
        errorToast: false,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skillId: 'skill-hook-generator',
          projectId: project.id,
          targetNodeId: node.id,
          modelEngine: node.modelEngine,
          modelName: node.modelName?.trim() || undefined,
          input: {
            topicOrProduct: project.name || 'Creative Short Film',
            coreValueProp: snapshot.promptText.trim() || 'A compelling cinematic narrative hook',
            narrativeThesis: snapshot.thesisText.trim(),
            targetAudience: snapshot.audience,
            tone: toneMap[snapshot.tone] || 'punchy_bold',
            aspectRatio: project.aspectRatio,
          },
        }),
      });

      const result = await response.json();
      if (response.ok && result.result?.candidates?.length) {
        setHookCandidates(result.result.candidates);
        attachmentConflict.current = result.attachment?.status === 'conflict';
        if (attachmentConflict.current) {
          toast.warning(result.attachment.message);
          return;
        }
        if (JSON.stringify(currentDraft.current) !== generatedFrom.current) {
          toast.warning('Hooks are ready for review. Your Idea changed during generation; regenerate before applying them.');
          return;
        }
        toast.success(`Generated ${result.result.candidates.length} retention hooks`);
      } else {
        throw new Error('The engine returned no hooks. Try generating again.');
      }
    } catch {
      toast.error('Could not generate hooks with engine');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSelectHook = (hook: HookCandidate) => {
    if (attachmentConflict.current || JSON.stringify(currentDraft.current) !== generatedFrom.current) {
      toast.warning('Your Idea changed. These hooks remain available for review; regenerate before applying one.');
      return;
    }
    setPromptText(`${hook.spokenWords} (${hook.visualAction})`);
    setThesisText(`Hook text: "${hook.onScreenText}" · Sound: ${hook.sfxCue} · Retention Angle: ${hook.retentionAngle}`);
    setHookCandidates([]);
    toast.success('Applied hook to premise');
  };

  return (
    <div className="w-92 rounded-2xl bg-zinc-950/95 backdrop-blur-xl border border-amber-400/40 shadow-2xl p-4 text-text-primary space-y-3.5 z-30 select-none animate-in fade-in zoom-in-95 duration-150 ring-1 ring-amber-400/20">
      {/* HUD Header */}
      <div className="sticky top-0 z-20 -mx-4 -mt-4 flex items-center justify-between rounded-t-2xl border-b border-white/10 bg-zinc-950/95 px-4 pt-3.5 pb-2.5 backdrop-blur-xl">
        <div className="flex items-center gap-2">
          <div className="flex size-6 items-center justify-center rounded-md bg-amber-400/15 border border-amber-400/30 text-amber-400">
            <Lightbulb className="size-3.5" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold font-sans text-amber-300">Creative Ideation & Premise HUD</span>
              <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 font-mono font-bold">
                STAGE 1
              </span>
            </div>
            <p className="text-[9.5px] text-zinc-400 font-mono">High-concept genesis & viral hooks</p>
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

      {/* Idea Prompt Input */}
      <div>
        <div className="flex items-center justify-between text-[10px] uppercase font-mono text-zinc-400 mb-1">
          <span className="text-amber-300 font-bold">Creative Concept & Story Hook</span>
          <span>{promptText.length} chars</span>
        </div>
        <textarea
          value={promptText}
          onChange={(e) => setPromptText(e.target.value)}
          rows={3}
          placeholder="Describe your raw concept, core conflict, and opening visual gesture..."
          className="w-full p-2.5 rounded-xl bg-zinc-900/80 border border-white/10 text-xs text-zinc-100 font-sans leading-relaxed focus:border-amber-400 focus:outline-none focus:ring-1 focus:ring-amber-400/30 resize-none transition"
        />
      </div>

      {/* Narrative Thesis & Audience */}
      <div>
        <div className="flex items-center justify-between text-[10px] uppercase font-mono text-zinc-400 mb-1">
          <span className="text-amber-300 font-bold">Narrative Thesis & Core Angle</span>
          <button
            type="button"
            onClick={handleGenerateHooks}
            disabled={isGenerating}
            className="flex items-center gap-1 text-[9px] font-mono text-amber-400 hover:text-amber-300 transition disabled:opacity-50"
          >
            {isGenerating ? <Loader2 className="size-2.5 animate-spin" /> : <Sparkles className="size-2.5" />}
            <span>{isGenerating ? 'Analyzing…' : 'Generate Hooks'}</span>
          </button>
        </div>
        <textarea
          value={thesisText}
          onChange={(e) => setThesisText(e.target.value)}
          rows={2}
          placeholder="Key audience takeaway, core problem, emotional arc..."
          className="w-full p-2 rounded-xl bg-zinc-900/80 border border-white/10 text-[11px] text-zinc-200 font-mono leading-relaxed focus:border-amber-400 focus:outline-none focus:ring-1 focus:ring-amber-400/30 resize-none transition"
        />
      </div>

      {/* Hook Candidates Dropdown List if Generated */}
      {hookCandidates.length > 0 && (
        <div className="space-y-1.5 rounded-xl border border-amber-400/30 bg-amber-950/20 p-2.5">
          <div className="text-[9.5px] font-mono font-bold text-amber-300 uppercase">
            ⚡ Select a 3-Second Retention Hook:
          </div>
          <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
            {hookCandidates.map((c) => (
              <div
                key={c.id}
                onClick={() => handleSelectHook(c)}
                className="group cursor-pointer rounded-lg border border-white/5 bg-zinc-900/80 p-2 hover:border-amber-400/50 hover:bg-zinc-900 transition"
              >
                <div className="flex items-center justify-between text-[9px] font-mono text-amber-400">
                  <span className="font-bold uppercase tracking-wider">{c.onScreenText}</span>
                  <span className="text-zinc-500">{c.sfxCue}</span>
                </div>
                <p className="mt-0.5 text-[11px] italic text-zinc-200 font-sans group-hover:text-amber-200">
                  "{c.spokenWords}"
                </p>
                <p className="mt-0.5 text-[9px] text-zinc-400 font-mono">
                  {c.visualAction}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Audience & Tone Calibration */}
      <div className="grid grid-cols-2 gap-2 text-xs font-mono">
        <div>
          <label className="block text-[9px] uppercase text-zinc-400 mb-1 font-bold">Target Audience</label>
          <select
            value={audience}
            onChange={(e) => setAudience(e.target.value)}
            className="w-full p-1.5 rounded-lg bg-zinc-900 border border-white/10 text-[10px] text-zinc-200 focus:border-amber-400 focus:outline-none cursor-pointer"
          >
            <option value="personal_family">Personal / Family & Friends</option>
            <option value="creative_pro">Creative Pros & Innovators</option>
            <option value="gen_z">TikTok / Gen Z (Ultra Fast)</option>
            <option value="b2b_saas">High-Intent B2B Buyers</option>
            <option value="luxury">Luxury & Premium Aesthetic</option>
          </select>
        </div>
        <div>
          <label className="block text-[9px] uppercase text-zinc-400 mb-1 font-bold">Tone & Pacing</label>
          <select
            value={tone}
            onChange={(e) => setTone(e.target.value)}
            className="w-full p-1.5 rounded-lg bg-zinc-900 border border-white/10 text-[10px] text-zinc-200 focus:border-amber-400 focus:outline-none cursor-pointer"
          >
            <option value="high_energy">⚡ High Energy (3s Hook)</option>
            <option value="cinematic">🎬 Slow-Burn Cinematic</option>
            <option value="conversational">🎙️ Casual & Authentic</option>
            <option value="suspense">👁️ Mystery / Tension Build</option>
          </select>
        </div>
      </div>

      {/* Actions */}
      <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopy}
            className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 hover:text-white text-[10px] font-mono font-medium flex items-center gap-1.5 border border-white/10 transition active:scale-95"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3 text-amber-400" />}
            <span>{copied ? 'Copied' : 'Copy Premise'}</span>
          </button>

          {onAutoAddNextStage && (
            <button
              type="button"
              onClick={() => onAutoAddNextStage(node.id, 'story')}
              className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 text-[10px] font-mono font-medium flex items-center gap-1 border border-amber-500/30 transition active:scale-95"
              title="Add Story Node from Idea"
            >
              <span>+ Story</span>
              <ArrowRight className="size-2.5" />
            </button>
          )}
        </div>

        <span className="text-[10px] font-mono text-zinc-400">
          {isSaved ? '✓ Saved' : 'Auto-saves'}
        </span>
      </div>
    </div>
  );
};
