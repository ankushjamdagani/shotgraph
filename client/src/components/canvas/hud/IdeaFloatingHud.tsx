import { ideaAnswers } from '../../../../../server/src/domain/idea';
import { MarkdownEditor, focusField } from '../../ui/markdown-editor';
import { effectiveBrief, targetRuntimeSec } from '../../../../../server/src/domain/creativeBrief';
import { useHudDraft } from '../graph/HudDraftContext';
import { apiFetch } from '../../../services/api';
import { useAppliedDrafts } from '../../../services/useSkillGeneration';
import React, { useRef, useState } from 'react';
import { VersionNode, FilmProject } from '../../../types.js';
import { Lightbulb, Copy, Check, Loader2, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { AiActionButton } from '../../ai/AiActionButton';
import { textModelEngine, useAiAction } from '../../ai/useAiAction';
import { toast } from '../../../services/toastService.js';
import {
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

type SharpenProposalField = 'pitch' | 'logLine' | 'dramaticQuestion' | 'payoff';

interface SharpenProposalItem {
  field: SharpenProposalField;
  label: string;
  before: string;
  after: string;
}

const PROPOSAL_LABELS: Record<SharpenProposalField, string> = {
  pitch: 'Pitch',
  logLine: 'Logline',
  dramaticQuestion: 'Dramatic Question',
  payoff: 'Ending Payoff',
};

function readIdeaFields(node: VersionNode): IdeaStructuredFields {
  return {
    pitch: node.artifacts?.pitch ?? node.prompt ?? '',
    logLine: node.artifacts?.logLine || node.artifacts?.textContent || '',
    dramaticQuestion: node.artifacts?.dramaticQuestion || '',
    payoff: node.artifacts?.payoff ?? '',
    formatNotes: node.artifacts?.formatNotes ?? '',
    tags: Array.isArray(node.artifacts?.tags) ? node.artifacts.tags : [],
  };
}

export const IdeaFloatingHud: React.FC<IdeaFloatingHudProps> = ({
  node,
  project,
  onUpdateProject,
}) => {
  const [ideaFields, setIdeaFields] = useState<IdeaStructuredFields>(() => readIdeaFields(node));
  const answers = ideaAnswers(node.artifacts?.ideaTurns);
  const knownIdea = ideaFields.logLine || answers ? { ...ideaFields, answers } : undefined;
  const sharpenAction = useAiAction(project, 'idea.sharpen', onUpdateProject);
  const activeEngine = textModelEngine(sharpenAction.model?.id);
  const hasDetails = Boolean(ideaFields.logLine || ideaFields.dramaticQuestion);
  const [activeTab, setActiveTab] = useState<'pitch' | 'details'>(() =>
    hasDetails ? 'details' : 'pitch',
  );
  const [questions, setQuestions] = useState<IdeaQuestion[]>([]);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [sharpenProposals, setSharpenProposals] = useState<SharpenProposalItem[]>([]);
  const [isLoadingQuestions, setIsLoadingQuestions] = useState(false);
  const [isLoadingNextQuestion, setIsLoadingNextQuestion] = useState(false);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [isRefining, setIsRefining] = useState(false);
  const [ideaDirection, setIdeaDirection] = useState('');
  const [sharpenError, setSharpenError] = useState('');
  const [copied, setCopied] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const drafts = useAppliedDrafts();

  const hasPendingIdeaRequest = isLoadingQuestions || isLoadingNextQuestion || isSynthesizing || isRefining;
  const isDirty = JSON.stringify(ideaFields) !== JSON.stringify(readIdeaFields(node));

  const handleSaveIdea = async () => {
    setIsSaving(true);
    try {
      const appliedDrafts = drafts.list();
      const res = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          artifacts: {
            pitch: ideaFields.pitch,
            logLine: ideaFields.logLine,
            dramaticQuestion: ideaFields.dramaticQuestion,
            payoff: ideaFields.payoff,
            formatNotes: ideaFields.formatNotes,
            tags: ideaFields.tags,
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
    setSharpenProposals([]);
    setSharpenError('');
    setIdeaFields(readIdeaFields(node));
  };

  useHudDraft(isDirty, handleSaveIdea);

  const handleStartSharpen = async () => {
    if (!sharpenAction.ready || !activeEngine) {
      toast.error(sharpenAction.unavailableReason || 'Choose a model first.');
      return;
    }
    if (!ideaFields.pitch.trim()) {
      toast.error('Enter your pitch first.');
      return;
    }
    const epoch = requestEpoch.current;
    setSharpenError('');
    setSharpenProposals([]);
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
            rawIdea: ideaFields.pitch.trim(),
            genre: effectiveBrief(project, node).genre,
            targetDurationSec: targetRuntimeSec(project, node),
            existingIdea: knownIdea,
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
            rawIdea: ideaFields.pitch.trim(),
            genre: effectiveBrief(project, node).genre,
            targetDurationSec: targetRuntimeSec(project, node),
            existingIdea: knownIdea,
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
            rawIdea: ideaFields.pitch.trim(),
            genre: effectiveBrief(project, node).genre,
            targetDurationSec: targetRuntimeSec(project, node),
            answers,
            existingIdea: knownIdea,
          },
        }),
      });
      const data = await res.json();
      if (epoch !== requestEpoch.current) return;
      if (res.ok && data.result?.idea) {
        const proposed = data.result.idea as Partial<Record<SharpenProposalField, string>>;
        const fields: SharpenProposalField[] = ['pitch', 'logLine', 'dramaticQuestion', 'payoff'];
        const proposals: SharpenProposalItem[] = fields
          .map((field) => {
            const after = typeof proposed[field] === 'string' ? proposed[field]!.trim() : '';
            const before = ideaFields[field].trim();
            if (!after || after === before) return null;
            return { field, label: PROPOSAL_LABELS[field], before, after };
          })
          .filter((item): item is SharpenProposalItem => Boolean(item));

        setSharpenProposals(proposals);
        drafts.set(data.draftId);
        if (data.project) onUpdateProject(data.project);
        setQuestions([]);
        setQuestionIndex(0);
        setActiveTab('pitch');
        toast.success(proposals.length > 0 ? 'Review sharpened proposals' : 'Idea sharpened');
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

  const acceptProposal = (field: SharpenProposalField) => {
    const item = sharpenProposals.find((p) => p.field === field);
    if (!item) return;
    setIdeaFields((prev) => ({ ...prev, [field]: item.after }));
    setSharpenProposals((prev) => prev.filter((p) => p.field !== field));
  };

  const rejectProposal = (field: SharpenProposalField) => {
    setSharpenProposals((prev) => prev.filter((p) => p.field !== field));
  };

  const acceptAllProposals = () => {
    if (sharpenProposals.length === 0) return;
    setIdeaFields((prev) => {
      const next = { ...prev };
      for (const item of sharpenProposals) {
        next[item.field] = item.after;
      }
      return next;
    });
    setSharpenProposals([]);
  };

  const handleRefineIdea = async (targetField: 'all' | IdeaRefineField, directionPrompt?: string): Promise<boolean> => {
    if (!sharpenAction.ready || !activeEngine) {
      toast.error(sharpenAction.unavailableReason || 'Choose a model first.');
      return false;
    }
    const rawPitch = ideaFields.pitch.trim() || ideaFields.logLine.trim();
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
            genre: effectiveBrief(project, node).genre,
            targetDurationSec: targetRuntimeSec(project, node),
            existingIdea: { ...ideaFields, answers },
            targetField,
            ...(trimmedDirection ? { direction: trimmedDirection } : {}),
          },
        }),
      });
      const data = await res.json();
      if (epoch !== requestEpoch.current) return false;
      if (res.ok && data.result?.idea) {
        const refined = data.result.idea as Partial<Record<SharpenProposalField, string>>;
        if (targetField === 'all') {
          setIdeaFields((current) => ({
            ...current,
            ...(typeof refined.pitch === 'string' && refined.pitch.trim() ? { pitch: refined.pitch.trim() } : {}),
            ...(typeof refined.logLine === 'string' && refined.logLine.trim() ? { logLine: refined.logLine.trim() } : {}),
            ...(typeof refined.dramaticQuestion === 'string' ? { dramaticQuestion: refined.dramaticQuestion.trim() } : {}),
            ...(typeof refined.payoff === 'string' ? { payoff: refined.payoff.trim() } : {}),
          }));
        } else {
          const nextValue = refined[targetField];
          if (typeof nextValue === 'string' && (nextValue.trim() || targetField === 'dramaticQuestion' || targetField === 'payoff')) {
            setIdeaFields((current) => ({ ...current, [targetField]: nextValue.trim() }));
          }
        }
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
      ideaFields.pitch && `PITCH:\n${ideaFields.pitch}`,
      ideaFields.logLine && `LOGLINE:\n${ideaFields.logLine}`,
      ideaFields.dramaticQuestion && `DRAMATIC QUESTION:\n${ideaFields.dramaticQuestion}`,
      ideaFields.payoff && `ENDING PAYOFF: ${ideaFields.payoff}`,
      ideaFields.formatNotes && `FORMAT NOTES: ${ideaFields.formatNotes}`,
      ideaFields.tags.length > 0 && `TAGS: ${ideaFields.tags.join(', ')}`,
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
              rawIdea={ideaFields.pitch}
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
                  <span aria-hidden="true" onClick={focusField('idea-pitch-input')}>Pitch</span>
                  <span>{ideaFields.pitch.length} chars</span>
                </div>
                <MarkdownEditor
                  id="idea-pitch-input"
                  label="Pitch"
                  value={ideaFields.pitch}
                  onChange={(pitch) => setIdeaFields((prev) => ({ ...prev, pitch }))}
                  rows={5}
                  placeholder="Describe your film idea, conflict, stakes, or 'what if'..."
                  className="max-h-60 overflow-y-auto rounded-xl border border-subtle bg-card p-2.5 text-xs leading-relaxed text-text-primary transition focus-within:border-text-primary"
                />
                <p className="mt-1.5 text-[11px] text-text-muted leading-relaxed">
                  Use Sharpen to answer conflict, stakes, and ending questions and review proposed updates.
                </p>
              </div>

              {answers && (
                <div className="space-y-2 rounded-xl border border-subtle p-3">
                  <dl aria-label="Answers" className="space-y-2 text-xs leading-relaxed">
                    {answers.map(({ question, answer }) => (
                      <div key={question}>
                        <dt className="text-text-muted">{question}</dt>
                        <dd className="text-text-primary">{answer}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="text-[11px] text-text-muted">Change these in Linear.</p>
                </div>
              )}

              {sharpenProposals.length > 0 && (
                <div className="space-y-2 rounded-xl border border-subtle bg-card/70 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-text-primary">
                      Sharpen proposals
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={acceptAllProposals}
                        className="px-2 py-0.5 rounded bg-surface border border-subtle text-[11px] text-text-primary hover:bg-card transition"
                      >
                        Accept all
                      </button>
                      <button
                        type="button"
                        onClick={() => setSharpenProposals([])}
                        className="px-2 py-0.5 rounded text-[11px] text-text-muted hover:text-text-primary transition"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                  <div className="space-y-2">
                    {sharpenProposals.map((item) => (
                      <div key={item.field} className="rounded-lg border border-subtle bg-surface p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-mono uppercase text-text-muted">
                            {item.label}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => acceptProposal(item.field)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-card border border-subtle text-[11px] text-text-primary hover:bg-surface transition"
                            >
                              <Check className="size-3" />
                              Accept
                            </button>
                            <button
                              type="button"
                              onClick={() => rejectProposal(item.field)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] text-text-muted hover:text-text-primary transition"
                            >
                              <X className="size-3" />
                              Reject
                            </button>
                          </div>
                        </div>
                        {item.before && (
                          <div className="text-[11px] text-text-muted line-through">
                            {item.before}
                          </div>
                        )}
                        <div className="text-xs text-text-primary leading-relaxed">
                          {item.after}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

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
              label={hasDetails ? 'Sharpen again' : 'Sharpen Idea'}
              busyLabel="Analyzing…"
              busy={isLoadingQuestions}
              disabled={!ideaFields.pitch.trim()}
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
