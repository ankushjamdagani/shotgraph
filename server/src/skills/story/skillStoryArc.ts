import { creativeBriefSchema } from '../../domain/creativeBrief.js';
import { z } from 'zod';
import type { SkillDefinition } from '../core/types.js';
import { runModelJson } from '../../runners/modelRunner.js';
import { ideaInputSchema } from '../../domain/idea.js';
import {
  STORY_STRUCTURE_LABELS,
  storyCharacterSchema,
  storyStructureSchema,
  type StoryStructure,
} from '../../domain/story.js';

export const storyArcTargetFieldSchema = z.enum([
  'all',
  'synopsis',
  'payoff',
  'angle',
  'characters',
]);
export type StoryArcTargetField = z.infer<typeof storyArcTargetFieldSchema>;

const ANSWERS_RULE =
  'idea.answers are decisions the writer made: keep every one of them true in the story. If an answer contradicts idea.pitch, follow the pitch.';

export const storyArcInput = z.object({
  synopsis: z.string().max(24000).default(''),
  structure: storyStructureSchema.default('three_act'),
  durationSec: z.number().positive().max(86400),
  targetField: storyArcTargetFieldSchema.default('all'),
  direction: z.string().trim().max(2000).optional(),
  payoff: z.string().max(1000).optional(),
  angle: z.string().max(500).optional(),
  characters: z.array(storyCharacterSchema).optional(),
  assets: z
    .array(
      z.object({
        name: z.string(),
        category: z.string(),
        description: z.string().optional(),
      }),
    )
    .optional(),
  idea: ideaInputSchema.optional(),
  creativeBrief: creativeBriefSchema.optional(),
});

export const storyArcOutput = z
  .object({
    synopsis: z.string().trim().min(1).max(24000).optional(),
    payoff: z.string().trim().max(1000).optional(),
    angle: z.string().trim().max(500).optional(),
    characters: z.array(storyCharacterSchema).optional(),
  })
  .strict();

export const skillStoryArc: SkillDefinition<z.infer<typeof storyArcInput>, z.infer<typeof storyArcOutput>> = {
  id: 'skill-story-arc',
  name: 'Story narrative arc',
  version: '2.0.0',
  description: 'Develops or refines the Story node (full story or a specific field) while preserving context.',
  inputSchema: storyArcInput,
  outputSchema: storyArcOutput,
  async execute(input, context) {
    const target = input.targetField ?? 'all';
    const structureLabel = STORY_STRUCTURE_LABELS[input.structure as StoryStructure] ?? input.structure;

    if (target === 'characters') {
      const res = await runModelJson<{ characters?: Array<{ name: string; role: string; description?: string }> }>(
        'Create one or more newly introduced story characters (supporting ally, foil, or embodied antagonist) based on the user direction and story/idea context.\n' +
          JSON.stringify({ ...input, structureLabel }) +
          '\nReturn only JSON: {"characters":[{"name":"character name","role":"concise role in this story","description":"optional short visual/character note"}]}.',
        context.modelEngine,
        { ...context, cwd: context.projectRoot, model: context.modelName },
      );
      const existing = input.characters ?? [];
      const created = Array.isArray(res.characters) ? res.characters : [];
      const seen = new Set(existing.map((c) => c.name.trim().toLowerCase()));
      const merged = [
        ...existing,
        ...created.filter((c) => c.name?.trim() && !seen.has(c.name.trim().toLowerCase())),
      ];
      return { characters: merged };
    }

    if (target !== 'all') {
      const fieldSpec: Record<Exclude<StoryArcTargetField, 'all' | 'characters'>, string> = {
        synopsis: '{"synopsis":"continuous prose describing the opening, key events, their consequences and the ending, without scene headings or lists"}',
        payoff: '{"payoff":"concrete ending or emotional resolution (under 20 words)"}',
        angle: '{"angle":"one-line angle explaining what makes this story variant distinct (under 12 words)"}',
      };
      return runModelJson(
        `Refine ONLY the "${target}" field for this Story based on the user direction and surrounding story/idea context. Respect runtime and structure (${structureLabel}).\n` +
          JSON.stringify({ ...input, structureLabel }) +
          `\n${ANSWERS_RULE}\nReturn only JSON: ${fieldSpec[target]}.`,
        context.modelEngine,
        { ...context, cwd: context.projectRoot, model: context.modelName },
      );
    }

    return runModelJson(
      `Develop this selected Story into a complete cinematic narrative arc. Preserve the supplied characters, bound assets/props/environments, setting and intended ending unless the user direction or Idea changes ask to adjust them. If "direction" is provided, apply it to shape or revise the story as a whole. Do not substitute an unrelated concept or add a promotional CTA. Respect the requested runtime and structure (${structureLabel}).\n` +
        JSON.stringify({ ...input, structureLabel }) +
        `\n${ANSWERS_RULE}` +
        '\nReturn only JSON: {"synopsis":"continuous prose describing the opening, key events, their consequences and the ending, without scene headings or lists","payoff":"concrete ending or emotional resolution (under 20 words)","angle":"one-line angle explaining what makes this variant distinct (under 12 words)","characters":[{"name":"character name","role":"brief role in this story","description":"optional short character note"}]}.',
      context.modelEngine,
      { ...context, cwd: context.projectRoot, model: context.modelName },
    );
  },
};
