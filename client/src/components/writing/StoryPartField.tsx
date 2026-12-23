import { useEffect, useRef, useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import type { StoryPartField as Field } from '../../../../server/src/domain/storySuggestions';
import { apiJson } from '../../services/api';
import type { FilmProject } from '../../types';
import { textModelEngine, useAiAction } from '../ai/useAiAction';
import { cn } from '../ui/cn';
import { MarkdownEditor } from '../ui/markdown-editor';
import { MarkdownText } from '../ui/markdown-text';
import { Pager, quietButton } from './StorySuggestions';
import { useCopied } from './useCopied';

const IDS: Record<Field, string> = { opening: 'write-story-opening', middle: 'write-story-middle', payoff: 'write-story-payoff' };

/** One part of the story. Suggestions for it show in its own place, in the page art's colour, until one is used. */
export function StoryPartField({ project, field, name, label, value, onChange, onUse, onUndo, placeholder, context, preview }: {
  project: FilmProject;
  field: Field;
  /** What the structure calls this part. */
  name: string;
  label: string;
  value: string;
  onChange: (text: string) => void;
  /** Puts a suggestion in this part. */
  onUse: (text: string) => void;
  /** Brings back what a suggestion replaced. */
  onUndo?: () => void;
  placeholder: string;
  /** What a model gets to read before it suggests this part. */
  context: Record<string, unknown>;
  /** This part of the suggested story being looked at. */
  preview?: string;
}) {
  const action = useAiAction(project, 'story.refine');
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<string[]>([]);
  const [pick, setPick] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  /** The draft the options were written for. */
  const writtenFor = useRef('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const toggle = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  useEffect(() => {
    if (open || !returnFocus.current) return;
    returnFocus.current = false;
    toggle.current?.focus();
  }, [open]);

  const draft = JSON.stringify(context);
  const suggest = async (offered: string[]) => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    setError('');
    try {
      const result = await apiJson<{ options: string[] }>(`/api/projects/${project.id}/writing/story-part`, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          field,
          context: JSON.stringify({ ...context, part: name, alreadyOffered: offered.slice(-12) }),
          modelEngine: textModelEngine(action.model?.id),
          modelName: action.model?.modelName,
        }),
      });
      if (controller.signal.aborted) return;
      writtenFor.current = draft;
      setOptions([...offered, ...result.options]);
      setPick(offered.length);
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : `Could not suggest ${name}.`);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };
  const show = () => {
    setOpen(true);
    if (options.length && writtenFor.current === draft) return;
    setOptions([]);
    void suggest([]);
  };
  const close = () => {
    pending.current?.abort();
    setLoading(false);
    setError('');
    returnFocus.current = true;
    setOpen(false);
  };

  const { copied, copy } = useCopied();
  const written = Boolean(value.trim());
  const option = open ? options[pick] : undefined;
  const suggested = preview ?? option;
  return (
    <div onKeyDown={(event) => {
      if (event.key !== 'Escape' || !open) return;
      event.stopPropagation();
      close();
    }}>
      <div className="[@container_(min-width:860px)]:min-h-[109px]">
        {/* Hidden, not removed: the editor keeps its undo history and its cursor. */}
        <div hidden={suggested !== undefined}>
          <MarkdownEditor id={IDS[field]} label={label} rows={2} value={value} onChange={onChange} placeholder={placeholder} />
        </div>
        {preview && (
          <button type="button" aria-label={`Copy: ${name}`} onClick={() => copy(preview)}
            className="story-suggested -mx-2 -my-1 block w-[calc(100%+1rem)] cursor-copy whitespace-pre-line rounded-lg px-2 py-1 text-left text-writing transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus motion-reduce:transition-none">
            <MarkdownText>{preview}</MarkdownText>
          </button>
        )}
        {preview === undefined && option !== undefined && (
          <p aria-live="polite" className="story-suggested whitespace-pre-line text-writing"><MarkdownText>{option}</MarkdownText></p>
        )}
      </div>
      {error && open && <p role="alert" className="mt-1.5 text-sm text-warning">{error}</p>}
      <div className="mt-1.5 flex min-h-10 flex-wrap items-center gap-x-3.5">
        {preview !== undefined ? (
          preview && <span role="status" className="text-sm text-text-muted">{copied ? 'Copied' : 'Click the text to copy it'}</span>
        ) : !open ? (
          <>
            <button ref={toggle} type="button" aria-label={`${written ? 'Alternatives' : 'Suggest'}: ${name}`} onClick={show} className={quietButton}>
              <Sparkles aria-hidden="true" className="size-4" />
              {written ? 'Alternatives' : 'Suggest'}
            </button>
            {onUndo && <button type="button" aria-label={`Undo: ${name}`} onClick={onUndo} className={quietButton}>Undo</button>}
          </>
        ) : (
          <>
            {loading && <span role="status" className={cn(quietButton, 'hover:text-text-muted')}><Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />Thinking…</span>}
            {!loading && option !== undefined && (
              <>
                <Pager what="suggestion" position={`${pick + 1} of ${options.length}`}
                  onPrevious={() => setPick((pick + options.length - 1) % options.length)} onNext={() => setPick((pick + 1) % options.length)} />
                <button type="button" onClick={() => { onUse(option); close(); }}
                  className="inline-flex min-h-9 items-center rounded-lg border border-control px-3 text-sm transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus motion-reduce:transition-none">
                  Use this
                </button>
              </>
            )}
            {!loading && error && <button type="button" onClick={() => void suggest(options)} className={quietButton}>Try again</button>}
            <button type="button" onClick={close} className={quietButton}>{written ? 'Keep mine' : 'Not now'}</button>
            {!loading && option !== undefined && <button type="button" aria-label={`More suggestions: ${name}`} onClick={() => void suggest(options)} className={quietButton}>More</button>}
          </>
        )}
      </div>
    </div>
  );
}
