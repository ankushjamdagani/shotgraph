import { useEffect, useId, useMemo, useState } from 'react';
import { Download, History, ThumbsDown, ThumbsUp } from 'lucide-react';
import { Popover } from 'radix-ui';
import { Button, IconButton } from './button';
import { cn } from './cn';
import { formatHistoryTime } from '../project/historyTime';
import { apiJson } from '../../services/api';
import { langfuseTraceHref, traceHref } from '../../utils/traceHref';
import { openGenerationsGallery } from '../../services/generations';
import {
  mergeGenerationRows,
  outputRatingKey,
  submitOutputRating,
  useProjectRatings,
  type ErrorTraceSummary,
  type RatedOutput,
  type TraceHistoryEntry,
} from '../../services/outputRatings';

const TRACE_ID_RE = /^[0-9a-f]{32}$/;

export function GenerationFeedback({ running, error, elapsedSec, timeoutMs, diagnostics, onStop }: {
  running: boolean; error: string; elapsedSec: number; timeoutMs?: number; diagnostics?: unknown; onStop: () => void;
}) {
  if (!running && !error) return null;
  return <div className="space-y-2 bg-app p-2 text-xs text-text-primary">
    {running && <div role="status" className="space-y-2"><p>{elapsedSec}s elapsed{timeoutMs ? ` · ${Math.round(timeoutMs / 1000)}s budget` : ''}</p><Button size="sm" variant="quiet" onClick={onStop}>Stop waiting</Button></div>}
    {error && <p role="alert" className="text-text-primary">{error}</p>}
    {!!diagnostics && <details><summary>Failure details</summary>
      {traceIdOf(diagnostics) && <TraceIdLine traceId={traceIdOf(diagnostics)!} />}
      <pre className="whitespace-pre-wrap break-words text-text-muted">{JSON.stringify(diagnostics, null, 2)}</pre>
    </details>}
  </div>;
}

/** The trace holds the full prompt, raw model output, stack and process output behind this failure. */
export function traceIdOf(diagnostics: unknown): string | undefined {
  const value = diagnostics && typeof diagnostics === 'object' ? (diagnostics as { traceId?: unknown; requestId?: unknown }) : undefined;
  const id = value?.traceId ?? value?.requestId;
  return typeof id === 'string' && TRACE_ID_RE.test(id) ? id : undefined;
}

export function TraceIdLine({ traceId, projectId }: { traceId: string; projectId?: string }) {
  return <p className="flex items-center gap-2 py-1 text-text-muted">
    <span>Trace <code className="font-mono">{traceId}</code></span>
    <Button size="sm" variant="quiet" onClick={() => void navigator.clipboard?.writeText(traceId)}>Copy</Button>
    <TraceLink traceId={traceId} projectId={projectId} />
    <a href={langfuseTraceHref(traceId, projectId)} target="_blank" rel="noreferrer"
      className="text-xs text-text-muted underline underline-offset-2 hover:text-text-primary">Open in Langfuse</a>
  </p>;
}

export { langfuseTraceHref, traceHref };

export function TraceLink({ traceId, projectId, label = 'Open trace' }: { traceId: unknown; projectId?: string; label?: string }) {
  if (typeof traceId !== 'string' || !TRACE_ID_RE.test(traceId)) return null;
  return <a href={traceHref(traceId, projectId)} target="_blank" rel="noreferrer"
    className="text-xs text-text-muted underline underline-offset-2 hover:text-text-primary">{label}</a>;
}

export function debugBundleHref(projectId: string, output: Pick<RatedOutput, 'kind' | 'id'>) {
  return `/api/projects/${encodeURIComponent(projectId)}/debug-bundle?output=${encodeURIComponent(`${output.kind}:${output.id}`)}`;
}

export function DebugBundleLink({ projectId, output, compact = false }: {
  projectId?: string;
  output?: Pick<RatedOutput, 'kind' | 'id'>;
  compact?: boolean;
}) {
  if (!projectId || !output) return null;
  return (
    <a
      href={debugBundleHref(projectId, output)}
      download
      aria-label="Export debug bundle"
      title="Export debug bundle"
      className="inline-flex items-center gap-1 text-xs text-text-muted underline underline-offset-2 hover:text-text-primary"
    >
      <Download className="size-3.5" aria-hidden="true" />
      {!compact && <span>Export debug bundle</span>}
    </a>
  );
}

