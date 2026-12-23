import { useCallback, useState } from 'react';

/** `poster` is C6 on the design canvas, `card` is C2. */
export type IdeaLayout = 'poster' | 'card';
export const IDEA_LAYOUT_KEY = 'shotgraph:idea-layout';

/** Both layouts are on trial, so the choice exists only in development. A build shows the poster. */
export function useIdeaLayout() {
  const [layout, setLayout] = useState<IdeaLayout>(() =>
    import.meta.env.DEV && localStorage.getItem(IDEA_LAYOUT_KEY) === 'card' ? 'card' : 'poster');
  const change = useCallback((next: IdeaLayout) => {
    localStorage.setItem(IDEA_LAYOUT_KEY, next);
    setLayout(next);
  }, []);
  return [layout, change] as const;
}
