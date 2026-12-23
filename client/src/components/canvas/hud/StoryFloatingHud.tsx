import { MarkdownEditor } from '../../ui/markdown-editor';
import { effectiveBrief, targetRuntimeSec } from '../../../../../server/src/domain/creativeBrief';
import { useAppliedDrafts, useSkillGeneration } from '../../../services/useSkillGeneration';
import { ideaInput, resolveAncestorIdea } from '../../../../../server/src/domain/idea';
import { GenerationFeedback } from '../../ui/generation-feedback';
import type {
  FilmProject as ResultProject,
  StoryCharacter,
  StoryStructure,
} from '../../../types';
import { useHudDraft } from '../graph/HudDraftContext';
import { apiFetch, apiJson } from '../../../services/api';
import React, { useEffect, useState } from 'react';
import { VersionNode, FilmProject } from '../../../types.js';
import { AlertTriangle, BookOpen, Copy, Check, X, Sparkles, Loader2, ExternalLink, Plus, Trash2 } from 'lucide-react';
import { toast } from '../../../services/toastService.js';
import { Button, Input, Label } from '../../ui';
import { cn } from '../../ui/cn';
import { PACING_SUGGESTIONS, TONE_SUGGESTIONS } from './directionSuggestions';
import { RefineBar } from './RefineBar';
import { SuggestionChips } from './SuggestionChips';
import { textModelEngine, useAiAction } from '../../ai/useAiAction';
import { resolveClientNodeAssets } from '../../../utils/resolveClientAssets';
import { NodeAssetsTab } from '../../assets/NodeAssetsTab';

interface StoryFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  onAutoAddNextStage?: (nodeId: string, nextStage: string) => void;
  onOpenAsset?: (assetId: string) => void;
  onOpenNode?: (nodeId: string) => void;
}

type RefineTargetField = 'all' | 'synopsis' | 'payoff' | 'angle' | 'characters';
type SingleStoryField = 'synopsis' | 'payoff' | 'angle';

const STRUCTURE_OPTIONS: Array<{ value: StoryStructure; label: string }> = [
  { value: 'three_act', label: 'Three-Act' },
  { value: 'slow_burn', label: 'Slow Burn' },
  { value: 'fast_escalation', label: 'Fast Escalation' },
  { value: 'twist_reveal', label: 'Twist Reveal' },
  { value: 'loop', label: 'Loop' },
  { value: 'heros_journey', label: "Hero's Journey" },
  { value: 'problem_solution', label: 'Problem-Solution' },
  { value: 'viral_hook', label: 'Viral Hook' },
  { value: 'rhythmic_pulse', label: 'Rhythmic Pulse' },
];

function readParentIdea(node: VersionNode, project: FilmProject) {
  const ideaNode = resolveAncestorIdea(project, node);
  return ideaNode && ideaInput(ideaNode);
}

const fieldLabelClass = 'block text-[10px] font-mono uppercase text-text-muted';

