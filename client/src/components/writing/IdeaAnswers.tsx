import { useState } from 'react';
import { ArrowRight, ChevronDown, Sparkles, X } from 'lucide-react';
import type { IdeaTurn } from '../../../../server/src/domain/writing';
import { AiModelMenu } from '../ai/AiActionButton';
import { cn } from '../ui/cn';
import { AnswerDeck } from './AnswerDeck';
import { AnswerParagraph } from './AnswerParagraph';
import { FOCUS, ICON, QuestionCard, ReviewNote, TEXT_BUTTON, useAsk } from './QuestionCard';
import type { AnswersLayout } from './useIdeaLayout';
import type { IdeaQuestions } from './useIdeaQuestions';

interface AnswersProps {
  layout: AnswersLayout;
  questions: IdeaQuestions;
  canAsk: boolean;
  premiseChanged: boolean;
  onKeepAll: () => void;
}

/** Deleted questions stay in `turns` as skipped, so rows keep their index into it. */
const visible = (turns: IdeaTurn[]) => turns.flatMap((turn, index) => (turn.skipped ? [] : [{ turn, index }]));

/** Asks for a question, with the model behind the arrow at its end. */
function AskButton({ questions, canAsk, label, onResume }: {
  questions: IdeaQuestions;
  canAsk: boolean;
  label: 'Sharpen idea' | 'Next question';
  /** Set while a question is already waiting: it is shown again and nothing is asked. */
  onResume?: () => void;
}) {
  const { ask, blocked, choosing, model, setChoosing } = useAsk(questions);
  const part = cn('inline-flex min-h-9 items-center transition-colors enabled:hover:bg-[color-mix(in_srgb,var(--bg-hover)_88%,var(--text-primary))] disabled:opacity-40 motion-reduce:transition-none', FOCUS);
  return (
    <span className="inline-flex shrink-0 rounded-lg bg-hover text-sm font-medium">
      <button type="button" {...ask} {...(onResume && { disabled: false, onClick: onResume })} disabled={!onResume && (!canAsk || ask.disabled)}
        className={cn(part, 'gap-2.5 rounded-l-lg px-4')}>
        {label === 'Sharpen idea' && <Sparkles aria-hidden="true" size={16} />}
        {label}
        {label === 'Next question' && <ArrowRight aria-hidden="true" size={16} />}
      </button>
      <AiModelMenu action={questions.action} open={choosing} onOpenChange={setChoosing}>
        <button type="button" disabled={questions.action.choosing} aria-label={`Choose model for ${label}`} title={`Model: ${model}`}
          className={cn(part, 'rounded-r-lg border-l border-control px-2.5', blocked && 'text-warning')}>
          <ChevronDown aria-hidden="true" size={14} />
        </button>
      </AiModelMenu>
    </span>
  );
}

const ROW = 'grid gap-x-5 gap-y-1 py-3 [@container_(min-width:620px)]:grid-cols-[190px_minmax(0,1fr)]';

