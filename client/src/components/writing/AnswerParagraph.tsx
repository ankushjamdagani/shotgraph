import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Check, Copy, Loader2, Pencil, X } from 'lucide-react';
import type { IdeaTurn } from '../../../../server/src/domain/writing';
import { cn } from '../ui/cn';
import { FOCUS, ICON, MoreAnswers, ReviewNote, TEXT_BUTTON, optionsOf } from './QuestionCard';
import type { IdeaQuestions } from './useIdeaQuestions';

const BOX = 'rounded-lg border border-control';

/** One question with every answer in view: picking one uses it, and the last line takes an answer of the writer's own. */
function ListCard({ turn, index, questions, canAsk, onAnswer, onRest, onKeep }: {
  turn: IdeaTurn;
  index: number;
  questions: IdeaQuestions;
  canAsk: boolean;
  onAnswer: (text: string) => void;
  /** Puts the waiting question away. */
  onRest?: () => void;
  /** Set while an answer already given is being changed. */
  onKeep?: () => void;
}) {
  const { work, stop, remove, onPage } = questions;
  const options = optionsOf(turn);
  const [text, setText] = useState('');
  const [copied, setCopied] = useState('');
  const [more, setMore] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const count = useRef(options.length);

  useEffect(() => {
    if (onPage.current) card.current?.scrollIntoView({ block: 'nearest' });
    if (onKeep || document.activeElement === document.body) card.current?.focus({ preventScroll: true });
    // Only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const measure = () => {
    const el = list.current;
    if (el) setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 4);
  };
  useEffect(() => {
    const el = list.current;
    // New answers are what was asked for, so the first of them is brought to the top.
    const added = options.length > count.current ? (el?.children[count.current] as HTMLElement | undefined) : undefined;
    if (el && added) el.scrollTop = added.offsetTop;
    count.current = options.length;
    if (!el) return;
    measure();
    // The answers wrap again in another width.
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [options.length]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(''), 1600);
    return () => clearTimeout(timer);
  }, [copied]);

  const submit = () => { if (text.trim() && !work) onAnswer(text); };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape' && onKeep) {
      event.stopPropagation();
      onKeep();
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !(event.target instanceof HTMLTextAreaElement)) {
      const answers = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('[data-answer]') ?? []);
      const now = answers.findIndex((answer) => answer.closest('li')?.contains(document.activeElement));
      event.preventDefault();
      answers[Math.min(answers.length - 1, Math.max(0, now + (event.key === 'ArrowDown' ? 1 : -1)))]?.focus();
    }
  };

  return (
    <div ref={card} tabIndex={-1} role="group" aria-label={turn.question} onKeyDown={onKeyDown} className={cn(BOX, 'scroll-my-6 outline-none')}>
      <div className="flex items-start justify-between gap-4 pb-1.5 pl-5 pr-3 pt-3.5">
        <h3 className="min-w-0 text-balance break-words pt-0.5 text-writing font-medium">{turn.question}</h3>
        <button type="button" title="Delete question" aria-label={`Delete: ${turn.question}`} disabled={!!work} onClick={() => remove(index)} className={ICON}>
          <X aria-hidden="true" size={16} />
        </button>
      </div>
      {options.length > 0 && (
        <div className="mx-2">
          {/* Four and a half answers fit, so a cut-off line says that there is more. */}
          <ol ref={list} aria-label="Answers" onScroll={measure}
            className={cn('relative max-h-[204px] overflow-y-auto overscroll-contain [scrollbar-width:thin]', more && '[mask-image:linear-gradient(to_top,transparent,black_32px)]')}>
            {options.map((option, at) => (
              <li key={option} className="group/answer flex items-start rounded-lg transition-colors focus-within:bg-hover hover:bg-hover motion-reduce:transition-none">
                <button type="button" data-answer disabled={!!work} aria-pressed={onKeep ? option === turn.answer : undefined} onClick={() => onAnswer(option)}
                  className={cn('flex min-w-0 flex-1 items-baseline gap-3.5 rounded-lg py-2 pl-3 text-left text-writing disabled:opacity-40', FOCUS, 'focus-visible:-outline-offset-2')}>
                  <span aria-hidden="true" className="w-3 shrink-0 text-sm tabular-nums text-text-muted">{at + 1}</span>
                  <span className="min-w-0 whitespace-pre-wrap break-words">{option}</span>
                </button>
                {onKeep && option === turn.answer && (
                  <span title="Your answer now" className="grid size-8 shrink-0 place-items-center self-center text-text-muted"><Check aria-hidden="true" size={16} /></span>
                )}
                <button type="button" title="Copy" aria-label={`Copy: ${option}`}
                  onClick={() => void navigator.clipboard?.writeText(option).then(() => setCopied(option), () => setCopied(''))}
                  className={cn(ICON, 'mx-1 self-center [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within/answer:opacity-100 [@media(hover:hover)]:group-hover/answer:opacity-100')}>
                  {copied === option ? <Check aria-hidden="true" size={15} /> : <Copy aria-hidden="true" size={15} />}
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
      <span role="status" className="sr-only">{copied && 'Copied'}</span>
      <div className="mx-5 mt-1.5 flex items-start gap-3.5 border-b border-dashed border-control focus-within:border-solid focus-within:border-text-primary">
        <Pencil aria-hidden="true" size={14} className="mt-[15px] w-3 shrink-0 text-text-muted" />
        <textarea
          rows={1}
          aria-label="Your answer"
          data-no-selection-toolbar="true"
          maxLength={4000}
          value={text}
          placeholder="Write your own answer"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            submit();
          }}
          className="max-h-40 min-w-0 flex-1 resize-none bg-transparent py-2.5 text-writing [field-sizing:content] placeholder:text-text-muted focus:outline-none"
        />
        {text.trim() && (
          <button type="button" disabled={!!work} onClick={submit} className={cn('min-h-9 shrink-0 self-end rounded-md text-sm font-medium disabled:opacity-40', FOCUS)}>Use it</button>
        )}
      </div>
      <div className="flex min-h-9 flex-wrap items-center gap-x-4 gap-y-1 px-5 pb-3.5 pt-3">
        {work === 'options' ? (
          <>
            <span role="status" className="inline-flex min-h-9 items-center gap-2 text-sm text-text-muted">
              <Loader2 aria-hidden="true" size={15} className="animate-spin motion-reduce:animate-none" />
              Finding more…
            </span>
            <button type="button" onClick={stop} className={TEXT_BUTTON}>Stop</button>
          </>
        ) : !onKeep && <MoreAnswers questions={questions} canAsk={canAsk} />}
        <span className="ml-auto">
          {onKeep ? <button type="button" onClick={onKeep} className={TEXT_BUTTON}>Keep the answer</button>
            : !work && <button type="button" onClick={onRest} className={TEXT_BUTTON}>That is enough</button>}
        </span>
      </div>
    </div>
  );
}

/** 11O with 11R on the design canvas: the answers read as one paragraph, and the open question is a list in a box under it. */
export function AnswerParagraph({ answered, asking, finding, questions, canAsk, onRest }: {
  answered: { turn: IdeaTurn; index: number }[];
  /** The question waiting for an answer. */
  asking?: number;
  finding: boolean;
  questions: IdeaQuestions;
  canAsk: boolean;
  onRest: () => void;
}) {
  const { turns, work, answer, remove } = questions;
  const [picked, setPicked] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const text = useRef<HTMLParagraphElement>(null);
  const changing = answered.find(({ index }) => index === picked);
  const marked = answered.find(({ index }) => index === (over ?? changing?.index));
  const reviews = answered.filter(({ turn }) => turn.review);

  /** Closes the box and gives the focus back to the sentence it was opened from. */
  const close = (index: number) => {
    setPicked(null);
    requestAnimationFrame(() => text.current?.querySelector<HTMLElement>(`[data-sentence="${index}"]`)?.focus({ preventScroll: true }));
  };

  return (
    <div className="space-y-5">
      {answered.length > 0 && (
        <div>
          <p aria-hidden="true" className="min-h-5 truncate text-sm text-text-muted">{marked?.turn.question ?? 'So far'}</p>
          <p ref={text} role="group" aria-label="Your answers" className="mt-1 break-words text-writing">
            {answered.map(({ turn, index }) => (
              <span key={index}>
                {/* A button would not wrap from one line to the next. */}
                <span role="button" tabIndex={0} data-sentence={index} aria-disabled={!!work} aria-expanded={picked === index}
                  aria-label={`Change: ${turn.question} ${turn.answer}`}
                  onClick={() => { if (!work) setPicked(index); }}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' && event.key !== ' ') return;
                    event.preventDefault();
                    if (!work) setPicked(index);
                  }}
                  onMouseEnter={() => setOver(index)} onMouseLeave={() => setOver(null)}
                  onFocus={() => setOver(index)} onBlur={() => setOver(null)}
                  className={cn(
                    'rounded-sm transition-colors [@media(hover:none)]:underline [@media(hover:none)]:decoration-dotted [@media(hover:none)]:underline-offset-4 motion-reduce:transition-none',
                    FOCUS, !work && 'cursor-pointer', turn.review && 'text-warning', marked && marked.index !== index && 'text-text-muted')}>
                  {turn.answer}
                </span>
                {/[.!?…"'”’)]$/.test(turn.answer!.trim()) ? ' ' : '. '}
              </span>
            ))}
          </p>
          {reviews.map(({ turn, index }) => (
            <div key={index} className="mt-3">
              <p className="text-sm text-text-muted">{turn.question}</p>
              <ReviewNote turn={turn} index={index} questions={questions} />
            </div>
          ))}
        </div>
      )}
      {changing && (
        <ListCard key={changing.index} turn={changing.turn} index={changing.index} canAsk={canAsk}
          questions={{ ...questions, remove: (at) => { setPicked(null); remove(at); } }}
          onKeep={() => close(changing.index)}
          onAnswer={(value) => { close(changing.index); answer(changing.index, value); }} />
      )}
      {/* Kept while another answer is being changed, with anything typed. */}
      {asking !== undefined && (
        <div hidden={!!changing}>
          <ListCard key={asking} turn={turns[asking]} index={asking} questions={questions} canAsk={canAsk} onRest={onRest}
            onAnswer={(value) => answer(asking, value)} />
        </div>
      )}
      {finding && (
        <div className={cn(BOX, 'grid min-h-[140px] place-items-center px-5 text-sm text-text-muted')}>
          <span role="status">Thinking of a question…</span>
        </div>
      )}
    </div>
  );
}
