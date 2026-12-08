import { Button } from './button';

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
  return typeof id === 'string' && /^[0-9a-f]{32}$/.test(id) ? id : undefined;
}

export function TraceIdLine({ traceId }: { traceId: string }) {
  return <p className="flex items-center gap-2 py-1 text-text-muted">
    <span>Trace <code className="font-mono">{traceId}</code></span>
    <Button size="sm" variant="quiet" onClick={() => void navigator.clipboard?.writeText(traceId)}>Copy</Button>
  </p>;
}
