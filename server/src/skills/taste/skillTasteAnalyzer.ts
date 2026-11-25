import { z } from 'zod';
import { SkillDefinition, SkillExecutionContext } from '../core/types.js';
import { runModelJson } from '../../runners/modelRunner.js';
import type { StyleArchetype } from '../../services/projectRegistry.js';

export const ANALYZER_ARCHETYPES = [
  'kinetic_type',
  'liquid_glass',
  'editorial_grain',
  'pop_bold',
  'analog_16mm',
  'hyper_clean',
  'cinema_noir',
  'naturalist_doc',
] as const satisfies readonly StyleArchetype[];

export const SampledFrameEvidenceSchema = z.object({
  timecodeSec: z.number().finite().nonnegative(),
  path: z.string().min(1).optional(),
  notes: z.string().optional(),
});

export const TasteAnalysisInputSchema = z
  .object({
    referenceTitle: z.string().trim().min(1),
    referenceUrlOrPath: z.string().trim().min(1),
    transcriptExcerpt: z.string().optional(),
    visualNotes: z.string().optional(),
    sampledFrames: z.array(SampledFrameEvidenceSchema).optional(),
    measuredCutCount: z.number().int().nonnegative().optional(),
    measuredAvgCutDurationSec: z.number().positive().optional(),
    preferredArchetype: z.enum([...ANALYZER_ARCHETYPES, 'auto']).default('auto'),
  })
  .superRefine((val, ctx) => {
    const hasNotes = Boolean(val.visualNotes?.trim());
    const hasTranscript = Boolean(val.transcriptExcerpt?.trim());
    const hasFrames = Boolean(val.sampledFrames && val.sampledFrames.length > 0);
    if (!hasNotes && !hasTranscript && !hasFrames) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          'Provide visualNotes, transcriptExcerpt, or sampledFrames before analyzing a reference. Shotgraph will not invent visual evidence from a title or path alone.',
      });
    }
  });
export type TasteAnalysisInput = z.infer<typeof TasteAnalysisInputSchema>;

export const TasteAnalysisOutputSchema = z.object({
  referenceId: z.string(),
  analysisBasis: z.enum(['notes-only', 'notes-and-transcript', 'media-inspected']).optional(),
  evidenceDisclaimer: z.string().optional(),
  inspectedEvidence: z
    .object({
      sampledFramesCount: z.number().int().nonnegative(),
      timecodes: z.array(z.number()),
      measuredCutCount: z.number().int().nonnegative().optional(),
      measuredAvgCutDurationSec: z.number().positive().optional(),
    })
    .optional(),
  archetype: z.enum(ANALYZER_ARCHETYPES),
  pacing: z.object({
    avgCutDurationSec: z.number(),
    rhythm: z.enum(['fast_snappy', 'conversational', 'cinematic_unhurried']),
    usefulPauses: z.boolean(),
  }),
  palette: z.object({
    background: z.string(),
    card: z.string(),
    accent: z.string(),
    text: z.string(),
  }),
  typography: z.object({
    displayFont: z.string(),
    bodyFont: z.string(),
    headingCase: z.enum(['uppercase', 'sentence_case', 'mixed']),
  }),
  motion: z.object({
    easingCurve: z.string(),
    overshoot: z.boolean(),
    primaryMoves: z.array(z.string()),
  }),
  audioRules: z.object({
    targetLufs: z.number().default(-14),
    musicDuckingDb: z.number().default(15),
    sfxSignature: z.array(z.string()),
  }),
  negativeConstraints: z.array(z.string()),
  styleDocMarkdown: z.string(),
});
export type TasteAnalysisOutput = z.infer<typeof TasteAnalysisOutputSchema>;

