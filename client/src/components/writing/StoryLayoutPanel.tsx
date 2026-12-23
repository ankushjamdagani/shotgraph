import { useEffect } from 'react';
import { useControls } from 'leva';
import type { StoryLayout } from './useStoryLayout';

/** Development only: adds the Story's choice to the panel that `IdeaLayoutPanel` shows. */
export default function StoryLayoutPanel({ layout, onChange }: { layout: StoryLayout; onChange: (next: StoryLayout) => void }) {
  const { storyLayout } = useControls({
    storyLayout: {
      label: 'Story',
      value: layout,
      options: { 'B Curve above': 'above', 'B2 Text on curve': 'under' } as Record<string, StoryLayout>,
    },
  });
  useEffect(() => onChange(storyLayout), [storyLayout, onChange]);
  return null;
}
