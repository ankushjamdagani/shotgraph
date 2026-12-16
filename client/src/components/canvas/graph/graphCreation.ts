export const rootGraphTypes = [
  { stage: 'ideation', label: 'Idea' },
  { stage: 'treatment', label: 'Treatment' },
  { stage: 'vfx', label: 'Effect' },
] as const;

export const graphChildren: Record<string, { stage: string; label: string }[]> = {
  ideation: [{ stage: 'story', label: 'Develop story' }],
  story: [{ stage: 'script', label: 'Add script' }],
  // A Scene's Previs is made with it; Shots come from a shot plan (directly, or by approving its rehearsal).
  scene: [{ stage: 'shot', label: 'Add Shot' }],
  motion_take: [{ stage: 'motion', label: 'Compose Motion' }],
  shot: [{ stage: 'motion_take', label: 'Add Motion Take' }],
  footage: [{ stage: 'assembly', label: 'Assemble Video' }],
  vfx: [{ stage: 'assembly', label: 'Add to Video' }],
  assembly: [{ stage: 'export', label: 'Export Master' }],
  motion: [{ stage: 'export', label: 'Export Deliverable' }],
};
