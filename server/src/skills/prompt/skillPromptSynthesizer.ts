import { cameraBodySchema } from '../../domain/cameraPackage.js';
import { ASPECT_RATIOS } from '../../domain/aspectRatio.js';
import {
  SHOT_TYPES,
  HAZE_LEVELS,
  resolveCreativePlan,
  buildPlatformPromptsFromPlan,
  creativePlanFieldSources,
  type ResolvedCreativePlan,
} from '../../domain/creativePlan.js';
import { locateSections } from '../../domain/promptProvenance.js';
import { ATTR, recordPrompt, setAttrs, withSpan } from '../../observability/trace.js';
import { z } from 'zod';
import { SkillDefinition, SkillExecutionContext } from '../core/types.js';
import { enrichPromptWithCreativeSkills } from '../external/creativeSuite.js';

export const PromptSynthesizerInputSchema = z.object({
  targetPlatform: z
    .enum(['midjourney', 'flux', 'kling', 'runway', 'luma', 'minimax', 'comfyui', 'elevenlabs', 'generic'])
    .optional()
    .default('runway'),
  shotConcept: z.string(),
  creativeSkills: z.array(z.string()).optional(),
  aspectRatio: z.enum(ASPECT_RATIOS).optional().default('9:16'),
  durationSec: z.number().positive().optional().default(4),
  fps: z.number().positive().optional().default(24),
  shotType: z.enum(SHOT_TYPES).optional().default('medium_shot'),
  lensFocalLength: z.string().optional().default('35mm'),
  cameraBody: cameraBodySchema.optional(),
  aperture: z.string().optional().default('f/2.8'),
  shutterAngle: z.string().optional(),
  cameraElevation: z.string().optional(),
  cameraMovement: z.string().optional().default('slow_dolly_in'),
  motionSpeed: z
    .enum(['slow_cinematic', 'normal', 'high_energy', 'time_lapse'])
    .optional()
    .default('slow_cinematic'),
  lightingStyle: z.string().optional(),
  hazeAtmosphere: z.enum(HAZE_LEVELS).optional(),
  grainIntensity: z.number().min(0).max(100).optional(),
  monochrome: z.boolean().optional(),
  mood: z.string().optional(),
  look: z.string().optional(),
  directorNotes: z.string().optional(),
  spokenVoiceover: z.string().optional(),
  continuityContext: z.string().optional(),
  projectIntent: z
    .object({
      mode: z.string().optional(),
      genre: z.string().optional(),
      realismLevel: z.enum(['documentary', 'naturalistic', 'heightened', 'stylized', 'abstract']).optional(),
      language: z.string().optional(),
    })
    .optional(),
  guardOverrides: z
    .object({
      allowStylizedAnimation: z.boolean().optional(),
      allowTextOverlays: z.boolean().optional(),
      allowSurrealFloating: z.boolean().optional(),
      allowNonStandardAnatomy: z.boolean().optional(),
      disabledExclusions: z.array(z.string()).optional(),
    })
    .optional(),
  assets: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        coreDescription: z.string(),
        variantLabel: z.string().optional(),
        variantDescription: z.string().optional(),
        mediaUrl: z.string().optional(),
      })
    )
    .optional()
    .default([]),
});
export type PromptSynthesizerInput = z.input<typeof PromptSynthesizerInputSchema>;

export const PlatformPromptDetailSchema = z.object({
  platform: z.string(),
  prompt: z.string(),
  negativePrompt: z.string().optional(),
  fullString: z.string(),
  notes: z.string(),
  referenceImageUrls: z.array(z.string()).optional(),
  parameters: z.record(z.any()).optional(),
});
export type PlatformPromptDetail = z.infer<typeof PlatformPromptDetailSchema>;

export const PromptSynthesizerOutputSchema = z.object({
  targetPlatform: z.string(),
  finalPrompt: z.string(),
  negativePrompt: z.string(),
  aspectRatioFlag: z.string(),
  injectedStyleTokens: z.array(z.string()),
  copyableFullString: z.string(),
  guidanceNotes: z.string(),
  technicalParameters: z.record(z.any()),
  referenceImageUrls: z.array(z.string()),
  allPlatformPrompts: z.record(PlatformPromptDetailSchema),
  resolvedPlan: z.custom<ResolvedCreativePlan>().optional(),
  appliedSkillIds: z.array(z.string()).optional(),
  appliedSkillDirectives: z.array(z.string()).optional(),
  overriddenDirectives: z.array(z.string()).optional(),
});
export type PromptSynthesizerOutput = z.infer<typeof PromptSynthesizerOutputSchema>;

