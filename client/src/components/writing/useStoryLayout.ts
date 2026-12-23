import { useCallback, useState } from 'react';

/** `above` is B on the design canvas, `under` is B2. */
export type StoryLayout = 'above' | 'under';
export const STORY_LAYOUT_KEY = 'shotgraph:story-layout';

/** Both layouts are on trial, so the choice exists only in development. A build puts the curve above the text. */
export function useStoryLayout() {
  const [layout, setLayout] = useState<StoryLayout>(() =>
    import.meta.env.DEV && localStorage.getItem(STORY_LAYOUT_KEY) === 'under' ? 'under' : 'above');
  const change = useCallback((next: StoryLayout) => {
    localStorage.setItem(STORY_LAYOUT_KEY, next);
    setLayout(next);
  }, []);
  return [layout, change] as const;
}
