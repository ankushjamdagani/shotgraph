import { z } from 'zod';

export const ideaScaleSchema = z.enum(['contained', 'multi_location', 'expansive']);
export type IdeaScale = z.infer<typeof ideaScaleSchema>;

export const ideaProtagonistSchema = z.object({
  nameOrRole: z.string().default(''),
  want: z.string().default(''),
  flaw: z.string().default(''),
});
export type IdeaProtagonist = z.infer<typeof ideaProtagonistSchema>;

export const ideaFieldsSchema = z.object({
  logLine: z.string().optional(),
  protagonist: ideaProtagonistSchema.optional(),
  opposition: z.string().optional(),
  stakes: z.string().optional(),
  dramaticQuestion: z.string().optional(),
  endingFeel: z.string().optional(),
  scale: ideaScaleSchema.optional(),
});
export type IdeaFields = z.infer<typeof ideaFieldsSchema>;
