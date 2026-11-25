import React, { useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Loader2, PenLine, RotateCcw, Sparkles } from 'lucide-react';
import type { IdeaProtagonist, IdeaScale } from '../../types';
import { cn } from '../ui/cn';
import { Button, IconButton, Input, Label, Textarea } from '../ui';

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
}

export interface IdeaStructuredFields {
  logLine: string;
  protagonist: IdeaProtagonist;
  opposition: string;
  stakes: string;
  dramaticQuestion: string;
  endingFeel: string;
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
  isSynthesizing: boolean;
  error?: string;
  initialSelected?: Record<number, string>;
  initialCustom?: Record<number, string>;
  onAnswersStateChange?: (selected: Record<number, string>, custom: Record<number, string>) => void;
  hideApplyButton?: boolean;
  onComplete: (answers: IdeaAnswer[]) => void;
  onCancel?: () => void;
}

export function collectIdeaAnswers(
  questions: IdeaQuestion[],
  selectedByIdx: Record<number, string>,
  customByIdx: Record<number, string>,
): IdeaAnswer[] {
  const out: IdeaAnswer[] = [];
  questions.forEach((q, idx) => {
    const val = (customByIdx[idx]?.trim() || selectedByIdx[idx] || '').trim();
    if (val) {
      out.push({ question: q.question, topic: q.topic, answer: val });
    }
  });
  return out;
}

