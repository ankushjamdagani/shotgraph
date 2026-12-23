import { storyText } from '../../../../server/src/domain/story';
import { useRef, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import type { ScreenplayScene } from '../../../../server/src/domain/screenplay';
import type { FilmProject, VersionNode } from '../../types';
import { apiJson } from '../../services/api';
import { useAiAction, textModelEngine } from '../ai/useAiAction';
import { beatText, revise, type Revision } from './screenplayLayout';

export function ScreenplayAssistant({
  project,
  story,
  scenes,
  index,
  focused,
  onApply,
  className,
}: {
  project: FilmProject;
  story?: VersionNode;
  scenes: ScreenplayScene[];
  index: number;
  focused: string | null;
  onApply: (scene: ScreenplayScene) => void;
  className?: string;
}) {
  const action = useAiAction(project, 'script.refine');
  const dialog = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [report, setReport] = useState('');
  const [preview, setPreview] = useState<{ source: string; scene: ScreenplayScene }>();
  const scene = scenes[index];
  const focus = scene.elements.findIndex((b) => b.id === focused && b.kind === 'dialogue');
  const source = JSON.stringify(scene);
  async function run(task: string) {
    setBusy(true);
    setError('');
    setReport('');
    setPreview(undefined);
    try {
      const dialogue = task === 'Rewrite dialogue';
      const field = dialogue
        ? document.querySelector<HTMLTextAreaElement>(
            'textarea[data-script-element-id="' + CSS.escape(focused ?? '') + '"]',
          )
        : null;
      const selection =
        field && field.selectionEnd > field.selectionStart
          ? { index: focus, start: field.selectionStart, end: field.selectionEnd }
          : undefined;
      const context = JSON.stringify({
        story: [story?.prompt, storyText(story?.artifacts)]
          .join('\n')
          .slice(0, 8000),
        characters: Object.values(project.assets ?? {})
          .filter((a) => a.category === 'character' && (!a.storyId || a.storyId === story?.id))
          .map((a) => [a.name, a.coreDescription.slice(0, 800)]),
        screenplay: scenes.map((s) => [
          s.slugline,
          s.objective,
          s.elements
            .map((b) => (b.kind === 'dialogue' ? b.speaker + ': ' + b.line : beatText(b)))
            .join('\n'),
        ]),
        sceneNumber: index + 1,
        target:
          task === 'Check continuity'
            ? undefined
            : scene.elements.flatMap((b, i) =>
                dialogue && i !== focus
                  ? []
                  : [
                      {
                        index: i,
                        kind: b.kind,
                        text: selection
                          ? beatText(b).slice(selection.start, selection.end)
                          : beatText(b),
                        delivery: b.kind === 'dialogue' ? b.delivery : undefined,
                      },
                    ],
              ),
      });
      if (context.length > 64000)
        throw Error('The screenplay exceeds the 64,000 character review limit.');
      const result = await apiJson<{ report?: string; edits?: Revision[] }>(
        '/api/projects/' + project.id + '/writing/screenplay',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            task,
            context,
            modelEngine: textModelEngine(action.model?.id),
            modelName: action.model?.modelName,
          }),
        },
      );
      if (result.report) setReport(result.report);
      else setPreview({ source, scene: revise(scene, result.edits ?? [], selection) });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not review scene.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
        className={
          className ??
          'inline-flex shrink-0 items-center gap-1.5 rounded-md border border-subtle bg-surface px-2.5 py-1 text-xs font-medium text-text-primary transition hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus'
        }
      >
        <Sparkles size={13} aria-hidden="true" />
        <span>Scene AI</span>
      </button>
      <dialog
        ref={dialog}
        aria-label="Scene AI assistant"
        className="m-auto max-h-[80vh] w-[640px] max-w-[94vw] rounded-xl border border-subtle bg-card p-5 text-left text-sm text-text-primary shadow-xl backdrop:bg-black/60"
        onClose={() => {
          setPreview(undefined);
          setReport('');
          setError('');
          triggerRef.current?.focus();
        }}
      >
        <header className="mb-4 flex items-center justify-between gap-2">
          <strong className="truncate">{scene.slugline || `Scene ${index + 1}`}</strong>
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            className="inline-flex items-center gap-1 rounded-md border border-subtle bg-surface px-2.5 py-1 text-xs font-medium text-text-primary transition hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
          >
            <X size={13} aria-hidden="true" />
            <span>Close</span>
          </button>
        </header>
        <div className="flex flex-wrap gap-2">
          {[
            'Rewrite dialogue',
            'Expand scene',
            'Shorten scene',
            'Improve pacing',
            'Deepen emotional delivery',
            'Check continuity',
          ].map((task) => (
            <button
              key={task}
              type="button"
              className="rounded-md border border-subtle px-3 py-2 hover:bg-surface disabled:opacity-40"
              disabled={busy || !action.ready || (task === 'Rewrite dialogue' && focus < 0)}
              onClick={() => void run(task)}
            >
              {task}
            </button>
          ))}
        </div>
        <p className="my-3 text-xs">
          {!action.ready
            ? action.unavailableReason
            : busy
              ? 'Reviewing screenplay…'
              : focus < 0
                ? 'Focus a dialogue line or select part of it to rewrite it.'
                : 'Review suggestions before applying them.'}
        </p>
        {error && <p role="alert">{error}</p>}
        {report && <p className="whitespace-pre-wrap">{report}</p>}
        {preview &&
          (preview.source !== source ? (
            <p>Scene changed. Generate a fresh preview.</p>
          ) : (
            <>
              {preview.scene.elements.map((beat, i) => {
                const before = scene.elements[i];
                if (JSON.stringify(beat) === JSON.stringify(before)) return null;
                const show = (b: typeof beat) =>
                  b.kind === 'dialogue'
                    ? [b.speaker, b.delivery, b.line].filter(Boolean).join(' ')
                    : beatText(b);
                return (
                  <div className="my-3 border-t border-subtle pt-3" key={beat.id}>
                    <del className="block opacity-60">{show(before)}</del>
                    <p>{show(beat)}</p>
                    {before.kind === 'dialogue' && before.voice && (
                      <small>Existing voice takes will be unlinked.</small>
                    )}
                  </div>
                );
              })}
              <button
                type="button"
                className="rounded-md bg-text-primary px-4 py-2 text-surface"
                onClick={() => {
                  onApply(preview.scene);
                  dialog.current?.close();
                }}
              >
                Apply changes
              </button>
            </>
          ))}
      </dialog>
    </>
  );
}
