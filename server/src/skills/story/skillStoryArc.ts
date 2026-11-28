import { z } from 'zod';
import type { SkillDefinition } from '../core/types.js';
import { runModelJson } from '../../runners/modelRunner.js';
import { ideaFieldsSchema } from '../../domain/idea.js';
import { storyCharacterSchema } from '../../domain/story.js';

export const storyArcTargetFieldSchema = z.enum([
  'all',
  'premise',
  'synopsis',
  'payoff',
  'distinction',
  'characters',
]);
export type StoryArcTargetField = z.infer<typeof storyArcTargetFieldSchema>;

export const storyArcInput = z.object({
  premise: z.string().trim().min(1).max(12000),
  synopsis: z.string().max(24000).default(''),
  structure: z.string().min(1).max(100),
  pacing: z.string().min(1).max(100),
  durationSec: z.number().positive().max(86400),
  targetField: storyArcTargetFieldSchema.default('all'),
  direction: z.string().trim().max(2000).optional(),
  payoff: z.string().max(1000).optional(),
  distinction: z.string().max(500).optional(),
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
  idea: ideaFieldsSchema.optional(),
});

export const storyArcOutput = z
  .object({
    premise: z.string().trim().min(1).max(4000).optional(),
    synopsis: z.string().trim().min(1).max(24000).optional(),
    payoff: z.string().trim().max(1000).optional(),
    distinction: z.string().trim().max(500).optional(),
    characters: z.array(storyCharacterSchema).optional(),
  })
  .strict();

export const skillStoryArc: SkillDefinition<z.infer<typeof storyArcInput>, z.infer<typeof storyArcOutput>> = {
  id: 'skill-story-arc',
  name: 'Story narrative arc',
  version: '1.0.0',
  description: 'Develops or refines the Story node (full story or a specific field) while preserving context.',
  inputSchema: storyArcInput,
  outputSchema: storyArcOutput,
  async execute(input, context) {
    const target = input.targetField ?? 'all';

    if (target === 'characters') {
      const res = await runModelJson<{ characters?: Array<{ name: string; role: string }> }>(
        'Create one or more newly introduced story characters (supporting ally, foil, or embodied antagonist) based on the user direction and story/idea context. Do not duplicate the Idea protagonist.\n' +
          JSON.stringify(input) +
          '\nReturn only JSON: {"characters":[{"name":"character name","role":"concise role in this story"}]}.',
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
        premise: '{"premise":"concise 1-sentence story hook/premise"}',
        synopsis: '{"synopsis":"complete narrative arc with clear progression and resolution"}',
        payoff: '{"payoff":"concrete ending beat or emotional resolution (under 20 words)"}',
        distinction: '{"distinction":"what makes this story angle distinct (under 12 words)"}',
      };
      return runModelJson(
        `Refine ONLY the "${target}" field for this Story based on the user direction and surrounding story/idea context. Respect runtime, structure, and pacing.\n` +
          JSON.stringify(input) +
          `\nReturn only JSON: ${fieldSpec[target]}.`,
        context.modelEngine,
        { ...context, cwd: context.projectRoot, model: context.modelName },
      );
    }

    return runModelJson(
      'Develop this selected Story into a complete cinematic narrative arc. Preserve the supplied protagonist, relationships, bound assets/props/environments, setting and intended ending unless the user direction asks to adjust them. If "direction" is provided, apply it to shape or revise the story as a whole (including premise if requested). Do not substitute an unrelated concept or add a promotional CTA. Respect the requested runtime, structure and pacing.\n' +
        JSON.stringify(input) +
        '\nReturn only JSON: {"premise":"concise 1-sentence story hook/premise","synopsis":"complete narrative arc with clear progression and resolution","payoff":"concrete ending beat or emotional resolution (under 20 words)","distinction":"what makes this angle distinct (under 12 words)","characters":[{"name":"supporting or newly introduced character name","role":"brief role in this story"}]}.',
      context.modelEngine,
      { ...context, cwd: context.projectRoot, model: context.modelName },
    );
  },
};
