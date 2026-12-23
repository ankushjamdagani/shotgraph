import { MarkdownText } from '../ui/markdown-text';
import React, { useState } from 'react';
import { Check, Loader2, RefreshCw } from 'lucide-react';
import { Button } from '../ui';
import { cn } from '../ui/cn';
import { useStoryDirections, type StoryDirectionsProps } from './useStoryDirections';

export const StoryDirections: React.FC<StoryDirectionsProps> = ({ onChoose, ...source }) => {
  const { directions, isGenerating, error, ssePhase, sseStreamPreview, elapsed, generate, cancel, modelLabel } = useStoryDirections(source);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [isChoosing, setIsChoosing] = useState(false);
  const [chooseError, setChooseError] = useState('');
  const problem = chooseError || error;

  const selectedDirection =
    directions.find((d) => d.id === selectedId) ?? directions[0];

  const handleChoose = async () => {
    if (!selectedDirection || isChoosing) return;
    setIsChoosing(true);
    setChooseError('');
    try {
      await onChoose(selectedDirection);
    } catch (err: any) {
      setChooseError(err?.message || 'Could not apply story direction.');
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
              {modelLabel}
            </span>
          </span>
          <div className="flex items-center gap-2">
            {isGenerating ? (
              <Button
                type="button"
                variant="quiet"
                size="sm"
                onClick={cancel}
              >
                Cancel
              </Button>
            ) : (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={isChoosing}
                onClick={() => void generate()}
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

        {problem && !isGenerating && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-500/30 bg-red-500/10 p-2.5 text-[11px]"
          >
            <span className="min-w-0 flex-1 break-words text-red-300">{problem}</span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void generate()}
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
                      <span className="font-medium text-text-primary">Ending: </span>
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
