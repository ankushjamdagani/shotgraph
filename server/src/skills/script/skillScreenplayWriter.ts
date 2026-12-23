import { creativeBriefSchema, briefContext } from '../../domain/creativeBrief.js';
import { formWords } from '../../domain/filmForm.js';
import { z } from 'zod';
import {
  llmScreenplayScenesSchema,
  validateScreenplayTiming,
  type LlmScreenplayScene,
} from '../../domain/screenplay.js';
import { SkillDefinition, SkillExecutionContext } from '../core/types.js';
import { runModelJson } from '../../runners/modelRunner.js';

export const ScreenplayWriterInputSchema = z.object({
  premise: z.string().trim().min(1),
  synopsis: z.string().optional().default(''),
  storyContext: z.string().optional(),
  title: z.string().trim().min(1).default('Untitled Film'),
  genre: z.string().trim().optional(),
  creativeBrief: creativeBriefSchema.optional(),
  direction: z.string().trim().max(2000).optional(),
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
    scenes: llmScreenplayScenesSchema,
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
export type ScreenplayWriterOutput = { scenes: LlmScreenplayScene[] };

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
Write in language "${input.language}" for a film of this form: ${formWords(input.creativeBrief)}${input.genre ? ` (genre: ${input.genre})` : ''}.

TITLE: ${input.title}
PREMISE: ${input.premise}
SYNOPSIS: ${input.synopsis || 'None provided beyond premise.'}
${input.storyContext ? 'SUPPORTING CONTEXT (defer to the synopsis if details conflict): ' + input.storyContext + '\n' : ''}TARGET TOTAL DURATION: ${input.targetDurationSec} seconds
CAST:
${castBlock}
${input.callToAction ? `EXPLICIT CTA: ${input.callToAction}` : 'DO NOT add any creator hook, subscribe prompt, or promotional call to action.'}

${input.creativeBrief ? briefContext(input.creativeBrief) + '\n' : ''}SCRIPT DIRECTION:
${input.direction || 'No script direction provided.'}

STYLE GUIDE:
${context.styleGuideMd || 'Respect dramatic tone and subtext.'}

Use the synopsis as the narrative source. Identify its key events and turn them into playable scenes, preserving their sequence, causes and consequences. Play a paragraph marked "Ending:" as the last beat. Pace scenes for the target runtime. Do not add unrelated subplots or output a separate outline.

RULES:
1. Structure the screenplay into scenes with id, slugline (e.g. "INT. LOCATION - NIGHT"), objective, and elements[].
2. Each element has id and one of:
   - "action": { kind: "action", description }
   - "dialogue": { kind: "dialogue", speaker, line, delivery? (brief tone/parenthetical), channel ("on_screen" | "off_screen" | "voice_over") }
   - "silence": { kind: "silence", beatNote }
   - "cue": { kind: "cue", cueType ("sound" | "music" | "title" | "vfx"), description }
3. Keep spoken dialogue natural and paced for the target runtime (~${input.targetDurationSec}s total).
4. Preserve all factual names, relationships, and intended ending.
5. Action lines describe only what happens and what is seen or heard in the story world. The look, render style,
   medium and format in SCRIPT DIRECTION and STYLE GUIDE (e.g. "stop-motion", "16mm", "tactile", "anime", "vertical")
   shape your choices but are never written into action, silence or cue text: write "Barnaby trots up the stairs",
   not "In tactile stop-motion, Barnaby trots up the stairs".
6. Each character is one person: never introduce a role description (e.g. "the keeper") as a separate character
   from a named cast member it describes.

Return valid JSON matching:
{
  "scenes": [
    {
      "id": "sc_1",
      "slugline": "INT. LOCATION - DAY",
      "objective": "What changes dramatically in this scene",
      "elements": [
        { "id": "b_1", "kind": "action", "description": "..." },
        { "id": "b_2", "kind": "silence", "beatNote": "They sit without speaking." }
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
