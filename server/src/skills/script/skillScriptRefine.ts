import { z } from 'zod';
import {
  llmScreenplayScenesSchema,
  validateScreenplayTiming,
  type LlmScreenplayScene,
} from '../../domain/screenplay.js';
import { SkillDefinition, SkillExecutionContext } from '../core/types.js';
import { runModelJson } from '../../runners/modelRunner.js';

export const ScriptRefineInputSchema = z.object({
  instruction: z.string().trim().min(1),
  scenes: z.array(z.any()).default([]),
  targetDurationSec: z.coerce.number().finite().positive().optional(),
  storyContext: z.string().optional(),
  direction: z.string().trim().max(2000).optional(),
  language: z.string().trim().min(2).max(32).default('en'),
});
export type ScriptRefineInput = z.infer<typeof ScriptRefineInputSchema>;

export const ScriptRefineOutputSchema = z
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
export type ScriptRefineOutput = { scenes: LlmScreenplayScene[] };

export function projectScenesForLlm(scenes: ReadonlyArray<Record<string, any>>) {
  return scenes.map((scene) => ({
    slugline: scene.slugline,
    objective: scene.objective,
    elements: (scene.elements ?? []).map((beat: Record<string, any>) => {
      if (beat.kind === 'dialogue') {
        return {
          kind: 'dialogue',
          speaker: beat.speaker,
          line: beat.line,
          ...(beat.delivery !== undefined ? { delivery: beat.delivery } : {}),
          ...(beat.channel !== undefined ? { channel: beat.channel } : {}),
        };
      }
      if (beat.kind === 'action') {
        return { kind: 'action', description: beat.description };
      }
      if (beat.kind === 'silence') {
        return { kind: 'silence', beatNote: beat.beatNote };
      }
      return {
        kind: beat.kind,
        ...(beat.cueType !== undefined ? { cueType: beat.cueType } : {}),
        ...(beat.description !== undefined ? { description: beat.description } : {}),
      };
    }),
  }));
}

export const skillScriptRefine: SkillDefinition<ScriptRefineInput, ScriptRefineOutput> = {
  id: 'skill-script-refine',
  name: 'Refine Screenplay',
  description: 'Refines existing screenplay scenes and beats according to a targeted creative instruction.',
  version: '1.0.0',
  inputSchema: ScriptRefineInputSchema,
  outputSchema: ScriptRefineOutputSchema,

  async execute(input: ScriptRefineInput, context: SkillExecutionContext): Promise<ScriptRefineOutput> {
    const prompt = `You are a film script doctor revising an existing screenplay.
Write in language "${input.language}".
${input.targetDurationSec ? `TARGET TOTAL DURATION: ~${input.targetDurationSec} seconds` : ''}
${input.storyContext ? `STORY CONTEXT:\n${input.storyContext}\n` : ''}
SCRIPT DIRECTION:
${input.direction || 'No script direction provided.'}

STYLE GUIDE:
${context.styleGuideMd || 'Preserve dramatic tone and subtext.'}

CURRENT SCREENPLAY SCENES:
${JSON.stringify(projectScenesForLlm(input.scenes), null, 2)}

REVISION INSTRUCTION:
${input.instruction}

RULES:
1. Apply the revision instruction cleanly while preserving scene structure, names, and elements not asked to change.
2. Keep every element typed as "action", "dialogue", "silence", or "cue".
3. Action, silence and cue text describe only the story world. The look, render style, medium and format in SCRIPT
   DIRECTION (e.g. "stop-motion", "16mm", "tactile") are never written into them.

Return valid JSON matching:
{
  "scenes": [
    {
      "id": "sc_1",
      "slugline": "INT. LOCATION - DAY",
      "objective": "What changes dramatically in this scene",
      "elements": [
        { "id": "b_1", "kind": "action", "description": "..." }
      ]
    }
  ]
}`;

    return runModelJson<ScriptRefineOutput>(prompt, context.modelEngine, {
      ...context,
      cwd: context.projectRoot,
      model: context.modelName,
    });
  },
};
