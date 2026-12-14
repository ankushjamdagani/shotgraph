import React, { useEffect, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Loader2, PenLine, RotateCcw, Sparkles, X } from 'lucide-react';
import type { IdeaProtagonist, IdeaScale } from '../../types';
import { cn } from '../ui/cn';
import { Button, IconButton, Input, Label, Textarea } from '../ui';
import { CopyCardButton } from '../ui/copy-card-button';

export interface IdeaQuestionOption {
  label: string;
  description: string;
  recommended?: boolean;
}

export interface IdeaQuestion {
  id: string;
  topic: 'protagonist' | 'opposition' | 'stakes' | 'endingFeel' | 'scale' | 'other';
  question: string;
  options: IdeaQuestionOption[];
}

export interface IdeaAnswer {
  question: string;
  topic?: string;
  answer: string;
  skipped?: boolean;
}

export interface IdeaStructuredFields {
  logLine: string;
  protagonist: IdeaProtagonist;
  opposition: string;
  stakes: string;
  dramaticQuestion: string;
  endingFeel: string;
  payoff?: string;
  formatNotes?: string;
  scale: IdeaScale;
}

export const EMPTY_IDEA_FIELDS: IdeaStructuredFields = {
  logLine: '',
  protagonist: { nameOrRole: '', want: '', flaw: '' },
  opposition: '',
  stakes: '',
  dramaticQuestion: '',
  endingFeel: '',
  scale: 'contained',
};

const SCALE_OPTIONS: Array<{ value: IdeaScale; label: string; hint: string }> = [
  { value: 'contained', label: 'Contained', hint: '1 location, 1–2 characters' },
  { value: 'multi_location', label: 'Multi-location', hint: '2–4 locations' },
  { value: 'expansive', label: 'Expansive', hint: 'World-building' },
];

const ENDING_FEEL_OPTIONS = ['hopeful', 'bittersweet', 'tragic', 'triumphant', 'ambiguous'];

interface IdeaQuestionsCardProps {
  rawIdea: string;
  questions: IdeaQuestion[];
  maxQuestions?: number;
  isLoadingNext?: boolean;
  isSynthesizing: boolean;
  error?: string;
  initialSelected?: Record<number, string>;
  initialCustom?: Record<number, string>;
  onAnswersStateChange?: (selected: Record<number, string>, custom: Record<number, string>) => void;
  onRequestNextQuestion?: (answersSoFar: IdeaAnswer[], fromIndex: number) => Promise<'next' | 'done' | 'error'>;
  onTruncateAfter?: (index: number) => void;
  hideApplyButton?: boolean;
  onComplete: (answers: IdeaAnswer[]) => void;
  onSkipRemaining?: () => void;
  onCancel?: () => void;
  compact?: boolean;
  currentIndex?: number;
  onIndexChange?: (index: number) => void;
}

export function collectIdeaAnswers(
  questions: IdeaQuestion[],
  selectedByIdx: Record<number, string>,
  customByIdx: Record<number, string>,
  includeSkipped = false,
): IdeaAnswer[] {
  const out: IdeaAnswer[] = [];
  questions.forEach((q, idx) => {
    const val = (customByIdx[idx]?.trim() || selectedByIdx[idx] || '').trim();
    if (val) {
      out.push({ question: q.question, topic: q.topic, answer: val });
    } else if (includeSkipped) {
      out.push({ question: q.question, topic: q.topic, answer: '(Skipped)', skipped: true });
    }
  });
  return out;
}

