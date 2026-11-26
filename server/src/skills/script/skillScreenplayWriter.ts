import { z } from 'zod';
import {
  projectModeSchema,
  screenplayScenesSchema,
  validateScreenplayTiming,
  type ScreenplayScene,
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
  callToAction: z.string().trim().default(''),
});
export type ScreenplayWriterInput = z.infer<typeof ScreenplayWriterInputSchema>;

export const ScreenplayWriterOutputSchema = z
  .object({
    scenes: screenplayScenesSchema,
  })
  .strict()
  .superRefine((doc, ctx) => {
    const report = validateScreenplayTiming(doc.scenes);
    if (!report.valid) {
      for (const issue of report.issues) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: issue });
      }
    }
  });
export type ScreenplayWriterOutput = { scenes: ScreenplayScene[] };

export const skillScreenplayWriter: SkillDefinition<ScreenplayWriterInput, ScreenplayWriterOutput> = {
  id: 'skill-screenplay-writer',
  name: 'Typed Film Screenplay Writer',
  description:
    'Develops a typed screenplay with scene sluglines, dramatic objectives, multi-speaker dialogue, action beats, cues, and intentional silence.',
  version: '2.0.0',
  inputSchema: ScreenplayWriterInputSchema,
  outputSchema: ScreenplayWriterOutputSchema,

  async execute(input: ScreenplayWriterInput, context: SkillExecutionContext): Promise<ScreenplayWriterOutput> {
    const castBlock = input.characters.length
      ? input.characters.map((c) => `- ${c.name}: ${c.description || 'Cast member'}`).join('\n')
      : 'None pre-defined; introduce only characters grounded in the premise/synopsis.';

    const prompt = `You are a film screenwriter developing a concise, timed screenplay.
Write in language "${input.language}" for project mode "${input.mode}"${input.genre ? ` (genre: ${input.genre})` : ''}.

TITLE: ${input.title}
PREMISE: ${input.premise}
SYNOPSIS: ${input.synopsis || 'None provided beyond premise.'}
TARGET TOTAL DURATION: ${input.targetDurationSec} seconds
CAST:
${castBlock}
${input.callToAction ? `EXPLICIT CTA: ${input.callToAction}` : 'DO NOT add any creator hook, subscribe prompt, or promotional call to action.'}

STYLE & DIRECTION CONTEXT:
${context.styleGuideMd || 'Respect dramatic tone and subtext.'}

RULES:
1. Structure the screenplay into scenes with id, slugline (e.g. "INT. LOCATION - NIGHT"), objective, optional emotionalShift ("guarded -> unsettled"), and beats[].
2. Each beat has id, durationSec (> 0), and one of:
   - "action": { kind: "action", description, durationSec }
   - "dialogue": { kind: "dialogue", speaker, line, delivery? (brief tone/parenthetical), channel ("on_screen" | "off_screen" | "voice_over"), durationSec }
   - "silence": { kind: "silence", beatNote, durationSec }
   - "cue": { kind: "cue", cueType ("sound" | "music" | "title" | "vfx"), description, durationSec }
3. Keep spoken dialogue natural and paced under ~4 words per second.
4. Preserve all factual names, relationships, and intended ending.

Return valid JSON matching:
{
  "scenes": [
    {
      "id": "sc_1",
      "slugline": "INT. LOCATION - DAY",
      "objective": "What changes dramatically in this scene",
      "emotionalShift": "guarded -> unsettled",
      "beats": [
        { "id": "b_1", "kind": "action", "description": "...", "durationSec": 4 },
        { "id": "b_2", "kind": "silence", "beatNote": "They sit without speaking.", "durationSec": 3 }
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
