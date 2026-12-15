import { useHudDraft } from '../graph/HudDraftContext';
import { apiFetch } from '../../../services/api';
import { useAppliedDrafts } from '../../../services/useSkillGeneration';
import React, { useRef, useState } from 'react';
import { VersionNode, FilmProject } from '../../../types.js';
import { Lightbulb, Copy, Check, Loader2, ChevronLeft, ChevronRight } from 'lucide-react';
import { AiActionButton } from '../../ai/AiActionButton';
import { textModelEngine, useAiAction } from '../../ai/useAiAction';
import { toast } from '../../../services/toastService.js';
import {
  EMPTY_IDEA_FIELDS,
  IdeaAnswer,
  IdeaFieldsEditor,
  IdeaQuestion,
  IdeaQuestionsCard,
  IdeaRefineField,
  IdeaStructuredFields,
} from '../../idea/IdeaSharpenFlow';
import { cn } from '../../ui/cn';
import { RefineBar } from './RefineBar';

interface IdeaFloatingHudProps {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (updated: FilmProject) => void;
  onAutoAddNextStage?: (nodeId: string, nextStage: string) => void;
}

function readIdeaFields(node: VersionNode): IdeaStructuredFields {
  return {
    logLine: node.artifacts?.logLine || node.artifacts?.textContent || '',
    protagonist: {
      nameOrRole: node.artifacts?.protagonist?.nameOrRole || '',
      want: node.artifacts?.protagonist?.want || '',
      flaw: node.artifacts?.protagonist?.flaw || '',
    },
    opposition: node.artifacts?.opposition || '',
    stakes: node.artifacts?.stakes || '',
    dramaticQuestion: node.artifacts?.dramaticQuestion || '',
    endingFeel: node.artifacts?.endingFeel || '',
    payoff: node.artifacts?.payoff ?? '',
    formatNotes: node.artifacts?.formatNotes ?? '',
    scale: node.artifacts?.scale || 'contained',
  };
}

