import { z } from 'zod';

export const hazeAtmosphereSchema = z.enum(['none', 'subtle', 'volumetric', 'heavy']);
export type HazeAtmosphere = z.infer<typeof hazeAtmosphereSchema>;

export const nodeDirectionSchema = z.object({
  // Mood & Tone fields
  mood: z.string().max(500).optional(),
  tone: z.string().max(500).optional(),
  pacing: z.string().max(300).optional(),

  // Visual Look fields (replaces Taste + Look)
  look: z.string().max(500).optional(),
  basePresetId: z.string().max(100).optional(),
  paletteAccent: z.string().max(50).optional(),
  lighting: z.string().max(500).optional(),
  grainIntensity: z.number().min(0).max(100).optional(),
  hazeAtmosphere: hazeAtmosphereSchema.optional(),
  monochrome: z.boolean().optional(),
  negativeGuards: z.array(z.string().max(300)).max(30).optional(),

  // Shared director notes
  notes: z.string().max(4000).optional(),
});

export type NodeDirection = z.infer<typeof nodeDirectionSchema>;
