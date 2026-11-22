export const rootGraphTypes = [
  { stage: 'ideation', label: 'Idea' },
  { stage: 'assets', label: 'Asset' },
  { stage: 'direction.mood', label: 'Mood' },
  { stage: 'direction.look', label: 'Visual Look' },
  { stage: 'voice', label: 'Sound' },
  { stage: 'vfx', label: 'Effect' },
] as const;

export const graphChildren: Record<string, { stage: string; label: string }[]> = {
  ideation: [{ stage: 'story', label: 'Develop story' }],
  story: [{ stage: 'script', label: 'Add script' }],
  script: [{ stage: 'scene', label: 'Add scene' }],
  scene: [{ stage: 'shot', label: 'Add shot' }, { stage: 'storyboard', label: 'Add storyboard' }],
  storyboard: [{ stage: 'shot', label: 'Add shot' }],
  shot: [{ stage: 'footage', label: 'Add take' }, { stage: 'previs', label: 'Add previs' }],
};
