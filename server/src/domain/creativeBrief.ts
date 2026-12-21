import { z } from 'zod';
import { projectModeSchema, type ProjectIntent } from './screenplay.js';

export const creativeBriefSchema = z
  .object({
    mode: projectModeSchema.optional(),
    genre: z.string().trim().max(100).optional(),
    mood: z.string().trim().max(500).optional(),
    tone: z.string().trim().max(500).optional(),
    durationSec: z.number().positive().max(86400).optional(),
    language: z.string().trim().min(2).max(32).optional(),
    audience: z.string().trim().max(200).optional(),
    constraints: z.string().trim().max(2000).optional(),
  })
  .strict();
export type CreativeBrief = z.infer<typeof creativeBriefSchema>;

// Older projects stored writing choices in project intent and treatment nodes.
export function readBrief(
  project: { projectIntent?: Partial<ProjectIntent>; targetDurationSec?: number },
  node?: { creativeBrief?: CreativeBrief },
  treatment?: { mood?: string; tone?: string },
): CreativeBrief {
  if (node?.creativeBrief) return node.creativeBrief;
  const intent = project.projectIntent;
  return {
    mode: intent?.mode,
    genre: intent?.genre,
    mood: treatment?.mood,
    tone: intent?.tone || treatment?.tone,
    durationSec: project.targetDurationSec,
    language: intent?.language,
    audience: intent?.audienceRating,
    constraints: intent?.constraints?.join('\n').slice(0, 2000),
  };
}

export function briefContext(brief: CreativeBrief) {
  return 'Creative brief: ' + JSON.stringify(brief);
}
