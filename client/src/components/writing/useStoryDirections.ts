import { useEffect, useRef, useState } from 'react';
import { ideaInput } from '../../../../server/src/domain/idea';
import { describeStructure, type StoryStructure } from '../../../../server/src/domain/story';
import type { CurrentStory } from '../../../../server/src/domain/storySuggestions';
import { briefContext, type CreativeBrief } from '../../../../server/src/domain/creativeBrief';
import type { FilmProject, ModelEngine } from '../../types';
import { postSse, type SseStatusEvent } from '../../services/api';
import { textModelEngine, useAiAction } from '../ai/useAiAction';
import { resolveWritingChain } from './writingUtils';

export interface StoryDirectionChoice {
  title: string;
  /** The opening and the middle, without the ending. */
  synopsis: string;
  payoff?: string;
  angle?: string;
}

export interface StoryDirectionsProps {
  brief: CreativeBrief;
  project: FilmProject;
  storyId?: string;
  ideaId?: string;
  onChoose: (direction: StoryDirectionChoice) => Promise<void>;
}

export interface DirectionOption extends StoryDirectionChoice {
  id: number;
  summary: string;
  tension?: string;
}

/** The story on the page, which can be ahead of the saved one. */
export interface StoryOnPage {
  structure: StoryStructure;
  feel: string;
  pace: string;
  current?: CurrentStory;
}

/** Asks for three ways to tell the idea. The page and the New story dialog show them differently. */
export function useStoryDirections({ project, storyId, ideaId, brief, story }: Omit<StoryDirectionsProps, 'onChoose'> & { story?: StoryOnPage }) {
  const storyAction = useAiAction(project, 'story.directions');
  const selectedEngine: ModelEngine =
    textModelEngine(storyAction.model?.id) ||
    textModelEngine(project.aiActionModels?.['story.directions']) ||
    'antigravity-cli';

  const draftIdRef = useRef<string>(crypto.randomUUID());
  const abortRef = useRef<AbortController | null>(null);

  const [directions, setDirections] = useState<DirectionOption[]>([]);
  /** Every title shown so far. Without them, asking again returns the same cached stories. */
  const offered = useRef<string[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState('');
  const [ssePhase, setSsePhase] = useState<SseStatusEvent['phase'] | null>(null);
  const [sseStreamPreview, setSseStreamPreview] = useState('');
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    if (!isGenerating) {
      setElapsed(0);
      return;
    }
    const started = Date.now();
    const timer = window.setInterval(
      () => setElapsed(Math.floor((Date.now() - started) / 1000)),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [isGenerating]);

  /** `avoid` replaces the titles this hook has seen, for a caller that keeps its own list. */
  const generate = async (avoid: string[] = offered.current): Promise<DirectionOption[] | undefined> => {
    if (isGenerating) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const { activeIdea } = resolveWritingChain(project, ideaId, storyId);
    const idea = activeIdea && ideaInput(activeIdea);
    const textBrief = idea?.pitch || project.name?.trim() || 'A cinematic film concept';

    const storyNode = storyId ? project.nodes[storyId] : undefined;
    const mood = (story?.feel ?? storyNode?.artifacts?.feel)?.trim() || brief.mood;
    const pacing = (story?.pace ?? storyNode?.artifacts?.pace)?.trim() || undefined;
    const structure = story?.structure ?? storyNode?.artifacts?.structure ?? 'three_act';

    setIsGenerating(true);
    setError('');
    setSsePhase('starting');
    setSseStreamPreview('');

    try {
      const data = await postSse<{
        success?: boolean;
        directions?: any[];
        error?: string;
      }>(
        '/api/ai/story-directions',
        {
          draftId: draftIdRef.current,
          prompt: textBrief,
          duration: brief.durationSec || 30,
          modelEngine: selectedEngine,
          mood,
          genre: brief.genre?.trim() || undefined,
          pacing,
          directive: [briefContext(brief), 'Structure: ' + describeStructure(structure)].filter(Boolean).join('\n'),
          idea,
          current: story?.current,
          avoid: avoid.length ? avoid.slice(-30) : undefined,
        },
        {
          signal: controller.signal,
          onStatus: (status) => setSsePhase(status.phase),
          onChunk: (text) =>
            setSseStreamPreview((prev) => (prev + text).slice(-240)),
        },
      );

      if (controller.signal.aborted) return;

      if (!Array.isArray(data.directions) || !data.directions.length) {
        throw new Error(
          data.error || 'No story directions returned. Try again.',
        );
      }

      const mapped: DirectionOption[] = data.directions.map(
        (item: any, index: number) => ({
          id: index + 1,
          title: item.title || `Direction ${index + 1}`,
          summary:
            item.summary ||
            item.story?.slice(0, 120) ||
            'A cinematic narrative journey.',
          synopsis: item.story || item.summary || '',
          angle: item.angle || item.distinction,
          tension: item.tension,
          payoff: item.payoff,
        }),
      );

      offered.current = [...offered.current, ...mapped.map(({ title }) => title)].slice(-30);
      setDirections(mapped);
      return mapped;
    } catch (err: any) {
      if (!controller.signal.aborted) {
        setError(err?.message || 'Could not generate story directions.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setIsGenerating(false);
        setSsePhase(null);
        setSseStreamPreview('');
      }
    }
  };

  const cancel = () => {
    abortRef.current?.abort();
    setIsGenerating(false);
    setSsePhase(null);
    setSseStreamPreview('');
  };

  return {
    directions,
    isGenerating,
    error,
    ssePhase,
    sseStreamPreview,
    elapsed,
    ready: storyAction.ready,
    generate,
    cancel,
    modelLabel: storyAction.model?.label ?? selectedEngine,
  };
}
