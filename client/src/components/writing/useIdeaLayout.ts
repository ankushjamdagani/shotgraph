import { useCallback, useState } from 'react';

/** `poster` is C6 on the design canvas, `card` is C2. */
export type IdeaLayout = 'poster' | 'card';
/** `rows` is 10F with 11 + 12 on the design canvas, `deck` is 11E and `paragraph` is 11O with the box of 11R. */
export type AnswersLayout = 'rows' | 'deck' | 'paragraph';
export const IDEA_LAYOUT_KEY = 'shotgraph:idea-layout';
export const ANSWERS_LAYOUT_KEY = 'shotgraph:idea-answers';

/** Layouts on trial can be chosen only in development. A build shows the usual one. */
function useTrial<T extends string>(key: string, usual: T, others: readonly T[]) {
  const [layout, setLayout] = useState<T>(() =>
    (import.meta.env.DEV && others.find((other) => other === localStorage.getItem(key))) || usual);
  const change = useCallback((next: T) => {
    localStorage.setItem(key, next);
    setLayout(next);
  }, [key]);
  return [layout, change] as const;
}

export const useIdeaLayout = () => useTrial<IdeaLayout>(IDEA_LAYOUT_KEY, 'poster', ['card']);
export const useAnswersLayout = () => useTrial<AnswersLayout>(ANSWERS_LAYOUT_KEY, 'rows', ['deck', 'paragraph']);
