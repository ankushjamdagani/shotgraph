import type { IdeaTurn } from '../../../../server/src/domain/writing';

/** Changes or, without `next`, removes one answer. Answers given after it may no longer fit. */
export function reviseIdeaAnswer(turns: IdeaTurn[], index: number, next?: string): IdeaTurn[] {
  return turns.map((turn, i): IdeaTurn => {
    if (i < index) return turn;
    if (i > index) return turn.answer ? { ...turn, review: { status: 'pending' } } : turn;
    const previous = new Set(turn.previousAnswers);
    if (turn.answer && !turn.options.includes(turn.answer)) previous.add(turn.answer);
    if (next) previous.delete(next);
    return { ...turn, answer: next, skipped: !next, previousAnswers: [...previous], review: undefined };
  });
}

const words = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Whether the premise says something else than when the answers were last known to fit it. */
export function premiseMoved(premise: string, answersPremise: string, turns: IdeaTurn[]) {
  return !!answersPremise && turns.some((turn) => turn.answer) && words(premise) !== words(answersPremise);
}
