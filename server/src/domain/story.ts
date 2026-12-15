import { z } from 'zod';

export const storyStructureSchema = z.enum([
  'three_act',
  'slow_burn',
  'fast_escalation',
  'twist_reveal',
  'loop',
  'heros_journey',
  'problem_solution',
  'viral_hook',
  'rhythmic_pulse',
]);
export type StoryStructure = z.infer<typeof storyStructureSchema>;

export const STORY_STRUCTURE_LABELS: Record<StoryStructure, string> = {
  three_act: 'Three-Act',
  slow_burn: 'Slow Burn',
  fast_escalation: 'Fast Escalation',
  twist_reveal: 'Twist Reveal',
  loop: 'Loop',
  heros_journey: "Hero's Journey",
  problem_solution: 'Problem-Solution',
  viral_hook: 'Viral Hook',
  rhythmic_pulse: 'Rhythmic Pulse',
};

export const storyCharacterSchema = z.object({
  name: z.string().trim().min(1),
  role: z.string().trim().default(''),
  description: z.string().trim().optional(),
  assetId: z.string().min(1).optional(),
});
export type StoryCharacter = z.infer<typeof storyCharacterSchema>;

export const storyFieldsSchema = z.object({
  angle: z.string().optional(),
  synopsis: z.string().optional(),
  payoff: z.string().optional(),
  structure: storyStructureSchema.optional(),
  characters: z.array(storyCharacterSchema).optional(),
});
export type StoryFields = z.infer<typeof storyFieldsSchema>;
