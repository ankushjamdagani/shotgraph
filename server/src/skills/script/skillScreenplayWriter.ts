import { z } from 'zod';
import {
  projectModeSchema,
  screenplayDocumentSchema,
  validateScreenplayTiming,
  type ScreenplayDocument,
} from '../../domain/screenplay.js';
import { SkillDefinition, SkillExecutionContext } from '../core/types.js';
import { runModelJson } from '../../runners/modelRunner.js';

export const ScreenplayWriterInputSchema = z.object({
  premise: z.string().trim().min(1),
  synopsis: z.string().optional().default(''),
  title: z.string().trim().min(1).default('Untitled Film'),
  mode: projectModeSchema.default('narrative_film'),
  genre: z.string().trim().optional(),
  language: z.string().trim().min(2).max(32).default('en'),
  targetDurationSec: z.coerce.number().finite().positive().default(60),
  characters: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string().min(1),
        description: z.string().optional(),
      })
    )
    .default([]),
  allowSilence: z.boolean().default(true),
  callToAction: z.string().trim().default(''),
});
export type ScreenplayWriterInput = z.infer<typeof ScreenplayWriterInputSchema>;

export const ScreenplayWriterOutputSchema = screenplayDocumentSchema.superRefine((doc, ctx) => {
  const report = validateScreenplayTiming(doc);
  if (!report.valid) {
    for (const issue of report.issues) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: issue });
    }
  }
});
export type ScreenplayWriterOutput = ScreenplayDocument;

export const skillScreenplayWriter: SkillDefinition<ScreenplayWriterInput, ScreenplayWriterOutput> = {
  id: 'skill-screenplay-writer',
  name: 'Typed Film Screenplay Writer',
  description:
    'Develops a typed screenplay with scene sluglines, dramatic objectives, multi-speaker dialogue, parentheticals, action blocks, and intentional silence.',
  version: '1.0.0',
  inputSchema: ScreenplayWriterInputSchema,
  outputSchema: ScreenplayWriterOutputSchema,

  async execute(input: ScreenplayWriterInput, context: SkillExecutionContext): Promise<ScreenplayWriterOutput> {
    const castBlock = input.characters.length
      ? input.characters.map((c) => `- ${c.name}${c.id ? ` (id: ${c.id})` : ''}: ${c.description || 'Cast member'}`).join('\n')
      : 'None pre-defined; introduce only characters grounded in the premise/synopsis.';

    const prompt = `You are a film screenwriter developing a typed screenplay document.
Write in language "${input.language}" for project mode "${input.mode}"${input.genre ? ` (genre: ${input.genre})` : ''}.

TITLE: ${input.title}
PREMISE: ${input.premise}
SYNOPSIS: ${input.synopsis || 'None provided beyond premise.'}
TARGET DURATION: ${input.targetDurationSec} seconds
CAST / ASSETS:
${castBlock}
${input.callToAction ? `EXPLICIT CTA: ${input.callToAction}` : 'DO NOT add any creator hook, subscribe prompt, or promotional call to action.'}

STYLE CONTEXT:
${context.styleGuideMd || 'Respect dramatic tone and subtext.'}

RULES:
1. Structure the screenplay into scenes with slugline, intExt, location, timeOfDay, dramatic objective, emotionalStart/emotionalEnd, language ("${input.language}"), and targetDurationSec.
2. Each scene contains typed elements:
   - "action": visual blocking and physical behavior
   - "dialogue": characterName, optional characterId, line, optional parenthetical/delivery/overlapping/offScreen/voiceOver, durationSec
   - "silence": explicit quiet pause or stillness (durationSec, beatNote). A completely silent scene is valid when appropriate; do NOT force voiceover narration into silent scenes.
   - "cue": sound, music, title, or vfx cue
3. Preserve all factual names, relationships, and intended ending.

Return valid JSON matching:
{
  "schemaVersion": 1,
  "mode": "${input.mode}",
  "title": "${input.title}",
  "genre": ${JSON.stringify(input.genre ?? '')},
  "language": "${input.language}",
  "scenes": [
    {
      "id": "sc_1",
      "sceneNumber": 1,
      "slugline": "INT. LOCATION - DAY",
      "intExt": "INT.",
      "location": "LOCATION",
      "timeOfDay": "DAY",
      "objective": "What changes dramatically in this scene",
      "emotionalStart": "guarded",
      "emotionalEnd": "unsettled",
      "language": "${input.language}",
      "targetDurationSec": ${input.targetDurationSec},
      "elements": [
        { "id": "el_1", "kind": "action", "description": "...", "durationSec": 4 },
        { "id": "el_2", "kind": "silence", "durationSec": 3, "beatNote": "They sit without speaking." }
      ]
    }
  ]
}`;

    return runModelJson<ScreenplayWriterOutput>(prompt, context.modelEngine, {
      ...context,
      cwd: context.projectRoot,
      model: context.modelName,
    });
  },
};