export const IdeaQuestionsCard: React.FC<IdeaQuestionsCardProps> = ({
  rawIdea: _rawIdea,
  questions,
  isSynthesizing,
  error,
  initialSelected,
  initialCustom,
  onAnswersStateChange,
  hideApplyButton = false,
  onComplete,
  onCancel,
}) => {
  const [index, setIndex] = useState(0);
  const [writing, setWriting] = useState(false);
  const [selectedByIdx, setSelectedByIdx] = useState<Record<number, string>>(
    () => initialSelected ?? {},
  );
  const [customByIdx, setCustomByIdx] = useState<Record<number, string>>(
    () => initialCustom ?? {},
  );

  const current = questions[index];
  if (!current) return null;

  const customText = customByIdx[index] ?? '';
  const selectedPreset = selectedByIdx[index] ?? '';
  const isLast = index === questions.length - 1;

  const updateCustom = (next: Record<number, string>) => {
    setCustomByIdx(next);
    onAnswersStateChange?.(selectedByIdx, next);
  };

  const handleNext = (overrideSelected?: Record<number, string>, overrideCustom?: Record<number, string>) => {
    if (isSynthesizing) return;
    setWriting(false);
    if (isLast) {
      if (!hideApplyButton) {
        onComplete(collectIdeaAnswers(questions, overrideSelected ?? selectedByIdx, overrideCustom ?? customByIdx));
      }
      return;
    }
    setIndex((prev) => Math.min(questions.length - 1, prev + 1));
  };

  const handleSkip = () => {
    if (isSynthesizing) return;
    setWriting(false);
    const nextSel = { ...selectedByIdx };
    const nextCust = { ...customByIdx };
    delete nextSel[index];
    delete nextCust[index];
    setSelectedByIdx(nextSel);
    setCustomByIdx(nextCust);
    onAnswersStateChange?.(nextSel, nextCust);
    if (isLast) {
      if (!hideApplyButton) onComplete(collectIdeaAnswers(questions, nextSel, nextCust));
      return;
    }
    setIndex((prev) => Math.min(questions.length - 1, prev + 1));
  };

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
              disabled={isSynthesizing}
              className="text-xs text-text-muted hover:text-text-primary transition disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        )}
      </div>

      {/* 2-Column Editorial Option Tiles (hidden while writing custom answer, just like StoryDeck) */}
      {!writing && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {current.options.slice(0, 4).map((opt, optIdx) => {
            const isSelected = !customText.trim() && selectedPreset === opt.label;
            return (
              <button
                key={opt.label}
                type="button"
                disabled={isSynthesizing}
                onClick={() => {
                  const nextCustom = { ...customByIdx, [index]: '' };
                  const nextSel = { ...selectedByIdx, [index]: opt.label };
                  setCustomByIdx(nextCustom);
                  setSelectedByIdx(nextSel);
                  onAnswersStateChange?.(nextSel, nextCustom);
                  handleNext(nextSel, nextCustom);
                }}
                className={cn(
                  'group flex flex-col justify-between rounded-thumbnail border p-5 text-left transition',
                  isSelected
                    ? 'border-text-primary bg-card ring-1 ring-text-primary/20'
                    : 'border-subtle bg-card/60 hover:border-text-muted/70 hover:bg-card',
                )}
              >
                <div className="space-y-2">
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
            );
          })}
        </div>
      )}

      {/* Navigation row (matching StoryDeck: Prev | count | Next) */}
      <div className="flex items-center justify-between gap-3">
        <div className="w-9 flex justify-start">
          {index > 0 && (
            <IconButton
              label="Previous question"
              disabled={isSynthesizing}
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
          {String(index + 1).padStart(2, '0')} / {String(questions.length).padStart(2, '0')}
        </p>

        <div className="w-9 flex justify-end">
          {!isLast && (
            <IconButton
              label="Next question"
              disabled={isSynthesizing}
              onClick={() => handleNext()}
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
            disabled={isSynthesizing}
          >
            Skip question
          </Button>
        </div>

        {writing && (
          <div className="space-y-3">
            <Label htmlFor={`idea-custom-answer-${index}`} className="block">
              Your answer
            </Label>
            <Textarea
              id={`idea-custom-answer-${index}`}
              rows={3}
              value={customText}
              disabled={isSynthesizing}
              onChange={(e) => updateCustom({ ...customByIdx, [index]: e.target.value })}
              placeholder="Write your own direction for this question..."
              autoFocus
            />
            <Button
              type="button"
              variant="secondary"
              disabled={!customText.trim() || isSynthesizing}
              onClick={() => {
                const nextSel = { ...selectedByIdx };
                delete nextSel[index];
                setSelectedByIdx(nextSel);
                onAnswersStateChange?.(nextSel, customByIdx);
                handleNext(nextSel, customByIdx);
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

      {!hideApplyButton && isLast && (
        <div className="flex justify-end pt-1">
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={isSynthesizing}
            onClick={() => handleNext()}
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

interface IdeaFieldsEditorProps {
  value: IdeaStructuredFields;
  onChange: (next: IdeaStructuredFields) => void;
  onResharpen?: () => void;
  compact?: boolean;
}

export const IdeaFieldsEditor: React.FC<IdeaFieldsEditorProps> = ({
  value,
  onChange,
  onResharpen,
  compact = false,
}) => {
  const update = (patch: Partial<IdeaStructuredFields>) =>
    onChange({ ...value, ...patch });

  const updateProtagonist = (patch: Partial<IdeaProtagonist>) =>
    onChange({ ...value, protagonist: { ...value.protagonist, ...patch } });

  return (
    <div className={cn(compact ? 'space-y-3 text-xs' : 'space-y-6 text-sm')}>
      {/* Section 1: Premise */}
      <div className="space-y-4">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="idea-logline" className="text-xs font-mono uppercase tracking-wider text-text-muted">
              Logline
            </Label>
            {onResharpen && (
              <Button type="button" variant="quiet" size="sm" onClick={onResharpen}>
                <RotateCcw className="size-3.5 mr-1" />
                Re-sharpen
              </Button>
            )}
          </div>
          <Textarea
            id="idea-logline"
            rows={compact ? 2 : 3}
            value={value.logLine}
            onChange={(e) => update({ logLine: e.target.value })}
            placeholder="1–2 sentences: Who wants what, what's in the way, and what's at stake."
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="idea-dramatic-question" className="block text-xs font-mono uppercase tracking-wider text-text-muted">
            Dramatic Question
          </Label>
          <Input
            id="idea-dramatic-question"
            type="text"
            value={value.dramaticQuestion}
            onChange={(e) => update({ dramaticQuestion: e.target.value })}
            placeholder="Will she risk rescue to answer the signal?"
          />
        </div>
      </div>

      {/* Section 2: Character & Conflict */}
      <div className={cn('space-y-4', !compact && 'border-t border-subtle pt-5')}>
        <span className="block text-xs font-mono uppercase tracking-wider text-text-muted">
          Character & Conflict
        </span>
        <div className={cn('grid gap-3', compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-3')}>
          <div className="space-y-1.5">
            <Label htmlFor="idea-protagonist" className="block text-xs text-text-muted">Protagonist</Label>
            <Input
              id="idea-protagonist"
              type="text"
              value={value.protagonist.nameOrRole}
              onChange={(e) => updateProtagonist({ nameOrRole: e.target.value })}
              placeholder="Who (e.g. Mara, relay operator)"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="idea-want" className="block text-xs text-text-muted">Want</Label>
            <Input
              id="idea-want"
              type="text"
              value={value.protagonist.want}
              onChange={(e) => updateProtagonist({ want: e.target.value })}
              placeholder="Tangible external goal"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="idea-flaw" className="block text-xs text-text-muted">Flaw</Label>
            <Input
              id="idea-flaw"
              type="text"
              value={value.protagonist.flaw}
              onChange={(e) => updateProtagonist({ flaw: e.target.value })}
              placeholder="Internal blindspot or habit"
            />
          </div>
        </div>
        <div className={cn('grid gap-3', compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2')}>
          <div className="space-y-1.5">
            <Label htmlFor="idea-opposition" className="block text-xs text-text-muted">Opposition</Label>
            <Input
              id="idea-opposition"
              type="text"
              value={value.opposition}
              onChange={(e) => update({ opposition: e.target.value })}
              placeholder="Who or what pushes back"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="idea-stakes" className="block text-xs text-text-muted">Stakes</Label>
            <Input
              id="idea-stakes"
              type="text"
              value={value.stakes}
              onChange={(e) => update({ stakes: e.target.value })}
              placeholder="What they lose if they fail"
            />
          </div>
        </div>
      </div>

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
