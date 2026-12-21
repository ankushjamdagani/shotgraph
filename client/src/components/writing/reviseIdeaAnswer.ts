import type { IdeaTurn } from '../../../../server/src/domain/writing';

// A whole paragraph is safe to replace only when it has a single unambiguous match.
function locate(premise: string, answer: string) {
  const start = premise.indexOf(answer);
  const end = start + answer.length;
  if (
    start < 0 ||
    premise.lastIndexOf(answer) !== start ||
    (start && !premise.slice(0, start).endsWith('\n\n')) ||
    (end !== premise.length && !premise.slice(end).startsWith('\n\n'))
  )
    return null;
  return { start, end };
}

export function reviseIdeaAnswer(premise: string, turns: IdeaTurn[], index: number, next?: string) {
  const old = turns[index].answer;
  const range = old ? locate(premise, old) : null;
  let pitch = premise;
  if (range) {
    const { start, end } = range;
    if (next) pitch = premise.slice(0, start) + next + premise.slice(end);
    else if (start) pitch = premise.slice(0, start - 2) + premise.slice(end);
    else pitch = premise.slice(end + 2);
  } else if (next) {
    // Insert a previously skipped answer before its first identifiable follow-up.
    const following = turns
      .slice(index + 1)
      .map((t) => t.answer && locate(premise, t.answer))
      .find((r) => !!r);
    pitch = following
      ? premise.slice(0, following.start) + next + '\n\n' + premise.slice(following.start)
      : [premise, next].filter(Boolean).join('\n\n');
  }
  const history = turns.map((turn, i): IdeaTurn => {
    if (i < index) return turn;
    if (i > index) return turn.skipped ? turn : { ...turn, review: { status: 'pending' } };
    const previousAnswers = new Set(turn.previousAnswers);
    if (old && !turn.options.includes(old)) previousAnswers.add(old);
    if (next) previousAnswers.delete(next);
    return {
      ...turn,
      answer: next,
      skipped: !next,
      previousAnswers: [...previousAnswers],
      review: undefined,
    };
  });
  return { pitch, history, needsConfirmation: !!old && !range };
}
