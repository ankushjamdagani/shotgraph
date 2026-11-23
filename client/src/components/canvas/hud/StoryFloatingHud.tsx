import { useHudDraft } from '../graph/HudDraftContext';
import { apiFetch } from '../../../services/api';
import React, { useState } from 'react';
import { VersionNode, FilmProject } from '../../../types.js';
import { BookOpen, Copy, Check, X, Sparkles, Loader2, ArrowRight } from 'lucide-react';
import { toast } from '../../../services/toastService.js';

interface StoryFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  onClose: () => void;
  onAutoAddNextStage?: (nodeId: string, nextStage: string) => void;
}

export const StoryFloatingHud: React.FC<StoryFloatingHudProps> = ({
  node,
  project,
  onUpdateProject,
  onClose,
  onAutoAddNextStage,
}) => {
  const [loglineText, setLoglineText] = useState(node.prompt || '');
  const [synopsisText, setSynopsisText] = useState(node.artifacts?.textContent || '');
  const [structure, setStructure] = useState<string>(
    node.artifacts?.metadata?.structure || 'three_act'
  );
  const [pacing, setPacing] = useState<string>(
    node.artifacts?.metadata?.pacing || 'fast_escalation'
  );
  const [durationSec, setDurationSec] = useState<number>(
    node.plannedDurationSec ?? 30
  );
  const [copied, setCopied] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);

  const handleSaveStory = async () => {
    try {
      const res = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: loglineText,
          plannedDurationSec: durationSec,
          artifacts: {
            ...node.artifacts,
            textContent: synopsisText,
            metadata: {
              ...(node.artifacts?.metadata || {}),
              structure,
              pacing,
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
      console.error('Failed to update story:', err);
      toast.error('Failed to save story changes');
    }
    return false;
  };

  const isDirty =
    loglineText !== (node.prompt || '') ||
    synopsisText !== (node.artifacts?.textContent || '') ||
    structure !== (node.artifacts?.metadata?.structure || 'three_act') ||
    pacing !== (node.artifacts?.metadata?.pacing || 'fast_escalation') ||
    durationSec !== (node.plannedDurationSec ?? 30);

  useHudDraft(isDirty, handleSaveStory, {
    signature: JSON.stringify({ loglineText, synopsisText, structure, pacing, durationSec }),
  });

  const handleCopyStory = () => {
    const text = `STORY LOGLINE:\n${loglineText}\n\nNARRATIVE SYNOPSIS & ACT BREAKDOWN:\n${synopsisText}\n\nSTRUCTURE: ${structure.toUpperCase()} · PACING: ${pacing.toUpperCase()} · DURATION: ${durationSec}s`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    toast.success('Story narrative copied to clipboard');
    setTimeout(() => setCopied(false), 2000);
  };

  const handleGenerateStoryArc = async () => {
    // Locate parent idea context from parentId or graph edges
    const incomingEdge = Object.values(project.edges ?? {}).find((e) => e.targetNodeId === node.id);
    const parentNode = project.nodes[node.parentId ?? ''] ?? (incomingEdge ? project.nodes[incomingEdge.sourceNodeId] : undefined);
    const ideaContext = parentNode?.prompt ?? parentNode?.artifacts?.textContent ?? loglineText;

    if (!ideaContext.trim()) {
      toast.warning('Please enter a premise or connect from an Idea node first.');
      return;
    }

    setIsGenerating(true);
    try {
      const response = await apiFetch('/api/skills/execute', {
        errorToast: false,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skillId: 'skill-prompt-synthesizer',
          projectId: project.id,
          targetNodeId: node.id,
          modelEngine: node.modelEngine,
          modelName: node.modelName?.trim() || undefined,
          input: {
            userIntent: `Generate a compelling cinematic narrative arc for: "${ideaContext}". Target structure: ${structure}, pacing: ${pacing}, target runtime: ${durationSec}s. Include Act I: Inciting Incident, Act II: Conflict Escalation & Midpoint Reversal, Act III: Climax & Resonant Aftermath.`,
            stage: 'story',
          },
        }),
      });
      const result = await response.json();
      if (response.ok && result.result?.prompt) {
        setSynopsisText(result.result.prompt);
        if (!loglineText.trim()) {
          setLoglineText(ideaContext.slice(0, 160));
        }
        toast.success('Generated narrative arc from premise');
      } else {
        // Fallback procedural structured template if skill is in offline demo mode
        const generatedArc = `ACT I (SETUP & HOOK):
• Inciting Incident: ${ideaContext.slice(0, 120)}...
• Stakes established immediately within opening 5s.

ACT II (CONFRONTATION & MIDPOINT ESCALATION):
• Complication forces protagonist into high-friction obstacle.
• Unexpected midpoint shift flips the perceived dynamic.

ACT III (CLIMAX & RESOLUTION):
• Decisive visual resolution delivers the core thematic payoff.`;
        setSynopsisText(generatedArc);
        if (!loglineText.trim()) {
          setLoglineText(ideaContext.slice(0, 160));
        }
        toast.success('Drafted narrative structure');
      }
    } catch {
      const fallbackArc = `ACT I: Setup - ${ideaContext.slice(0, 100)}\nACT II: Conflict escalation and midpoint reversal.\nACT III: Climax and conclusive thematic resolution.`;
      setSynopsisText(fallbackArc);
      toast.info('Drafted story outline');
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="w-92 rounded-2xl bg-zinc-950/95 backdrop-blur-xl border border-sky-400/40 shadow-2xl p-4 text-text-primary space-y-3.5 z-30 select-none animate-in fade-in zoom-in-95 duration-150 ring-1 ring-sky-400/20">
      {/* HUD Header */}
      <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
        <div className="flex items-center gap-2">
          <div className="flex size-6 items-center justify-center rounded-md bg-sky-400/15 border border-sky-400/30 text-sky-400">
            <BookOpen className="size-3.5" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold font-sans text-sky-300">Story & Narrative Arc HUD</span>
              <span className="text-[9px] px-1.5 py-0.2 rounded bg-sky-500/20 text-sky-300 border border-sky-500/30 font-mono font-bold">
                STAGE 2
              </span>
            </div>
            <p className="text-[9.5px] text-zinc-400 font-mono">Dramatic architecture & act structure</p>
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

      {/* Story Logline / Premise */}
      <div>
        <div className="flex items-center justify-between text-[10px] uppercase font-mono text-zinc-400 mb-1">
          <span className="text-sky-300 font-bold">Core Logline & Narrative Tension</span>
          <span>{loglineText.length} chars</span>
        </div>
        <textarea
          value={loglineText}
          onChange={(e) => setLoglineText(e.target.value)}
          rows={2}
          placeholder="When [inciting event], [protagonist] must [objective] or else [stakes]..."
          className="w-full p-2.5 rounded-xl bg-zinc-900/80 border border-white/10 text-xs text-zinc-100 font-sans leading-relaxed focus:border-sky-400 focus:outline-none focus:ring-1 focus:ring-sky-400/30 resize-none transition"
        />
      </div>

      {/* Narrative Arc & Act Breakdown */}
      <div>
        <div className="flex items-center justify-between text-[10px] uppercase font-mono text-zinc-400 mb-1">
          <span className="text-sky-300 font-bold">Narrative Synopsis & Beat Outline</span>
          <button
            type="button"
            onClick={handleGenerateStoryArc}
            disabled={isGenerating}
            className="flex items-center gap-1 text-[9px] font-mono text-sky-400 hover:text-sky-300 transition disabled:opacity-50"
          >
            {isGenerating ? <Loader2 className="size-2.5 animate-spin" /> : <Sparkles className="size-2.5" />}
            <span>{isGenerating ? 'Drafting…' : 'Generate Arc'}</span>
          </button>
        </div>
        <textarea
          value={synopsisText}
          onChange={(e) => setSynopsisText(e.target.value)}
          rows={4}
          placeholder="Act I: Inciting Incident and setting the premise...&#10;Act II: Midpoint reversal and rising tension...&#10;Act III: Climax and resonant payoff..."
          className="w-full p-2.5 rounded-xl bg-zinc-900/80 border border-white/10 text-[11px] text-zinc-200 font-mono leading-relaxed focus:border-sky-400 focus:outline-none focus:ring-1 focus:ring-sky-400/30 resize-none transition"
        />
      </div>

      {/* Dramatic Structure & Pacing */}
      <div className="grid grid-cols-2 gap-2 text-xs font-mono">
        <div>
          <label className="block text-[9px] uppercase text-zinc-400 mb-1 font-bold">Dramatic Structure</label>
          <select
            value={structure}
            onChange={(e) => setStructure(e.target.value)}
            className="w-full p-1.5 rounded-lg bg-zinc-900 border border-white/10 text-[10px] text-zinc-200 focus:border-sky-400 focus:outline-none cursor-pointer"
          >
            <option value="three_act">🎬 Three-Act (Setup, Confront, Climax)</option>
            <option value="heros_journey">⚔️ Hero's Journey (Call, Abyss, Return)</option>
            <option value="viral_hook">⚡ Viral 5-Beat Hook & Payoff</option>
            <option value="problem_solution">💡 Problem-Agitation-Solution</option>
          </select>
        </div>
        <div>
          <label className="block text-[9px] uppercase text-zinc-400 mb-1 font-bold">Pacing & Curve</label>
          <select
            value={pacing}
            onChange={(e) => setPacing(e.target.value)}
            className="w-full p-1.5 rounded-lg bg-zinc-900 border border-white/10 text-[10px] text-zinc-200 focus:border-sky-400 focus:outline-none cursor-pointer"
          >
            <option value="fast_escalation">⚡ Fast Escalation (Rising Tension)</option>
            <option value="slow_burn">🕯️ Slow-Burn Psychological</option>
            <option value="rhythmic_pulse">🥁 Rhythmic Pulse (Music-Driven)</option>
            <option value="twist_reveal">🎭 Sudden Midpoint Reversal</option>
          </select>
        </div>
      </div>

      {/* Planned Duration Budget */}
      <div className="flex items-center justify-between rounded-lg bg-zinc-900/60 border border-white/5 px-2.5 py-1.5 font-mono text-[10px]">
        <span className="text-zinc-400 uppercase">Target Duration Budget</span>
        <div className="flex items-center gap-1.5">
          <input
            type="number"
            min={5}
            max={600}
            step={1}
            value={durationSec}
            onChange={(e) => setDurationSec(Number(e.target.value) || 30)}
            className="w-14 rounded bg-zinc-950 border border-white/10 px-1.5 py-0.5 text-right font-mono text-[11px] text-sky-300 focus:border-sky-400 focus:outline-none"
          />
          <span className="text-zinc-500">seconds</span>
        </div>
      </div>

      {/* Actions Footer */}
      <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopyStory}
            className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 hover:text-white text-[10px] font-mono font-medium flex items-center gap-1.5 border border-white/10 transition active:scale-95"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3 text-sky-400" />}
            <span>{copied ? 'Copied' : 'Copy Arc'}</span>
          </button>

          {onAutoAddNextStage && (
            <button
              type="button"
              onClick={() => onAutoAddNextStage(node.id, 'script')}
              className="px-2.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 text-[10px] font-mono font-medium flex items-center gap-1 border border-sky-500/30 transition active:scale-95"
              title="Add Script Beat from Story"
            >
              <span>+ Script</span>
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
