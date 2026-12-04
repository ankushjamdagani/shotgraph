import { z } from 'zod';

const coordinate = z.number().finite().min(-100).max(100);
const dimension = z.number().finite().min(0.01).max(100);
export const previsLayoutSchema = z.object({
  objects: z.array(z.object({
    name: z.string().trim().min(1).max(80),
    shape: z.enum(['box', 'sphere', 'cylinder']),
    color: z.string().regex(/^#[a-f0-9]{6}$/i),
    position: z.tuple([coordinate, coordinate, coordinate]),
    size: z.tuple([dimension, dimension, dimension]),
  }).strict()).max(40),
}).strict();

export type PrevisLayout = z.infer<typeof previsLayoutSchema>;
