import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Loader2, PenLine } from 'lucide-react';
import type { IdeaTurn } from '../../../../server/src/domain/writing';
import { AiActionButton } from '../ai/AiActionButton';
import { cn } from '../ui/cn';
import { FIELD_LABEL } from './pageGrid';
import type { IdeaQuestions } from './useIdeaQuestions';

const QUIET = 'text-text-muted hover:text-text-primary disabled:opacity-40';
const NOTICE = 'flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1 text-sm leading-relaxed text-warning';

/** One question's options, with room to write another answer. */
function Choices({ turn, disabled, submitLabel, onAnswer, more, last }: {
  turn: IdeaTurn;
  disabled: boolean;
  submitLabel: string;
  onAnswer: (text: string) => void;
  more?: ReactNode;
  last?: ReactNode;
}) {
  const [custom, setCustom] = useState<string | null>(null);
  const options = [...new Set([...turn.options, ...(turn.previousAnswers ?? []), ...(turn.answer ? [turn.answer] : [])])];
  return (
    <div className="min-w-0 space-y-3.5">
      <div role="group" aria-label={turn.question} className="divide-y divide-subtle overflow-hidden rounded-xl border border-subtle">
        {options.map((value) => (
          <button
            key={value}
            type="button"
            disabled={disabled}
            aria-pressed={turn.answer === value}
            onClick={() => onAnswer(value)}
            className="block w-full break-words px-4 py-3.5 text-left text-[17px] leading-snug transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus disabled:opacity-60 aria-pressed:bg-hover motion-reduce:transition-none"
          >
            {value}
          </button>
        ))}
      </div>
      {custom !== null && (
        <div className="space-y-2">
          <textarea
            autoFocus
            aria-label="Your answer"
            data-no-selection-toolbar="true"
            maxLength={4000}
            rows={2}
            value={custom}
            onChange={(event) => setCustom(event.target.value)}
            placeholder="Write your own answer…"
            className="w-full rounded-xl border border-control bg-transparent p-3"
          />
          <div className="flex justify-end gap-4 text-sm">
            <button type="button" className={QUIET} onClick={() => setCustom(null)}>Cancel</button>
            <button type="button" className="font-medium disabled:opacity-40" disabled={disabled || !custom.trim()} onClick={() => onAnswer(custom)}>
              {submitLabel}
            </button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        {more}
        {custom === null && (
          <button type="button" disabled={disabled} className={cn('flex min-h-9 items-center gap-2', QUIET)} onClick={() => setCustom(turn.answer ?? '')}>
            <PenLine aria-hidden="true" size={14} />
            Write my own
          </button>
        )}
        {last && <span className="ml-auto">{last}</span>}
      </div>
    </div>
  );
}

/** The Idea's questions and answers. `poster` lists them in two columns; `card` stacks them in a panel, open question first. */
export function IdeaAnswers({ questions, layout, canAsk, premiseChanged, onKeepAll }: {
  questions: IdeaQuestions;
  layout: 'poster' | 'card';
  canAsk: boolean;
  premiseChanged: boolean;
  onKeepAll: () => void;
}) {
  const { action, turns, open, work, error, answer, keep, request, stop } = questions;
  const [changing, setChanging] = useState<number | null>(null);
  const openBlock = useRef<HTMLDivElement>(null);
  const seen = useRef(turns.length);
  const busy = work !== null;
  const card = layout === 'card';
  const lastIndex = turns.length - 1;

  // A new question arrives below the one just answered, whose button is gone.
  useEffect(() => {
    if (turns.length > seen.current) {
      openBlock.current?.scrollIntoView({ block: 'nearest' });
      if (document.activeElement === document.body) openBlock.current?.focus({ preventScroll: true });
    }
    seen.current = turns.length;
  }, [turns.length]);

  if (!canAsk && !turns.length) return null;

  const row = cn('grid gap-x-6 gap-y-1.5 border-t border-subtle', !card && '[@container_(min-width:620px)]:grid-cols-[208px_minmax(0,1fr)]');
  const answered = open ? turns.slice(0, -1) : turns;

  const status = busy && (
    <span className="flex min-h-9 items-center gap-4 text-sm">
      <span role="status" className="inline-flex items-center gap-2 text-text-muted">
        <Loader2 aria-hidden="true" size={15} className="animate-spin motion-reduce:animate-none" />
        {work === 'review' ? 'Checking later answers…' : work === 'options' ? 'Finding more options…' : 'Finding the next question…'}
      </span>
      <button type="button" onClick={stop}>Stop</button>
    </span>
  );

  const question = open ? (
    <div ref={openBlock} tabIndex={-1} className={cn(row, 'scroll-my-6 gap-y-3.5 outline-none', card ? 'border-t-0' : 'py-5')}>
      <h3 className={cn('text-balance text-[19px] font-medium leading-snug tracking-tight', !card && '[@container_(min-width:620px)]:pt-3.5')}>
        {turns[lastIndex].question}
      </h3>
      <Choices
        key={lastIndex}
        turn={turns[lastIndex]}
        disabled={busy}
        submitLabel="Add answer"
        onAnswer={(text) => answer(lastIndex, text)}
        more={status || <AiActionButton size="sm" action={action} disabled={!canAsk} label="More options" onClick={request} />}
        last={<button type="button" disabled={busy} className={cn('min-h-9', QUIET)} onClick={() => answer(lastIndex)}>Skip question</button>}
      />
    </div>
  ) : (
    <div className={cn('flex flex-wrap items-center gap-x-5 gap-y-2', !card && turns.length > 0 && 'border-t border-subtle py-4')}>
      {!turns.length && !busy && (
        <p className="w-full text-sm text-text-muted">Explore one question at a time. Your answers stay beside the premise.</p>
      )}
      {status || <AiActionButton size="sm" action={action} disabled={!canAsk} label={turns.length ? 'Next question' : 'Explore idea'} onClick={request} />}
    </div>
  );

  const ledger = answered.length > 0 && (
    <div>
      {!card && <h3 className={FIELD_LABEL}>Your answers</h3>}
      {premiseChanged && (
        <div role="status" className={cn(NOTICE, 'border-t border-subtle py-2.5')}>
          <span>You changed the premise. Do these answers still fit?</span>
          <button type="button" className="min-h-8 font-medium text-text-primary" onClick={onKeepAll}>Yes, keep them</button>
        </div>
      )}
      <ol>
        {answered.map((turn, index) => (
          <li key={index} className={cn(row, card ? 'py-3' : 'py-4')}>
            <span className={cn('min-w-0 leading-normal text-text-muted', card ? 'text-sm' : 'text-[15px]')}>{turn.question}</span>
            <div className="min-w-0 space-y-2">
              <div className="flex items-baseline justify-between gap-5">
                <span className={cn('min-w-0 whitespace-pre-wrap break-words leading-snug', card ? 'text-[15px]' : 'text-[19px]', !turn.answer && 'text-text-muted')}>
                  {turn.answer ?? 'Skipped'}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  aria-expanded={changing === index}
                  aria-label={`${changing === index ? 'Leave as it was' : 'Change'}: ${turn.question}`}
                  className={cn('min-h-7 shrink-0 text-sm', QUIET)}
                  onClick={() => setChanging(changing === index ? null : index)}
                >
                  {changing === index ? 'Leave as it was' : 'Change'}
                </button>
              </div>
              {changing === index && (
                <Choices
                  turn={turn}
                  disabled={busy}
                  submitLabel="Update answer"
                  onAnswer={(text) => { setChanging(null); answer(index, text); }}
                  last={turn.answer && (
                    <button type="button" disabled={busy} className={cn('min-h-9', QUIET)} onClick={() => { setChanging(null); answer(index); }}>
                      Remove answer
                    </button>
                  )}
                />
              )}
              {turn.review && turn.answer && changing !== index && (
                <div className={NOTICE}>
                  <span>
                    {work === 'review' ? 'Checking this answer…' : turn.review.reason || 'An earlier answer changed. Does this still fit?'}
                    {turn.review.suggestion && <span className="mt-1 block text-text-primary">{turn.review.suggestion}</span>}
                  </span>
                  <span className="flex flex-wrap gap-x-4 text-text-primary">
                    <button type="button" className="min-h-7" disabled={busy} onClick={() => keep(index)}>Keep answer</button>
                    {turn.review.suggestion && (
                      <button type="button" className="min-h-7" disabled={busy} onClick={() => answer(index, turn.review?.suggestion)}>Use revision</button>
                    )}
                    <button type="button" className="min-h-7" disabled={busy} onClick={() => answer(index)}>Remove answer</button>
                  </span>
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );

  return (
    <section aria-label="Idea exploration" className={cn(card && 'space-y-5 rounded-2xl bg-card p-5')}>
      {card ? <>{question}{ledger}</> : <>{ledger}{question}</>}
      {error && <p role="alert" className="py-2 text-sm text-text-muted">{error}</p>}
      {turns.some((turn) => turn.answer) && (
        <p className="border-t border-subtle pt-3.5 text-sm text-text-muted">The story is written from your premise and these answers.</p>
      )}
    </section>
  );
}