export const IdeaFloatingHud: React.FC<IdeaFloatingHudProps> = ({
  node,
  project,
  onUpdateProject,
}) => {
  const [promptText, setPromptText] = useState(node.prompt || '');
  const [ideaFields, setIdeaFields] = useState<IdeaStructuredFields>(() => readIdeaFields(node));
  const sharpenAction = useAiAction(project, 'idea.sharpen', onUpdateProject);
  const activeEngine = textModelEngine(sharpenAction.model?.id);
  const hasDetails = Boolean(ideaFields.logLine || ideaFields.dramaticQuestion);
  const [activeTab, setActiveTab] = useState<'pitch' | 'details'>(() =>
    hasDetails ? 'details' : 'pitch',
  );
  const [questions, setQuestions] = useState<IdeaQuestion[]>([]);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [isLoadingQuestions, setIsLoadingQuestions] = useState(false);
  const [isLoadingNextQuestion, setIsLoadingNextQuestion] = useState(false);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [isRefining, setIsRefining] = useState(false);
  const [ideaDirection, setIdeaDirection] = useState('');
  const [sharpenError, setSharpenError] = useState('');
  const [copied, setCopied] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const draft = { promptText, ideaFields };
  const currentDraft = useRef(draft);
  currentDraft.current = draft;
  const drafts = useAppliedDrafts();

  const hasPendingIdeaRequest = isLoadingQuestions || isLoadingNextQuestion || isSynthesizing || isRefining;
  const isDirty =
    promptText !== (node.prompt || '') ||
    JSON.stringify(ideaFields) !== JSON.stringify(readIdeaFields(node));

  const handleSaveIdea = async () => {
    setIsSaving(true);
    try {
      const appliedDrafts = drafts.list();
      const res = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: promptText,
          artifacts: {
            ...node.artifacts,
            logLine: ideaFields.logLine,
            protagonist: ideaFields.protagonist,
            opposition: ideaFields.opposition,
            stakes: ideaFields.stakes,
            dramaticQuestion: ideaFields.dramaticQuestion,
            endingFeel: ideaFields.endingFeel,
            payoff: ideaFields.payoff,
            formatNotes: ideaFields.formatNotes,
            scale: ideaFields.scale,
          },
          ...(appliedDrafts.length ? { appliedDrafts } : {}),
        }),
      });
      const data = await res.json();
      if (data.success && data.node) {
        drafts.clear();
        onUpdateProject(data.project);
        setIsSaved(true);
        setTimeout(() => setIsSaved(false), 2000);
        return true;
      }
    } catch (err) {
      console.error('Failed to update idea:', err);
      toast.error('Failed to save idea changes');
    } finally {
      setIsSaving(false);
    }
    return false;
  };

  const requestEpoch = useRef(0);

  const handleCancelIdea = () => {
    requestEpoch.current += 1;
    drafts.clear();
    setQuestions([]);
    setQuestionIndex(0);
    setSharpenError('');
    setPromptText(node.prompt || '');
    setIdeaFields(readIdeaFields(node));
  };

  useHudDraft(isDirty, handleSaveIdea);

  const handleStartSharpen = async () => {
    if (!sharpenAction.ready || !activeEngine) {
      toast.error(sharpenAction.unavailableReason || 'Choose a model first.');
      return;
    }
    if (!promptText.trim()) {
      toast.error('Enter your raw pitch first.');
      return;
    }
    const epoch = requestEpoch.current;
    setSharpenError('');
    setIsLoadingQuestions(true);
    try {
      const res = await apiFetch('/api/skills/execute', {
        errorToast: false,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skillId: 'skill-idea-sharpen',
          projectId: project.id,
          modelEngine: activeEngine,
          modelName: sharpenAction.model?.modelName,
          input: {
            mode: 'next_question',
            rawIdea: promptText.trim(),
            genre: project.projectIntent?.genre,
            targetDurationSec: project.targetDurationSec,
            existingIdea: ideaFields.logLine ? ideaFields : undefined,
            answers: [],
          },
        }),
      });
      const data = await res.json();
      if (epoch !== requestEpoch.current) return;
      if (res.ok && data.result?.done) {
        setIsLoadingQuestions(false);
        await handleCompleteQuestions([]);
        return;
      }
      if (res.ok && data.result?.question) {
        setQuestions([data.result.question]);
        setQuestionIndex(0);
        setActiveTab('pitch');
      } else {
        throw new Error(data.error || 'Could not generate questions for this idea.');
      }
    } catch (err: any) {
      if (epoch !== requestEpoch.current) return;
      setSharpenError(err?.message || 'Could not sharpen idea with engine.');
    } finally {
      setIsLoadingQuestions(false);
    }
  };

  const handleRequestNextQuestion = async (
    answersSoFar: IdeaAnswer[],
    fromIndex: number,
  ): Promise<'next' | 'done' | 'error'> => {
    if (!sharpenAction.ready || !activeEngine) {
      toast.error(sharpenAction.unavailableReason || 'Choose a model first.');
      return 'error';
    }
    const epoch = requestEpoch.current;
    setSharpenError('');
    setIsLoadingNextQuestion(true);
    try {
      const res = await apiFetch('/api/skills/execute', {
        errorToast: false,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skillId: 'skill-idea-sharpen',
          projectId: project.id,
          modelEngine: activeEngine,
          modelName: sharpenAction.model?.modelName,
          input: {
            mode: 'next_question',
            rawIdea: promptText.trim(),
            genre: project.projectIntent?.genre,
            targetDurationSec: project.targetDurationSec,
            existingIdea: ideaFields.logLine ? ideaFields : undefined,
            answers: answersSoFar,
          },
        }),
      });
      const data = await res.json();
      if (epoch !== requestEpoch.current) return 'error';
      if (!res.ok) {
        throw new Error(data.error || 'Could not load next question.');
      }
      if (data.result?.done || !data.result?.question) {
        return 'done';
      }
      setQuestions((prev) => [...prev.slice(0, fromIndex + 1), data.result.question]);
      return 'next';
    } catch (err: any) {
      if (epoch !== requestEpoch.current) return 'error';
      setSharpenError(err?.message || 'Could not load next question.');
      return 'error';
    } finally {
      setIsLoadingNextQuestion(false);
    }
  };

  const handleCompleteQuestions = async (answers: IdeaAnswer[]) => {
    if (!sharpenAction.ready || !activeEngine) {
      toast.error(sharpenAction.unavailableReason || 'Choose a model first.');
      return;
    }
    const epoch = requestEpoch.current;
    setSharpenError('');
    setIsSynthesizing(true);
    try {
      const res = await apiFetch('/api/skills/execute', {
        errorToast: false,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skillId: 'skill-idea-sharpen',
          projectId: project.id,
          targetNodeId: node.id,
          autoAttach: false,
          modelEngine: activeEngine,
          modelName: sharpenAction.model?.modelName,
          input: {
            mode: 'synthesize',
            rawIdea: promptText.trim(),
            genre: project.projectIntent?.genre,
            targetDurationSec: project.targetDurationSec,
            answers,
            existingIdea: ideaFields.logLine ? ideaFields : undefined,
          },
        }),
      });
      const data = await res.json();
      if (epoch !== requestEpoch.current) return;
      if (res.ok && data.result?.idea) {
        setIdeaFields(current => ({
          ...EMPTY_IDEA_FIELDS,
          ...data.result.idea,
          payoff: current.payoff,
          formatNotes: current.formatNotes,
        }));
        drafts.set(data.draftId);
        if (data.project) onUpdateProject(data.project);
        setQuestions([]);
        setQuestionIndex(0);
        setActiveTab('details');
        toast.success('Idea sharpened');
      } else {
        throw new Error(data.error || 'Could not synthesize idea.');
      }
    } catch (err: any) {
      if (epoch !== requestEpoch.current) return;
      setSharpenError(err?.message || 'Could not synthesize idea.');
    } finally {
      setIsSynthesizing(false);
    }
  };

  const handleRefineIdea = async (targetField: 'all' | IdeaRefineField, directionPrompt?: string): Promise<boolean> => {
    if (!sharpenAction.ready || !activeEngine) {
      toast.error(sharpenAction.unavailableReason || 'Choose a model first.');
      return false;
    }
    const rawPitch = promptText.trim() || ideaFields.logLine.trim();
    if (!rawPitch) {
      toast.error('Enter a pitch or logline before refining.');
      return false;
    }
    const epoch = requestEpoch.current;
    setSharpenError('');
    setIsRefining(true);
    try {
      const trimmedDirection = directionPrompt?.trim();
      const res = await apiFetch('/api/skills/execute', {
        errorToast: false,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skillId: 'skill-idea-sharpen',
          projectId: project.id,
          targetNodeId: node.id,
          autoAttach: false,
          modelEngine: activeEngine,
          modelName: sharpenAction.model?.modelName,
          input: {
            mode: 'refine',
            rawIdea: rawPitch,
            genre: project.projectIntent?.genre,
            targetDurationSec: project.targetDurationSec,
            existingIdea: ideaFields,
            targetField,
            ...(trimmedDirection ? { direction: trimmedDirection } : {}),
          },
        }),
      });
      const data = await res.json();
      if (epoch !== requestEpoch.current) return false;
      if (res.ok && data.result?.idea) {
        setIdeaFields(current => ({
          ...EMPTY_IDEA_FIELDS,
          ...data.result.idea,
          payoff: current.payoff,
          formatNotes: current.formatNotes,
        }));
        if (targetField === 'all') drafts.set(data.draftId);
        else drafts.add(data.draftId);
        if (data.project) onUpdateProject(data.project);
        if (targetField === 'all') setIdeaDirection('');
        toast.success(targetField === 'all' ? 'Refined Idea' : `Refined ${targetField}`);
        return true;
      } else {
        throw new Error(data.error || 'Could not refine idea.');
      }
    } catch (err: any) {
      if (epoch !== requestEpoch.current) return false;
      setSharpenError(err?.message || 'Could not refine idea.');
      return false;
    } finally {
      setIsRefining(false);
    }
  };

  const handleCopy = () => {
    const lines = [
      `PITCH:\n${promptText}`,
      ideaFields.logLine && `LOGLINE:\n${ideaFields.logLine}`,
      ideaFields.dramaticQuestion && `DRAMATIC QUESTION:\n${ideaFields.dramaticQuestion}`,
      ideaFields.protagonist.nameOrRole &&
        `PROTAGONIST: ${ideaFields.protagonist.nameOrRole} (Want: ${ideaFields.protagonist.want} | Flaw: ${ideaFields.protagonist.flaw})`,
      ideaFields.opposition && `OPPOSITION: ${ideaFields.opposition}`,
      ideaFields.stakes && `STAKES: ${ideaFields.stakes}`,
      ideaFields.payoff && `STORY PAYOFF: ${ideaFields.payoff}`,
      ideaFields.formatNotes && `FORMAT NOTES: ${ideaFields.formatNotes}`,
      `SCALE: ${ideaFields.scale}${ideaFields.endingFeel ? ` · ENDING: ${ideaFields.endingFeel}` : ''}`,
    ].filter(Boolean);
    navigator.clipboard.writeText(lines.join('\n\n'));
    setCopied(true);
    toast.success('Idea copied to clipboard');
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-surface text-text-primary select-none">
      {/* Sticky HUD Header & Tabs */}
      <div className="shrink-0 bg-surface border-b border-subtle">
        <div className="flex items-center justify-between px-4 pt-3.5 pb-2.5 border-b border-subtle">
          <div className="flex items-center gap-2">
            <div className="flex size-6 items-center justify-center rounded-md bg-card border border-subtle text-text-primary">
              <Lightbulb className="size-3.5" />
            </div>
            <span className="text-xs font-semibold text-text-primary">Idea</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleCopy}
              className="p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-card transition"
              title={copied ? 'Copied' : 'Copy Idea'}
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Clean Underline Tabs */}
        <div className="grid grid-cols-2">
          {(['pitch', 'details'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={cn(
                'py-2 text-xs font-medium border-b-2 -mb-px transition',
                activeTab === tab
                  ? 'border-text-primary text-text-primary'
                  : 'border-transparent text-text-muted hover:text-text-primary',
              )}
            >
              {tab === 'pitch'
                ? questions.length > 0
                  ? `Pitch & Q&A (${questions.length})`
                  : 'Pitch & Q&A'
                : 'Idea Details'}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3.5">
        {sharpenError && activeTab === 'details' && (
          <p role="alert" className="text-xs text-red-400">
            {sharpenError}
          </p>
        )}
        {activeTab === 'pitch' ? (
          questions.length > 0 ? (
            <IdeaQuestionsCard
              rawIdea={promptText}
              questions={questions}
              isLoadingNext={isLoadingNextQuestion}
              isSynthesizing={isSynthesizing}
              error={sharpenError}
              onRequestNextQuestion={handleRequestNextQuestion}
              onTruncateAfter={(idx) => setQuestions((prev) => prev.slice(0, idx + 1))}
              onComplete={handleCompleteQuestions}
              onCancel={() => {
                setQuestions([]);
                setQuestionIndex(0);
              }}
              currentIndex={questionIndex}
              onIndexChange={setQuestionIndex}
              compact
            />
          ) : (
            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-text-muted mb-1">
                  <span>Raw Pitch</span>
                  <span>{promptText.length} chars</span>
                </div>
                <textarea
                  value={promptText}
                  onChange={(e) => setPromptText(e.target.value)}
                  rows={5}
                  placeholder="Describe your raw film idea, character, or 'what if'..."
                  className="w-full p-2.5 rounded-xl bg-card border border-subtle text-xs text-text-primary leading-relaxed focus:border-text-primary focus:outline-none resize-none transition"
                />
                <p className="mt-1.5 text-[11px] text-text-muted leading-relaxed">
                  Original seed pitch. Use guided Q&amp;A below to populate or rebuild Idea Details.
                </p>
              </div>

              {sharpenError && (
                <p role="alert" className="text-xs text-red-400">
                  {sharpenError}
                </p>
              )}
            </div>
          )
        ) : (
          <IdeaFieldsEditor
            value={ideaFields}
            onChange={setIdeaFields}
            onRefineField={(field, dir) => handleRefineIdea(field, dir)}
            isRefining={isRefining}
            compact
          />
        )}
      </div>

      {/* Sticky Footer Bar */}
      <div className="shrink-0 px-4 py-3 border-t border-subtle bg-surface space-y-2">
        {activeTab === 'pitch' && questions.length > 0 && (
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={isLoadingNextQuestion || isSynthesizing}
              onClick={() => {
                setQuestions([]);
                setQuestionIndex(0);
              }}
              className="text-[11px] text-text-muted hover:text-text-primary transition disabled:opacity-50"
            >
              Cancel
            </button>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={isLoadingNextQuestion || isSynthesizing || questionIndex <= 0}
                onClick={() => setQuestionIndex((prev) => Math.max(0, prev - 1))}
                className="p-1.5 rounded-lg bg-card hover:bg-surface border border-subtle text-text-primary transition disabled:opacity-40"
                title="Previous question"
              >
                <ChevronLeft className="size-3.5" />
              </button>
              <span className="px-1.5 text-[11px] font-mono tabular-nums text-text-muted">
                {String(Math.min(questionIndex, questions.length - 1) + 1).padStart(2, '0')} /{' '}
                {String(Math.max(questions.length, 4)).padStart(2, '0')}
              </span>
              <button
                type="button"
                disabled={
                  isLoadingNextQuestion ||
                  isSynthesizing ||
                  questionIndex >= questions.length - 1
                }
                onClick={() =>
                  setQuestionIndex((prev) => Math.min(questions.length - 1, prev + 1))
                }
                className="p-1.5 rounded-lg bg-card hover:bg-surface border border-subtle text-text-primary transition disabled:opacity-40"
                title="Next question"
              >
                <ChevronRight className="size-3.5" />
              </button>
            </div>
          </div>
        )}
        {activeTab === 'pitch' && questions.length === 0 && (
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('details')}
              className="text-[11px] text-text-muted hover:text-text-primary transition"
            >
              Fill details manually
            </button>
            <AiActionButton
              action={sharpenAction}
              label={hasDetails ? 'Refine' : 'Sharpen Idea'}
              busyLabel="Analyzing…"
              busy={isLoadingQuestions}
              disabled={!promptText.trim()}
              size="sm"
              onClick={() => void handleStartSharpen()}
            />
          </div>
        )}
        {activeTab === 'details' && (
          <RefineBar
            prompt={ideaDirection}
            onPromptChange={setIdeaDirection}
            placeholder="Steer idea (e.g. 'Raise the stakes')..."
            onSubmit={() => void handleRefineIdea('all', ideaDirection)}
            running={isRefining}
            submitLabel="Refine"
            runningLabel="Refining…"
            aiAction={sharpenAction}
          />
        )}

        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-mono text-text-muted">
            {isDirty ? 'Unsaved changes' : isSaved ? '✓ Applied' : 'Up to date'}
          </span>
          {(isDirty || hasPendingIdeaRequest) && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={isSaving}
                onClick={handleCancelIdea}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-card hover:bg-surface border border-subtle text-[11px] font-mono text-text-muted hover:text-text-primary transition disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSaving || !isDirty}
                onClick={() => void handleSaveIdea()}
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