/** The Idea's questions and answers: what is answered as rows, a deck or a paragraph, and one card for the question being asked. */
export function IdeaAnswers({ layout, questions, canAsk, premiseChanged, onKeepAll }: AnswersProps) {
  const { turns, open, work, error, answer, remove, stop } = questions;
  const [editing, setEditing] = useState<number | null>(null);
  // "That is enough" puts the waiting question away until the writer asks for the next one.
  const [resting, setResting] = useState(false);
  const answered = visible(turns).filter(({ turn }) => turn.answer);
  const last = turns.length - 1;
  const asking = open && !resting;
  if (!canAsk && !answered.length && !open) return null;

  const started = answered.length > 0;
  const finding = work === 'question';
  return (
    <section aria-label="Idea questions" className="space-y-4">
      {premiseChanged && (
        <div role="status" className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-sm">
          <span className="text-warning">You changed the premise. Do these answers still fit?</span>
          <button type="button" className="min-h-8 font-medium" onClick={onKeepAll}>Yes, keep them</button>
        </div>
      )}
      {layout === 'deck' ? (
        <AnswerDeck answered={answered} asking={asking ? last : undefined} finding={finding} questions={questions} canAsk={canAsk} />
      ) : layout === 'paragraph' ? (
        <AnswerParagraph answered={answered} asking={asking ? last : undefined} finding={finding} questions={questions} canAsk={canAsk} onRest={() => setResting(true)} />
      ) : (<>
      {(started || finding) && (
        <ol className="divide-y divide-subtle border-y border-subtle">
          {answered.map(({ turn, index }) => (
            <li key={index} className={cn('group/row relative', editing === index ? 'py-3' : cn(ROW, 'pr-10'))}>
              {editing === index ? (
                <QuestionCard turn={turn} index={index} canAsk={canAsk}
                  questions={{ ...questions, remove: (at) => { setEditing(null); remove(at); } }}
                  onCancel={() => setEditing(null)}
                  onAnswer={(text) => { setEditing(null); answer(index, text); }} />
              ) : (
                <>
                  <h3 className="pt-0.5 text-sm text-text-muted">{turn.question}</h3>
                  <div className="min-w-0">
                    <button type="button" disabled={!!work} aria-label={`Change: ${turn.question} ${turn.answer}`} onClick={() => setEditing(index)}
                      className={cn('-mx-2 -my-0.5 block whitespace-pre-wrap break-words rounded-md px-2 py-0.5 text-left text-writing transition-colors enabled:hover:bg-hover motion-reduce:transition-none', FOCUS)}>
                      {turn.answer}
                    </button>
                    <ReviewNote turn={turn} index={index} questions={questions} />
                  </div>
                  <button type="button" title="Delete question" aria-label={`Delete: ${turn.question}`} disabled={!!work} onClick={() => remove(index)}
                    className={cn(ICON, 'absolute right-0 top-2.5 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:focus-visible:opacity-100 [@media(hover:hover)]:group-focus-within/row:opacity-100 [@media(hover:hover)]:group-hover/row:opacity-100')}>
                    <X aria-hidden="true" size={15} />
                  </button>
                </>
              )}
            </li>
          ))}
          {finding && (
            <li className={ROW}>
              <span role="status" className="text-sm text-text-muted">Thinking of a question…</span>
              <span aria-hidden="true" className="h-2.5 w-60 max-w-full animate-pulse self-center rounded-full bg-hover motion-reduce:animate-none" />
            </li>
          )}
        </ol>
      )}
      {asking && (
        <QuestionCard key={last} turn={turns[last]} index={last} questions={questions} canAsk={canAsk} onAnswer={(text) => answer(last, text)} />
      )}
      </>)}
      {/* The box of the paragraph layout has these actions of its own. */}
      {layout === 'paragraph' && asking && work !== 'review' ? null : started || finding ? (
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <span role={work === 'review' ? 'status' : undefined} className="text-sm text-text-muted">
            {work === 'review' ? 'Checking later answers…' : started && `${answered.length} answered`}
          </span>
          <span className="flex items-center gap-4">
            {work === 'question' || work === 'review' ? (
              <button type="button" onClick={stop} className={cn('min-h-9 text-sm', FOCUS)}>Stop</button>
            ) : (
              <>
                {!resting && !work && <button type="button" onClick={() => setResting(true)} className={TEXT_BUTTON}>That is enough</button>}
                {!asking && (
                  <AskButton questions={{ ...questions, request: () => { setResting(false); questions.request(); } }} canAsk={canAsk} label="Next question"
                    onResume={open ? () => setResting(false) : undefined} />
                )}
              </>
            )}
          </span>
        </div>
      ) : !open && (
        <div className="space-y-2.5">
          <AskButton questions={questions} canAsk={canAsk} label="Sharpen idea" />
          <p className="text-sm text-text-muted">One question at a time, with answers to pick from.</p>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-text-muted">{error}</p>}
    </section>
  );
}
