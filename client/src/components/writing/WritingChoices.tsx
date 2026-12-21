import { useEffect, useRef, useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { apiJson } from '../../services/api';
import type { FilmProject } from '../../types';
import { textModelEngine, useAiAction } from '../ai/useAiAction';

export function WritingChoices({
  project,
  context,
  field,
  label,
  onChoose,
}: {
  project: FilmProject;
  context: string;
  field: 'dramaticQuestion' | 'logLine' | 'payoff';
  label: string;
  onChoose: (text: string) => void;
}) {
  const action = useAiAction(project, field === 'payoff' ? 'story.refine' : 'idea.sharpen');
  const [result, setResult] = useState<{ context: string; values?: string[]; error?: string }>();
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    setResult(undefined);
    return () => pending.current?.abort();
  }, [context, project.id]);
  const current = result?.context === context ? result : undefined;
  const loading = !!current && !current.values && !current.error;
  const generate = async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setResult({ context });
    try {
      const { options } = await apiJson<{ options: string[] }>(
        `/api/projects/${project.id}/writing/idea-options`,
        {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            field,
            context,
            modelEngine: textModelEngine(action.model?.id),
            modelName: action.model?.modelName,
          }),
        },
      );
      if (!controller.signal.aborted) setResult({ context, values: options });
    } catch (error) {
      if (!controller.signal.aborted)
        setResult({ context, error: error instanceof Error ? error.message : 'Could not load ideas.' });
    }
  };
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-4 text-sm">
        <button
          className="flex items-center gap-2 rounded-lg border border-subtle px-3 py-2 hover:bg-card disabled:opacity-60"
          onClick={() => void generate()}
          disabled={loading}
        >
          {loading ? <Loader2 className="animate-spin" size={14} /> : <Sparkles size={14} />}
          {loading
            ? 'Thinking…'
            : current?.values
              ? field === 'dramaticQuestion'
                ? 'More possibilities'
                : 'More options'
              : label}
        </button>
        {current && (
          <button
            className="text-text-muted"
            onClick={() => {
              pending.current?.abort();
              setResult(undefined);
            }}
          >
            Dismiss
          </button>
        )}
      </div>
      {current?.error && (
        <p role="alert" className="text-sm text-text-muted">
          {current.error}
        </p>
      )}
      {current?.values && (
        <div role="group" aria-label={label} className="grid gap-3 sm:grid-cols-3">
          {current.values.map((value) => (
            <button
              key={value}
              onClick={() => {
                onChoose(value);
                setResult(undefined);
              }}
              className="flex flex-col justify-between gap-5 rounded-xl border border-subtle bg-card p-4 text-left text-sm leading-relaxed transition hover:border-control hover:bg-hover"
            >
              {value}
              <span className="text-xs text-text-muted">
                {field === 'dramaticQuestion'
                  ? 'Add to premise'
                  : field === 'payoff'
                    ? 'Use ending'
                    : 'Use logline'}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
