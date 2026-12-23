import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Check, ChevronDown, CornerDownLeft, Loader2, Plus, Sparkles, Trash2 } from 'lucide-react';
import type { IdeaTurn } from '../../../../server/src/domain/writing';
import { AiModelMenu } from '../ai/AiActionButton';
import { cn } from '../ui/cn';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { EDITABLE_WORD } from './BriefSentence';
import type { IdeaQuestionsLayout } from './useIdeaLayout';
import type { IdeaQuestions } from './useIdeaQuestions';

interface AnswersProps {
  questions: IdeaQuestions;
  canAsk: boolean;
  premiseChanged: boolean;
  onKeepAll: () => void;
}

const QUIET = 'text-text-muted transition-colors hover:text-text-primary disabled:opacity-40 motion-reduce:transition-none';
const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

const optionsOf = (turn: IdeaTurn) =>
  [...new Set([...turn.options, ...(turn.previousAnswers ?? []), ...(turn.answer ? [turn.answer] : [])])];

/** Deleted questions stay in `turns` as skipped, so rows keep their index into it. */
const visible = (turns: IdeaTurn[]) => turns.flatMap((turn, index) => (turn.skipped ? [] : [{ turn, index }]));

function useArrival(count: number) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useRef(count);
  useEffect(() => {
    if (count > seen.current) {
      ref.current?.scrollIntoView({ block: 'nearest' });
      if (document.activeElement === document.body) ref.current?.focus({ preventScroll: true });
    }
    seen.current = count;
  }, [count]);
  return ref;
}

function Working({ questions }: { questions: IdeaQuestions }) {
  const { work, stop } = questions;
  return (
    <span className="flex min-h-9 items-center gap-4 text-sm">
      <span role="status" className="inline-flex items-center gap-2 text-text-muted">
        <Loader2 aria-hidden="true" size={15} className="animate-spin motion-reduce:animate-none" />
        {work === 'review' ? 'Checking later answers…' : work === 'options' ? 'Finding more options…' : 'Finding the next question…'}
      </span>
      <button type="button" onClick={stop}>Stop</button>
    </span>
  );
}

/**
 * A button that asks the model for something, with the model named beside it. The button never opens the menu,
 * except without a usable model, when choosing one is the only way forward.
 */
function Ask({ questions, canAsk, label, className, children }: {
  questions: IdeaQuestions;
  canAsk: boolean;
  label: string;
  className: string;
  children: ReactNode;
}) {
  const { action, request } = questions;
  const [choosing, setChoosing] = useState(false);
  const blocked = !action.loading && !!action.unavailableReason;
  const model = action.loading ? 'Loading models…' : (!blocked && action.model?.label) || 'Choose a model';
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <button type="button" disabled={!canAsk || action.loading || action.choosing} aria-busy={action.loading || undefined} title={blocked ? action.unavailableReason : undefined}
        onClick={blocked ? () => setChoosing(true) : request}
        className={cn('inline-flex shrink-0 items-center transition-colors disabled:opacity-40 motion-reduce:transition-none', FOCUS, className)}>
        {children}
      </button>
      <AiModelMenu action={action} open={choosing} onOpenChange={setChoosing} align="start">
        <button type="button" disabled={action.choosing} aria-label={`Choose model for ${label}`} title={`Model: ${model}`}
          className={cn('inline-flex min-h-9 items-center gap-1.5 rounded-md text-sm', QUIET, FOCUS, blocked && 'text-warning')}>
          {model}
          <ChevronDown aria-hidden="true" size={14} />
        </button>
      </AiModelMenu>
    </div>
  );
}

/** Asking for more answers sits among the answers: a `row` in a list of lines, a `chip` among chips. */
function MoreOptions({ questions, canAsk, look }: { questions: IdeaQuestions; canAsk: boolean; look: 'row' | 'chip' }) {
  if (questions.work) return <div className={look === 'row' ? 'px-3' : 'w-full px-2'}><Working questions={questions} /></div>;
  return (
    <Ask questions={questions} canAsk={canAsk} label="More options"
      className={cn('text-text-muted hover:bg-hover hover:text-text-primary',
        look === 'row' ? 'min-h-10 gap-3 rounded-lg px-3 text-sm' : 'min-h-9 gap-2 rounded-xl border border-dashed border-control px-3.5 text-sm')}>
      <Sparkles aria-hidden="true" size={16} />
      More options
    </Ask>
  );
}

