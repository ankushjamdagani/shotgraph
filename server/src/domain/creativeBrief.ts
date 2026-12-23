import { z } from 'zod';
import type { FilmProject, VersionNode } from '../services/projectService.js';
import { resolveAncestorIdea } from './idea.js';
import { resolveHierarchyChain } from './treatment.js';

/** What film it is. The Idea holds the brief; a Story holds only the fields it changes. */
const briefFieldsSchema = z
  .object({
    /** What is being made, such as a music video. */
    kind: z.string().trim().max(100).optional(),
    /** How it is made, such as anime. */
    style: z.string().trim().max(100).optional(),
    /** How it feels. A Story's own Feel goes before it. */
    mood: z.string().trim().max(100).optional(),
    durationSec: z.number().positive().max(86400).optional(),
    genre: z.string().trim().max(100).optional(),
    language: z.string().trim().min(2).max(32).optional(),
    rules: z.string().trim().max(2000).optional(),
  })
  .strict();
/** Projects saved before Kind and Style held one fixed `mode`. It says nothing they do not, so it is dropped. */
export const creativeBriefSchema = z.preprocess((brief) => {
  if (!brief || typeof brief !== 'object' || !('mode' in brief)) return brief;
  const { mode: _mode, ...rest } = brief;
  return rest;
}, briefFieldsSchema);
export type CreativeBrief = z.infer<typeof creativeBriefSchema>;

export const BRIEF_FIELDS = ['kind', 'style', 'mood', 'durationSec', 'genre', 'language', 'rules'] as const;
export const BRIEF_LABELS: Record<(typeof BRIEF_FIELDS)[number], string> = {
  kind: 'Kind', style: 'Style', mood: 'Mood', durationSec: 'Runtime', genre: 'Genre', language: 'Language', rules: 'Rules',
};
export const DEFAULT_RUNTIME_SEC = 30;

const setFields = (brief: CreativeBrief | undefined): CreativeBrief =>
  Object.fromEntries(Object.entries(brief ?? {}).filter(([, value]) => value !== undefined && value !== ''));

/** The Idea's brief with this node's Story changes on top. Without a node, the active Story decides. */
export function effectiveBrief(project: FilmProject, node?: VersionNode): CreativeBrief {
  const start = node ?? (project.activeStoryId ? project.nodes[project.activeStoryId] : undefined);
  const story = start && resolveHierarchyChain(project, start).find((item) => item.stage === 'story');
  const idea = resolveAncestorIdea(project, story ?? start);
  const { mood, ...brief } = { ...setFields(idea?.creativeBrief), ...setFields(story?.creativeBrief) };
  // A Story's own Feel replaces the mood, and travels with its Look.
  return mood && !story?.artifacts.feel?.trim() ? { ...brief, mood } : brief;
}

export function targetRuntimeSec(project: FilmProject, node?: VersionNode): number {
  return effectiveBrief(project, node).durationSec ?? DEFAULT_RUNTIME_SEC;
}

export function briefContext(brief: CreativeBrief): string {
  const words = BRIEF_FIELDS.flatMap((field) => {
    const value = brief[field];
    if (value === undefined || value === '') return [];
    const text = field === 'durationSec' ? `${value} seconds` : String(value);
    return [`${BRIEF_LABELS[field]}: ${text}`];
  });
  return words.length ? `Creative brief: ${words.join(' · ')}` : '';
}
