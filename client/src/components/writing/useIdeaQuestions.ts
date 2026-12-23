import { useEffect, useRef, useState } from 'react';
import type { IdeaTurn } from '../../../../server/src/domain/writing';
import { apiJson } from '../../services/api';
import { toast } from '../../services/toastService';
import type { FilmProject } from '../../types';
import { textModelEngine, useAiAction } from '../ai/useAiAction';
import { restoreIdeaTurn, reviseIdeaAnswer } from './reviseIdeaAnswer';

interface Options {
  project: FilmProject;
  onUpdateProject: (project: FilmProject) => void;
  premise: string;
  context: string;
  turns: IdeaTurn[];
  onChange: (turns: IdeaTurn[]) => void;
}

interface Review {
  index: number;
  status: 'keep' | 'revise' | 'remove';
  suggestion?: string;
  reason?: string;
}

export type IdeaQuestions = ReturnType<typeof useIdeaQuestions>;

/** Asks the Idea's questions one at a time and keeps the answers. It never touches the premise. */
export function useIdeaQuestions({ project, onUpdateProject, premise, context, turns, onChange }: Options) {
  const action = useAiAction(project, 'idea.sharpen', onUpdateProject);
  const [work, setWork] = useState<'question' | 'options' | 'review' | null>(null);
  const [error, setError] = useState('');
  const pending = useRef<AbortController | null>(null);
  const last = turns.at(-1);
  const open = !!last && !last.answer && !last.skipped;
  const version = JSON.stringify([premise, context, turns]);
  const activeVersion = useRef(version);
  activeVersion.current = version;
  const latest = useRef({ turns, onChange });
  latest.current = { turns, onChange };
  const undoToast = useRef<string | number | undefined>(undefined);
  // False while the Idea itself is being drawn: a question that was already waiting must not scroll the page to it.
  const onPage = useRef(false);
  useEffect(() => {
    onPage.current = true;
    return () => {
      onPage.current = false;
    };
  }, []);
  useEffect(() => () => {
    pending.current?.abort();
    // Undo belongs to this story's answers, so it leaves with them.
    if (undoToast.current !== undefined) toast.dismiss(undoToast.current);
  }, []);

  const post = <T,>(route: string, signal: AbortSignal, extra?: object) =>
    apiJson<T>(`/api/projects/${project.id}/writing/${route}`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        premise,
        context,
        history: turns,
        modelEngine: textModelEngine(action.model?.id),
        modelName: action.model?.modelName,
        ...extra,
      }),
    });

  const run = async (kind: NonNullable<typeof work>, task: (signal: AbortSignal) => Promise<void>, failure?: string) => {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setWork(kind);
    setError('');
    try {
      await task(controller.signal);
    } catch (e) {
      if (!controller.signal.aborted)
        setError(failure ?? (e instanceof Error ? e.message : 'Could not load suggestions. Try again.'));
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setWork(null);
      }
    }
  };

  /** More options for the open question, or the next question. */
  const request = () => {
    if (!premise.trim()) return;
    void run(open ? 'options' : 'question', async (signal) => {
      const turn = await post<IdeaTurn>('next-question', signal, { more: open });
      if (signal.aborted) return;
      if (activeVersion.current !== version) {
        setError('Your draft changed. Try again for suggestions based on the latest text.');
        return;
      }
      onChange(
        open && last
          ? [...turns.slice(0, -1), { ...last, options: [...last.options, ...turn.options] }]
          : [...turns, turn],
      );
    });
  };

  const review = () =>
    void run(
      'review',
      async (signal) => {
        const { reviews } = await post<{ reviews: Review[] }>('review-answers', signal);
        if (signal.aborted || activeVersion.current !== version) return;
        onChange(
          turns.map((turn, i) => {
            const found = reviews.find((item) => item.index === i);
            if (!found || turn.review?.status !== 'pending') return turn;
            const { status, reason, suggestion } = found;
            return { ...turn, review: status === 'keep' ? undefined : { status, reason, suggestion } };
          }),
        );
      },
      'Automatic review failed. Your change is saved. Check the marked answers.',
    );

  // The follow-up starts once the answer is part of the editor's draft. An effect of an earlier render can still run
  // after the answer was given, and would ask with the old turns.
  const next = useRef<{ step: 'question' | 'review'; turns: string } | null>(null);
  useEffect(() => {
    if (!next.current || next.current.turns !== JSON.stringify(turns)) return;
    const { step } = next.current;
    next.current = null;
    if (step === 'question') request();
    else review();
  });

  const answer = (index: number, text: string) => {
    if (pending.current) return;
    const value = text.trim();
    if (!value) return;
    const current = open && index === turns.length - 1;
    if (!current && turns[index].answer === value) return;
    const revised = reviseIdeaAnswer(turns, index, value);
    const follow = current ? 'question' : revised.some((turn) => turn.review?.status === 'pending') ? 'review' : null;
    next.current = follow && { step: follow, turns: JSON.stringify(revised) };
    onChange(revised);
  };

  /** Deletes a question and its answer. The turn stays stored as skipped, so the model does not ask it again. */
  const remove = (index: number) => {
    if (pending.current) return;
    const before = turns;
    const revised = reviseIdeaAnswer(turns, index);
    next.current = revised.some((turn) => turn.review?.status === 'pending') ? { step: 'review', turns: JSON.stringify(revised) } : null;
    onChange(revised);
    if (undoToast.current !== undefined) toast.dismiss(undoToast.current);
    undoToast.current = toast.success(before[index].question, 'Question deleted', 6500, {
      label: 'Undo',
      onClick: () => {
        stop();
        latest.current.onChange(restoreIdeaTurn(latest.current.turns, before, index));
      },
    });
  };

  const keep = (index: number) =>
    onChange(turns.map((turn, i) => (i === index ? { ...turn, review: undefined } : turn)));

  const stop = () => {
    pending.current?.abort();
    pending.current = null;
    setWork(null);
  };

  return { onPage, action, turns, open, work, error, request, answer, remove, keep, stop };
}