/** Asks the first or the next question. */
function AskNext({ questions, canAsk, started }: { questions: IdeaQuestions; canAsk: boolean; started: boolean }) {
  if (questions.work) return <Working questions={questions} />;
  const filled = 'rounded-xl bg-hover font-medium hover:bg-[color-mix(in_srgb,var(--bg-hover)_88%,var(--text-primary))]';
  if (started) {
    return (
      <Ask questions={questions} canAsk={canAsk} label="Next question" className={cn(filled, 'min-h-9 gap-2.5 px-4 text-sm')}>
        Next question
        <ArrowRight aria-hidden="true" size={16} />
      </Ask>
    );
  }
  return (
    <div className="space-y-2.5">
      <Ask questions={questions} canAsk={canAsk} label="Sharpen idea" className={cn(filled, 'min-h-11 gap-2.5 px-5 text-sm')}>
        <Sparkles aria-hidden="true" size={16} />
        Sharpen idea
      </Ask>
      <p className="text-sm text-text-muted">One question at a time, with answers to pick from.</p>
    </div>
  );
}

function DeleteButton({ question, disabled, onClick, className }: { question: string; disabled: boolean; onClick: () => void; className?: string }) {
  return (
    <button type="button" title="Delete question" aria-label={`Delete: ${question}`} disabled={disabled} onClick={onClick}
      className={cn('grid size-8 shrink-0 place-items-center rounded-lg hover:bg-hover', QUIET, FOCUS, className)}>
      <Trash2 aria-hidden="true" size={15} />
    </button>
  );
}

/** A line to write an answer on. Enter adds it. */
function OwnAnswer({ initial = '', disabled, onAnswer, placeholder, autoFocus, className }: {
  initial?: string;
  disabled: boolean;
  onAnswer: (text: string) => void;
  placeholder: string;
  autoFocus?: boolean;
  className?: string;
}) {
  const [text, setText] = useState(initial);
  const ready = !!text.trim() && text.trim() !== initial;
  const submit = () => { if (ready && !disabled) onAnswer(text); };
  return (
    <div className={cn('flex items-end gap-2', className)}>
      <textarea
        rows={1}
        autoFocus={autoFocus}
        aria-label="Your answer"
        data-no-selection-toolbar="true"
        maxLength={4000}
        value={text}
        placeholder={placeholder}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          submit();
        }}
        className="min-w-0 flex-1 resize-none bg-transparent leading-snug [field-sizing:content] placeholder:text-text-muted focus:outline-none"
      />
      <button type="button" aria-label="Save answer" disabled={disabled || !ready} onClick={submit}
        className={cn('-my-1 grid size-7 shrink-0 place-items-center rounded-md hover:bg-hover disabled:invisible', FOCUS)}>
        <CornerDownLeft aria-hidden="true" size={15} />
      </button>
    </div>
  );
}

function ReviewNote({ turn, index, questions }: { turn: IdeaTurn; index: number; questions: IdeaQuestions }) {
  const { work, keep, answer } = questions;
  if (!turn.review || !turn.answer) return null;
  const { suggestion } = turn.review;
  return (
    <div className="space-y-1.5 text-sm leading-relaxed">
      <p className="text-warning">{work === 'review' ? 'Checking this answer…' : turn.review.reason || 'An earlier answer changed. Does this still fit?'}</p>
      {suggestion && <p>{suggestion}</p>}
      <div className="flex flex-wrap gap-x-5 font-medium">
        {suggestion && <button type="button" className="min-h-8" disabled={!!work} onClick={() => answer(index, suggestion)}>Use revision</button>}
        <button type="button" className="min-h-8" disabled={!!work} onClick={() => keep(index)}>Keep answer</button>
      </div>
    </div>
  );
}

