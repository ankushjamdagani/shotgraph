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

/** The whole story. The synopsis stops before the ending, which has its own field. */
export function storyText(story?: { synopsis?: string; textContent?: string; payoff?: string }): string {
  const told = (story?.synopsis ?? story?.textContent)?.trim();
  const ending = story?.payoff?.trim();
  return told && ending ? `${told}\n\nEnding: ${ending}` : told ?? '';
}

/** What every prompt asks a story to be, so it fills the opening, middle and ending on the page. */
export const SYNOPSIS_SPEC =
  'two paragraphs of continuous prose separated by an empty line: first how it starts, then what gets harder and what that leads to. Stop before the ending, which belongs in payoff. No headings, lists or scene headings';
export const ENDING_SPEC = 'the ending: what happens last, as one or two concrete sentences (under 30 words)';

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