export const IdeaQuestionsCard: React.FC<IdeaQuestionsCardProps> = ({
  rawIdea: _rawIdea,
  questions,
  maxQuestions = 4,
  isLoadingNext = false,
  isSynthesizing,
  error,
  initialSelected,
  initialCustom,
  onAnswersStateChange,
  onRequestNextQuestion,
  onTruncateAfter,
  hideApplyButton = false,
  onComplete,
  onSkipRemaining,
  onCancel,
  compact = false,
  currentIndex,
  onIndexChange,
}) => {
  const [internalIndex, setInternalIndex] = useState(0);
  const index = currentIndex ?? internalIndex;
  const setIndex = (next: number | ((prev: number) => number)) => {
    const val = typeof next === 'function' ? next(index) : next;
    if (onIndexChange) onIndexChange(val);
    else setInternalIndex(val);
  };
  const [writing, setWriting] = useState(false);
  const [optionIdx, setOptionIdx] = useState(0);
  const [selectedByIdx, setSelectedByIdx] = useState<Record<number, string>>(
    () => initialSelected ?? {},
  );
  const [customByIdx, setCustomByIdx] = useState<Record<number, string>>(
    () => initialCustom ?? {},
  );

  const safeIndex = Math.min(index, Math.max(0, questions.length - 1));
  useEffect(() => {
    setOptionIdx(0);
    setWriting(false);
  }, [safeIndex]);
  const current = questions[safeIndex];
  if (!current) return null;

  const busy = isSynthesizing || isLoadingNext;
  const customText = customByIdx[safeIndex] ?? '';
  const selectedPreset = selectedByIdx[safeIndex] ?? '';
  const isAtLoadedEnd = safeIndex === questions.length - 1;
  const isLastPossible = safeIndex >= maxQuestions - 1;
  const totalLabel = Math.max(questions.length, maxQuestions);

  const updateCustom = (next: Record<number, string>) => {
    setCustomByIdx(next);
    onAnswersStateChange?.(selectedByIdx, next);
  };

  const getEffectiveAnswer = (sel: Record<number, string>, cust: Record<number, string>, idx: number) =>
    (cust[idx]?.trim() || sel[idx] || '').trim();

  const advanceWithAnswer = async (
    nextSel: Record<number, string>,
    nextCust: Record<number, string>,
    didChangeAnswer: boolean,
  ) => {
    if (busy) return;
    setWriting(false);

    // If user is revisiting an earlier question and didn't change their answer, step forward locally
    if (!isAtLoadedEnd && !didChangeAnswer) {
      setIndex(safeIndex + 1);
      return;
    }

    // If user changed an earlier answer, truncate stale downstream questions/answers
    if (!isAtLoadedEnd && didChangeAnswer) {
      const prunedSel: Record<number, string> = {};
      const prunedCust: Record<number, string> = {};
      for (let i = 0; i <= safeIndex; i++) {
        if (nextSel[i]) prunedSel[i] = nextSel[i];
        if (nextCust[i]) prunedCust[i] = nextCust[i];
      }
      setSelectedByIdx(prunedSel);
      setCustomByIdx(prunedCust);
      onAnswersStateChange?.(prunedSel, prunedCust);
      onTruncateAfter?.(safeIndex);
      nextSel = prunedSel;
      nextCust = prunedCust;
    }

    const sliceQuestions = questions.slice(0, safeIndex + 1);
    const answersWithSkips = collectIdeaAnswers(sliceQuestions, nextSel, nextCust, true);
    const finalAnswers = collectIdeaAnswers(sliceQuestions, nextSel, nextCust, false);

    if (isLastPossible) {
      onComplete(finalAnswers);
      return;
    }

    if (onRequestNextQuestion) {
      const outcome = await onRequestNextQuestion(answersWithSkips, safeIndex);
      if (outcome === 'next') {
        setIndex(safeIndex + 1);
      } else if (outcome === 'done') {
        onComplete(finalAnswers);
      }
      return;
    }

    if (isAtLoadedEnd) {
      if (!hideApplyButton) onComplete(finalAnswers);
      return;
    }
    setIndex((prev) => Math.min(questions.length - 1, prev + 1));
  };

  const handleSkip = () => {
    if (busy) return;
    const prevAnswer = getEffectiveAnswer(selectedByIdx, customByIdx, safeIndex);
    const nextSel = { ...selectedByIdx };
    const nextCust = { ...customByIdx };
    delete nextSel[safeIndex];
    delete nextCust[safeIndex];
    setSelectedByIdx(nextSel);
    setCustomByIdx(nextCust);
    onAnswersStateChange?.(nextSel, nextCust);
    void advanceWithAnswer(nextSel, nextCust, prevAnswer !== '');
  };

  if (compact) {
    return (
      <div className="space-y-3">
        {/* Question */}
        <p className="text-sm font-medium text-text-primary leading-relaxed">
          {current.question}
        </p>

        {/* Single Option Card with Full-Height Edge Controls */}
        {!writing ? (() => {
          const opts = current.options.slice(0, 4);
          const safeOptionIdx = Math.min(optionIdx, Math.max(0, opts.length - 1));
          const opt = opts[safeOptionIdx];
          if (!opt) return null;
          const isSelected = !customText.trim() && selectedPreset === opt.label;
          return (
            <div
              className={cn(
                'flex items-stretch rounded-xl border overflow-hidden transition',
                isSelected
                  ? 'border-text-primary bg-card'
                  : 'border-subtle bg-card/70 hover:border-text-muted/70 hover:bg-card',
                isLoadingNext && 'opacity-60 pointer-events-none',
              )}
            >
              <button
                type="button"
                disabled={busy || opts.length <= 1}
                onClick={() => setOptionIdx((prev) => (prev - 1 + opts.length) % opts.length)}
                className="w-7 shrink-0 flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface/60 transition disabled:opacity-30"
                title="Previous option"
              >
                <ChevronLeft className="size-3.5" />
              </button>

              <button
                key={opt.label}
                type="button"
                disabled={busy}
                onClick={() => {
                  const prevAnswer = getEffectiveAnswer(selectedByIdx, customByIdx, safeIndex);
                  const nextCustom = { ...customByIdx, [safeIndex]: '' };
                  const nextSel = { ...selectedByIdx, [safeIndex]: opt.label };
                  setCustomByIdx(nextCustom);
                  setSelectedByIdx(nextSel);
                  onAnswersStateChange?.(nextSel, nextCustom);
                  void advanceWithAnswer(nextSel, nextCustom, prevAnswer !== opt.label);
                }}
                className="flex-1 min-w-0 py-3.5 px-1.5 text-left flex flex-col justify-center gap-1.5 cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-medium text-text-primary leading-snug">
                    {opt.label}
                  </p>
                  {isSelected && <Check className="size-4 shrink-0 text-text-primary mt-0.5" />}
                </div>
                {opt.description && (
                  <p className="text-xs text-text-muted leading-relaxed">
                    {opt.description}
                  </p>
                )}
              </button>

              <button
                type="button"
                disabled={busy || opts.length <= 1}
                onClick={() => setOptionIdx((prev) => (prev + 1) % opts.length)}
                className="w-7 shrink-0 flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface/60 transition disabled:opacity-30"
                title="Next option"
              >
                <ChevronRight className="size-3.5" />
              </button>
            </div>
          );
        })() : (
          <div className="space-y-2">
            <textarea
              id={`idea-custom-answer-${safeIndex}`}
              rows={2}
              value={customText}
              disabled={busy}
              onChange={(e) => updateCustom({ ...customByIdx, [safeIndex]: e.target.value })}
              placeholder="Write your own answer..."
              autoFocus
              className="w-full p-2.5 rounded-xl bg-card border border-subtle text-xs text-text-primary placeholder:text-text-muted leading-relaxed focus:border-text-primary focus:outline-none resize-none transition"
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={!customText.trim() || busy}
                onClick={() => {
                  const prevSelected = selectedByIdx[safeIndex] ?? '';
                  const nextSel = { ...selectedByIdx };
                  delete nextSel[safeIndex];
                  setSelectedByIdx(nextSel);
                  onAnswersStateChange?.(nextSel, customByIdx);
                  void advanceWithAnswer(nextSel, customByIdx, prevSelected !== '' || customText.trim().length > 0);
                }}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-card hover:bg-surface border border-subtle text-[11px] font-mono text-text-primary transition disabled:opacity-50"
              >
                <Check className="size-3" />
                <span>Use answer</span>
              </button>
            </div>
          </div>
        )}

        {(isLoadingNext || isSynthesizing) && (
          <div role="status" className="flex items-center gap-2 text-xs text-text-muted">
            <Loader2 className="size-3.5 animate-spin" />
            <span>{isSynthesizing ? 'Updating Idea Details…' : 'Shaping next question…'}</span>
          </div>
        )}

        {error && (
          <p role="alert" className="text-xs text-red-400">
            {error}
          </p>
        )}

        {/* Compact Footer Controls */}
        <div className="flex items-center justify-between pt-0.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => setWriting(!writing)}
            className="flex items-center gap-1.5 text-xs text-text-muted hover:text-text-primary transition disabled:opacity-50"
          >
            <PenLine className="size-3.5" />
            <span>{writing ? 'Back to options' : 'Write own answer'}</span>
          </button>
          <button
            type="button"
            onClick={handleSkip}
            disabled={busy}
            className="text-xs text-text-muted hover:text-text-primary transition disabled:opacity-50"
          >
            Skip
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Question as the main Step Title */}
      <div className="text-center space-y-2">
        <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl text-text-primary leading-tight">
          {current.question}
        </h2>
        {onCancel && (
          <div>
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="text-xs text-text-muted hover:text-text-primary transition disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        )}
      </div>

      {/* 2-Column Editorial Option Tiles (hidden while writing custom answer, just like StoryDeck) */}
      {!writing && (
        <div className={cn('grid grid-cols-1 sm:grid-cols-2 gap-4 transition-opacity', isLoadingNext && 'opacity-60 pointer-events-none')}>
          {current.options.slice(0, 4).map((opt, optIdx) => {
            const isSelected = !customText.trim() && selectedPreset === opt.label;
            const copyText = opt.description ? `${opt.label}\n${opt.description}` : opt.label;
            return (
              <div key={opt.label} className="group relative">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    const prevAnswer = getEffectiveAnswer(selectedByIdx, customByIdx, safeIndex);
                    const nextCustom = { ...customByIdx, [safeIndex]: '' };
                    const nextSel = { ...selectedByIdx, [safeIndex]: opt.label };
                    setCustomByIdx(nextCustom);
                    setSelectedByIdx(nextSel);
                    onAnswersStateChange?.(nextSel, nextCustom);
                    void advanceWithAnswer(nextSel, nextCustom, prevAnswer !== opt.label);
                  }}
                  className={cn(
                    'flex h-full w-full flex-col justify-between rounded-thumbnail border p-5 text-left transition',
                    isSelected
                      ? 'border-text-primary bg-card ring-1 ring-text-primary/20'
                      : 'border-subtle bg-card/60 hover:border-text-muted/70 hover:bg-card',
                  )}
                >
                  <div className="space-y-2 pr-6">
                    <div className="flex items-center justify-between text-xs text-text-muted font-mono">
                      <span>{String(optIdx + 1).padStart(2, '0')}</span>
                      {isSelected && <Check className="size-4 text-text-primary" />}
                    </div>
                    <p className="text-base font-semibold leading-snug text-text-primary">
                      {opt.label}
                    </p>
                    {opt.description && (
                      <p className="text-sm leading-relaxed text-text-muted">
                        {opt.description}
                      </p>
                    )}
                  </div>
                </button>
                <CopyCardButton
                  text={copyText}
                  label={`Copy option: ${opt.label}`}
                  className="absolute bottom-3 right-3 group-hover:opacity-100"
                />
              </div>
            );
          })}
        </div>
      )}

      {isLoadingNext && (
        <div role="status" className="flex items-center justify-center gap-2 text-xs text-text-muted">
          <Loader2 className="size-3.5 animate-spin" />
          <span>Shaping next question from your choice…</span>
        </div>
      )}

      {/* Navigation row (matching StoryDeck: Prev | count | Next) */}
      <div className="flex items-center justify-between gap-3">
        <div className="w-9 flex justify-start">
          {safeIndex > 0 && (
            <IconButton
              label="Previous question"
              disabled={busy}
              onClick={() => {
                setWriting(false);
                setIndex((prev) => Math.max(0, prev - 1));
              }}
            >
              <ChevronLeft />
            </IconButton>
          )}
        </div>

        <p aria-live="polite" className="text-xs font-mono tabular-nums text-text-muted">
          {String(safeIndex + 1).padStart(2, '0')} / {String(totalLabel).padStart(2, '0')}
        </p>

        <div className="w-9 flex justify-end">
          {!isAtLoadedEnd && (
            <IconButton
              label="Next question"
              disabled={busy}
              onClick={() => {
                const curAnswer = getEffectiveAnswer(selectedByIdx, customByIdx, safeIndex);
                void advanceWithAnswer(selectedByIdx, customByIdx, curAnswer === '');
              }}
            >
              <ChevronRight />
            </IconButton>
          )}
        </div>
      </div>

      {/* Manual Prompt UI (matching StoryDeck) + Skip question on right */}
      <div className="space-y-3 pt-1">
        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="quiet"
            disabled={busy}
            onClick={() => setWriting(!writing)}
            aria-expanded={writing}
          >
            <PenLine />
            {writing ? 'Back to options' : 'Or write your own answer'}
          </Button>

          <Button
            type="button"
            variant="quiet"
            onClick={handleSkip}
            disabled={busy}
          >
            {isLoadingNext ? (
              <>
                <Loader2 className="size-3.5 mr-1.5 animate-spin" />
                Loading next…
              </>
            ) : (
              'Skip question'
            )}
          </Button>
        </div>

        {isLoadingNext && (
          <div
            role="status"
            className="flex items-center justify-between gap-3 rounded-xl border border-subtle bg-card/70 px-3.5 py-2.5 text-xs text-text-muted"
          >
            <span className="inline-flex items-center gap-2">
              <Loader2 className="size-3.5 animate-spin text-text-primary" />
              <span>Preparing next question…</span>
            </span>
            {onSkipRemaining && (
              <button
                type="button"
                onClick={onSkipRemaining}
                className="font-medium text-text-primary hover:underline"
              >
                Skip remaining & continue
              </button>
            )}
          </div>
        )}

        {writing && (
          <div className="space-y-3">
            <Label htmlFor={`idea-custom-answer-${safeIndex}`} className="block">
              Your answer
            </Label>
            <Textarea
              id={`idea-custom-answer-${safeIndex}`}
              rows={3}
              value={customText}
              disabled={busy}
              onChange={(e) => updateCustom({ ...customByIdx, [safeIndex]: e.target.value })}
              placeholder="Write your own direction for this question..."
              autoFocus
            />
            <Button
              type="button"
              variant="secondary"
              disabled={!customText.trim() || busy}
              onClick={() => {
                const prevSelected = selectedByIdx[safeIndex] ?? '';
                const nextSel = { ...selectedByIdx };
                delete nextSel[safeIndex];
                setSelectedByIdx(nextSel);
                onAnswersStateChange?.(nextSel, customByIdx);
                void advanceWithAnswer(nextSel, customByIdx, prevSelected !== '' || customText.trim().length > 0);
              }}
            >
              Use my answer
            </Button>
          </div>
        )}
      </div>

      {error && (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      )}

      {!hideApplyButton && isAtLoadedEnd && !onRequestNextQuestion && (
        <div className="flex justify-end pt-1">
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={busy}
            onClick={() => onComplete(collectIdeaAnswers(questions, selectedByIdx, customByIdx, false))}
          >
            {isSynthesizing ? (
              <>
                <Loader2 className="size-3.5 mr-1.5 animate-spin" />
                Synthesizing…
              </>
            ) : (
              <>
                <Sparkles className="size-3.5 mr-1.5" />
                Apply Answers
              </>
            )}
          </Button>
        </div>
      )}
    </div>
  );
};

