import { useEffect, useRef, useState } from 'react';
import { Check, Loader2, PenLine } from 'lucide-react';
import type { IdeaTurn } from '../../../../server/src/domain/writing';
import { apiJson } from '../../services/api';
import type { FilmProject } from '../../types';
import { AiActionButton } from '../ai/AiActionButton';
import { textModelEngine, useAiAction } from '../ai/useAiAction';

interface Props {
  project: FilmProject;
  onUpdateProject: (project: FilmProject) => void;
  premise: string;
  context: string;
  turns: IdeaTurn[];
  onChange: (premise: string, turns: IdeaTurn[]) => void;
}

export function IdeaConversation({ project, onUpdateProject, premise, context, turns, onChange }: Props) {
  const action = useAiAction(project, 'idea.sharpen', onUpdateProject);
  const [custom, setCustom] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const latest = useRef<HTMLDivElement>(null);
  const last = turns.at(-1);
  const open = last && !last.answer && !last.skipped;
  const version = JSON.stringify([premise, context, turns]);
  const activeVersion = useRef(version);
  activeVersion.current = version;
  useEffect(() => () => pending.current?.abort(), []);

  // Start the follow-up only after the answer is part of the editor draft.
  const advance = useRef(false);
  const request = async (more: boolean) => {
    if (!premise.trim() || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError('');
    try {
      const turn = await apiJson<IdeaTurn>(`/api/projects/${project.id}/writing/next-question`, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          premise,
          context,
          history: turns,
          more,
          modelEngine: textModelEngine(action.model?.id),
          modelName: action.model?.modelName,
        }),
      });
      if (controller.signal.aborted) return;
      if (activeVersion.current !== version) {
        setError('Your draft changed. Try again for suggestions based on the latest text.');
        return;
      }
      onChange(
        premise,
        more && last
          ? [...turns.slice(0, -1), { ...last, options: [...last.options, ...turn.options] }]
          : [...turns, turn],
      );
      requestAnimationFrame(() => latest.current?.scrollIntoView({ block: 'nearest' }));
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : 'Could not load suggestions. Try again.');
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  };
  useEffect(() => {
    if (!advance.current) return;
    advance.current = false;
    void request(false);
  });
  const finish = (answer?: string) => {
    if (!last || busy) return;
    const text = answer?.trim();
    setCustom(null);
    advance.current = true;
    onChange(text ? [premise.trimEnd(), text].filter(Boolean).join('\n\n') : premise, [
      ...turns.slice(0, -1),
      { ...last, ...(text ? { answer: text } : { skipped: true }) },
    ]);
  };
  if (!premise.trim() && !turns.length) return null;
  return (
    <div className="space-y-6" aria-label="Idea exploration" role="region">
      {!turns.length && (
        <p className="text-sm text-text-muted">
          Explore one question at a time. Each answer you choose adds to your premise.
        </p>
      )}
      {turns.map((turn, index) => {
        const current = index === turns.length - 1 && open;
        return (
          <div key={index} ref={current ? latest : undefined} className="space-y-3 scroll-my-6">
            <div className="flex items-baseline gap-3">
              <span className="text-xs tabular-nums text-text-muted">
                {String(index + 1).padStart(2, '0')}
              </span>
              <h3 className="flex-1 text-lg font-medium tracking-tight">{turn.question}</h3>
              {turn.skipped && <span className="text-xs text-text-muted">Skipped</span>}
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {turn.options.map((value, i) => {
                const selected = turn.answer === value;
                const style = 'break-words rounded-xl border p-4 text-left text-sm leading-relaxed ';
                return current ? (
                  <button
                    key={i}
                    disabled={busy}
                    onClick={() => finish(value)}
                    className={
                      style +
                      'flex flex-col justify-between gap-4 border-subtle bg-card transition hover:border-control hover:bg-hover focus-visible:outline-focus'
                    }
                  >
                    {value}
                    <span className="text-xs text-text-muted">Add to premise</span>
                  </button>
                ) : (
                  <div
                    key={i}
                    className={
                      style + (selected ? 'border-control bg-card' : 'border-subtle text-text-muted')
                    }
                  >
                    {value}
                    {selected && (
                      <span className="mt-3 flex items-center gap-1 text-xs">
                        <Check size={14} />
                        Chosen
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            {turn.answer && !turn.options.includes(turn.answer) && (
              <p className="whitespace-pre-wrap break-words border-l border-control pl-4 text-sm">
                <span className="mb-1 block text-xs text-text-muted">Your answer</span>
                {turn.answer}
              </p>
            )}
          </div>
        );
      })}
      {open && custom !== null && (
        <div className="space-y-2">
          <textarea
            autoFocus
            aria-label="Your answer"
            data-no-selection-toolbar="true"
            maxLength={4000}
            rows={2}
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            placeholder="Write your own answer…"
            className="w-full rounded-xl border border-control bg-card p-3"
          />
          <div className="flex justify-end gap-4 text-sm">
            <button onClick={() => setCustom(null)}>Cancel</button>
            <button
              disabled={busy || !custom.trim()}
              onClick={() => finish(custom)}
              className="disabled:opacity-40"
            >
              Add to premise
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-text-muted">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-4 text-sm">
        {busy ? (
          <>
            <span role="status" className="inline-flex items-center gap-2 text-text-muted">
              <Loader2 size={15} className="animate-spin" />
              {open ? 'Finding more options…' : 'Finding the next question…'}
            </span>
            <button
              onClick={() => {
                pending.current?.abort();
                pending.current = null;
                setBusy(false);
              }}
            >
              Stop
            </button>
          </>
        ) : (
          <>
            <AiActionButton
              size="sm"
              action={action}
              disabled={!premise.trim()}
              label={open ? 'More options' : turns.length ? 'Next question' : 'Explore idea'}
              onClick={() => void request(!!open)}
            />
            {open && custom === null && (
              <button
                className="flex items-center gap-2 text-text-muted hover:text-text-primary"
                onClick={() => setCustom('')}
              >
                <PenLine size={14} />
                Write my own
              </button>
            )}
            {open && (
              <button className="ml-auto text-text-muted hover:text-text-primary" onClick={() => finish()}>
                Skip question
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