function PremiseNote({ show, onKeepAll }: { show: boolean; onKeepAll: () => void }) {
  if (!show) return null;
  return (
    <div role="status" className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-sm">
      <span className="text-warning">You changed the premise. Do these answers still fit?</span>
      <button type="button" className="min-h-8 font-medium" onClick={onKeepAll}>Yes, keep them</button>
    </div>
  );
}

function Frame({ questions, className, children }: { questions: IdeaQuestions; className?: string; children: ReactNode }) {
  return (
    <section aria-label="Idea questions" className={className}>
      {children}
      {questions.error && <p role="alert" className="text-sm text-text-muted">{questions.error}</p>}
    </section>
  );
}

/** Suggested answers as plain lines with a mark, a way to get `more`, and a last line to write on. */
function Lines({ turn, disabled, onAnswer, more }: { turn: IdeaTurn; disabled: boolean; onAnswer: (text: string) => void; more?: ReactNode }) {
  return (
    <div role="group" aria-label={turn.question} className="-mx-3">
      {optionsOf(turn).map((value) => (
        <button key={value} type="button" disabled={disabled} aria-pressed={turn.answer === value} onClick={() => onAnswer(value)}
          className={cn('group flex w-full gap-3 rounded-lg px-3 py-2 text-left text-sm leading-snug transition-colors hover:bg-hover disabled:opacity-60 motion-reduce:transition-none', FOCUS)}>
          <span aria-hidden="true" className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border border-control group-aria-pressed:border-text-primary group-aria-pressed:bg-text-primary group-aria-pressed:text-app">
            {turn.answer === value && <Check size={11} strokeWidth={3} />}
          </span>
          <span className="min-w-0 break-words">{value}</span>
        </button>
      ))}
      {more}
      <div className="flex gap-3 px-3 py-2 text-sm">
        <Plus aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-text-muted" />
        <OwnAnswer key={turn.answer} disabled={disabled} onAnswer={onAnswer} placeholder="Write your own" className="flex-1" />
      </div>
    </div>
  );
}

