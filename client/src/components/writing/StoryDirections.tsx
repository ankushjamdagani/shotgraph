import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronRight, Compass, Loader2, RefreshCw } from 'lucide-react';
import type { FilmProject, ModelEngine } from '../../types';
import { postSse, type SseStatusEvent } from '../../services/api';
import { textModelEngine, useAiAction } from '../ai/useAiAction';
import { Button } from '../ui';
import { cn } from '../ui/cn';
import { resolveWritingChain } from './writingUtils';

export interface StoryDirectionChoice {
  title: string;
  synopsis: string;
  beats: { title: string; summary: string }[];
}

export interface StoryDirectionsProps {
  project: FilmProject;
  storyId?: string;
  onChoose: (direction: StoryDirectionChoice) => Promise<void>;
}

interface DirectionOption extends StoryDirectionChoice {
  id: number;
  summary: string;
  angle?: string;
  tension?: string;
  payoff?: string;
}

export const StoryDirections: React.FC<StoryDirectionsProps> = ({ project, storyId, onChoose }) => {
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

    const { activeIdea, treatment } = resolveWritingChain(project, undefined, storyId);
    const ideaArtifacts = activeIdea?.artifacts;
    const ideaFields = {
      pitch: typeof ideaArtifacts?.pitch === 'string' ? ideaArtifacts.pitch : '',
      logLine: typeof ideaArtifacts?.logLine === 'string' ? ideaArtifacts.logLine : '',
      dramaticQuestion:
        typeof ideaArtifacts?.dramaticQuestion === 'string'
          ? ideaArtifacts.dramaticQuestion
          : '',
      payoff: typeof ideaArtifacts?.payoff === 'string' ? ideaArtifacts.payoff : '',
      formatNotes:
        typeof ideaArtifacts?.formatNotes === 'string' ? ideaArtifacts.formatNotes : '',
      tags: Array.isArray(ideaArtifacts?.tags) ? ideaArtifacts.tags : [],
    };
    const hasIdeaFields = Boolean(
      ideaFields.pitch.trim() ||
        ideaFields.logLine.trim() ||
        ideaFields.dramaticQuestion.trim() ||
        ideaFields.payoff.trim() ||
        ideaFields.formatNotes.trim() ||
        ideaFields.tags.length > 0,
    );

    const textBrief =
      ideaFields.pitch.trim() ||
      ideaFields.logLine.trim() ||
      activeIdea?.prompt?.trim() ||
      project.name?.trim() ||
      'A cinematic film concept';

    const treatmentFields = treatment?.treatment;
    const mood = treatmentFields?.mood?.trim() || undefined;
    const tone = treatmentFields?.tone?.trim() || undefined;
    const pacing = treatmentFields?.cutRhythm?.trim() || undefined;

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
          duration: project.targetDurationSec || 30,
          modelEngine: selectedEngine,
          mood,
          genre: project.projectIntent?.genre?.trim() || undefined,
          tone,
          pacing,
          directive: '',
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
            item.beats?.[0]?.text?.slice(0, 120) ||
            item.beats?.[0]?.summary?.slice(0, 120) ||
            'A cinematic narrative journey.',
          synopsis:
            item.story ||
            item.beats
              ?.map((b: any) => b.text || b.summary)
              .filter(Boolean)
              .join(' ') ||
            item.summary ||
            '',
          angle: item.angle || item.distinction,
          tension: item.tension,
          payoff: item.payoff,
          beats: Array.isArray(item.beats)
            ? item.beats.map((b: any) => ({
                title: String(b.title ?? b.label ?? ''),
                summary: String(b.summary ?? b.text ?? ''),
              }))
            : [],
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
        beats: selectedDirection.beats,
      });
    } catch (err: any) {
      setError(err?.message || 'Could not apply story direction.');
    } finally {
      setIsChoosing(false);
    }
  };

  return (
    <details className="group rounded-lg border border-subtle bg-surface/80 text-text-primary">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-medium text-text-primary select-none hover:bg-hover/60">
        <span className="flex items-center gap-2">
          <Compass className="size-3.5 text-text-muted" aria-hidden="true" />
          <span>Explore story directions</span>
        </span>
        <ChevronRight
          className="size-3.5 text-text-muted transition-transform duration-150 group-open:rotate-90"
          aria-hidden="true"
        />
      </summary>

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

              <p className="leading-relaxed text-text-muted">
                {selectedDirection.synopsis || selectedDirection.summary}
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
                      {selectedDirection.payoff}
                    </p>
                  )}
                </div>
              )}

              {selectedDirection.beats.length > 0 && (
                <ul className="space-y-1 border-t border-subtle pt-2 text-[11px] text-text-muted">
                  {selectedDirection.beats.map((beat, idx) => (
                    <li key={`${beat.title}-${idx}`}>
                      {beat.title && (
                        <span className="font-medium text-text-primary">
                          {beat.title}:{' '}
                        </span>
                      )}
                      {beat.summary}
                    </li>
                  ))}
                </ul>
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
    </details>
  );
};
