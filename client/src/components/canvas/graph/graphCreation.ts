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
    { stage: 'previs', label: 'Add Previs' },
    { stage: 'shot', label: 'Add Shot' },
    { stage: 'voice', label: 'Add Voice' },
    { stage: 'sound', label: 'Add Sound' },
  ],
  previs: [{ stage: 'shot', label: 'Add Shot' }],
  motion_take: [{ stage: 'motion', label: 'Compose Motion' }],
  shot: [{ stage: 'motion_take', label: 'Add Motion Take' }],
  footage: [{ stage: 'assembly', label: 'Assemble Video' }],
  vfx: [{ stage: 'assembly', label: 'Add to Video' }],
  assembly: [{ stage: 'export', label: 'Export Master' }],
  motion: [{ stage: 'export', label: 'Export Deliverable' }],
};