/** A plain column: every answer in view under its question, edited where it stands. */
function Notes({ questions, canAsk, premiseChanged, onKeepAll }: AnswersProps) {
  const { turns, open, work, answer, remove } = questions;
  const [editing, setEditing] = useState<number | null>(null);
  const rows = visible(turns);
  const arrival = useArrival(turns.length);
  if (!canAsk && !rows.length) return null;
  return (
    <Frame questions={questions} className="space-y-6">
      <PremiseNote show={premiseChanged} onKeepAll={onKeepAll} />
      {rows.length > 0 && (
        <ol className="space-y-6">
          {rows.map(({ turn, index }) => {
            const asking = !turn.answer;
            const expanded = asking || editing === index;
            return (
              <li key={index}>
                <div ref={asking ? arrival : undefined} tabIndex={asking ? -1 : undefined} className="group/row relative scroll-my-6 pr-11 outline-none">
                  <h3 className={cn('text-balance', expanded ? 'mb-2 text-heading font-medium' : 'mb-1 text-sm text-text-muted')}>{turn.question}</h3>
                  {expanded ? (
                    <Lines turn={turn} disabled={!!work} onAnswer={(text) => { setEditing(null); answer(index, text); }}
                      more={asking && <MoreOptions questions={questions} canAsk={canAsk} look="row" />} />
                  ) : (
                    <button type="button" disabled={!!work} aria-label={`Change: ${turn.question}`} onClick={() => setEditing(index)}
                      className={cn('-mx-2 -my-1 block whitespace-pre-wrap break-words rounded-lg px-2 py-1 text-left text-writing transition-colors hover:bg-hover motion-reduce:transition-none', FOCUS)}>
                      {turn.answer}
                    </button>
                  )}
                  {!asking && expanded && <button type="button" className={cn('min-h-8 text-sm', QUIET)} onClick={() => setEditing(null)}>Cancel</button>}
                  {!expanded && <div className="mt-2 empty:hidden"><ReviewNote turn={turn} index={index} questions={questions} /></div>}
                  <DeleteButton question={turn.question} disabled={!!work} onClick={() => { setEditing(null); remove(index); }}
                    className={cn('absolute right-0 top-0', !expanded && '[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:focus-visible:opacity-100 [@media(hover:hover)]:group-focus-within/row:opacity-100 [@media(hover:hover)]:group-hover/row:opacity-100')} />
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {!open && <AskNext questions={questions} canAsk={canAsk} started={rows.length > 0} />}
    </Frame>
  );
}

/** Answers read on from the premise as text. A sentence opens its question. */
function Prose({ questions, canAsk, premiseChanged, onKeepAll }: AnswersProps) {
  const { turns, open, work, answer, remove } = questions;
  const [opened, setOpened] = useState<number | null>(null);
  const arrival = useArrival(turns.length);
  const answered = visible(turns).filter(({ turn }) => turn.answer);
  const last = turns.length - 1;
  if (!canAsk && !answered.length && !open) return null;
  return (
    <Frame questions={questions} className="space-y-5">
      {answered.length > 0 && (
        <p className="-mt-3 text-writing">
          {answered.map(({ turn, index }) => (
            <Popover key={index} open={opened === index} onOpenChange={(next) => setOpened(next ? index : null)}>
              <PopoverTrigger asChild>
                {/* A button would not wrap with the text around it. */}
                <span role="button" tabIndex={0} title={turn.question} aria-label={`Change: ${turn.question} ${turn.answer}`}
                  onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setOpened(index); } }}
                  className={cn(EDITABLE_WORD, 'mr-1.5 cursor-pointer py-0.5', opened === index && 'bg-hover', turn.review && 'underline decoration-warning decoration-wavy decoration-1 underline-offset-4')}>
                  {turn.answer}
                </span>
              </PopoverTrigger>{' '}
              <PopoverContent side="bottom" align="start" className="w-[440px] space-y-3 p-4 pt-3">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="pt-0.5 text-heading font-medium">{turn.question}</h3>
                  <DeleteButton question={turn.question} disabled={!!work} onClick={() => { setOpened(null); remove(index); }} />
                </div>
                <ReviewNote turn={turn} index={index} questions={questions} />
                <Lines turn={turn} disabled={!!work} onAnswer={(text) => { setOpened(null); answer(index, text); }} />
              </PopoverContent>
            </Popover>
          ))}
        </p>
      )}
      <PremiseNote show={premiseChanged} onKeepAll={onKeepAll} />
      {open ? (
        <div ref={arrival} tabIndex={-1} className="scroll-my-6 rounded-2xl border border-control outline-none">
          <div className="flex items-start justify-between gap-3 pl-5 pr-3 pt-3">
            <h3 className="pt-1 text-balance text-heading font-medium">{turns[last].question}</h3>
            <DeleteButton question={turns[last].question} disabled={!!work} onClick={() => remove(last)} />
          </div>
          <OwnAnswer key={last} disabled={!!work} onAnswer={(text) => answer(last, text)} placeholder="Type an answer, or pick one below" className="px-5 pb-5 pt-2 text-writing" />
          <div role="group" aria-label={turns[last].question} className="flex flex-wrap gap-2 border-t border-subtle p-3">
            {turns[last].options.map((value) => (
              <button key={value} type="button" disabled={!!work} onClick={() => answer(last, value)}
                className={cn('rounded-xl bg-card px-3.5 py-2 text-left text-sm leading-snug transition-colors hover:bg-hover disabled:opacity-60 motion-reduce:transition-none', FOCUS)}>
                {value}
              </button>
            ))}
            <MoreOptions questions={questions} canAsk={canAsk} look="chip" />
          </div>
        </div>
      ) : (
        <AskNext questions={questions} canAsk={canAsk} started={answered.length > 0} />
      )}
    </Frame>
  );
}

/** The Idea's questions and answers. */
export function IdeaAnswers({ layout, ...props }: AnswersProps & { layout: IdeaQuestionsLayout }) {
  return layout === 'notes' ? <Notes {...props} /> : <Prose {...props} />;
}
