import { z } from 'zod';
import type { IdeaFields } from './idea.js';

export type WritingIdea = IdeaFields & { notes?: string };

/** Only narrative text branches. The title, cover and project settings stay shared. */
export function writingIdea(node: { prompt?: string; artifacts: WritingIdea }): WritingIdea {
  const a = node.artifacts;
  return {
    pitch: a.pitch ?? node.prompt ?? '',
    logLine: a.logLine ?? '',
    dramaticQuestion: a.dramaticQuestion ?? '',
    payoff: a.payoff ?? '',
    formatNotes: a.formatNotes ?? '',
    tags: a.tags ?? [],
    notes: a.notes ?? '',
  };
}

export const passageEditSchema = z.object({
  field: z.enum([
    'pitch',
    'logLine',
    'dramaticQuestion',
    'notes',
    'payoff',
    'formatNotes',
    'synopsis',
    'angle',
    'storyPayoff',
    'beat',
    'element',
  ]),
  id: z.string().optional(),
  start: z.number().int().nonnegative(),
  original: z.string().min(1),
  replacement: z.string().trim().min(1).max(4000),
});
export type PassageEdit = z.infer<typeof passageEditSchema>;

export function replacePassage(value: string | undefined, edit: PassageEdit) {
  const { start, original, replacement } = edit;
  if (!value || value.slice(start, start + original.length) !== original) {
    throw Object.assign(new Error('The selected passage changed. Select the text again.'), {
      statusCode: 409,
    });
  }
  return value.slice(0, start) + replacement + value.slice(start + original.length);
}
