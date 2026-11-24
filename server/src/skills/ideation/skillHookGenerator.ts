import { z } from 'zod';
import { SkillDefinition, SkillExecutionContext } from '../core/types.js';
import { runModelJson } from '../../runners/modelRunner.js';

export const HookGeneratorInputSchema = z.object({
  topicOrProduct: z.string(),
  coreValueProp: z.string(),
  narrativeThesis: z.string().default(''),
  targetAudience: z.string(),
  tone: z.enum(['punchy_bold', 'humorous', 'curiosity_gap', 'contrarian', 'educational', 'conversational']).default('punchy_bold'),
  aspectRatio: z.enum(['9:16', '16:9', '1:1', '2.39:1']).default('9:16'),
});
export type HookGeneratorInput = z.infer<typeof HookGeneratorInputSchema>;

export const HookCandidateSchema = z.object({
  id: z.string(),
  spokenWords: z.string(), // Hook voiceover line (under 12 words)
  visualAction: z.string(), // What the camera/background does in first 2 seconds
  onScreenText: z.string(), // Big bold kinetic text (3-5 words max)
  sfxCue: z.string(), // e.g. "punch_in_sound", "counter_click"
  retentionAngle: z.string(), // Why this stops the scroll
});
export type HookCandidate = z.infer<typeof HookCandidateSchema>;

export const HookGeneratorOutputSchema = z.object({
  candidates: z.array(HookCandidateSchema),
  recommendationReason: z.string(),
});
export type HookGeneratorOutput = z.infer<typeof HookGeneratorOutputSchema>;

export const skillHookGenerator: SkillDefinition<HookGeneratorInput, HookGeneratorOutput> = {
  id: 'skill-hook-generator',
  name: '3-Second Scroll-Stopping Hook Generator',
  description: 'Generates high-retention 3-second video hooks with pattern-interrupt spoken lines, kinetic text, and camera action.',
  version: '1.1.0',
  inputSchema: HookGeneratorInputSchema,
  outputSchema: HookGeneratorOutputSchema,

  async execute(input: HookGeneratorInput, context: SkillExecutionContext): Promise<HookGeneratorOutput> {
    const personal = input.targetAudience === 'personal_family';
    const prompt = `You are a film opening writer. Generate 3 distinct opening hook candidates, each about 3 seconds long.

BRIEF: ${input.coreValueProp}
NARRATIVE THESIS: ${input.narrativeThesis || 'Not supplied; follow the brief without inventing a thesis.'}
PROJECT: ${input.topicOrProduct}
TARGET AUDIENCE: ${personal ? 'Personal / Family & Friends: a private celebration or shared memory, not a sales pitch.' : input.targetAudience}
TONE: ${input.tone}
${input.tone === 'conversational' ? 'Use natural, sincere, conversational language. Avoid contrarian framing, cynicism, clickbait, and forced jokes.' : 'Honor the requested tone while staying faithful to the brief and thesis.'}
ASPECT RATIO: ${input.aspectRatio}

VISUAL STYLE REFERENCE (visual treatment only; the brief, thesis, audience and tone take priority):
${context.styleGuideMd || 'Use a visual treatment appropriate to the brief.'}

RULES:
1. Ground every candidate in the supplied brief and narrative thesis. Do not invent names, dates, shared events, relationship milestones, or biographical facts.
2. Spoken words must be under 12 words, speakable in about 3 seconds. On-screen text is optional and at most 5 words; let the selected tone determine its treatment.
3. ${personal ? 'Use affectionate, relationship-focused openings. A sincere birthday wish is welcome when the brief requests a birthday. Do not add sales language, creator advice, social-media calls to action, or claims about the relationship.' : 'Make the opening engaging for the selected audience without forcing promotional language or calls to action.'}
4. ${personal ? 'Use gentle visual and sound suggestions appropriate to a personal film; do not force pattern interrupts or punch-ins.' : 'Choose visual movement and sound that fit the brief and selected tone.'}
5. Compose for the requested aspect ratio. Keep important text clear of frame edges; do not assume a portrait social-media layout for other formats.

Return JSON with this structure, populated with original candidates that follow the supplied brief:
{
  "candidates": [
    {
      "id": "hook_1",
      "spokenWords": "<opening line>",
      "visualAction": "<brief visual suggestion>",
      "onScreenText": "<optional short text, or empty string>",
      "sfxCue": "<sound suggestion, or empty string>",
      "retentionAngle": "<why this opening matters to this audience>"
    }
  ],
  "recommendationReason": "<explain which candidate best expresses the brief and thesis>"
}`;

    return runModelJson<HookGeneratorOutput>(prompt,context.modelEngine,{...context,cwd:context.projectRoot,model:context.modelName});
  },
};
