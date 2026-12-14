import { z } from 'zod';
import { SkillDefinition, SkillExecutionContext } from '../core/types.js';
import { styleAllows, type RenderStyle } from '../../domain/styleTreatment.js';

export const AssetGeneratorInputSchema = z.object({
  assetName: z.string(),
  category: z.enum(['character', 'product', 'environment', 'prop']).default('character'),
  coreDescription: z.string(),
  variantLabel: z.string().optional().default('Reference View'),
  turnaroundAngle: z
    .enum(['portrait', 'three_quarter', 'full_body', 'macro_detail', 'wide_plate', 'elevation'])
    .optional()
    .default('portrait'),
  masterStyleAnchorAssetUrl: z.string().optional(),
  targetPlatform: z.enum(['midjourney', 'flux', 'comfyui', 'generic']).optional().default('midjourney'),
  assetId: z.string().optional(),
  variantId: z.string().optional(),
  allowStylizedAnimation: z.boolean().optional(),
  allowTextOverlays: z.boolean().optional(),
  allowNonStandardAnatomy: z.boolean().optional(),
  monochrome: z.boolean().optional(),
});
export type AssetGeneratorInput = z.infer<typeof AssetGeneratorInputSchema>;

export const AssetGeneratorOutputSchema = z.object({
  targetPlatform: z.enum(['midjourney', 'flux', 'comfyui', 'generic']),
  category: z.enum(['character', 'product', 'environment', 'prop']),
  synthesizedPrompt: z.string(),
  fullString: z.string(),
  negativeGuards: z.string(),
  styleTokensInjected: z.array(z.string()),
  masterStyleAnchorUrl: z.string().optional(),
  referenceSupplied: z.boolean(),
  suggestedAssetPath: z.string(),
  instructions: z.string(),
});
export type AssetGeneratorOutput = z.infer<typeof AssetGeneratorOutputSchema>;

