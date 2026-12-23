import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Loader2, Pencil, Sparkles } from 'lucide-react';
import { apiJson } from '../../services/api';
import type { FilmProject } from '../../types';
import { textModelEngine, useAiAction } from '../ai/useAiAction';
import { MarkdownEditor } from '../ui/markdown-editor';

const button = 'inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-60 motion-reduce:transition-none';

/** The written ending. `writing` keeps it on the page while it is empty but in use. */
function EndingField({ name, value, onChange, writing, onWriting, onChangeEnding }: {
  name: string;
  value: string;
  onChange: (ending: string) => void;
  writing: boolean;
  onWriting: (writing: boolean) => void;
  onChangeEnding?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const focusOnArrival = useRef(writing);
  // The button that opened the field is gone, so the cursor goes to what replaced it.
  useLayoutEffect(() => {
    if (focusOnArrival.current) document.getElementById('write-story-payoff')?.focus();
  }, []);
  // Looks again a frame later: in development React sets the editor up twice, which drops the focus for a moment.
  const leave = () => requestAnimationFrame(() => {
    if (!box.current?.contains(document.activeElement)) onWriting(false);
  });
  return (
    <div ref={box} className="flex items-baseline gap-5" onBlur={leave}>
      <MarkdownEditor
        id="write-story-payoff"
        label={`Ending: ${name}`}
        rows={1}
        value={value}
        onChange={onChange}
        onFocus={() => onWriting(true)}
        placeholder="How does it end?"
        className="min-w-0 flex-1"
      />
      {onChangeEnding && (
        <button type="button" aria-label="Change ending" onMouseDown={(event) => event.preventDefault()} onClick={onChangeEnding}
          className="shrink-0 rounded text-sm text-text-muted hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus">
          Change
        </button>
      )}
    </div>
  );
}

/** The last part of the story: a question until it has an answer, then a field like the other two. */
export function StoryEnding({ project, name, context, storyWritten, value, onChange }: {
  project: FilmProject;
  /** What the structure calls its last part. */
  name: string;
  /** What a model gets to read before it suggests endings. */
  context: Record<string, unknown>;
  /** An ending needs a story to end. */
  storyWritten: boolean;
  value: string;
  onChange: (ending: string) => void;
}) {
  const action = useAiAction(project, 'story.refine');
  const [writing, setWriting] = useState(false);
  const [changing, setChanging] = useState(false);
  const [options, setOptions] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  const suggest = async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    setError('');
    try {
      const result = await apiJson<{ options: string[] }>(`/api/projects/${project.id}/writing/idea-options`, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          field: 'payoff',
          context: JSON.stringify({ ...context, payoff: value.slice(0, 1000), alreadyOffered: options }),
          modelEngine: textModelEngine(action.model?.id),
          modelName: action.model?.modelName,
        }),
      });
      if (!controller.signal.aborted) setOptions(result.options);
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Could not suggest endings.');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };
  const choose = (ending: string) => {
    onChange(ending);
    setChanging(false);
  };

  if (!changing && (writing || value.trim())) {
    return (
      <EndingField
        name={name}
        value={value}
        onChange={onChange}
        writing={writing}
        onWriting={setWriting}
        onChangeEnding={storyWritten ? () => { setWriting(false); setChanging(true); } : undefined}
      />
    );
  }
  if (!storyWritten) return <p className="text-text-muted">The ending comes last.</p>;
  return (
    <div className="space-y-3.5">
      <h3 className="font-medium text-text-primary">How does it end?</h3>
      {options.length > 0 && (
        <div role="group" aria-label="Endings" className="divide-y divide-subtle overflow-hidden rounded-xl border border-subtle bg-card">
          {options.map((ending) => (
            <button key={ending} type="button" onClick={() => choose(ending)}
              className="block w-full px-4 py-3 text-left text-base leading-snug transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none">
              {ending}
            </button>
          ))}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-warning">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={loading} onClick={() => void suggest()} className={`${button} border border-control hover:bg-hover`}>
          {loading ? <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" /> : <Sparkles aria-hidden="true" className="size-4" />}
          {loading ? 'Thinking…' : options.length ? 'More endings' : 'Suggest endings'}
        </button>
        <button type="button" onClick={() => { setChanging(false); setWriting(true); }} className={`${button} text-text-muted hover:text-text-primary`}>
          <Pencil aria-hidden="true" className="size-4" />
          Write my own
        </button>
        {changing && (
          <button type="button" onClick={() => setChanging(false)} className={`${button} text-text-muted hover:text-text-primary`}>
            Keep this ending
          </button>
        )}
      </div>
      {changing && <p className="text-sm text-text-muted">Now: {value}</p>}
    </div>
  );
}