export function OutputRating({ output, projectId, compact = false }: {
  output?: RatedOutput;
  projectId?: string;
  compact?: boolean;
}) {
  const ratings = useProjectRatings(projectId);
  const current = output ? ratings[outputRatingKey(output)] : undefined;
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const noteInputId = useId();

  if (!projectId || !output || !TRACE_ID_RE.test(output.traceId)) return null;

  const submit = async (value: 'up' | 'down', nextNote?: string) => {
    try {
      await submitOutputRating(projectId, output, value, nextNote);
      return true;
    } catch {
      return false;
    }
  };

  return (
    <span className="inline-flex items-center gap-0.5">
      <IconButton
        label="Good result"
        size="icon-sm"
        variant="quiet"
        aria-pressed={current?.value === 'up'}
        onClick={() => {
          setNoteOpen(false);
          void submit('up');
        }}
        className={cn(
          compact ? 'size-6' : 'size-7',
          current?.value === 'up' && 'bg-card text-emerald-400',
        )}
      >
        <ThumbsUp className="size-3.5" />
      </IconButton>
      <Popover.Root open={noteOpen} onOpenChange={setNoteOpen}>
        <Popover.Trigger asChild>
          <IconButton
            label="Needs work"
            size="icon-sm"
            variant="quiet"
            aria-pressed={current?.value === 'down'}
            onClick={() => {
              const existingNote = current?.value === 'down' ? (current.note ?? '') : '';
              setNote(existingNote);
              setNoteOpen(true);
              void submit('down', existingNote || undefined);
            }}
            className={cn(
              compact ? 'size-6' : 'size-7',
              current?.value === 'down' && 'bg-card text-rose-400',
            )}
          >
            <ThumbsDown className="size-3.5" />
          </IconButton>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            data-preserve-canvas-draft
            side="top"
            align="end"
            sideOffset={6}
            collisionPadding={12}
            aria-label="What was wrong?"
            className="z-50 w-64 space-y-2 rounded-lg border border-subtle bg-surface p-2.5 text-xs text-text-primary shadow-xl"
          >
            <label htmlFor={noteInputId} className="block font-medium text-text-primary">
              What was wrong?
            </label>
            <textarea
              id={noteInputId}
              rows={2}
              maxLength={1000}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Optional note…"
              className="w-full rounded border border-subtle bg-canvas px-2 py-1 text-xs text-text-primary focus:outline-none focus:ring-1 focus:ring-focus"
            />
            <div className="flex justify-end gap-1.5">
              <Button size="sm" variant="quiet" onClick={() => setNoteOpen(false)}>Close</Button>
              <Button
                size="sm"
                variant="primary"
                disabled={savingNote}
                onClick={() => {
                  setSavingNote(true);
                  void submit('down', note).then((ok) => {
                    if (ok) setNoteOpen(false);
                  }).finally(() => setSavingNote(false));
                }}
              >
                Save note
              </Button>
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </span>
  );
}

export function GenerationsPopover({ nodeId, traceHistory, projectId }: {
  nodeId: string;
  traceHistory?: TraceHistoryEntry[];
  projectId: string;
}) {
  const [open, setOpen] = useState(false);
  const [errorTraces, setErrorTraces] = useState<ErrorTraceSummary[]>([]);
  const historyKey = JSON.stringify(traceHistory ?? []);

  useEffect(() => {
    const controller = new AbortController();
    void apiJson<{ traces?: ErrorTraceSummary[] }>(
      `/api/projects/${projectId}/traces?nodeId=${encodeURIComponent(nodeId)}&status=error&includeCancelled=true`,
      { signal: controller.signal, errorToast: false },
    )
      .then((data) => {
        if (!controller.signal.aborted) setErrorTraces(data.traces ?? []);
      })
      .catch(() => {
        if (!controller.signal.aborted) setErrorTraces([]);
      });
    return () => controller.abort();
  }, [projectId, nodeId, historyKey, open]);

  const rows = useMemo(
    () => mergeGenerationRows(traceHistory, errorTraces),
    [traceHistory, errorTraces],
  );

  if (rows.length === 0) return null;

  const newestGenerated = rows.find((row) => row.kind === 'generated');

  return (
    <div className="flex items-center gap-2">
      {newestGenerated && (
        <OutputRating
          projectId={projectId}
          output={{ kind: 'node', id: nodeId, traceId: newestGenerated.traceId }}
          compact
        />
      )}
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger asChild>
          <Button size="sm" variant="quiet" aria-label={`Generations (${rows.length})`}>
            <History className="size-3.5" />
            <span>Generations ({rows.length})</span>
          </Button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            data-preserve-canvas-draft
            side="top"
            align="end"
            sideOffset={8}
            collisionPadding={12}
            aria-label="Generations"
            className="z-50 max-h-80 w-80 overflow-y-auto rounded-xl border border-subtle bg-surface p-2 text-xs text-text-primary shadow-xl"
          >
            <div className="flex items-center justify-between gap-2 border-b border-subtle pb-1.5 mb-1">
              <span className="font-medium text-text-secondary">Generations</span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => { setOpen(false); openGenerationsGallery({ nodeId }); }}
                  className="text-xs text-text-muted underline underline-offset-2 hover:text-text-primary">See all files</button>
                <DebugBundleLink projectId={projectId} output={{ kind: 'node', id: nodeId }} />
              </div>
            </div>
            {rows.length === 0 ? (
              <p className="px-2 py-1 text-text-muted">No recorded runs yet.</p>
            ) : (
              <ul className="divide-y divide-subtle">
                {rows.map((row) => (
                  <li key={`${row.traceId}:${row.kind}`} className="space-y-1 py-2 first:pt-0.5 last:pb-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium" title={row.action}>{row.action}</span>
                      <span className="shrink-0 rounded border border-subtle bg-card px-1.5 py-0.5 text-[10px] font-mono text-text-muted">
                        {row.label}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-text-muted">
                      <time dateTime={row.at} title={new Date(row.at).toLocaleString()}>
                        {formatHistoryTime(row.at)}
                      </time>
                      <div className="flex items-center gap-1.5">
                        {row.kind === 'generated' && (
                          <OutputRating
                            projectId={projectId}
                            output={{ kind: 'node', id: nodeId, traceId: row.traceId }}
                            compact
                          />
                        )}
                        <TraceLink traceId={row.traceId} projectId={projectId} />
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
