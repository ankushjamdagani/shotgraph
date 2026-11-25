import { z } from 'zod';
import { SkillDefinition, SkillExecutionContext } from '../core/types.js';
import {
  ANALYZER_ARCHETYPES,
  TasteAnalysisOutput,
  TasteAnalysisOutputSchema,
} from './skillTasteAnalyzer.js';

export const TasteMixerInputSchema = z.object({
  references: z
    .array(TasteAnalysisOutputSchema)
    .min(1, 'At least one analyzed reference is required to mix styles.'),
  attributeMap: z.object({
    pacingFromRefId: z.string().min(1),
    paletteFromRefId: z.string().min(1),
    typographyFromRefId: z.string().min(1),
    motionFromRefId: z.string().min(1),
    audioFromRefId: z.string().min(1),
  }),
  customNegativeConstraints: z.array(z.string()).default([]),
});
export type TasteMixerInput = z.infer<typeof TasteMixerInputSchema>;

export const CompositeStyleGuideSchema = z.object({
  id: z.string(),
  title: z.string(),
  archetype: z.enum(ANALYZER_ARCHETYPES),
  pacing: TasteAnalysisOutputSchema.shape.pacing,
  palette: TasteAnalysisOutputSchema.shape.palette,
  typography: TasteAnalysisOutputSchema.shape.typography,
  motion: TasteAnalysisOutputSchema.shape.motion,
  audioRules: TasteAnalysisOutputSchema.shape.audioRules,
  negativeConstraints: z.array(z.string()),
  sourceReferencesUsed: z.record(z.string()),
  styleMarkdown: z.string(),
});
export type CompositeStyleGuide = z.infer<typeof CompositeStyleGuideSchema>;

export const skillTasteMixer: SkillDefinition<TasteMixerInput, CompositeStyleGuide> = {
  id: 'skill-taste-mixer',
  name: 'Interactive Taste Mixer',
  description:
    'Combines validated style attributes across multiple references into a composite project STYLE.md, rejecting missing or unknown reference IDs.',
  version: '2.0.0',
  inputSchema: TasteMixerInputSchema,
  outputSchema: CompositeStyleGuideSchema,

  async execute(input: TasteMixerInput, _context: SkillExecutionContext): Promise<CompositeStyleGuide> {
    const validated = TasteMixerInputSchema.parse(input);
    const refMap = new Map<string, TasteAnalysisOutput>();
    for (const ref of validated.references) {
      refMap.set(ref.referenceId, ref);
    }

    const resolveRef = (field: keyof TasteMixerInput['attributeMap'], id: string): TasteAnalysisOutput => {
      const found = refMap.get(id);
      if (!found) {
        const available = [...refMap.keys()].join(', ');
        throw Object.assign(
          new Error(`Unknown reference ID "${id}" for ${field}. Available reference IDs: ${available}.`),
          { statusCode: 400 },
        );
      }
      return found;
    };

    const pacingRef = resolveRef('pacingFromRefId', validated.attributeMap.pacingFromRefId);
    const paletteRef = resolveRef('paletteFromRefId', validated.attributeMap.paletteFromRefId);
    const typeRef = resolveRef('typographyFromRefId', validated.attributeMap.typographyFromRefId);
    const motionRef = resolveRef('motionFromRefId', validated.attributeMap.motionFromRefId);
    const audioRef = resolveRef('audioFromRefId', validated.attributeMap.audioFromRefId);

    // Merge negative constraints across EVERY chosen reference source + custom constraints
    const chosenRefs = [pacingRef, paletteRef, typeRef, motionRef, audioRef];
    const mergedNegatives = Array.from(
      new Set([
        ...chosenRefs.flatMap((ref) => ref.negativeConstraints ?? []),
        ...validated.customNegativeConstraints,
      ])
    );

    const styleMarkdown = `# PROJECT STYLE GUIDE (STYLE.md)

### Archetype & Vibe
- **Dominant Style**: ${motionRef.archetype.toUpperCase().replace(/_/g, ' ')}
- **Cut Rhythm**: ${pacingRef.pacing.rhythm} (Average cut: ${pacingRef.pacing.avgCutDurationSec}s)

### Color Palette
- Background: \`${paletteRef.palette.background}\`
- Card Container: \`${paletteRef.palette.card}\`
- Accent: \`${paletteRef.palette.accent}\`
- Text: \`${paletteRef.palette.text}\`

### Typography
- Display / Headings: \`${typeRef.typography.displayFont}\` (${typeRef.typography.headingCase})
- Body Copy: \`${typeRef.typography.bodyFont}\`

### Motion Engineering
- Easing Curve: \`${motionRef.motion.easingCurve}\`
- Overshoot: ${motionRef.motion.overshoot ? 'Enabled (tactile bounce)' : 'Disabled (calm/smooth)'}
- Key Moves: ${motionRef.motion.primaryMoves.join(', ')}

### Audio & Sound Design
- Master Target: ${audioRef.audioRules.targetLufs} LUFS
- Music Ducking Depth: -${audioRef.audioRules.musicDuckingDb} dB under speech
- SFX Palette: ${audioRef.audioRules.sfxSignature.join(', ')}

### Banned Aesthetics (Negative Constraints)
${mergedNegatives.map((neg) => `- ${neg}`).join('\n')}
`;

    return {
      id: `style_composite_${Date.now()}`,
      title: 'Composite Project Style',
      archetype: motionRef.archetype,
      pacing: pacingRef.pacing,
      palette: paletteRef.palette,
      typography: typeRef.typography,
      motion: motionRef.motion,
      audioRules: audioRef.audioRules,
      negativeConstraints: mergedNegatives,
      sourceReferencesUsed: { ...validated.attributeMap },
      styleMarkdown,
    };
  },
};
