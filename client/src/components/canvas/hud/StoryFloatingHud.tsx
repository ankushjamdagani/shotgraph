import { useProjectEditor } from '../../../services/projectEditing';
import { useSkillGeneration } from '../../../services/useSkillGeneration';
import { GenerationFeedback } from '../../ui/generation-feedback';
import type {
  FilmProject as ResultProject,
  NodeDirection,
  StoryCharacter,
  StoryPacing,
  StoryStructure,
} from '../../../types';
import { useHudDraft } from '../graph/HudDraftContext';
import { apiFetch } from '../../../services/api';
import React, { useState } from 'react';
import { VersionNode, FilmProject } from '../../../types.js';
import { BookOpen, Copy, Check, X, Sparkles, Loader2, Plus, Trash2 } from 'lucide-react';
import { toast } from '../../../services/toastService.js';
import { cn } from '../../ui/cn';

interface StoryFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  onClose: () => void;
  onAutoAddNextStage?: (nodeId: string, nextStage: string) => void;
}

type RefineTargetField = 'all' | 'premise' | 'synopsis' | 'payoff' | 'distinction' | 'characters';
type SingleStoryField = 'premise' | 'synopsis' | 'payoff' | 'distinction';

const STRUCTURE_OPTIONS: Array<{ value: StoryStructure; label: string }> = [
  { value: 'three_act', label: 'Three-Act (Setup, Confront, Climax)' },
  { value: 'heros_journey', label: "Hero's Journey (Call, Abyss, Return)" },
  { value: 'viral_hook', label: 'Viral 5-Beat Hook & Payoff' },
  { value: 'problem_solution', label: 'Problem-Agitation-Solution' },
];

const PACING_OPTIONS: Array<{ value: StoryPacing; label: string }> = [
  { value: 'fast_escalation', label: 'Fast Escalation' },
  { value: 'slow_burn', label: 'Slow-Burn Psychological' },
  { value: 'rhythmic_pulse', label: 'Rhythmic Pulse' },
  { value: 'twist_reveal', label: 'Sudden Midpoint Reversal' },
];

function cleanDirection(direction: NodeDirection, guardsDraft: string): NodeDirection {
  const next: NodeDirection = {};
  const stringKeys = ['mood', 'tone', 'pacing', 'look', 'lighting', 'paletteAccent', 'notes'] as const;
  for (const key of stringKeys) {
    const val = direction[key];
    if (typeof val === 'string' && val.trim()) next[key] = val.trim();
  }
  if (typeof direction.monochrome === 'boolean') next.monochrome = direction.monochrome;
  const guards = guardsDraft.split(',').map((s) => s.trim()).filter(Boolean);
  if (guards.length > 0) next.negativeGuards = guards;
  return next;
}

function readParentIdea(node: VersionNode, project: FilmProject) {
  const parent = node.parentId ? project.nodes[node.parentId] : undefined;
  const ideaNode =
    parent?.stage === 'ideation'
      ? parent
      : Object.values(project.nodes).find((n) => n.stage === 'ideation');
  if (!ideaNode?.artifacts) return undefined;
  const a = ideaNode.artifacts;
  if (!a.logLine && !a.protagonist && !a.opposition && !a.stakes && !a.dramaticQuestion) {
    return undefined;
  }
  return {
    ...(a.logLine ? { logLine: a.logLine } : {}),
    ...(a.protagonist ? { protagonist: a.protagonist } : {}),
    ...(a.opposition ? { opposition: a.opposition } : {}),
    ...(a.stakes ? { stakes: a.stakes } : {}),
    ...(a.dramaticQuestion ? { dramaticQuestion: a.dramaticQuestion } : {}),
    ...(a.endingFeel ? { endingFeel: a.endingFeel } : {}),
    ...(a.scale ? { scale: a.scale } : {}),
  };
}

const fieldLabelClass = 'block text-[10px] font-mono uppercase text-text-muted';
const inputClass =
  'w-full px-2.5 py-1.5 rounded-lg bg-card border border-subtle text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none transition';

