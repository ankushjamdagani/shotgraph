import { cameraPackageSchema } from '../domain/cameraPackage.js';
import { z } from 'zod';
import { continuityLedgerSchema } from '../domain/continuity.js';
import { projectIntentSchema } from '../domain/screenplay.js';
import { SUPPORTED_PROJECT_FPS } from '../domain/timebase.js';
import { productionSceneSchema } from './directorSequence.js';
import type { FilmProject } from './projectService.js';

export const nodePositionsBodySchema = z.object({
  positions: z.record(z.object({ x: z.number().finite(), y: z.number().finite() })),
  revision: z.number().int().nonnegative(),
}).strict();

export const projectPatchBodySchema = z.object({
  camera: cameraPackageSchema.optional(),
  revision: z.number().int().nonnegative().optional(),
  name: z.string().trim().min(1).max(200).optional(),
  aspectRatio: z.enum(['9:16', '16:9', '1:1', '2.39:1', '4:3']).optional(),
  targetDurationSec: z.number().positive().max(86400).optional(),
  fps: z.number().refine((v) => (SUPPORTED_PROJECT_FPS as readonly number[]).includes(v), {
    message: `FPS must be one of ${SUPPORTED_PROJECT_FPS.join(', ')}`,
  }).optional(),
  projectIntent: projectIntentSchema.optional(),
  continuityLedger: continuityLedgerSchema.optional(),
  scenes: z.array(productionSceneSchema).optional(),
  activeScriptId: z.string().optional(),
  activeStoryId: z.string().optional(),
  edges: z.record(z.any()).optional(),
  stickyNotes: z.array(z.object({
    id: z.string(),
    text: z.string(),
    color: z.enum(['yellow', 'cyan', 'rose', 'emerald']),
    position: z.object({ x: z.number(), y: z.number() }),
    isPinned: z.boolean().optional(),
  })).optional(),
  activeSinkNodeId: z.string().nullable().optional(),
  styleMarkdown: z.string().optional(),
  basePresetId: z.string().optional(),
  styleOverrides: z.record(z.any()).optional(),
  additionalConstraints: z.array(z.string()).optional(),
}).strict();

/** Merge moved node positions into `project.nodes` without overwriting or dropping other nodes. */
export function applyNodePositions(
  project: FilmProject,
  positions: Record<string, { x: number; y: number }>,
): void {
  for (const [nodeId, position] of Object.entries(positions)) {
    const node = project.nodes[nodeId];
    if (node) {
      node.position = { x: position.x, y: position.y };
    }
  }
}
