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
  payoff: z.string().optional(),
  formatNotes: z.string().optional(),
  scale: ideaScaleSchema.optional(),
});
export type IdeaFields = z.infer<typeof ideaFieldsSchema>;

const EXPANSIVE_SCALE_RE =
  /\b(interstellar|galactic|galaxy|universe|multiverse|world[- ]?building|empire|empires|kingdom|kingdoms|faction|factions|war|wars|warfare|army|armies|legion|legions|apocalypse|post-apocalyptic|civilization|planet|planets|planetary|realm|realms|dynasty|rebellion|uprising|invasion)\b/i;

const MULTI_LOCATION_SCALE_RE =
  /\b(chase|chases|pursuit|highway|freeway|motorway|interstate|convoy|multi[- ]?vehicle|vehicles|road[- ]?trip|journey|odyssey|quest|trek|voyage|tour|expedition|heist|crew|squad|gang|several\s+(?:places|locations|cities|stops)|across\s+(?:the\s+)?(?:city|country|town|state|desert|mountains)|train|flight|airport|hotel|hospital|city)\b/i;

/**
 * Infers a production scale from raw idea/answer text when the model omits `scale`.
 */
export function inferIdeaScale(text: string): IdeaScale {
  if (EXPANSIVE_SCALE_RE.test(text)) return 'expansive';
  if (MULTI_LOCATION_SCALE_RE.test(text)) return 'multi_location';
  return 'contained';
}
