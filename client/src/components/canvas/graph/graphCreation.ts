export const rootGraphTypes = [
  { stage: 'ideation', label: 'Idea' },
  { stage: 'direction.mood', label: 'Mood & Tone' },
  { stage: 'direction.look', label: 'Visual Look' },
  { stage: 'vfx', label: 'Effect' },
] as const;

export const graphChildren: Record<string, { stage: string; label: string }[]> = {
  ideation: [{ stage: 'story', label: 'Develop story' }],
  story: [{ stage: 'script', label: 'Add script' }],
  script: [{ stage: 'scene', label: 'Add scene' }],
  scene: [
    { stage: 'storyboard', label: 'Add storyboard' },
    { stage: 'voice', label: 'Add Voice' },
    { stage: 'sound', label: 'Add Sound' },
  ],
  storyboard: [{ stage: 'previs', label: 'Add Previs' }],
  motion_take: [{ stage: 'motion', label: 'Compose Motion' }],
  shot: [{ stage: 'motion_take', label: 'Add Motion Take' }],
  footage: [{ stage: 'assembly', label: 'Assemble Video' }],
  vfx: [{ stage: 'assembly', label: 'Add to Video' }],
  assembly: [{ stage: 'export', label: 'Export Master' }],
  motion: [{ stage: 'export', label: 'Export Deliverable' }],
};