export const skillTasteAnalyzer: SkillDefinition<TasteAnalysisInput, TasteAnalysisOutput> = {
  id: 'skill-taste-analyzer',
  name: 'Reference Notes & Evidence Style Analyzer',
  description:
    'Translates supplied reference notes, transcripts, or sampled frame evidence into style tokens, explicitly labeling notes-only analyses.',
  version: '2.0.0',
  inputSchema: TasteAnalysisInputSchema,
  outputSchema: TasteAnalysisOutputSchema,

  async execute(rawInput: TasteAnalysisInput, context: SkillExecutionContext): Promise<TasteAnalysisOutput> {
    const input = TasteAnalysisInputSchema.parse(rawInput);
    const hasFrames = Boolean(input.sampledFrames && input.sampledFrames.length > 0);
    const hasTranscript = Boolean(input.transcriptExcerpt?.trim());
    const analysisBasis: TasteAnalysisOutput['analysisBasis'] = hasFrames
      ? 'media-inspected'
      : hasTranscript && input.visualNotes?.trim()
      ? 'notes-and-transcript'
      : 'notes-only';
    const evidenceDisclaimer = hasFrames
      ? `Based on ${input.sampledFrames!.length} sampled frame(s) and supplied notes.`
      : 'Notes-only interpretation: video frames and audio waveform were not decoded by this skill.';

    const prompt = `You are a film and design style analyst.
Translate ONLY the supplied observations below into structured style tokens. Do not claim to have watched video frames or heard audio unless sampledFrames are provided.

REFERENCE: ${input.referenceTitle} (${input.referenceUrlOrPath})
ANALYSIS BASIS: ${analysisBasis}
VISUAL OBSERVATIONS: ${input.visualNotes?.trim() || 'None provided.'}
TRANSCRIPT EXCERPT: ${input.transcriptExcerpt?.trim() || 'None provided.'}
SAMPLED FRAMES: ${hasFrames ? JSON.stringify(input.sampledFrames) : 'None decoded.'}
MEASURED CUTS: ${input.measuredCutCount ?? 'Unmeasured'} (avg ${input.measuredAvgCutDurationSec ?? 'unmeasured'}s)
PREFERRED ARCHETYPE HINT: ${input.preferredArchetype}

Extract the following JSON structure (archetype must be one of: ${ANALYZER_ARCHETYPES.join(', ')}):
{
  "referenceId": "ref_${Date.now()}",
  "analysisBasis": "${analysisBasis}",
  "evidenceDisclaimer": "${evidenceDisclaimer}",
  "archetype": "editorial_grain",
  "pacing": {
    "avgCutDurationSec": ${input.measuredAvgCutDurationSec ?? 2.4},
    "rhythm": "fast_snappy" | "conversational" | "cinematic_unhurried",
    "usefulPauses": true
  },
  "palette": {
    "background": "#0F172A",
    "card": "#1E293B",
    "accent": "#38BDF8",
    "text": "#F8FAFC"
  },
  "typography": {
    "displayFont": "Inter-700",
    "bodyFont": "Inter-400",
    "headingCase": "sentence_case"
  },
  "motion": {
    "easingCurve": "power3.out",
    "overshoot": false,
    "primaryMoves": ["rise", "none"]
  },
  "audioRules": {
    "targetLufs": -16,
    "musicDuckingDb": 12,
    "sfxSignature": ["room_tone"]
  },
  "negativeConstraints": [
    "No unsolicited overlays"
  ],
  "styleDocMarkdown": "# STYLE GUIDE\\n\\nBasis: ${analysisBasis}..."
}`;

    const raw = await runModelJson<TasteAnalysisOutput>(prompt, context.modelEngine, {
      ...context,
      cwd: context.projectRoot,
      model: context.modelName,
    });

    return {
      ...raw,
      analysisBasis,
      evidenceDisclaimer,
      ...(hasFrames
        ? {
            inspectedEvidence: {
              sampledFramesCount: input.sampledFrames!.length,
              timecodes: input.sampledFrames!.map((f) => f.timecodeSec),
              measuredCutCount: input.measuredCutCount,
              measuredAvgCutDurationSec: input.measuredAvgCutDurationSec,
            },
          }
        : {}),
    };
  },
};
