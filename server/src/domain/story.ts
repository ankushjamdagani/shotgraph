import { z } from 'zod';

export const storyStructureSchema = z.enum([
  'three_act',
  'heros_journey',
  'viral_hook',
  'problem_solution',
]);
export type StoryStructure = z.infer<typeof storyStructureSchema>;

export const storyPacingSchema = z.enum([
  'fast_escalation',
  'slow_burn',
  'rhythmic_pulse',
  'twist_reveal',
]);
export type StoryPacing = z.infer<typeof storyPacingSchema>;

export const storyCharacterSchema = z.object({
  name: z.string().trim().min(1),
  role: z.string().trim().default(''),
  assetId: z.string().min(1).optional(),
});
export type StoryCharacter = z.infer<typeof storyCharacterSchema>;

export const storyFieldsSchema = z.object({
  payoff: z.string().optional(),
  distinction: z.string().optional(),
  structure: storyStructureSchema.optional(),
  pacing: storyPacingSchema.optional(),
  characters: z.array(storyCharacterSchema).optional(),
});
export type StoryFields = z.infer<typeof storyFieldsSchema>;