export const StoryFloatingHud: React.FC<StoryFloatingHudProps> = ({
  node,
  project,
  onUpdateProject,
  onOpenAsset,
  onOpenNode,
}) => {
  const initialStructure = (node.artifacts?.structure || 'three_act') as StoryStructure;
  const initialCharacters: StoryCharacter[] = node.artifacts?.characters ?? [];
  const initialSynopsis = node.artifacts?.synopsis ?? node.artifacts?.textContent ?? '';

  const [angle, setAngle] = useState(node.artifacts?.angle || '');
  const [synopsisText, setSynopsisText] = useState(initialSynopsis);
  const [payoff, setPayoff] = useState(node.artifacts?.payoff || '');
  const [characters, setCharacters] = useState<StoryCharacter[]>(initialCharacters);
  const [structure, setStructure] = useState<StoryStructure>(initialStructure);
  const [feel, setFeel] = useState(node.artifacts?.feel || '');
  const [pace, setPace] = useState(node.artifacts?.pace || '');
  const [arcDirection, setArcDirection] = useState('');
  const [activeRefineField, setActiveRefineField] = useState<SingleStoryField | null>(null);
  const [fieldRefinePrompt, setFieldRefinePrompt] = useState('');
  const [activeTab, setActiveTab] = useState<'story' | 'assets'>('story');
  const [addingTreatment, setAddingTreatment] = useState(false);
  const [keepingStale, setKeepingStale] = useState(false);
  const [pendingClearStale, setPendingClearStale] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setCharacters(node.artifacts?.characters ?? []);
  }, [node.artifacts?.characters]);

  const storyAction = useAiAction(project, 'story.refine', onUpdateProject);
  const activeEngine = textModelEngine(storyAction.model?.id);
  const generation = useSkillGeneration(activeEngine ?? 'antigravity-cli', 'story');
  const drafts = useAppliedDrafts();
  const isGenerating = generation.running;

  const cleanCharacters = (list: StoryCharacter[]) =>
    list
      .map((c) => ({
        name: (c.assetId ? project.assets?.[c.assetId]?.name ?? c.name : c.name).trim(),
        role: c.role.trim(),
        ...(c.description?.trim() ? { description: c.description.trim() } : {}),
        ...(c.assetId ? { assetId: c.assetId } : {}),
      }))
      .filter((c) => c.name.length > 0);

  const treatmentEdge = Object.values(project.edges ?? {}).find(
    (e) => e.type === 'treatment' && e.targetNodeId === node.id,
  );
  const linkedTreatment = treatmentEdge ? project.nodes[treatmentEdge.sourceNodeId] : undefined;

  const handleAddTreatment = async () => {
    setAddingTreatment(true);
    try {
      const created = await apiJson<{ node: VersionNode; project: FilmProject }>(
        `/api/projects/${project.id}/nodes`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ stage: 'treatment', title: 'Treatment' }),
        },
      );
      const linked = await apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/treatment-links`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: created.project.revision ?? 0,
            treatmentId: created.node.id,
            storyId: node.id,
          }),
        },
      );
      onUpdateProject(linked.project);
      onOpenNode?.(created.node.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to add Treatment');
    } finally {
      setAddingTreatment(false);
    }
  };

  const handleKeepStale = async () => {
    setKeepingStale(true);
    try {
      const res = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          isStale: false,
          staleReason: null,
        }),
      });
      const data = await res.json();
      if (data.success && data.project) {
        setPendingClearStale(false);
        onUpdateProject(data.project);
        toast.success('Story kept up to date');
      }
    } catch (err) {
      console.error('Failed to clear story stale state:', err);
      toast.error('Failed to keep story');
    } finally {
      setKeepingStale(false);
    }
  };

  const handleSaveStory = async () => {
    setIsSaving(true);
    try {
      const normalizedChars = cleanCharacters(characters);
      const appliedDrafts = drafts.list();
      const res = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(pendingClearStale ? { isStale: false, staleReason: null } : {}),
          artifacts: {
            ...node.artifacts,
            angle: angle.trim() || undefined,
            synopsis: synopsisText,
            payoff: payoff.trim() || undefined,
            characters: normalizedChars.length ? normalizedChars : undefined,
            structure,
            feel: feel.trim() || undefined,
            pace: pace.trim() || undefined,
          },
          ...(appliedDrafts.length ? { appliedDrafts } : {}),
        }),
      });
      const data = await res.json();
      if (data.success && data.node) {
        drafts.clear();
        setPendingClearStale(false);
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
    pendingClearStale ||
    angle !== (node.artifacts?.angle || '') ||
    synopsisText !== initialSynopsis ||
    payoff !== (node.artifacts?.payoff || '') ||
    JSON.stringify(cleanCharacters(characters)) !== JSON.stringify(cleanCharacters(initialCharacters)) ||
    structure !== initialStructure ||
    feel.trim() !== (node.artifacts?.feel || '').trim() ||
    pace.trim() !== (node.artifacts?.pace || '').trim();

  const handleCancelStory = () => {
    drafts.clear();
    setPendingClearStale(false);
    setAngle(node.artifacts?.angle || '');
    setSynopsisText(initialSynopsis);
    setPayoff(node.artifacts?.payoff || '');
    setCharacters(initialCharacters);
    setStructure(initialStructure);
    setFeel(node.artifacts?.feel || '');
    setPace(node.artifacts?.pace || '');
  };

  useHudDraft(isDirty, handleSaveStory);

  const handleCopyStory = () => {
    const normalizedChars = cleanCharacters(characters);
    const lines = [
      angle && `ANGLE: ${angle}`,
      synopsisText && `SYNOPSIS:\n${synopsisText}`,
      payoff && `ENDING PAYOFF: ${payoff}`,
      normalizedChars.length > 0 &&
        `CHARACTERS:\n${normalizedChars.map((c) => `- ${c.name}${c.role ? `: ${c.role}` : ''}`).join('\n')}`,
      `STRUCTURE: ${structure} · DURATION: ${targetRuntimeSec(project, node)}s`,
      feel.trim() && `FEEL: ${feel.trim()}`,
      pace.trim() && `PACE: ${pace.trim()}`,
    ].filter(Boolean);
    navigator.clipboard.writeText(lines.join('\n\n'));
    setCopied(true);
    toast.success('Story copied to clipboard');
    setTimeout(() => setCopied(false), 2000);
  };

  const runStoryRefine = async (
    targetField: RefineTargetField,
    promptDirection?: string,
    clearStaleOnResult = false,
  ) => {
    if (!storyAction.ready || !activeEngine) {
      toast.error(storyAction.unavailableReason || 'Choose a model first.');
      return;
    }
    const normalizedChars = cleanCharacters(characters);
    const boundAssets = resolveClientNodeAssets(project, node.id).active.map(({ asset, variant }) => ({
      name: asset.name,
      category: asset.category,
      description: [asset.coreDescription, variant.promptDelta].filter(Boolean).join(', '),
    }));
    const trimmedDirection = promptDirection?.trim();
    const result = await generation.run<{
      result: {
        synopsis?: string;
        payoff?: string;
        angle?: string;
        characters?: StoryCharacter[];
      };
      project?: ResultProject;
      draftId?: string;
    }>({
      skillId: 'skill-story-arc',
      projectId: project.id,
      targetNodeId: node.id,
      autoAttach: false,
      modelEngine: activeEngine,
      modelName: storyAction.model?.modelName,
      input: {
        synopsis: synopsisText,
        structure,
        creativeBrief: effectiveBrief(project, node),
        durationSec: targetRuntimeSec(project, node),
        targetField,
        ...(trimmedDirection ? { direction: trimmedDirection } : {}),
        ...(payoff.trim() ? { payoff: payoff.trim() } : {}),
        ...(angle.trim() ? { angle: angle.trim() } : {}),
        ...(normalizedChars.length ? { characters: normalizedChars } : {}),
        ...(boundAssets.length ? { assets: boundAssets } : {}),
        idea: readParentIdea(node, project),
      },
      contextSources: {
        synopsis: { stage: 'story', nodeId: node.id, path: 'draft.synopsis' },
        structure: { stage: 'story', nodeId: node.id, path: 'draft.structure' },
        creativeBrief: { stage: 'story', nodeId: node.id, path: 'effectiveBrief(node)' },
        durationSec: { stage: 'story', nodeId: node.id, path: 'effectiveBrief(node).durationSec' },
        payoff: { stage: 'story', nodeId: node.id, path: 'draft.payoff' },
        angle: { stage: 'story', nodeId: node.id, path: 'draft.angle' },
        characters: { stage: 'story', nodeId: node.id, path: 'draft.characters' },
        assets: { stage: 'asset', path: 'resolveNodeAssets(story).active', assetIds: resolveClientNodeAssets(project, node.id).active.map(({ asset }) => asset.id) },
        idea: { stage: 'ideation', nodeId: resolveAncestorIdea(project, node)?.id, path: 'artifacts (pitch, logLine, dramaticQuestion, payoff, formatNotes, tags, answers)' },
        ...(trimmedDirection ? { direction: { stage: 'user', path: 'refine instruction' } } : {}),
      },
    });
    if (result?.result) {
      const nextSynopsis = result.result.synopsis?.trim();
      const nextPayoff = result.result.payoff?.trim();
      const nextAngle = result.result.angle?.trim();
      const hasUsableResult = Boolean(
        nextSynopsis ||
        (nextPayoff && nextPayoff !== payoff.trim()) ||
        (nextAngle && nextAngle !== angle.trim()) ||
        (Array.isArray(result.result.characters) && result.result.characters.length > 0),
      );
      if (!hasUsableResult) {
        toast.error('Story refinement returned no usable changes.');
        return;
      }
      if (targetField === 'all') drafts.set(result.draftId);
      else drafts.add(result.draftId);
      if (result.project) onUpdateProject(result.project);
      if (result.result.synopsis) setSynopsisText(result.result.synopsis);
      if (result.result.payoff) setPayoff(result.result.payoff);
      if (result.result.angle) setAngle(result.result.angle);
      if (Array.isArray(result.result.characters)) setCharacters(result.result.characters);
      if (clearStaleOnResult) setPendingClearStale(true);

      if (targetField === 'all') setArcDirection('');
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
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-surface text-text-primary select-none">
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
          </div>
        </div>

        {/* Clean Underline Tabs */}
        <div className="grid grid-cols-2">
          {(
            [
              { id: 'story', label: 'Story' },
              { id: 'assets', label: 'Assets' },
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

        {node.isStale && (
          <div
            role="status"
            className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 space-y-2"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="size-4 shrink-0 text-amber-400 mt-0.5" />
              <div className="min-w-0 text-xs text-text-primary">
                <p className="font-medium">Upstream idea changed</p>
                <p className="text-[11px] text-text-muted">
                  {node.staleReason || 'Review the idea changes and keep or refine this story.'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={keepingStale || isGenerating}
                onClick={() => void handleKeepStale()}
              >
                {keepingStale ? 'Keeping…' : 'Keep'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="primary"
                disabled={keepingStale || isGenerating}
                onClick={() =>
                  void runStoryRefine(
                    'all',
                    `Update the story to reflect the changed idea fields (${node.staleReason || 'idea updated'}).`,
                    true,
                  )
                }
              >
                Refine from idea
              </Button>
            </div>
          </div>
        )}

        {activeTab === 'story' ? (
          <div className="space-y-3">
            {/* Angle */}
            <div>
              {renderFieldHeader('angle', 'Angle')}
              <MarkdownEditor
                id="story-angle-input"
                label="Angle"
                disabled={isGenerating}
                value={angle}
                onChange={setAngle}
                placeholder="One line: what makes this story variant different..."
                className="rounded-lg border border-subtle bg-card p-2 text-xs text-text-primary transition focus-within:border-text-primary"
              />
            </div>

            {/* Synopsis */}
            <div>
              {renderFieldHeader(
                'synopsis',
                'Synopsis',
                <span className="text-[10px] font-mono text-text-muted">{synopsisText.length} chars</span>,
              )}
              <MarkdownEditor
                id="story-synopsis-input"
                label="Synopsis"
                disabled={isGenerating}
                value={synopsisText}
                onChange={setSynopsisText}
                rows={6}
                placeholder="How it starts, an empty line, then what gets harder. The ending has its own field."
                className="max-h-60 overflow-y-auto rounded-xl border border-subtle bg-card p-2.5 text-xs leading-relaxed text-text-primary transition focus-within:border-text-primary"
              />
            </div>

            {/* Structure */}
            <div className="text-xs">
              <label htmlFor="story-structure-select" className={cn(fieldLabelClass, 'mb-1')}>
                Structure
              </label>
              <select
                id="story-structure-select"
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

            {/* Feel */}
            <div className="space-y-1">
              <Label htmlFor={`story-feel-${node.id}`} className={fieldLabelClass}>
                Feel
              </Label>
              <Input
                id={`story-feel-${node.id}`}
                className="h-8 text-xs"
                maxLength={500}
                value={feel}
                placeholder="e.g. Melancholic, tense, intimate"
                onChange={(e) => setFeel(e.target.value)}
              />
              <SuggestionChips
                items={TONE_SUGGESTIONS}
                activeValue={feel}
                onPick={setFeel}
              />
            </div>

            {/* Pace */}
            <div className="space-y-1">
              <Label htmlFor={`story-pace-${node.id}`} className={fieldLabelClass}>
                Pace
              </Label>
              <Input
                id={`story-pace-${node.id}`}
                className="h-8 text-xs"
                maxLength={500}
                value={pace}
                placeholder="e.g. Unhurried, 4–8s shots with 1.5s holds"
                onChange={(e) => setPace(e.target.value)}
              />
              <SuggestionChips
                items={PACING_SUGGESTIONS}
                activeValue={pace}
                onPick={setPace}
              />
            </div>

            {/* Ending Payoff */}
            <div>
              {renderFieldHeader('payoff', 'Ending Payoff')}
              <MarkdownEditor
                id="story-payoff-input"
                label="Ending Payoff"
                rows={2}
                disabled={isGenerating}
                value={payoff}
                onChange={setPayoff}
                placeholder="Concrete climax & resolution beat..."
                className="max-h-60 overflow-y-auto rounded-xl border border-subtle bg-card p-2.5 text-xs leading-relaxed text-text-primary transition focus-within:border-text-primary"
              />
            </div>

            {/* Cast proposals */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className={fieldLabelClass}>Cast</span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={isGenerating}
                  onClick={() =>
                    setCharacters((prev) => [...prev, { name: '', role: '', description: '' }])
                  }
                >
                  <Plus className="size-3" />
                  Add character
                </Button>
              </div>
              {characters.length === 0 ? (
                <p className="text-xs text-text-muted">
                  No cast proposals yet. Add characters here or refine the story.
                </p>
              ) : (
                <ul className="space-y-2" aria-label="Cast proposals">
                  {characters.map((char, index) => {
                    const linkedAsset = char.assetId ? project.assets?.[char.assetId] : undefined;
                    return (
                      <li
                        key={char.assetId ?? `proposal-${index}`}
                        className="rounded-lg border border-subtle bg-card p-2 space-y-1.5"
                      >
                        <div className="flex items-center gap-1.5">
                          {linkedAsset ? (
                            <button
                              type="button"
                              onClick={() => onOpenAsset?.(linkedAsset.id)}
                              className="inline-flex items-center rounded-md border border-subtle bg-surface px-2 py-1 text-xs font-medium text-text-primary hover:border-text-primary transition"
                              title={`Linked character asset: ${linkedAsset.name}`}
                            >
                              {linkedAsset.name}
                            </button>
                          ) : (
                            <input
                              type="text"
                              aria-label="Character name"
                              disabled={isGenerating}
                              value={char.name}
                              onChange={(e) =>
                                setCharacters((prev) =>
                                  prev.map((item, i) =>
                                    i === index ? { ...item, name: e.target.value } : item,
                                  ),
                                )
                              }
                              placeholder="Name"
                              className="min-w-0 flex-1 px-2 py-1 rounded-md bg-surface border border-subtle text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none"
                            />
                          )}
                          <input
                            type="text"
                            aria-label="Character role"
                            disabled={isGenerating}
                            value={char.role}
                            onChange={(e) =>
                              setCharacters((prev) =>
                                prev.map((item, i) =>
                                  i === index ? { ...item, role: e.target.value } : item,
                                ),
                              )
                            }
                            placeholder="Role"
                            className="min-w-0 flex-1 px-2 py-1 rounded-md bg-surface border border-subtle text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none"
                          />
                          <button
                            type="button"
                            aria-label="Remove character"
                            disabled={isGenerating}
                            onClick={() =>
                              setCharacters((prev) => prev.filter((_, i) => i !== index))
                            }
                            className="p-1 rounded-md text-text-muted hover:text-red-400 hover:bg-surface transition disabled:opacity-50"
                            title="Remove character"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                        <input
                          type="text"
                          aria-label="Character description"
                          disabled={isGenerating}
                          value={char.description ?? ''}
                          onChange={(e) =>
                            setCharacters((prev) =>
                              prev.map((item, i) =>
                                i === index ? { ...item, description: e.target.value } : item,
                              ),
                            )
                          }
                          placeholder="One-line description..."
                          className="w-full px-2 py-1 rounded-md bg-surface border border-subtle text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none"
                        />
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 rounded-lg border border-subtle bg-card px-3 py-2">
              <div className="min-w-0">
                <div className={fieldLabelClass}>Treatment</div>
                <div className="truncate text-xs text-text-primary">
                  {linkedTreatment ? (linkedTreatment.title || 'Treatment') : 'None linked'}
                </div>
              </div>
              {linkedTreatment ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => onOpenNode?.(linkedTreatment.id)}
                >
                  <ExternalLink className="size-3" />
                  Open
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={addingTreatment}
                  onClick={() => void handleAddTreatment()}
                >
                  <Plus className="size-3" />
                  Add Treatment
                </Button>
              )}
            </div>
          </div>
        ) : null}

        {activeTab === 'assets' && (
          <NodeAssetsTab
            node={node}
            project={project}
            onUpdateProject={onUpdateProject}
            onOpenAsset={onOpenAsset}
          />
        )}
      </div>

      {/* Sticky Footer Bar */}
      <div className="shrink-0 px-4 py-3 border-t border-subtle bg-surface space-y-2">
        {activeTab === 'story' && (
          <RefineBar
            prompt={arcDirection}
            onPromptChange={setArcDirection}
            placeholder="Steer whole story (e.g. 'Make it darker')..."
            onSubmit={() => void runStoryRefine('all', arcDirection)}
            running={isGenerating}
            submitLabel={generation.error ? 'Retry' : 'Refine'}
            runningLabel="Refining…"
            aiAction={storyAction}
          />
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
