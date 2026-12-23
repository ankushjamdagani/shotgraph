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

/** What each structure asks of a story. The Story page draws the same shapes in `storyShape.ts`: keep them in step. */
const STRUCTURE_MEANINGS: Record<StoryStructure, string> = {
  three_act: 'a calm setup in the first quarter, a confrontation that keeps rising to its peak about three quarters in, then a resolution that lets the tension fall',
  slow_burn: 'quiet for almost half of the film, with pressure that builds so gradually it is barely noticed, and one release at the very end, the most intense moment',
  fast_escalation: 'a trigger straight away, then distinct steps that each make things worse, up to the worst at the end, with no real relief in between',
  twist_reveal: 'the audience is led to assume one thing, small doubts gather while the surface stays calm, and about three quarters in one reveal changes the meaning of everything before it',
  loop: 'it leaves its first moment, is furthest from it halfway through, and returns to it, so the last moment leads straight back into the first and the film could play again',
  heros_journey: 'a call pulls someone out of ordinary life, trials bring them to a low point around the middle, they rise to the hardest test near the end, and return changed',
  problem_solution: 'it opens on a problem already felt, a first attempt shows how hard it is, and the solution brings steady relief until calm at the end',
  viral_hook: 'the most striking moment comes first, then the film drops back to explain it while one question stays open, and the ending pays that question off as strongly as it began',
  rhythmic_pulse: 'a short pattern of peaks and rests repeats, halfway through it breaks into stillness, and then the pattern comes back changed',
};

/** The structure as a model should read it: its name and what that name means here. */
export const describeStructure = (structure: StoryStructure = 'three_act') =>
  `${STORY_STRUCTURE_LABELS[structure]}: ${STRUCTURE_MEANINGS[structure]}.`;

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
