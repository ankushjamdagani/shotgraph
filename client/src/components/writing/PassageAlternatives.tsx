import { useEffect, useRef, useState } from 'react';
import { GitBranch, Sparkles, X } from 'lucide-react';
import type { PassageEdit } from '../../../../server/src/domain/writing';
import { replacePassage } from '../../../../server/src/domain/writing';
import type { FilmProject } from '../../types';
import { apiJson } from '../../services/api';
import { useAiAction, textModelEngine } from '../ai/useAiAction';
import type { SelectionState } from './WritingSelectionToolbar';

const fields: Record<string, PassageEdit['field']> = {
  'write-idea-premise': 'pitch',
  'write-idea-logline': 'logLine',
  'write-idea-whatif': 'dramaticQuestion',
  'write-idea-notes': 'notes',
  'write-idea-payoff': 'payoff',
  'write-idea-format-notes': 'formatNotes',
  'write-story-synopsis': 'synopsis',
  'write-story-payoff': 'storyPayoff',
  'write-story-angle': 'angle',
};
export function passageField(element: SelectionState['element']) {
  if (element.dataset.beatId) return 'beat';
  if (
    element.dataset.scriptElementId &&
    !element.matches('[aria-label^="Character name"],[aria-label^="Parenthetical"]')
  )
    return 'element';
  return fields[element.id];
}

export function PassageAlternatives({
  selection,
  project,
  onClose,
  onBranch,
}: {
  selection: SelectionState;
  project: FilmProject;
  onClose: () => void;
  onBranch: (name: string, edit: PassageEdit) => Promise<unknown>;
}) {
  const { element, start, text, stage, rect } = selection;
  const [replacement, setReplacement] = useState(text);
  const [direction, setDirection] = useState('');
  const [choices, setChoices] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [naming, setNaming] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const action = useAiAction(
    project,
    stage === 'idea' ? 'idea.sharpen' : stage === 'story' ? 'story.refine' : 'script.refine',
  );
  const edit: PassageEdit = {
    field: passageField(element),
    id: element.dataset.beatId ?? element.dataset.scriptElementId,
    original: text,
    start,
    replacement: replacement.trim(),
  };
  const changed = !!edit.replacement && edit.replacement !== text;
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const run = async (task: () => Promise<void>) => {
    setError('');
    setBusy(true);
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update this passage.');
    } finally {
      setBusy(false);
    }
  };
  const generate = async () => {
    const res = await apiJson<{ alternatives: string[] }>(
      `/api/projects/${project.id}/writing/alternatives`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          passage: text,
          direction,
          modelEngine: textModelEngine(action.model?.id),
          modelName: action.model?.modelName,
          context: element.value.slice(Math.max(0, start - 3000), start + text.length + 3000),
        }),
      },
    );
    setChoices(res.alternatives);
    setReplacement(res.alternatives[0]);
  };
  const apply = async () => {
    if (!element.isConnected) throw new Error('Select the passage again.');
    const next = replacePassage(element.value, edit);
    if (naming) await onBranch(name.trim(), edit);
    else {
      dialog.current?.close();
      element.focus({ preventScroll: true });
      element.setSelectionRange(start, start + text.length);
      if (!document.execCommand('insertText', false, edit.replacement)) {
        const proto =
          element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(element, next);
        element.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
    onClose();
  };
  return (
    <dialog
      ref={dialog}
      aria-label="Explore alternatives"
      onCancel={onClose}
      style={{
        top: Math.max(10, Math.min(rect.bottom + 10, window.innerHeight - 450)),
        left: Math.max(10, Math.min(rect.left, window.innerWidth - 490)),
      }}
      className="fixed m-0 max-h-[min(430px,90vh)] w-[min(480px,94vw)] space-y-3 overflow-auto rounded-dialog border border-control bg-surface p-4 text-sm text-text-primary shadow-2xl backdrop:bg-black/25"
    >
      <div className="flex items-center justify-between">
        <strong>Explore alternatives</strong>
        <button aria-label="Dismiss alternatives" onClick={onClose}>
          <X size={17} />
        </button>
      </div>
      <p className="line-clamp-3 whitespace-pre-wrap text-text-muted">{text}</p>
      <div className="flex items-center gap-2">
        <input
          aria-label="Rewrite direction"
          placeholder="Try a quieter ending…"
          maxLength={1000}
          className="min-w-0 flex-1 rounded-lg bg-card p-2"
          value={direction}
          onChange={(e) => setDirection(e.target.value)}
        />
        <button
          onClick={() => void run(generate)}
          disabled={busy}
          className="flex items-center gap-2 rounded-lg border border-control px-3 py-2"
        >
          <Sparkles size={14} />
          {busy ? 'Working…' : 'Suggest'}
        </button>
      </div>
      {choices.length > 0 && (
        <div className="flex gap-2">
          {choices.map((choice, i) => (
            <button
              key={i}
              aria-pressed={choice === replacement}
              className="rounded-md px-2 py-1 aria-pressed:bg-hover"
              onClick={() => setReplacement(choice)}
            >
              Option {i + 1}
            </button>
          ))}
        </div>
      )}
      <textarea
        autoFocus
        rows={4}
        maxLength={4000}
        aria-label="Alternative text"
        className="w-full rounded-lg border border-control bg-card p-3 leading-6"
        value={replacement}
        onChange={(e) => setReplacement(e.target.value)}
      />
      {naming && (
        <input
          className="w-full rounded-lg bg-card p-2"
          aria-label="New draft name"
          placeholder="New draft name"
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      )}
      {error && <p role="alert">{error}</p>}
      <div className="flex justify-end gap-3">
        <button disabled={busy} className="flex items-center gap-2" onClick={() => setNaming(!naming)}>
          <GitBranch size={15} />
          {naming ? 'Back' : 'Keep as branch'}
        </button>
        <button
          disabled={busy || !changed || (naming && !name.trim())}
          className="rounded-full bg-text-primary px-4 py-2 text-app disabled:opacity-40"
          onClick={() => void run(apply)}
        >
          {naming ? 'Create branch' : 'Replace'}
        </button>
      </div>
    </dialog>
  );
}
