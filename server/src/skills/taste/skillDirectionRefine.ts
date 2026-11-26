import { z } from 'zod';
import type { SkillDefinition } from '../core/types.js';
import { runModelJson } from '../../runners/modelRunner.js';
import { nodeDirectionSchema } from '../../domain/direction.js';

export const directionRefineInput = z.object({
  kind: z.enum(['mood', 'look']),
  steer: z.string().trim().min(1).max(2000),
  selected: z.string().max(500).optional(),
  direction: nodeDirectionSchema.optional(),
  premise: z.string().max(4000).optional(),
});

export const directionRefineOutput = z
  .object({
    selected: z.string().trim().max(500).optional(),
    direction: nodeDirectionSchema,
  })
  .strict();

export const skillDirectionRefine: SkillDefinition<
  z.infer<typeof directionRefineInput>,
  z.infer<typeof directionRefineOutput>
> = {
  id: 'skill-direction-refine',
  name: 'Refine Mood & Visual Look',
  version: '1.0.0',
  description: 'Refines a Mood or Visual Look direction node from natural-language creative steering.',
  inputSchema: directionRefineInput,
  outputSchema: directionRefineOutput,
  async execute(input, context) {
    const isLook = input.kind === 'look';
    const prompt = isLook
      ? `You are a cinematographer and production designer. Refine this Visual Look direction based on the creator's steering note while keeping unaffected choices coherent.\n${JSON.stringify(
          input,
        )}\nReturn JSON only: {"selected":"concise visual look title","direction":{"look":"visual look description","lighting":"lighting & atmosphere","paletteAccent":"#HEX or omit","hazeAtmosphere":"none|subtle|volumetric|heavy or omit","grainIntensity":0-100,"monochrome":false,"negativeGuards":["..."],"notes":"concise palette/texture notes"}}.`
      : `You are a film director. Refine this Mood & Tone direction based on the creator's steering note while keeping unaffected choices coherent.\n${JSON.stringify(
          input,
        )}\nReturn JSON only: {"selected":"concise mood title","direction":{"mood":"mood description","tone":"tone / feel","pacing":"pacing / rhythm","notes":"concise mood & direction notes"}}.`;

    const raw = await runModelJson<Record<string, any>>(prompt, context.modelEngine, {
      ...context,
      cwd: context.projectRoot,
      model: context.modelName,
    });

    return directionRefineOutput.parse({
      ...(typeof raw?.selected === 'string' && raw.selected.trim() ? { selected: raw.selected.trim() } : {}),
      direction: {
        ...(input.direction ?? {}),
        ...(raw?.direction && typeof raw.direction === 'object' ? raw.direction : {}),
      },
    });
  },
};
