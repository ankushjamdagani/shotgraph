import type { DirectionOption } from './useStoryDirections';

export interface SuggestionsBoxState {
  key: number;
  open: boolean;
  /** True when opened via "Suggest stories", so the first story previews on arrival. */
  showOnArrival: boolean;
}

export interface ExpandedSuggestion {
  key: number;
  set: DirectionOption[];
  story: DirectionOption;
}

/** Open by default when the story has nothing written yet; closed otherwise. */
export function initialBoxState(key: number, written: boolean): SuggestionsBoxState {
  return { key, open: !written, showOnArrival: false };
}

/** Latches the default open/closed decision per story key so typing never closes the box. */
export function syncBoxKey(state: SuggestionsBoxState, key: number, written: boolean): SuggestionsBoxState {
  return state.key === key ? state : initialBoxState(key, written);
}

/** Always keeps one story expanded when the list is non-empty, defaulting to the first of each set. */
export function resolveExpandedStory(
  expanded: ExpandedSuggestion | undefined,
  key: number,
  stories: DirectionOption[],
): DirectionOption | undefined {
  if (!stories.length) return undefined;
  if (expanded && expanded.key === key && expanded.set === stories && stories.includes(expanded.story)) {
    return expanded.story;
  }
  return stories[0];
}

export function shouldAutoFetchSuggestions({
  open,
  seen,
  ready,
  hasPremise,
  setsCount,
  isGenerating,
}: {
  open: boolean;
  seen: boolean;
  ready: boolean;
  hasPremise: boolean;
  setsCount: number;
  isGenerating: boolean;
}): boolean {
  return open && seen && ready && hasPremise && setsCount === 0 && !isGenerating;
}
