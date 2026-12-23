import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowLeft, ArrowRight, Check, ChevronDown, Copy, Loader2, Pencil, X } from 'lucide-react';
import type { IdeaTurn } from '../../../../server/src/domain/writing';
import { AiModelMenu } from '../ai/AiActionButton';
import { Button } from '../ui/button';
import { cn } from '../ui/cn';
import type { IdeaQuestions } from './useIdeaQuestions';

const QUIET = 'text-text-muted transition-colors hover:text-text-primary disabled:opacity-40 motion-reduce:transition-none';
export const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';
export const ICON = cn('grid size-8 shrink-0 place-items-center rounded-md enabled:hover:bg-hover', QUIET, FOCUS);
export const TEXT_BUTTON = cn('inline-flex min-h-9 items-center gap-2 rounded-md text-sm', QUIET, FOCUS);

export const optionsOf = (turn: IdeaTurn) =>
  [...new Set([...turn.options, ...(turn.previousAnswers ?? []), ...(turn.answer ? [turn.answer] : [])])];

/** Asking needs a model. Without a usable one, the button opens the list of models instead. */
export function useAsk({ action, request }: IdeaQuestions) {
  const [choosing, setChoosing] = useState(false);
  const blocked = !action.loading && !!action.unavailableReason;
  return {
    choosing,
    setChoosing,
    blocked,
    model: action.loading ? 'Loading models…' : (!blocked && action.model?.label) || 'Choose a model',
    ask: {
      disabled: action.loading || action.choosing,
      'aria-busy': action.loading || undefined,
      title: blocked ? action.unavailableReason : undefined,
      onClick: blocked ? () => setChoosing(true) : request,
    },
  };
}

/** Stands where the arrow to the next answer was, once there is no next answer. */
export function MoreAnswers({ questions, canAsk }: { questions: IdeaQuestions; canAsk: boolean }) {
  const { ask, blocked, choosing, model, setChoosing } = useAsk(questions);
  return (
    <>
      <button type="button" {...ask} disabled={!canAsk || ask.disabled}
        className={cn('min-h-9 rounded-md text-sm font-medium transition-colors enabled:hover:underline disabled:opacity-40', FOCUS)}>
        More answers
      </button>
      <AiModelMenu action={questions.action} open={choosing} onOpenChange={setChoosing} align="start">
        <button type="button" disabled={questions.action.choosing} aria-label="Choose model for More answers" title={`Model: ${model}`}
          className={cn(TEXT_BUTTON, 'gap-1', blocked && 'text-warning')}>
          {model}
          <ChevronDown aria-hidden="true" size={14} />
        </button>
      </AiModelMenu>
    </>
  );
}

/** Every answer takes the room of the longest one, so the buttons below stay put from one to the next. */
function Answers({ options, at }: { options: string[]; at: number }) {
  const [copied, setCopied] = useState('');
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(''), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = (text: string) => void navigator.clipboard?.writeText(text).then(() => setCopied(text), () => setCopied(''));
  return (
    <div className="grid flex-1 place-items-center">
      {options.map((text, index) => {
        const done = copied === text;
        return (
          <button key={text} type="button" aria-describedby="idea-answer-copy" onClick={() => copy(text)}
            className={cn('col-start-1 row-start-1 max-w-[560px] cursor-copy rounded-lg px-2 py-1 text-center', FOCUS, index !== at && 'invisible')}>
            <span className={cn('block text-balance break-words', text.length > 110 ? 'text-heading' : 'text-section')}>{text}</span>
            <span id={index === at ? 'idea-answer-copy' : undefined} aria-hidden="true" className="mt-3 inline-flex items-center gap-2 text-xs text-text-muted">
              {done ? <Check size={13} /> : <Copy size={13} />}
              {done ? 'Copied' : 'Click to copy'}
            </span>
          </button>
        );
      })}
      <span role="status" className="sr-only">{copied && 'Copied'}</span>
    </div>
  );
}