export const skillAssetGenerator: SkillDefinition<AssetGeneratorInput, AssetGeneratorOutput> = {
  id: 'skill-asset-generator',
  name: 'Asset & Reference Prompt Adapter',
  description:
    'Generates category- and platform-specific visual reference prompts for characters, products, environments, and props without cross-polluting Midjourney flags or portrait language.',
  version: '2.0.0',
  inputSchema: AssetGeneratorInputSchema,
  outputSchema: AssetGeneratorOutputSchema,

  async execute(input: AssetGeneratorInput, context: SkillExecutionContext): Promise<AssetGeneratorOutput> {
    const tokens: Record<string, any> = context.styleTokensJson || {};
    const palette = tokens.palette || { background: '#0F172A', accent: '#38BDF8', text: '#F8FAFC' };
    const archetype = typeof tokens.archetype === 'string' ? tokens.archetype : '';
    const allowed = styleAllows(tokens, {
      guardOverrides: {
        allowStylizedAnimation: input.allowStylizedAnimation,
        allowTextOverlays: input.allowTextOverlays,
        allowNonStandardAnatomy: input.allowNonStandardAnatomy,
      },
    });
    const renderStyle: RenderStyle =
      tokens.imageTreatment?.renderStyle ?? (allowed.stylizedAnimation ? 'stylized_3d' : 'photographic');
    const negativeConstraints: string[] = Array.isArray(tokens.negativeConstraints) ? tokens.negativeConstraints : [];
    const grainIntensity = Math.max(
      0,
      Math.min(100, Number(tokens.imageTreatment?.grainIntensity ?? tokens.grainIntensity ?? 0)),
    );
    const lightingMood =
      (typeof tokens.cinematography?.lightingMood === 'string' && tokens.cinematography.lightingMood.trim()) ||
      (typeof tokens.lightingMood === 'string' && tokens.lightingMood.trim()) ||
      undefined;
    const monochrome = Boolean(input.monochrome || tokens.imageTreatment?.monochrome);

    // 1. Category-specific framing & optics
    const characterAngles: Record<string, { desc: string; lens: string; aperture: string }> = {
      portrait: {
        desc: 'front character reference portrait, clear facial features, neutral posture',
        lens: '50mm prime portrait lens',
        aperture: 'f/2.8 natural separation',
      },
      three_quarter: {
        desc: '3/4 profile turnaround angle showing posture and side structure',
        lens: '35mm cinema lens',
        aperture: 'f/2.8 crisp edge definition',
      },
      full_body: {
        desc: 'full-length character stance showing complete wardrobe and footwear',
        lens: '35mm wide-normal lens',
        aperture: 'f/4 deep focus',
      },
      macro_detail: {
        desc: 'extreme macro detail shot highlighting fabric weave, hands, or surface finish',
        lens: '85mm macro lens',
        aperture: 'f/2.8 compressed micro focus',
      },
      wide_plate: {
        desc: 'full-length character placement within environment scale',
        lens: '28mm lens',
        aperture: 'f/5.6 deep focus',
      },
      elevation: {
        desc: 'orthographic turnaround view showing front and side proportions',
        lens: '50mm lens',
        aperture: 'f/5.6 deep focus',
      },
    };

    const environmentAngles: Record<string, { desc: string; lens: string; aperture: string }> = {
      portrait: {
        desc: 'wide architectural establishing view showing spatial depth, foreground and background layers',
        lens: '24mm wide cinema lens',
        aperture: 'f/8 deep focus across the entire space',
      },
      three_quarter: {
        desc: 'three-quarter spatial perspective revealing room/landscape layout and light direction',
        lens: '28mm wide cinema lens',
        aperture: 'f/8 deep focus',
      },
      full_body: {
        desc: 'expansive environmental wide shot capturing full architecture, horizon, and ground plane',
        lens: '21mm wide lens',
        aperture: 'f/8 deep environmental focus',
      },
      macro_detail: {
        desc: 'architectural and surface material detail shot (stone, foliage, wood, or metal weathering)',
        lens: '85mm macro lens',
        aperture: 'f/4 crisp texture detail',
      },
      wide_plate: {
        desc: 'clean empty environmental plate with natural perspective lines and consistent light direction',
        lens: '24mm rectilinear lens',
        aperture: 'f/8 deep focus',
      },
      elevation: {
        desc: 'straight-on architectural elevation framing showing proportions and set dressing',
        lens: '35mm rectilinear lens',
        aperture: 'f/8 deep focus',
      },
    };

    const objectAngles: Record<string, { desc: string; lens: string; aperture: string }> = {
      portrait: {
        desc: 'clean hero object framing showing overall silhouette, scale, and material finish',
        lens: '50mm lens',
        aperture: 'f/5.6 crisp edge-to-edge sharpness',
      },
      three_quarter: {
        desc: '3/4 angle object reference showing depth, surface patina, and functional details',
        lens: '50mm lens',
        aperture: 'f/5.6 crisp focus',
      },
      full_body: {
        desc: 'full object view in neutral context showing complete scale and footprint',
        lens: '35mm lens',
        aperture: 'f/5.6 deep focus',
      },
      macro_detail: {
        desc: 'macro detail shot highlighting material grain, engravings, seams, and wear',
        lens: '85mm macro lens',
        aperture: 'f/4 crisp micro texture',
      },
      wide_plate: {
        desc: 'clean isolated object view with even directional lighting',
        lens: '50mm lens',
        aperture: 'f/8 crisp focus',
      },
      elevation: {
        desc: 'orthographic side/front object view for consistent prop continuity',
        lens: '50mm lens',
        aperture: 'f/8 deep focus',
      },
    };

    const angleTable =
      input.category === 'environment'
        ? environmentAngles
        : input.category === 'product' || input.category === 'prop'
        ? objectAngles
        : characterAngles;
    const angleKey = input.turnaroundAngle || 'portrait';
    const angleDetails = angleTable[angleKey] || angleTable.portrait;
    const neutralFramingMap: Record<string, string> = {
      portrait:
        input.category === 'environment'
          ? 'wide establishing view'
          : input.category === 'product' || input.category === 'prop'
          ? 'clean hero reference view'
          : 'front reference view',
      three_quarter: 'three-quarter turnaround view',
      full_body: 'full-length turnaround view',
      macro_detail: 'close-up material detail view',
      wide_plate: 'wide environmental scale view',
      elevation: 'orthographic elevation view',
    };
    const neutralFraming = neutralFramingMap[angleKey] || 'front reference view';
    const isPhotographic = renderStyle === 'photographic';

    // 2. Render style, archetype & resolved treatment DNA
    let lighting = lightingMood || 'soft diffused directional key light, balanced fill';
    let textureStyle: string;
    let layer1Negatives: string[];

    if (!isPhotographic) {
      if (renderStyle === 'stylized_3d') {
        textureStyle =
          input.category === 'character'
            ? 'stylised 3D animated character, clean sculpted forms, appealing shapes, consistent soft PBR shading'
            : input.category === 'environment'
            ? 'stylised 3D animated environment, clean sculpted geometry, cohesive soft PBR shading'
            : 'stylised 3D animated object, clean sculpted forms, consistent soft PBR shading';
      } else if (renderStyle === '2d_illustrated') {
        textureStyle =
          input.category === 'character'
            ? '2D illustrated character design, expressive clean linework, cohesive cel-shaded color palette'
            : input.category === 'environment'
            ? '2D illustrated background art, expressive linework, cohesive painterly color washes'
            : '2D illustrated prop design, clean linework, cohesive cel-shaded color fills';
      } else if (renderStyle === 'stop_motion') {
        textureStyle =
          input.category === 'character'
            ? 'tactile stop-motion miniature character, handcrafted clay and fabric textures, miniature practical lighting'
            : input.category === 'environment'
            ? 'tactile stop-motion miniature set, handcrafted physical materials, miniature practical lighting'
            : 'tactile stop-motion miniature prop, handcrafted physical surface detail, miniature practical lighting';
      } else {
        textureStyle = 'mixed-media stylised design, cohesive layered textures and deliberate graphic contrast';
      }
      layer1Negatives = [...negativeConstraints];
    } else {
      textureStyle =
        input.category === 'character'
          ? 'naturalistic detail, realistic skin and fabric texture, balanced color grade'
          : 'naturalistic surface fidelity, authentic material response, balanced color grade';
      layer1Negatives = [
        ...(!allowed.stylizedAnimation ? ['cartoonish 3D render look', 'plastic airbrushed surfaces'] : []),
        ...negativeConstraints,
      ];

      if (archetype === 'editorial_grain' || archetype === 'analog_16mm') {
        lighting = lightingMood || 'motivated natural window light, organic soft shadows';
        textureStyle =
          grainIntensity === 0
            ? 'editorial photography, muted organic contrast, clean grain-free rendering'
            : `editorial photography, ${grainIntensity}% organic film grain texture, muted natural contrast`;
        layer1Negatives = [
          'glossy modern 3d',
          'harsh digital neon',
          ...negativeConstraints,
        ];
      } else if (archetype === 'kinetic_type' || archetype === 'cinema_noir') {
        lighting = lightingMood || 'high-contrast directional key lighting, deep crisp shadows';
        textureStyle = 'stark graphic silhouette, razor-sharp edge contrast';
        layer1Negatives = ['muddy gradients', 'soft unfocused edges', ...negativeConstraints];
      } else if (archetype === 'pop_bold') {
        lighting = lightingMood || 'vibrant studio key lighting, crisp cast shadows';
        textureStyle = 'bold graphic styling, clean color separation';
        layer1Negatives = ['dull muddy tones', ...negativeConstraints];
      } else if (grainIntensity > 0) {
        textureStyle += `, ${grainIntensity}% subtle film grain`;
      } else {
        textureStyle += ', clean grain-free image';
      }
    }

    // 3. Category-aware Technical vs Creative Negative Guards (F13, F18)
    const technicalGuards = ['watermarks', 'low resolution compression artifacts'];
    const categoryArtifactGuards =
      input.category === 'character'
        ? [
            ...(!allowed.nonStandardAnatomy
              ? ['distorted hands', 'unintended extra fingers', 'warped eyes', 'deformed anatomy']
              : []),
            ...(!allowed.textOverlays ? ['text overlay'] : []),
          ]
        : [
            'warped perspective',
            ...(!allowed.textOverlays ? ['text overlay'] : []),
          ];
    const negativeGuards = Array.from(
      new Set([...layer1Negatives, ...categoryArtifactGuards, ...technicalGuards]),
    ).join(', ');

    // 4. Category-appropriate subject prefix (no "Character turnaround portrait" on environments/props!)
    const subjectPrefix =
      input.category === 'environment'
        ? 'Environment design plate'
        : input.category === 'prop'
        ? 'Hero prop reference'
        : input.category === 'product'
        ? 'Hero product reference'
        : 'Character turnaround reference';
    const coreIdentity = `${subjectPrefix} of ${input.assetName}: ${input.coreDescription}`;
    const variantSpec =
      input.variantLabel && input.category !== 'environment' ? ` (${input.variantLabel})` : '';
    const colorClause = monochrome
      ? 'monochrome black-and-white tonal palette'
      : `color tones guided by ${palette.background} and ${palette.accent}`;

    const opticsOrFramingClause = isPhotographic
      ? `${angleDetails.lens} at ${angleDetails.aperture}`
      : neutralFraming;
    const synthesizedPrompt = `${coreIdentity}${variantSpec}, ${angleDetails.desc}, ${opticsOrFramingClause}, ${lighting}, ${colorClause}, ${textureStyle}`;

    // 5. Platform-specific output formatting (F13: no Midjourney flags on Flux / ComfyUI / Generic)
    const referenceSupplied = Boolean(input.masterStyleAnchorAssetUrl);
    let fullString = synthesizedPrompt;
    let instructions = referenceSupplied
      ? `Reference supplied (${input.masterStyleAnchorAssetUrl}). Review generated consistency visually across shots.`
      : 'Initial project reference asset. Once approved, you can mark it as a visual reference for downstream shots.';

    if (input.targetPlatform === 'midjourney') {
      const srefFlag = referenceSupplied ? ` --sref ${input.masterStyleAnchorAssetUrl} --sw 100` : '';
      fullString = `${synthesizedPrompt} --ar 1:1 --style raw --v 6.1 --no ${negativeGuards}${srefFlag}`;
      instructions = referenceSupplied
        ? `Midjourney syntax with --sref reference supplied (${input.masterStyleAnchorAssetUrl}).`
        : 'Paste into Midjourney to generate a 1:1 reference still.';
    } else if (input.targetPlatform === 'flux') {
      fullString = `${synthesizedPrompt}. Avoid: ${negativeGuards}`;
      instructions = referenceSupplied
        ? `Flux natural-language prompt (no Midjourney flags). Attach reference image (${input.masterStyleAnchorAssetUrl}) via Flux Redux / IP-Adapter if supported.`
        : 'Flux natural-language prompt (no Midjourney CLI flags).';
    } else if (input.targetPlatform === 'comfyui') {
      fullString = `Prompt: ${synthesizedPrompt}\nNegative: ${negativeGuards}\n[ComfyUI Reference]: ${referenceSupplied ? `Connect ${input.masterStyleAnchorAssetUrl} to IP-Adapter/Reference node` : 'Text-to-Image base pass'}`;
      instructions = referenceSupplied
        ? `ComfyUI positive/negative prompt. Bind reference image (${input.masterStyleAnchorAssetUrl}) in workflow reference input.`
        : 'ComfyUI positive/negative prompt ready for image workflow.';
    } else {
      fullString = `${synthesizedPrompt}\nNegative: ${negativeGuards}`;
      instructions = referenceSupplied
        ? `Generic prompt with reference supplied (${input.masterStyleAnchorAssetUrl}).`
        : 'Generic prompt without platform-specific CLI flags.';
    }

    const safeAssetId = input.assetId || input.assetName.toLowerCase().replace(/[^a-z0-9]/g, '_');
    const safeVariantId = input.variantId || 'var_01';
    const suggestedAssetPath = `assets/library/${safeAssetId}/${safeVariantId}.png`;

    return {
      targetPlatform: input.targetPlatform,
      category: input.category,
      synthesizedPrompt,
      fullString,
      negativeGuards,
      styleTokensInjected: [
        `Platform: ${input.targetPlatform}`,
        `Category: ${input.category}`,
        ...(archetype ? [`Archetype: ${archetype}`] : []),
        `Render style: ${renderStyle}`,
        `Framing: ${angleDetails.desc}`,
        isPhotographic
          ? `Optics: ${angleDetails.lens} at ${angleDetails.aperture}`
          : `View: ${neutralFraming}`,
        `Grain: ${grainIntensity}%`,
        ...(referenceSupplied ? [`Reference Supplied: ${input.masterStyleAnchorAssetUrl}`] : []),
      ],
      masterStyleAnchorUrl: input.masterStyleAnchorAssetUrl,
      referenceSupplied,
      suggestedAssetPath,
      instructions,
    };
  },
};
