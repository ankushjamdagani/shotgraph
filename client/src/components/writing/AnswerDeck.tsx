import { useLayoutEffect, useRef, useState } from 'react';
import { Pencil, X } from 'lucide-react';
import type { IdeaTurn } from '../../../../server/src/domain/writing';
import { cn } from '../ui/cn';
import { FOCUS, ICON, QuestionCard, ReviewNote, TEXT_BUTTON } from './QuestionCard';
import type { IdeaQuestions } from './useIdeaQuestions';

/** Cards that moved because another was pulled up slide to their new place. */
function useSlide(key: string) {
  const list = useRef<HTMLOListElement>(null);
  const before = useRef({ key, tops: new Map<string, number>() });
  useLayoutEffect(() => {
    const cards = Array.from(list.current?.children ?? []) as HTMLElement[];
    const tops = new Map(cards.map((card) => [card.dataset.card!, card.offsetTop]));
    if (before.current.key !== key && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      for (const card of cards) {
        const moved = (before.current.tops.get(card.dataset.card!) ?? card.offsetTop) - card.offsetTop;
        if (moved) card.animate([{ transform: `translateY(${moved}px)` }, { transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.16,1,.3,1)' });
      }
    }
    // The card that had the focus is gone, so the one pulled up takes it.
    if (before.current.key !== key && document.activeElement === document.body) {
      list.current?.querySelector<HTMLElement>('[data-raised] [tabindex="-1"]')?.focus({ preventScroll: true });
    }
    before.current = { key, tops };
  });
  return list;
}

/** Lighter than the page with a dim edge, and each card shades the one it lies on. That is what makes it a stack and not a table. */
const CARD = 'relative rounded-xl border border-[color-mix(in_srgb,var(--border-control)_45%,var(--bg-card))] bg-card';
const ON_TOP = '-mt-3 shadow-[0_-8px_22px_var(--deck-shade)]';

/** 11E on the design canvas: every question is a card in one stack with its top edge showing, and one card is open. */
export function AnswerDeck({ answered, asking, finding, questions, canAsk }: {
  answered: { turn: IdeaTurn; index: number }[];
  /** The question waiting for an answer. */
  asking?: number;
  finding: boolean;
  questions: IdeaQuestions;
  canAsk: boolean;
}) {
  const { turns, work, answer, remove } = questions;
  const [picked, setPicked] = useState<{ index: number; changing: boolean } | null>(null);
  // The front card is open unless another is pulled up: the question being asked, or else the last answer.
  const front = asking ?? (finding ? undefined : answered.at(-1)?.index);
  const raised = picked ? picked.index : front;
  const list = useSlide(`${raised}:${answered.length}:${finding}`);
  const cards = asking === undefined ? answered : [...answered, { turn: turns[asking], index: asking }];
  if (!cards.length && !finding) return null;

  const putBack = () => setPicked(null);
  return (
    <ol ref={list} className="relative">
      {cards.map(({ turn, index }, at) => {
        const open = raised === index;
        const waiting = index === asking;
        const covered = finding || at < cards.length - 1;
        return (
          <li key={index} data-card={index} data-raised={open || undefined}
            className={cn(CARD, at > 0 && ON_TOP, covered && 'pb-3')}>
            {!open && (
              <>
                <button type="button" disabled={!!work} aria-expanded={false}
                  aria-label={waiting ? `Answer: ${turn.question}` : `Open: ${turn.question} ${turn.answer}`}
                  onClick={() => setPicked(waiting ? null : { index, changing: false })}
                  className={cn('grid min-h-[52px] w-full items-center gap-x-5 rounded-xl px-5 py-2.5 text-left transition-colors enabled:hover:bg-hover motion-reduce:transition-none [@container_(min-width:620px)]:grid-cols-[190px_minmax(0,1fr)]', FOCUS)}>
                  <span className="truncate text-sm text-text-muted">{turn.question}</span>
                  <span className={cn('truncate text-writing', waiting && 'text-text-muted')}>{waiting ? 'Not answered' : turn.answer}</span>
                </button>
                {turn.review && <div className="px-5 pb-3"><ReviewNote turn={turn} index={index} questions={questions} /></div>}
              </>
            )}
            {/* Kept while another card is up, with the answer it was on and anything typed. */}
            {waiting && (
              <div hidden={!open}>
                <QuestionCard inDeck turn={turn} index={index} questions={questions} canAsk={canAsk} onAnswer={(text) => answer(index, text)} />
              </div>
            )}
            {open && !waiting && (picked?.changing ? (
              <QuestionCard inDeck turn={turn} index={index} canAsk={canAsk}
                questions={{ ...questions, remove: (gone) => { putBack(); remove(gone); } }}
                onCancel={() => setPicked({ index, changing: false })}
                onAnswer={(text) => { putBack(); answer(index, text); }} />
            ) : (
              <div role="group" aria-label={turn.question} tabIndex={-1} className="flex min-h-[300px] flex-col p-5 outline-none"
                onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); putBack(); } }}>
                <div className="flex items-start justify-between gap-4">
                  <h3 className="text-balance pt-0.5 text-heading font-medium">{turn.question}</h3>
                  <button type="button" title="Delete question" aria-label={`Delete: ${turn.question}`} disabled={!!work}
                    onClick={() => { putBack(); remove(index); }} className={ICON}>
                    <X aria-hidden="true" size={16} />
                  </button>
                </div>
                <div className="grid flex-1 place-items-center py-8">
                  <p className={cn('max-w-[560px] whitespace-pre-wrap text-balance break-words text-center', turn.answer!.length > 110 ? 'text-heading' : 'text-section')}>{turn.answer}</p>
                </div>
                <ReviewNote turn={turn} index={index} questions={questions} />
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                  {index === front
                    ? <span className="text-sm text-text-muted">Answered</span>
                    : <button type="button" onClick={putBack} className={TEXT_BUTTON}>Put it back</button>}
                  <button type="button" disabled={!!work} onClick={() => setPicked({ index, changing: true })} className={TEXT_BUTTON}>
                    <Pencil aria-hidden="true" size={15} />
                    Change the answer
                  </button>
                </div>
              </div>
            ))}
          </li>
        );
      })}
      {finding && (
        <li data-card="finding" className={cn(CARD, 'grid min-h-[300px] place-items-center px-5 text-sm text-text-muted', cards.length > 0 && ON_TOP)}>
          <span role="status">Thinking of a question…</span>
        </li>
      )}
    </ol>
  );
}