/** One question with one suggested answer at a time. */
export function QuestionCard({ turn, index, questions, canAsk, onAnswer, onCancel, inDeck }: {
  turn: IdeaTurn;
  index: number;
  questions: IdeaQuestions;
  canAsk: boolean;
  onAnswer: (text: string) => void;
  /** Set while an answer already given is being changed. */
  onCancel?: () => void;
  /** A deck draws the card's edge itself. */
  inDeck?: boolean;
}) {
  const { open, work, stop, remove, onPage } = questions;
  const options = optionsOf(turn);
  const [at, setAt] = useState(() => Math.max(0, turn.answer ? options.indexOf(turn.answer) : 0));
  const [writing, setWriting] = useState(!options.length);
  const [text, setText] = useState('');
  const card = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const count = useRef(options.length);

  useEffect(() => {
    if (onPage.current) card.current?.scrollIntoView({ block: 'nearest' });
    // Ready for the arrow keys, unless the writer is typing somewhere else.
    if (document.activeElement === document.body) card.current?.focus({ preventScroll: true });
  }, [onPage]);
  // New answers are what was asked for, so the first of them is shown.
  useEffect(() => {
    if (options.length > count.current) setAt(count.current);
    count.current = options.length;
  }, [options.length]);

  const last = at >= options.length - 1;
  const move = (by: number) => setAt((now) => Math.min(options.length - 1, Math.max(0, now + by)));
  const write = (on: boolean) => {
    setWriting(on);
    requestAnimationFrame(() => (on ? field : card).current?.focus());
  };
  const submit = () => { if (text.trim() && !work) onAnswer(text); };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      if (writing && options.length) write(false);
      else if (onCancel) onCancel();
      else return;
      event.stopPropagation();
    } else if (!writing && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      // The answer that has the focus is about to be hidden, which would drop it.
      card.current?.focus({ preventScroll: true });
      move(event.key === 'ArrowLeft' ? -1 : 1);
    }
  };
  const deletion = (
    <button type="button" title="Delete question" aria-label={`Delete: ${turn.question}`} disabled={!!work} onClick={() => remove(index)} className={ICON}>
      <X aria-hidden="true" size={16} />
    </button>
  );

  return (
    <div ref={card} tabIndex={-1} role="group" aria-label={turn.question} onKeyDown={onKeyDown}
      className={cn('flex scroll-my-6 flex-col p-5 outline-none', inDeck ? 'min-h-[300px]' : 'min-h-[340px] rounded-lg border border-control')}>
      <div className="flex items-start justify-between gap-4">
        <h3 className="text-balance pt-0.5 text-heading font-medium">{turn.question}</h3>
        {deletion}
      </div>
      {writing ? (
        <>
          <div className="grid flex-1 place-items-center py-6">
            <textarea
              ref={field}
              rows={1}
              autoFocus={!options.length && document.activeElement === document.body}
              aria-label="Your answer"
              data-no-selection-toolbar="true"
              maxLength={4000}
              value={text}
              placeholder="Type your answer"
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
                event.preventDefault();
                submit();
              }}
              className="w-full max-w-[560px] resize-none bg-transparent text-center text-section [field-sizing:content] placeholder:text-text-muted/60 focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {options.length > 0 && (
              <button type="button" onClick={() => write(false)} className={TEXT_BUTTON}>
                <ArrowLeft aria-hidden="true" size={16} />
                Back to the answers
              </button>
            )}
            <span className="ml-auto text-xs text-text-muted">Enter saves</span>
            <Button size="lg" disabled={!text.trim() || !!work} onClick={submit}>Use my answer</Button>
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-1 py-8"><Answers options={options} at={at} /></div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <button type="button" aria-label="Previous answer" disabled={at === 0} onClick={() => move(-1)} className={cn(ICON, '-ml-2')}>
              <ArrowLeft aria-hidden="true" size={16} />
            </button>
            <span aria-live="polite" className="text-sm tabular-nums text-text-muted">{at + 1} / {options.length}</span>
            {work === 'options' ? (
              <>
                <span role="status" className="inline-flex min-h-9 items-center gap-2 text-sm text-text-muted">
                  <Loader2 aria-hidden="true" size={15} className="animate-spin motion-reduce:animate-none" />
                  Finding more…
                </span>
                <button type="button" onClick={stop} className={TEXT_BUTTON}>Stop</button>
              </>
            ) : last && open && !onCancel ? (
              <MoreAnswers questions={questions} canAsk={canAsk} />
            ) : (
              <button type="button" aria-label="Next answer" disabled={last} onClick={() => move(1)} className={ICON}>
                <ArrowRight aria-hidden="true" size={16} />
              </button>
            )}
            <span className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-2">
              {onCancel && <button type="button" onClick={onCancel} className={TEXT_BUTTON}>Cancel</button>}
              <button type="button" onClick={() => write(true)} className={TEXT_BUTTON}>
                <Pencil aria-hidden="true" size={15} />
                Write my own
              </button>
              <Button size="lg" disabled={!!work} onClick={() => onAnswer(options[at])}>Use this answer</Button>
            </span>
          </div>
        </>
      )}
    </div>
  );
}

export function ReviewNote({ turn, index, questions }: { turn: IdeaTurn; index: number; questions: IdeaQuestions }) {
  const { work, keep, answer } = questions;
  if (!turn.review || !turn.answer) return null;
  const { suggestion } = turn.review;
  return (
    <div className="mt-1.5 space-y-1.5 text-sm leading-relaxed">
      <p className="text-warning">{work === 'review' ? 'Checking this answer…' : turn.review.reason || 'An earlier answer changed. Does this still fit?'}</p>
      {suggestion && <p>{suggestion}</p>}
      <div className="flex flex-wrap gap-x-5 font-medium">
        {suggestion && <button type="button" className="min-h-8" disabled={!!work} onClick={() => answer(index, suggestion)}>Use revision</button>}
        <button type="button" className="min-h-8" disabled={!!work} onClick={() => keep(index)}>Keep answer</button>
      </div>
    </div>
  );
}