export const StoryFloatingHud: React.FC<StoryFloatingHudProps> = ({
  node,
  project,
  onUpdateProject,
  onClose,
}) => {
  const initialStructure = (node.artifacts?.structure || 'three_act') as StoryStructure;
  const initialPacing = (node.artifacts?.pacing || 'fast_escalation') as StoryPacing;
  const initialCharacters: StoryCharacter[] = node.artifacts?.characters ?? [];

  const [premiseText, setPremiseText] = useState(node.prompt || '');
  const [synopsisText, setSynopsisText] = useState(node.artifacts?.textContent || '');
  const [payoff, setPayoff] = useState(node.artifacts?.payoff || '');
  const [distinction, setDistinction] = useState(node.artifacts?.distinction || '');
  const [characters, setCharacters] = useState<StoryCharacter[]>(initialCharacters);
  const [structure, setStructure] = useState<StoryStructure>(initialStructure);
  const [pacing, setPacing] = useState<StoryPacing>(initialPacing);
  const [direction, setDirection] = useState<NodeDirection>(node.direction ?? {});
  const [guardsDraft, setGuardsDraft] = useState(() => (node.direction?.negativeGuards ?? []).join(', '));
  const [arcDirection, setArcDirection] = useState('');
  const [charPrompt, setCharPrompt] = useState('');
  const [activeRefineField, setActiveRefineField] = useState<SingleStoryField | null>(null);
  const [fieldRefinePrompt, setFieldRefinePrompt] = useState('');
  const [activeTab, setActiveTab] = useState<'story' | 'characters' | 'direction'>('story');
  const [copied, setCopied] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const generation = useSkillGeneration(node.modelEngine, 'story');
  const isGenerating = generation.running;
  const editor = useProjectEditor();

  const cleanCharacters = (list: StoryCharacter[]) =>
    list
      .map((c) => ({ name: c.name.trim(), role: c.role.trim() }))
      .filter((c) => c.name.length > 0);

  const cleanedDirection = cleanDirection(direction, guardsDraft);

  const handleSaveStory = async () => {
    setIsSaving(true);
    try {
      const normalizedChars = cleanCharacters(characters);
      const res = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: premiseText,
          direction: cleanedDirection,
          artifacts: {
            ...node.artifacts,
            textContent: synopsisText,
            payoff: payoff.trim() || undefined,
            distinction: distinction.trim() || undefined,
            characters: normalizedChars.length ? normalizedChars : undefined,
            structure,
            pacing,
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
    } finally {
      setIsSaving(false);
    }
    return false;
  };

  const isDirty =
    premiseText !== (node.prompt || '') ||
    synopsisText !== (node.artifacts?.textContent || '') ||
    payoff !== (node.artifacts?.payoff || '') ||
    distinction !== (node.artifacts?.distinction || '') ||
    JSON.stringify(cleanCharacters(characters)) !== JSON.stringify(cleanCharacters(initialCharacters)) ||
    structure !== initialStructure ||
    pacing !== initialPacing ||
    JSON.stringify(cleanedDirection) !== JSON.stringify(node.direction ?? {});

  const handleCancelStory = () => {
    setPremiseText(node.prompt || '');
    setSynopsisText(node.artifacts?.textContent || '');
    setPayoff(node.artifacts?.payoff || '');
    setDistinction(node.artifacts?.distinction || '');
    setCharacters(initialCharacters);
    setStructure(initialStructure);
    setPacing(initialPacing);
    setDirection(node.direction ?? {});
    setGuardsDraft((node.direction?.negativeGuards ?? []).join(', '));
  };

  useHudDraft(isDirty, handleSaveStory);

  const handleCopyStory = () => {
    const normalizedChars = cleanCharacters(characters);
    const lines = [
      `PREMISE:\n${premiseText}`,
      synopsisText && `NARRATIVE ARC:\n${synopsisText}`,
      payoff && `ENDING PAYOFF: ${payoff}`,
      distinction && `DISTINCTION: ${distinction}`,
      normalizedChars.length > 0 &&
        `CHARACTERS:\n${normalizedChars.map((c) => `- ${c.name}${c.role ? `: ${c.role}` : ''}`).join('\n')}`,
      `STRUCTURE: ${structure} · PACING: ${pacing} · DURATION: ${project.targetDurationSec}s`,
    ].filter(Boolean);
    navigator.clipboard.writeText(lines.join('\n\n'));
    setCopied(true);
    toast.success('Story copied to clipboard');
    setTimeout(() => setCopied(false), 2000);
  };

  const runStoryRefine = async (targetField: RefineTargetField, promptDirection?: string) => {
    if (editor && !(await editor.save(async () => {}))) return;
    if (!premiseText.trim()) {
      toast.warning('Add a Story premise first.');
      return;
    }
    const normalizedChars = cleanCharacters(characters);
    const trimmedDirection = promptDirection?.trim();
    const result = await generation.run<{
      result: {
        premise?: string;
        synopsis?: string;
        payoff?: string;
        distinction?: string;
        characters?: StoryCharacter[];
      };
      project?: ResultProject;
    }>({
      skillId: 'skill-story-arc',
      projectId: project.id,
      targetNodeId: node.id,
      modelEngine: node.modelEngine,
      modelName: node.modelName?.trim() || undefined,
      input: {
        premise: premiseText,
        synopsis: synopsisText,
        structure,
        pacing,
        durationSec: project.targetDurationSec,
        targetField,
        ...(trimmedDirection ? { direction: trimmedDirection } : {}),
        ...(payoff.trim() ? { payoff: payoff.trim() } : {}),
        ...(distinction.trim() ? { distinction: distinction.trim() } : {}),
        ...(normalizedChars.length ? { characters: normalizedChars } : {}),
        idea: readParentIdea(node, project),
      },
    });
    if (result?.result) {
      if (result.project) onUpdateProject(result.project);
      if (result.result.premise) setPremiseText(result.result.premise);
      if (result.result.synopsis) setSynopsisText(result.result.synopsis);
      if (result.result.payoff) setPayoff(result.result.payoff);
      if (result.result.distinction) setDistinction(result.result.distinction);
      if (Array.isArray(result.result.characters)) setCharacters(result.result.characters);

      if (targetField === 'all') setArcDirection('');
      else if (targetField === 'characters') setCharPrompt('');
      else {
        setActiveRefineField(null);
        setFieldRefinePrompt('');
      }
      toast.success(
        targetField === 'characters'
          ? 'Character added to Story'
          : targetField === 'all'
            ? 'Refined Story'
            : `Refined ${targetField}`,
      );
    }
  };

  const renderFieldHeader = (
    field: SingleStoryField,
    label: string,
    extra?: React.ReactNode,
  ) => {
    const isOpen = activeRefineField === field;
    return (
      <div className="mb-1 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className={fieldLabelClass}>{label}</span>
          <div className="flex items-center gap-2">
            {extra}
            <button
              type="button"
              disabled={isGenerating}
              onClick={() => {
                setActiveRefineField(isOpen ? null : field);
                setFieldRefinePrompt('');
              }}
              className={cn(
                'p-1 rounded-md transition disabled:opacity-50',
                isOpen
                  ? 'bg-card text-text-primary border border-subtle'
                  : 'text-text-muted hover:text-text-primary hover:bg-card',
              )}
              title={`Refine ${label}`}
            >
              <Sparkles className="size-3" />
            </button>
          </div>
        </div>
        {isOpen && (
          <div className="relative flex items-center">
            <input
              type="text"
              autoFocus
              disabled={isGenerating}
              value={fieldRefinePrompt}
              onChange={(e) => setFieldRefinePrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !isGenerating) {
                  e.preventDefault();
                  void runStoryRefine(field, fieldRefinePrompt);
                } else if (e.key === 'Escape') {
                  setActiveRefineField(null);
                  setFieldRefinePrompt('');
                }
              }}
              placeholder={`How should ${label.toLowerCase()} change?`}
              className="w-full pl-2.5 pr-14 py-1.5 rounded-lg bg-card border border-subtle text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none transition"
            />
            <div className="absolute right-1.5 flex items-center gap-0.5">
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => void runStoryRefine(field, fieldRefinePrompt)}
                className="p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-surface transition disabled:opacity-50"
                title={`Apply ${label} refinement`}
              >
                {isGenerating ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveRefineField(null);
                  setFieldRefinePrompt('');
                }}
                className="p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-surface transition"
                title="Close"
              >
                <X className="size-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="w-[400px] max-h-[82vh] flex flex-col overflow-hidden rounded-2xl bg-surface border border-subtle shadow-2xl text-text-primary z-30 select-none animate-in fade-in zoom-in-95 duration-150">
      {/* Sticky HUD Header & Tabs */}
      <div className="shrink-0 bg-surface border-b border-subtle">
        <div className="flex items-center justify-between px-4 pt-3.5 pb-2.5 border-b border-subtle">
          <div className="flex items-center gap-2">
            <div className="flex size-6 items-center justify-center rounded-md bg-card border border-subtle text-text-primary">
              <BookOpen className="size-3.5" />
            </div>
            <span className="text-xs font-semibold text-text-primary">Story</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleCopyStory}
              className="p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-card transition"
              title={copied ? 'Copied' : 'Copy Story'}
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
            <button
              onClick={onClose}
              className="p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-card transition"
              title="Close HUD"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Clean Underline Tabs (no bordered container) */}
        <div className="grid grid-cols-3">
          {(
            [
              { id: 'story', label: 'Story' },
              { id: 'characters', label: `Characters${characters.length ? ` (${characters.length})` : ''}` },
              { id: 'direction', label: 'Direction' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'py-2 text-xs font-medium border-b-2 -mb-px transition',
                activeTab === tab.id
                  ? 'border-text-primary text-text-primary'
                  : 'border-transparent text-text-muted hover:text-text-primary',
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3.5">
        <GenerationFeedback {...generation} onStop={generation.stop} />

        {activeTab === 'story' ? (
          <div className="space-y-3">
            {/* Core Premise / Hook */}
            <div>
              {renderFieldHeader(
                'premise',
                'Premise & Hook',
                <span className="text-[10px] font-mono text-text-muted">{premiseText.length} chars</span>,
              )}
              <textarea
                disabled={isGenerating}
                value={premiseText}
                onChange={(e) => setPremiseText(e.target.value)}
                rows={2}
                placeholder="One-sentence story premise and central hook..."
                className="w-full p-2.5 rounded-xl bg-card border border-subtle text-xs text-text-primary leading-relaxed focus:border-text-primary focus:outline-none resize-none transition"
              />
            </div>

            {/* Narrative Arc */}
            <div>
              {renderFieldHeader('synopsis', 'Narrative Arc')}
              <textarea
                disabled={isGenerating}
                value={synopsisText}
                onChange={(e) => setSynopsisText(e.target.value)}
                rows={5}
                placeholder="Act I: Inciting incident...&#10;Act II: Escalation and midpoint reversal...&#10;Act III: Climax and emotional payoff..."
                className="w-full p-2.5 rounded-xl bg-card border border-subtle text-xs text-text-primary leading-relaxed focus:border-text-primary focus:outline-none resize-none transition"
              />
            </div>

            {/* Structure & Pacing */}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className={cn(fieldLabelClass, 'mb-1')}>Structure</label>
                <select
                  value={structure}
                  onChange={(e) => setStructure(e.target.value as StoryStructure)}
                  className="w-full p-1.5 rounded-lg bg-card border border-subtle text-xs text-text-primary focus:border-text-primary focus:outline-none cursor-pointer"
                >
                  {STRUCTURE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={cn(fieldLabelClass, 'mb-1')}>Plot Pacing</label>
                <select
                  value={pacing}
                  onChange={(e) => setPacing(e.target.value as StoryPacing)}
                  className="w-full p-1.5 rounded-lg bg-card border border-subtle text-xs text-text-primary focus:border-text-primary focus:outline-none cursor-pointer"
                >
                  {PACING_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Ending Payoff & Distinction */}
            <div>
              {renderFieldHeader('payoff', 'Ending Payoff')}
              <textarea
                rows={2}
                disabled={isGenerating}
                value={payoff}
                onChange={(e) => setPayoff(e.target.value)}
                placeholder="Concrete climax & resolution beat..."
                className="w-full p-2 rounded-lg bg-card border border-subtle text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none resize-none transition"
              />
            </div>

            <div>
              {renderFieldHeader('distinction', 'Angle Distinction')}
              <input
                type="text"
                disabled={isGenerating}
                value={distinction}
                onChange={(e) => setDistinction(e.target.value)}
                placeholder="What sets this story branch apart..."
                className={inputClass}
              />
            </div>
          </div>
        ) : activeTab === 'characters' ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase text-text-muted">
                Introduced Characters
              </span>
              <button
                type="button"
                onClick={() => setCharacters((prev) => [...prev, { name: '', role: '' }])}
                className="flex items-center gap-1 px-2 py-1 rounded-md bg-card hover:bg-surface border border-subtle text-[10px] font-mono text-text-primary transition"
              >
                <Plus className="size-3" />
                <span>Add Manual</span>
              </button>
            </div>
            {characters.length === 0 ? (
              <p className="text-xs text-text-muted rounded-xl border border-dashed border-subtle p-3 leading-relaxed">
                No additional characters beyond the Idea&apos;s protagonist. Add supporting roles, allies, or an embodied antagonist below.
              </p>
            ) : (
              <div className="space-y-2">
                {characters.map((char, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={char.name}
                      onChange={(e) =>
                        setCharacters((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)),
                        )
                      }
                      placeholder="Name"
                      className="w-28 px-2.5 py-1.5 rounded-lg bg-card border border-subtle text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none transition"
                    />
                    <input
                      type="text"
                      value={char.role}
                      onChange={(e) =>
                        setCharacters((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, role: e.target.value } : item)),
                        )
                      }
                      placeholder="Role in story"
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-card border border-subtle text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none transition"
                    />
                    <button
                      type="button"
                      onClick={() => setCharacters((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1.5 rounded-md text-text-muted hover:text-text-primary hover:bg-card transition"
                      title="Remove character"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-[11px] text-text-muted">
              Empty fields inherit from upstream Mood &amp; Visual Look.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className={cn(fieldLabelClass, 'mb-1')}>Mood</label>
                <input
                  type="text"
                  maxLength={500}
                  value={direction.mood ?? ''}
                  placeholder="Inherit mood"
                  onChange={(e) => setDirection({ ...direction, mood: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={cn(fieldLabelClass, 'mb-1')}>Tone</label>
                <input
                  type="text"
                  maxLength={500}
                  value={direction.tone ?? ''}
                  placeholder="Inherit tone"
                  onChange={(e) => setDirection({ ...direction, tone: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={cn(fieldLabelClass, 'mb-1')}>Scene Rhythm Override</label>
                <input
                  type="text"
                  maxLength={300}
                  value={direction.pacing ?? ''}
                  placeholder="Inherit scene rhythm"
                  onChange={(e) => setDirection({ ...direction, pacing: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={cn(fieldLabelClass, 'mb-1')}>Visual Look</label>
                <input
                  type="text"
                  maxLength={500}
                  value={direction.look ?? ''}
                  placeholder="Inherit look"
                  onChange={(e) => setDirection({ ...direction, look: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={cn(fieldLabelClass, 'mb-1')}>Lighting</label>
                <input
                  type="text"
                  maxLength={500}
                  value={direction.lighting ?? ''}
                  placeholder="Inherit lighting"
                  onChange={(e) => setDirection({ ...direction, lighting: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={cn(fieldLabelClass, 'mb-1')}>Color Mode</label>
                <select
                  value={direction.monochrome === undefined ? '' : direction.monochrome ? 'yes' : 'no'}
                  onChange={(e) =>
                    setDirection({
                      ...direction,
                      monochrome: e.target.value === '' ? undefined : e.target.value === 'yes',
                    })
                  }
                  className="w-full px-2 py-1.5 rounded-lg bg-card border border-subtle text-xs text-text-primary focus:border-text-primary focus:outline-none cursor-pointer"
                >
                  <option value="">Inherit</option>
                  <option value="yes">B&amp;W</option>
                  <option value="no">Color</option>
                </select>
              </div>
            </div>

            <div>
              <label className={cn(fieldLabelClass, 'mb-1')}>Negative Guards</label>
              <input
                type="text"
                value={guardsDraft}
                placeholder="Comma-separated (e.g. no neon bloom, no plastic skin)"
                onChange={(e) => setGuardsDraft(e.target.value)}
                className={inputClass}
              />
            </div>

            <div>
              <label className={cn(fieldLabelClass, 'mb-1')}>Director Notes</label>
              <textarea
                rows={2}
                maxLength={2000}
                value={direction.notes ?? ''}
                placeholder="Inherit notes"
                onChange={(e) => setDirection({ ...direction, notes: e.target.value })}
                className="w-full p-2 rounded-lg bg-card border border-subtle text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none resize-none transition"
              />
            </div>
          </div>
        )}
      </div>

      {/* Sticky Footer Bar */}
      <div className="shrink-0 px-4 py-3 border-t border-subtle bg-surface space-y-2">
        {activeTab === 'story' && (
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              disabled={isGenerating}
              value={arcDirection}
              onChange={(e) => setArcDirection(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !isGenerating) {
                  e.preventDefault();
                  void runStoryRefine('all', arcDirection);
                }
              }}
              placeholder="Steer whole story (e.g. 'Make it darker')..."
              className="flex-1 px-2.5 py-1.5 rounded-lg bg-card border border-subtle text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none transition"
            />
            <button
              type="button"
              onClick={() => void runStoryRefine('all', arcDirection)}
              disabled={isGenerating}
              className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-card hover:bg-surface border border-subtle text-[11px] font-mono text-text-primary transition disabled:opacity-50"
            >
              {isGenerating ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Sparkles className="size-3" />
              )}
              <span>
                {isGenerating ? 'Refining…' : generation.error ? 'Retry' : 'Refine'}
              </span>
            </button>
          </div>
        )}

        {activeTab === 'characters' && (
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              disabled={isGenerating}
              value={charPrompt}
              onChange={(e) => setCharPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !isGenerating && charPrompt.trim()) {
                  e.preventDefault();
                  void runStoryRefine('characters', charPrompt);
                }
              }}
              placeholder="Describe character to create (e.g. 'Grumpy night guard')..."
              className="flex-1 px-2.5 py-1.5 rounded-lg bg-card border border-subtle text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none transition"
            />
            <button
              type="button"
              onClick={() => void runStoryRefine('characters', charPrompt)}
              disabled={isGenerating || !charPrompt.trim()}
              className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-card hover:bg-surface border border-subtle text-[11px] font-mono text-text-primary transition disabled:opacity-50"
            >
              {isGenerating ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Sparkles className="size-3" />
              )}
              <span>{isGenerating ? 'Creating…' : 'Create'}</span>
            </button>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-mono text-text-muted">
            {isDirty ? 'Unsaved changes' : isSaved ? '✓ Applied' : 'Up to date'}
          </span>
          {isDirty && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={isSaving}
                onClick={handleCancelStory}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-card hover:bg-surface border border-subtle text-[11px] font-mono text-text-muted hover:text-text-primary transition disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleSaveStory()}
                className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-lg bg-card hover:bg-surface border border-subtle text-[11px] font-mono text-text-primary transition disabled:opacity-50"
              >
                {isSaving ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                <span>{isSaving ? 'Applying…' : 'Apply'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
