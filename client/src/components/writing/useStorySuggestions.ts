import { useEffect, useRef, useState } from 'react';
import { ideaInput } from '../../../../server/src/domain/idea';
import { addSet, readSets, refreshLabel, saveSets, type SuggestionBasis, type SuggestionSet } from './storySuggestionSets';
import { shouldAutoFetchSuggestions } from './storySuggestionsState';
import { useStoryDirections, type StoryDirectionsProps, type StoryOnPage } from './useStoryDirections';

/** The suggested stories of an idea, three at a time. The first three are written once, when the list is first seen. */
export function useStorySuggestions(source: Omit<StoryDirectionsProps, 'onChoose'> & { story: StoryOnPage; open: boolean }) {
  const { project, ideaId, story, open } = source;
  const { ready, isGenerating, error, elapsed, generate, cancel } = useStoryDirections(source);
  const scope = `${project.id}:${ideaId ?? ''}`;
  const [kept, setKept] = useState(() => {
    const sets = readSets(project.id, ideaId);
    return { scope, sets, index: sets.length - 1 };
  });
  if (kept.scope !== scope) {
    const sets = readSets(project.id, ideaId);
    setKept({ scope, sets, index: sets.length - 1 });
  }
  const { sets, index } = kept;
  const idea = ideaId ? project.nodes[ideaId] : undefined;
  const basis: SuggestionBasis = {
    structure: story.structure,
    feel: story.feel,
    pace: story.pace,
    idea: JSON.stringify((idea && ideaInput(idea)) ?? ''),
  };
  const premise = idea?.artifacts?.pitch?.trim();
  const scopeNow = useRef(scope);
  scopeNow.current = scope;

  const more = async () => {
    asked.current = scope;
    const stories = await generate(sets.flatMap((set) => set.stories.map(({ title }) => title)));
    // The page can show another idea by the time the stories arrive.
    if (!stories || scopeNow.current !== scope) return;
    setKept((now) => {
      const next: SuggestionSet[] = addSet(now.sets, { stories, basis });
      saveSets(project.id, ideaId, next);
      return { scope, sets: next, index: next.length - 1 };
    });
  };

  const [seen, setSeen] = useState(false);
  const list = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open || !list.current || seen) return;
    const observer = new IntersectionObserver(([entry]) => entry?.isIntersecting && setSeen(true));
    observer.observe(list.current);
    return () => observer.disconnect();
  }, [open, seen]);
  /** One try per idea, so a failing model is not asked again and again. */
  const asked = useRef<string | undefined>(undefined);
  const waiting = shouldAutoFetchSuggestions({
    open,
    seen,
    ready,
    hasPremise: Boolean(premise),
    setsCount: sets.length,
    isGenerating,
  });
  useEffect(() => {
    if (!waiting || asked.current === scope) return;
    // Waits for the premise to settle: it can still be typed while the story is on the screen.
    const timer = window.setTimeout(() => {
      asked.current = scope;
      void more();
    }, 2000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `more` reads what is on the page when the timer fires
  }, [waiting, scope, premise]);

  const show = (step: number) => setKept((now) => ({ ...now, index: (now.index + step + now.sets.length) % now.sets.length }));
  return {
    list,
    stories: sets[index]?.stories ?? [],
    position: sets.length > 1 ? `${index + 1} of ${sets.length}` : undefined,
    refresh: refreshLabel(sets.at(-1)?.basis, basis),
    ready, isGenerating, error, elapsed, more, cancel,
    previous: () => show(-1),
    next: () => show(1),
  };
}
