export const rootGraphTypes = [
  { stage: 'ideation', label: 'Idea' },
  { stage: 'treatment', label: 'Treatment' },
] as const;

export const graphChildren: Record<string, { stage: string; label: string }[]> = {
  ideation: [{ stage: 'story', label: 'Develop story' }],
  story: [{ stage: 'script', label: 'Add script' }],
  // A Scene's Previs is made with it; Shots come from a shot plan (directly, or by approving its rehearsal).
  scene: [{ stage: 'shot', label: 'Add Shot' }],
};
