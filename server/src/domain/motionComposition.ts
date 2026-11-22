import { z } from 'zod';
const relativeFile = z.string().min(1).max(500).refine(value => !value.startsWith('/') && !value.includes('\\') && !value.split('/').some(p => p === '..' || p === '.' || !p), 'Use a path inside the composition project.');
export const motionCompositionSchema = z.object({
  runtime: z.enum(['web', 'remotion']), entry: relativeFile,
  exportName: z.string().regex(/^[A-Za-z_$][A-Za-z0-9_$]*$/).default('default'),
  compositionId: z.string().regex(/^[A-Za-z0-9_-]+$/).default('Main'),
  durationSec: z.number().finite().positive().max(3600), fps: z.number().finite().min(1).max(120),
  width: z.number().int().min(16).max(4096), height: z.number().int().min(16).max(4096),
  parameters: z.record(z.unknown()).default({}), audioFile: relativeFile.optional(),
}).strict();
export type MotionComposition = z.infer<typeof motionCompositionSchema>;
export function defaultMotionComposition(durationSec = 5, fps = 30, aspectRatio = '16:9'): MotionComposition {
  const [width, height] = aspectRatio === '9:16' ? [720, 1280] : aspectRatio === '1:1' ? [720, 720] : aspectRatio === '2.39:1' ? [1280, 536] : [1280, 720];
  return { runtime: 'web', entry: 'index.html', exportName: 'default', compositionId: 'Main', durationSec, fps, width, height, parameters: {} };
}
export interface MotionJob { id: string; nodeId: string; action: 'prepare' | 'render' | 'generate'; status: 'running' | 'complete' | 'failed' | 'cancelled'; progress: number; message: string; error?: string; previewUrl?: string; }

export const motionSequenceSchema = z.array(z.object({
  id: z.string().min(1), takeId: z.string().min(1),
  trimStartSec: z.number().finite().nonnegative(), durationSec: z.number().finite().positive(),
}).strict()).max(500);
export type MotionPlacement = z.infer<typeof motionSequenceSchema>[number];