export const skillPromptSynthesizer: SkillDefinition<PromptSynthesizerInput, PromptSynthesizerOutput> = {
  id: 'skill-prompt-synthesizer',
  name: 'External Prompt Synthesizer & Style Adapter',
  description:
    'Synthesizes model-tailored prompts from the shared resolved creative plan with conflict-resolved optics, lighting, grain, and overridable guards.',
  version: '3.0.0',
  inputSchema: PromptSynthesizerInputSchema,
  outputSchema: PromptSynthesizerOutputSchema,

  async execute(rawInput: PromptSynthesizerInput, context: SkillExecutionContext): Promise<PromptSynthesizerOutput> {
    const input = PromptSynthesizerInputSchema.parse(rawInput);
    const tokens: Record<string, any> = context.styleTokensJson || {};

    const plan = resolveCreativePlan({
      shotConcept: input.shotConcept,
      targetPlatform: input.targetPlatform,
      aspectRatio: input.aspectRatio,
      durationSec: input.durationSec,
      fps: input.fps,
      shotType: input.shotType,
      lensFocalLength: input.lensFocalLength,
      cameraBody: input.cameraBody,
      aperture: input.aperture,
      shutterAngle: input.shutterAngle,
      cameraElevation: input.cameraElevation,
      cameraMovement: input.cameraMovement,
      motionSpeed: input.motionSpeed,
      lightingStyle: input.lightingStyle,
      hazeAtmosphere: input.hazeAtmosphere,
      grainIntensity: input.grainIntensity,
      monochrome: input.monochrome,
      creativeSkills: input.creativeSkills,
      spokenVoiceover: input.spokenVoiceover,
      continuityContext: input.continuityContext,
      assets: input.assets,
      direction: {
        mood: input.mood,
        look: input.look,
        notes: input.directorNotes,
      },
      styleTokens: tokens,
      styleGuideMd: context.styleGuideMd,
      projectIntent: input.projectIntent as any,
      guardOverrides: input.guardOverrides,
    });

    const creativeResult = enrichPromptWithCreativeSkills(plan.shotConcept, 'shot', input.creativeSkills, {
      fps: plan.fps.value,
      aperture: plan.aperture.value,
      deepFocus: plan.deepFocus,
      aspectRatio: plan.aspectRatio.value,
      cameraMovement: plan.cameraMovement.value,
      hazeAtmosphere: plan.hazeAtmosphere.value,
      allowRimLight: plan.allowRimLight,
      grainIntensity: plan.grainIntensity.value,
      styleGuideMd: context.styleGuideMd,
      projectMode: plan.projectIntent.mode,
    });
    plan.appliedSkillNotes = creativeResult.skillDirectives;
    plan.overriddenDirectives = creativeResult.overriddenDirectives;

    const { allPlatformPrompts, active, sections } = buildPlatformPromptsFromPlan(plan, creativeResult.enrichedPrompt);
    // Trace: which plan field produced each phrase of the active prompt, and where every plan value came from.
    await withSpan('prompt.assemble platform-prompt', 'prompt', { 'studio.platform': input.targetPlatform }, span => {
      recordPrompt({ prompt: active.prompt, negative: active.negativePrompt, sections: locateSections(active.prompt, sections), references: plan.referenceImageUrls }, span);
      setAttrs({ [ATTR.contextSources]: creativePlanFieldSources(plan) }, span);
    });

    return {
      targetPlatform: input.targetPlatform,
      finalPrompt: active.prompt,
      negativePrompt: active.negativePrompt || plan.combinedNegativeGuards.join(', '),
      aspectRatioFlag: plan.dimensions.arFlag,
      injectedStyleTokens: [
        `Archetype: ${plan.archetype}`,
        `Framing: ${plan.shotType.value} (${plan.shotType.source})`,
        `Lens & Aperture: ${plan.lensFocalLength.value} ${plan.aperture.value} (${plan.deepFocus ? 'deep focus' : 'selective'})`,
        `Shutter & Elevation: ${plan.shutterAngle.value} / ${plan.cameraElevation.value}`,
        `Lighting & Haze: ${plan.lighting.value} / haze:${plan.hazeAtmosphere.value}`,
        `Grain: ${plan.grainIntensity.value}% (${plan.grainIntensity.source})`,
        ...(plan.mood.value ? [`Mood: ${plan.mood.value}`] : []),
        ...(plan.look.value ? [`Look: ${plan.look.value}`] : []),
        `Requested Duration: ${plan.durationSec.value}s (${plan.totalFrames} frames @ ${plan.fps.value}fps)`,
        ...(plan.assets.length > 0 ? [`Assets: ${plan.assets.map((a) => a.name).join(', ')}`] : []),
      ],
      copyableFullString: active.fullString,
      guidanceNotes: active.notes,
      technicalParameters: {
        width: plan.dimensions.width,
        height: plan.dimensions.height,
        fps: plan.fps.value,
        requestedDurationSec: plan.durationSec.value,
        durationSec: plan.durationSec.value,
        totalFrames: plan.totalFrames,
        aspectRatio: plan.aspectRatio.value,
        shotType: plan.shotType.value,
        motionSpeed: plan.motionSpeed.value,
        lensFocalLength: plan.lensFocalLength.value,
        aperture: plan.aperture.value,
        shutterAngle: plan.shutterAngle.value,
        cameraElevation: plan.cameraElevation.value,
        cameraMovement: plan.cameraMovement.value,
        lighting: plan.lighting.value,
        hazeAtmosphere: plan.hazeAtmosphere.value,
        grainIntensity: plan.grainIntensity.value,
        ...(active.parameters || {}),
      },
      referenceImageUrls: plan.referenceImageUrls,
      allPlatformPrompts,
      resolvedPlan: plan,
      appliedSkillIds: creativeResult.appliedSkills.map((s) => s.id),
      appliedSkillDirectives: creativeResult.skillDirectives,
      overriddenDirectives: creativeResult.overriddenDirectives,
    };
  },
};
