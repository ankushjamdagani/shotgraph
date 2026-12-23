import { z } from 'zod';
import type { IdeaFields } from './idea.js';

export const ideaTurnSchema = z.object({
  question: z.string().trim().min(1).max(600),
  options: z.array(z.string().trim().min(1).max(1200)).min(1),
  answer: z.string().trim().min(1).max(4000).optional(),
  skipped: z.boolean().optional(),
  previousAnswers: z.array(z.string().max(4000)).optional(),
  review: z.object({
    status: z.enum(['pending','revise','remove']),
    reason: z.string().max(600).optional(),
    suggestion: z.string().max(4000).optional(),
  }).optional(),
});
export type IdeaTurn = z.infer<typeof ideaTurnSchema>;

export type WritingIdea = Omit<IdeaFields, 'logLine'> & {
  notes?: string;
  ideaTurns?: IdeaTurn[];
  /** The premise the answers were last checked against. Empty means never. */
  answersPremise?: string;
};


/** Only narrative text branches. The title, cover and project settings stay shared. */
export function writingIdea(node: { prompt?: string; artifacts: WritingIdea }): WritingIdea {
  const a = node.artifacts;
  return {
    pitch: a.pitch ?? node.prompt ?? '',
    dramaticQuestion: a.dramaticQuestion ?? '',
    payoff: a.payoff ?? '',
    formatNotes: a.formatNotes ?? '',
    tags: a.tags ?? [],
    notes: a.notes ?? '',
    ideaTurns: a.ideaTurns ?? [],
    // Empty rather than missing, so activating a draft replaces the shared Idea's value.
    answersPremise: a.answersPremise ?? '',
  };
}

export const passageEditSchema = z.object({
  field: z.enum([
    'pitch',
    'dramaticQuestion',
    'notes',
    'payoff',
    'formatNotes',
    'synopsis',
    'angle',
    'storyPayoff',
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
