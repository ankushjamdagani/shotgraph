import type { StoryStructure } from '../../../../server/src/domain/story';
import type { DirectionOption } from './useStoryDirections';
import { STORY_SHAPES } from './storyShape';

/** What a set of stories was written for. When one of these changes, the set no longer fits. */
export interface SuggestionBasis {
  structure: StoryStructure;
  feel: string;
  pace: string;
  /** The idea as it was sent. */
  idea: string;
}

export interface SuggestionSet {
  stories: DirectionOption[];
  basis: SuggestionBasis;
}

/** Older sets are dropped: they are suggestions, not work. */
const KEPT_SETS = 10;

const keyOf = (projectId: string, ideaId?: string) => `shotgraph:story-suggestions:${projectId}:${ideaId ?? ''}`;

/** Suggestions stay in this browser. They cost a model call, so reopening the page shows the same ones. */
export function readSets(projectId: string, ideaId?: string): SuggestionSet[] {
  try {
    const stored = JSON.parse(localStorage.getItem(keyOf(projectId, ideaId)) ?? '[]') as SuggestionSet[];
    return Array.isArray(stored) ? stored.filter((set) => set?.basis && Array.isArray(set.stories) && set.stories.length) : [];
  } catch {
    return [];
  }
}

export function saveSets(projectId: string, ideaId: string | undefined, sets: SuggestionSet[]) {
  try {
    localStorage.setItem(keyOf(projectId, ideaId), JSON.stringify(sets));
  } catch {
    // Full or blocked storage only costs the memory of these suggestions.
  }
}

export const addSet = (sets: SuggestionSet[], next: SuggestionSet) => [...sets, next].slice(-KEPT_SETS);

/** Says why new stories are worth asking for, or nothing while the latest ones still fit. */
export function refreshLabel(basis: SuggestionBasis | undefined, now: SuggestionBasis): string | undefined {
  if (!basis) return undefined;
  const changed = (['structure', 'feel', 'pace', 'idea'] as const).filter((field) => basis[field].trim() !== now[field].trim());
  if (!changed.length) return undefined;
  if (changed.length > 1) return 'Refresh for your changes';
  if (changed[0] === 'structure') return `Refresh for ${STORY_SHAPES[now.structure].told}`;
  return `Refresh for the new ${changed[0]}`;
}
