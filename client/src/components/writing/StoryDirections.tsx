import { MarkdownText } from '../ui/markdown-text';
import { STORY_STRUCTURE_LABELS } from '../../../../server/src/domain/story';
import { briefContext, type CreativeBrief } from '../../../../server/src/domain/creativeBrief';
import React, { useEffect, useRef, useState } from 'react';
import { Check, Loader2, RefreshCw } from 'lucide-react';
import type { FilmProject, ModelEngine } from '../../types';
import { postSse, type SseStatusEvent } from '../../services/api';
import { textModelEngine, useAiAction } from '../ai/useAiAction';
import { Button } from '../ui';
import { cn } from '../ui/cn';
import { resolveWritingChain } from './writingUtils';

export interface StoryDirectionChoice {
  title: string;
  synopsis: string;
}

export interface StoryDirectionsProps {
  brief: CreativeBrief;
  project: FilmProject;
  storyId?: string;
  ideaId?: string;
  onChoose: (direction: StoryDirectionChoice) => Promise<void>;
}

interface DirectionOption extends StoryDirectionChoice {
  id: number;
  summary: string;
  angle?: string;
  tension?: string;
  payoff?: string;
}

export const StoryDirections: React.FC<StoryDirectionsProps> = ({ project, storyId, ideaId, onChoose, brief }) => {
  const storyAction = useAiAction(project, 'story.directions');
  const selectedEngine: ModelEngine =
    textModelEngine(storyAction.model?.id) ||
    textModelEngine(project.aiActionModels?.['story.directions']) ||
    'antigravity-cli';

  const draftIdRef = useRef<string>(crypto.randomUUID());
  const abortRef = useRef<AbortController | null>(null);

  const [directions, setDirections] = useState<DirectionOption[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isChoosing, setIsChoosing] = useState(false);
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

  const handleGenerate = async () => {
    if (isGenerating || isChoosing) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const { activeIdea, treatment } = resolveWritingChain(project, ideaId, storyId);
    const ideaArtifacts = activeIdea?.artifacts;
    const ideaFields = {
      pitch: typeof ideaArtifacts?.pitch === 'string' ? ideaArtifacts.pitch : '',
      dramaticQuestion:
        typeof ideaArtifacts?.dramaticQuestion === 'string'
          ? ideaArtifacts.dramaticQuestion
          : '',
      payoff: typeof ideaArtifacts?.payoff === 'string' ? ideaArtifacts.payoff : '',
      formatNotes:
        [ideaArtifacts?.notes,ideaArtifacts?.formatNotes].filter(Boolean).join('\n\n'),
      tags: Array.isArray(ideaArtifacts?.tags) ? ideaArtifacts.tags : [],
    };
    const hasIdeaFields = Boolean(
      ideaFields.pitch.trim() ||
        ideaFields.dramaticQuestion.trim() ||
        ideaFields.payoff.trim() ||
        ideaFields.formatNotes.trim() ||
        ideaFields.tags.length > 0,
    );

    const textBrief =
      ideaFields.pitch.trim() ||
      activeIdea?.prompt?.trim() ||
      project.name?.trim() ||
      'A cinematic film concept';

    const treatmentFields = treatment?.treatment;
    const mood = treatmentFields?.feel?.trim() || undefined;
    const pacing = treatmentFields?.pace?.trim() || undefined;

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
          directive: [briefContext(brief), 'Structure: ' + STORY_STRUCTURE_LABELS[
            (storyId && project.nodes[storyId]?.artifacts?.structure) || 'three_act'
          ]].filter(Boolean).join('\n'),
          idea: hasIdeaFields ? ideaFields : undefined,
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
          synopsis:
            item.story ||
            item.summary ||
            '',
          angle: item.angle || item.distinction,
          tension: item.tension,
          payoff: item.payoff,
        }),
      );

      setDirections(mapped);
      setSelectedId((prev) =>
        mapped.find((d) => d.id === prev)?.id ?? mapped[0].id,
      );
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

  const selectedDirection =
    directions.find((d) => d.id === selectedId) ?? directions[0];

  const handleChoose = async () => {
    if (!selectedDirection || isChoosing) return;
    setIsChoosing(true);
    setError('');
    try {
      await onChoose({
        title: selectedDirection.title,
        synopsis: selectedDirection.synopsis,
      });
    } catch (err: any) {
      setError(err?.message || 'Could not apply story direction.');
    } finally {
      setIsChoosing(false);
    }
  };

  return (
      <div className="space-y-3 border-t border-subtle px-3 py-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-text-muted">
            Provider:{' '}
            <span className="font-mono text-text-primary">
              {storyAction.model?.label ?? selectedEngine}
            </span>
          </span>
          <div className="flex items-center gap-2">
            {isGenerating ? (
              <Button
                type="button"
                variant="quiet"
                size="sm"
                onClick={() => {
                  abortRef.current?.abort();
                  setIsGenerating(false);
                  setSsePhase(null);
                  setSseStreamPreview('');
                }}
              >
                Cancel
              </Button>
            ) : (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={isChoosing}
                onClick={() => void handleGenerate()}
              >
                <RefreshCw className="mr-1.5 size-3" aria-hidden="true" />
                {directions.length > 0 ? 'Regenerate' : 'Generate directions'}
              </Button>
            )}
          </div>
        </div>

        {isGenerating && (
          <div
            role="status"
            className="space-y-2 rounded-md border border-subtle bg-card/60 p-2.5"
          >
            <div className="flex items-center justify-between gap-2 text-[11px] text-text-muted">
              <span className="flex items-center gap-1.5 text-text-primary">
                <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                {ssePhase === 'parsing'
                  ? 'Formatting story directions…'
                  : ssePhase === 'generating'
                    ? 'Generating story directions…'
                    : 'Starting creative engine…'}
              </span>
              <span className="font-mono tabular-nums">{elapsed}s</span>
            </div>
            {sseStreamPreview && (
              <pre className="max-h-20 overflow-hidden whitespace-pre-wrap break-words rounded border border-subtle bg-surface/60 p-2 font-mono text-[10px] text-text-muted">
                {sseStreamPreview}
              </pre>
            )}
          </div>
        )}

        {error && !isGenerating && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-500/30 bg-red-500/10 p-2.5 text-[11px]"
          >
            <span className="min-w-0 flex-1 break-words text-red-300">{error}</span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void handleGenerate()}
            >
              Retry
            </Button>
          </div>
        )}

        {!isGenerating && directions.length > 0 && selectedDirection && (
          <div className="space-y-2.5">
            <div
              role="radiogroup"
              aria-label="Story direction alternatives"
              className="flex flex-wrap gap-1.5"
            >
              {directions.map((dir) => {
                const active = dir.id === selectedDirection.id;
                return (
                  <button
                    key={dir.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setSelectedId(dir.id)}
                    className={cn(
                      'rounded-md border px-2.5 py-1 text-left text-[11px] font-medium transition-colors',
                      active
                        ? 'border-focus bg-hover text-text-primary'
                        : 'border-subtle bg-card/40 text-text-muted hover:border-focus/60 hover:text-text-primary',
                    )}
                  >
                    {dir.title}
                  </button>
                );
              })}
            </div>

            <article
              aria-label="Preview story direction"
              className="space-y-2 rounded-md border border-subtle bg-card/70 p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <h4 className="text-xs font-semibold text-text-primary">
                  {selectedDirection.title}
                </h4>
                {selectedDirection.angle && (
                  <span className="shrink-0 rounded-full border border-subtle bg-surface px-2 py-0.5 text-[10px] text-text-muted">
                    {selectedDirection.angle}
                  </span>
                )}
              </div>

              <p className="whitespace-pre-line leading-relaxed text-text-muted">
                <MarkdownText>{selectedDirection.synopsis || selectedDirection.summary || ''}</MarkdownText>
              </p>

              {(selectedDirection.tension || selectedDirection.payoff) && (
                <div className="space-y-1 border-t border-subtle pt-2 text-[11px] text-text-muted">
                  {selectedDirection.tension && (
                    <p>
                      <span className="font-medium text-text-primary">Tension: </span>
                      {selectedDirection.tension}
                    </p>
                  )}
                  {selectedDirection.payoff && (
                    <p>
                      <span className="font-medium text-text-primary">Payoff: </span>
                      <MarkdownText>{selectedDirection.payoff}</MarkdownText>
                    </p>
                  )}
                </div>
              )}

              <div className="flex justify-end pt-1">
                <Button
                  type="button"
                  size="sm"
                  disabled={isChoosing}
                  onClick={() => void handleChoose()}
                >
                  {isChoosing ? (
                    <>
                      <Loader2 className="mr-1.5 size-3 animate-spin" aria-hidden="true" />
                      Applying…
                    </>
                  ) : (
                    <>
                      <Check className="mr-1.5 size-3" aria-hidden="true" />
                      Use this direction
                    </>
                  )}
                </Button>
              </div>
            </article>
          </div>
        )}
      </div>
  );
};