export type IdeaRefineField = 'logLine' | 'dramaticQuestion' | 'protagonist' | 'opposition' | 'stakes';

interface IdeaFieldsEditorProps {
  value: IdeaStructuredFields;
  onChange: (next: IdeaStructuredFields) => void;
  onResharpen?: () => void;
  onRefineField?: (field: IdeaRefineField, direction: string) => Promise<boolean | void> | boolean | void;
  isRefining?: boolean;
  compact?: boolean;
}

export const IdeaFieldsEditor: React.FC<IdeaFieldsEditorProps> = ({
  value,
  onChange,
  onResharpen,
  onRefineField,
  isRefining = false,
  compact = false,
}) => {
  const [activeField, setActiveField] = useState<IdeaRefineField | null>(null);
  const [fieldPrompt, setFieldPrompt] = useState('');

  const update = (patch: Partial<IdeaStructuredFields>) =>
    onChange({ ...value, ...patch });

  const updateProtagonist = (patch: Partial<IdeaProtagonist>) =>
    onChange({ ...value, protagonist: { ...value.protagonist, ...patch } });

  const submitFieldRefine = async (field: IdeaRefineField) => {
    if (!onRefineField) return;
    const ok = await onRefineField(field, fieldPrompt);
    if (ok !== false) {
      setActiveField(null);
      setFieldPrompt('');
    }
  };

  const compactLabelClass = 'block text-[10px] font-mono uppercase text-text-muted';
  const compactInputClass =
    'w-full px-2.5 py-1.5 rounded-lg bg-card border border-subtle text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none transition';
  const compactTextareaClass =
    'w-full p-2.5 rounded-xl bg-card border border-subtle text-xs text-text-primary placeholder:text-text-muted leading-relaxed focus:border-text-primary focus:outline-none resize-none transition';

  const renderFieldHeader = (
    field: IdeaRefineField,
    label: string,
    htmlFor?: string,
    extra?: React.ReactNode,
  ) => {
    const isOpen = activeField === field;
    return (
      <div className="mb-1 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label
            htmlFor={htmlFor}
            className={compact ? compactLabelClass : 'text-xs font-mono uppercase tracking-wider text-text-muted'}
          >
            {label}
          </Label>
          <div className="flex items-center gap-1.5">
            {extra}
            {onRefineField && (
              <button
                type="button"
                disabled={isRefining}
                onClick={() => {
                  setActiveField(isOpen ? null : field);
                  setFieldPrompt('');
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
            )}
          </div>
        </div>
        {isOpen && (
          <div className="relative flex items-center">
            <input
              type="text"
              autoFocus
              disabled={isRefining}
              value={fieldPrompt}
              onChange={(e) => setFieldPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !isRefining) {
                  e.preventDefault();
                  void submitFieldRefine(field);
                } else if (e.key === 'Escape') {
                  setActiveField(null);
                  setFieldPrompt('');
                }
              }}
              placeholder={`How should ${label.toLowerCase()} change?`}
              className="w-full pl-2.5 pr-14 py-1.5 rounded-lg bg-card border border-subtle text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none transition"
            />
            <div className="absolute right-1.5 flex items-center gap-0.5">
              <button
                type="button"
                disabled={isRefining}
                onClick={() => void submitFieldRefine(field)}
                className="p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-surface transition disabled:opacity-50"
                title={`Apply ${label} refinement`}
              >
                {isRefining ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveField(null);
                  setFieldPrompt('');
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
    <div className={cn(compact ? 'space-y-3 text-xs' : 'space-y-6 text-sm')}>
      {/* Section 1: Premise */}
      <div className={compact ? 'space-y-3' : 'space-y-4'}>
        <div>
          {renderFieldHeader(
            'logLine',
            'Logline',
            'idea-logline',
            onResharpen && (
              <Button type="button" variant="quiet" size="sm" onClick={onResharpen}>
                <RotateCcw className="size-3 mr-1" />
                Re-sharpen
              </Button>
            ),
          )}
          {compact ? (
            <textarea
              id="idea-logline"
              rows={2}
              disabled={isRefining}
              value={value.logLine}
              onChange={(e) => update({ logLine: e.target.value })}
              placeholder="1–2 sentences: Who wants what, what's in the way, and what's at stake."
              className={compactTextareaClass}
            />
          ) : (
            <Textarea
              id="idea-logline"
              rows={3}
              value={value.logLine}
              onChange={(e) => update({ logLine: e.target.value })}
              placeholder="1–2 sentences: Who wants what, what's in the way, and what's at stake."
            />
          )}
        </div>

        <div>
          {renderFieldHeader('dramaticQuestion', 'Dramatic Question', 'idea-dramatic-question')}
          {compact ? (
            <input
              id="idea-dramatic-question"
              type="text"
              disabled={isRefining}
              value={value.dramaticQuestion}
              onChange={(e) => update({ dramaticQuestion: e.target.value })}
              placeholder="Will she risk rescue to answer the signal?"
              className={compactInputClass}
            />
          ) : (
            <Input
              id="idea-dramatic-question"
              type="text"
              value={value.dramaticQuestion}
              onChange={(e) => update({ dramaticQuestion: e.target.value })}
              placeholder="Will she risk rescue to answer the signal?"
            />
          )}
        </div>
      </div>

      {/* Section 2: Character & Conflict */}
      <div className={cn(compact ? 'space-y-3' : 'space-y-4 border-t border-subtle pt-5')}>
        {!compact && (
          <span className="block text-xs font-mono uppercase tracking-wider text-text-muted">
            Character & Conflict
          </span>
        )}
        <div className={cn('grid gap-2.5', compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-3')}>
          <div>
            {renderFieldHeader('protagonist', 'Protagonist', 'idea-protagonist')}
            {compact ? (
              <input
                id="idea-protagonist"
                type="text"
                disabled={isRefining}
                value={value.protagonist.nameOrRole}
                onChange={(e) => updateProtagonist({ nameOrRole: e.target.value })}
                placeholder="Who (e.g. Mara, relay operator)"
                className={compactInputClass}
              />
            ) : (
              <Input
                id="idea-protagonist"
                type="text"
                value={value.protagonist.nameOrRole}
                onChange={(e) => updateProtagonist({ nameOrRole: e.target.value })}
                placeholder="Who (e.g. Mara, relay operator)"
              />
            )}
          </div>
          <div>
            <Label htmlFor="idea-want" className={cn(compact ? compactLabelClass : 'block text-xs text-text-muted', 'mb-1')}>Want</Label>
            {compact ? (
              <input
                id="idea-want"
                type="text"
                disabled={isRefining}
                value={value.protagonist.want}
                onChange={(e) => updateProtagonist({ want: e.target.value })}
                placeholder="Tangible external goal"
                className={compactInputClass}
              />
            ) : (
              <Input
                id="idea-want"
                type="text"
                value={value.protagonist.want}
                onChange={(e) => updateProtagonist({ want: e.target.value })}
                placeholder="Tangible external goal"
              />
            )}
          </div>
          <div>
            <Label htmlFor="idea-flaw" className={cn(compact ? compactLabelClass : 'block text-xs text-text-muted', 'mb-1')}>Flaw</Label>
            {compact ? (
              <input
                id="idea-flaw"
                type="text"
                disabled={isRefining}
                value={value.protagonist.flaw}
                onChange={(e) => updateProtagonist({ flaw: e.target.value })}
                placeholder="Internal blindspot or habit"
                className={compactInputClass}
              />
            ) : (
              <Input
                id="idea-flaw"
                type="text"
                value={value.protagonist.flaw}
                onChange={(e) => updateProtagonist({ flaw: e.target.value })}
                placeholder="Internal blindspot or habit"
              />
            )}
          </div>
        </div>
        <div className={cn('grid gap-2.5', compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2')}>
          <div>
            {renderFieldHeader('opposition', 'Opposition', 'idea-opposition')}
            {compact ? (
              <input
                id="idea-opposition"
                type="text"
                disabled={isRefining}
                value={value.opposition}
                onChange={(e) => update({ opposition: e.target.value })}
                placeholder="Who or what pushes back"
                className={compactInputClass}
              />
            ) : (
              <Input
                id="idea-opposition"
                type="text"
                value={value.opposition}
                onChange={(e) => update({ opposition: e.target.value })}
                placeholder="Who or what pushes back"
              />
            )}
          </div>
          <div>
            {renderFieldHeader('stakes', 'Stakes', 'idea-stakes')}
            {compact ? (
              <input
                id="idea-stakes"
                type="text"
                disabled={isRefining}
                value={value.stakes}
                onChange={(e) => update({ stakes: e.target.value })}
                placeholder="What they lose if they fail"
                className={compactInputClass}
              />
            ) : (
              <Input
                id="idea-stakes"
                type="text"
                value={value.stakes}
                onChange={(e) => update({ stakes: e.target.value })}
                placeholder="What they lose if they fail"
              />
            )}
          </div>
        </div>
      </div>

      {compact && (
        <div className="grid gap-2.5">
          <div>
            <Label htmlFor="idea-payoff" className={compactLabelClass}>Story payoff</Label>
            <textarea
              id="idea-payoff"
              rows={3}
              value={value.payoff ?? ''}
              onChange={event => update({ payoff: event.target.value })}
              className={compactTextareaClass}
            />
          </div>
          <div>
            <Label htmlFor="idea-format-notes" className={compactLabelClass}>Format notes</Label>
            <textarea
              id="idea-format-notes"
              rows={3}
              value={value.formatNotes ?? ''}
              onChange={event => update({ formatNotes: event.target.value })}
              className={compactTextareaClass}
            />
          </div>
        </div>
      )}

      {/* Section 3: Ending & Scale */}
      <div className={cn('grid gap-5', compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2 border-t border-subtle pt-5')}>
        <div className="space-y-2">
          <Label htmlFor="idea-ending-feel" className="block text-xs font-mono uppercase tracking-wider text-text-muted">
            Ending Feel
          </Label>
          <div className="flex flex-wrap gap-1.5">
            {ENDING_FEEL_OPTIONS.map((opt) => {
              const active = value.endingFeel.toLowerCase() === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => update({ endingFeel: opt })}
                  className={cn(
                    'rounded-md border px-2.5 py-1 text-xs capitalize transition',
                    active
                      ? 'border-text-primary bg-card text-text-primary font-medium'
                      : 'border-subtle bg-transparent text-text-muted hover:text-text-primary',
                  )}
                >
                  {opt}
                </button>
              );
            })}
          </div>
          <Input
            id="idea-ending-feel"
            type="text"
            value={value.endingFeel}
            onChange={(e) => update({ endingFeel: e.target.value })}
            placeholder="Or type a custom ending feel..."
          />
        </div>

        <div className="space-y-2">
          <span className="block text-xs font-mono uppercase tracking-wider text-text-muted">
            Production Scale
          </span>
          <div className="grid grid-cols-3 gap-2">
            {SCALE_OPTIONS.map((opt) => {
              const active = value.scale === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => update({ scale: opt.value })}
                  className={cn(
                    'rounded-thumbnail border p-2.5 text-left transition',
                    active
                      ? 'border-text-primary bg-card text-text-primary'
                      : 'border-subtle bg-transparent text-text-muted hover:text-text-primary hover:bg-card/50',
                  )}
                >
                  <div className="text-xs font-medium truncate">{opt.label}</div>
                  {!compact && (
                    <div className="mt-1 text-[11px] text-text-muted leading-tight">
                      {opt.hint}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
