import { useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { MarkdownText } from '../ui/markdown-text';
import { useStoryDirections, type DirectionOption, type StoryDirectionsProps } from './useStoryDirections';

/** Three ways to begin, under a story nobody has written in yet. */
export function StoryStarts({ onChoose, ...source }: StoryDirectionsProps) {
  const { directions, isGenerating, error, elapsed, generate, cancel } = useStoryDirections(source);
  const [choosing, setChoosing] = useState(false);
  const [chooseError, setChooseError] = useState('');
  const choose = async (direction: DirectionOption) => {
    setChoosing(true);
    setChooseError('');
    try {
      await onChoose(direction);
    } catch (err) {
      setChooseError(err instanceof Error ? err.message : 'Could not use this story.');
    } finally {
      setChoosing(false);
    }
  };
  const problem = chooseError || error;
  return (
    <section aria-label="Story starts" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1">
        <h3 className="text-[19px] font-medium tracking-[-0.01em]">Or start from one of three</h3>
        <span className="text-sm text-text-muted">Written from your premise and answers</span>
      </div>
      {directions.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(260px,100%),1fr))] gap-4">
          {directions.map((direction) => (
            <button key={direction.id} type="button" disabled={choosing || isGenerating} onClick={() => void choose(direction)}
              aria-label={`Start from ${direction.title}`}
              className="flex flex-col gap-2 rounded-xl bg-card p-5 text-left transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-60 motion-reduce:transition-none">
              <span className="text-lg font-medium text-text-primary">{direction.title}</span>
              {direction.angle && <span className="text-sm text-text-muted">{direction.angle}</span>}
              <span className="whitespace-pre-line text-[15px] leading-relaxed text-text-primary"><MarkdownText>{direction.synopsis}</MarkdownText></span>
              {direction.payoff && (
                <span className="text-[15px] leading-relaxed text-text-primary">
                  <span className="text-text-muted">Ends: </span><MarkdownText>{direction.payoff}</MarkdownText>
                </span>
              )}
            </button>
          ))}
        </div>
      )}
      {problem && !isGenerating && <p role="alert" className="text-sm text-warning">{problem}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={isGenerating || choosing} onClick={() => void generate()}
          className="inline-flex items-center gap-2 rounded-lg border border-control px-3 py-2 text-sm transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-60 motion-reduce:transition-none">
          {isGenerating ? <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" /> : <Sparkles aria-hidden="true" className="size-4" />}
          {isGenerating ? `Thinking… ${elapsed}s` : directions.length ? 'More stories' : 'Suggest stories'}
        </button>
        {isGenerating && <button type="button" onClick={cancel} className="text-sm text-text-muted hover:text-text-primary">Cancel</button>}
      </div>
    </section>
  );
}
