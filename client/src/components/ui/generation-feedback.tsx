import { Button } from './button';

export function GenerationFeedback({ running, error, elapsedSec, timeoutMs, diagnostics, onStop }: {
  running: boolean; error: string; elapsedSec: number; timeoutMs?: number; diagnostics?: unknown; onStop: () => void;
}) {
  if (!running && !error) return null;
  return <div className="space-y-2 bg-app p-2 text-xs text-text-primary">
    {running && <div role="status" className="space-y-2"><p>{elapsedSec}s elapsed{timeoutMs ? ` · ${Math.round(timeoutMs / 1000)}s budget` : ''}</p><Button size="sm" variant="quiet" onClick={onStop}>Stop waiting</Button></div>}
    {error && <p role="alert" className="text-text-primary">{error}</p>}
    {!!diagnostics && <details><summary>Failure details</summary><pre className="whitespace-pre-wrap break-words text-text-muted">{JSON.stringify(diagnostics, null, 2)}</pre></details>}
  </div>;
}
