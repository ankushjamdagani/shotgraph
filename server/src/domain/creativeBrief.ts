import { z } from 'zod';
import type { FilmProject, VersionNode } from '../services/projectService.js';
import { resolveAncestorIdea } from './idea.js';
import { projectModeSchema } from './screenplay.js';
import { resolveHierarchyChain } from './treatment.js';

/** What film it is. The Idea holds the brief; a Story holds only the fields it changes. */
export const creativeBriefSchema = z
  .object({
    mode: projectModeSchema.optional(),
    durationSec: z.number().positive().max(86400).optional(),
    genre: z.string().trim().max(100).optional(),
    language: z.string().trim().min(2).max(32).optional(),
    rules: z.string().trim().max(2000).optional(),
  })
  .strict();
export type CreativeBrief = z.infer<typeof creativeBriefSchema>;

export const BRIEF_FIELDS = ['mode', 'durationSec', 'genre', 'language', 'rules'] as const;
export const BRIEF_LABELS: Record<(typeof BRIEF_FIELDS)[number], string> = {
  mode: 'Format', durationSec: 'Runtime', genre: 'Genre', language: 'Language', rules: 'Rules',
};
export const DEFAULT_RUNTIME_SEC = 30;

const setFields = (brief: CreativeBrief | undefined): CreativeBrief =>
  Object.fromEntries(Object.entries(brief ?? {}).filter(([, value]) => value !== undefined && value !== ''));

/** The Idea's brief with this node's Story changes on top. Without a node, the active Story decides. */
export function effectiveBrief(project: FilmProject, node?: VersionNode): CreativeBrief {
  const start = node ?? (project.activeStoryId ? project.nodes[project.activeStoryId] : undefined);
  const story = start && resolveHierarchyChain(project, start).find((item) => item.stage === 'story');
  const idea = resolveAncestorIdea(project, story ?? start);
  return { ...setFields(idea?.creativeBrief), ...setFields(story?.creativeBrief) };
}

export function targetRuntimeSec(project: FilmProject, node?: VersionNode): number {
  return effectiveBrief(project, node).durationSec ?? DEFAULT_RUNTIME_SEC;
}

export function briefContext(brief: CreativeBrief): string {
  const words = BRIEF_FIELDS.flatMap((field) => {
    const value = brief[field];
    if (value === undefined || value === '') return [];
    const text = field === 'durationSec' ? `${value} seconds` : String(value).replaceAll('_', ' ');
    return [`${BRIEF_LABELS[field]}: ${text}`];
  });
  return words.length ? `Creative brief: ${words.join(' · ')}` : '';
}
