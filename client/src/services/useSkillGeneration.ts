import { useEffect, useRef, useState } from 'react';
import { ApiError, apiJson } from './api';

export function useSkillGeneration(provider: string, task: 'story' | 'script') {
  const [running, setRunning] = useState(false), [error, setError] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0), [timeoutMs, setTimeoutMs] = useState<number>();
  const [diagnostics, setDiagnostics] = useState<unknown>();
  const controller = useRef<AbortController | undefined>(undefined);
  useEffect(() => {
    const request = new AbortController();
    setTimeoutMs(undefined);
    void apiJson<{ timeoutMs: number }>(`/api/skills/generation-budget?task=${task}&provider=${encodeURIComponent(provider)}`, { signal: request.signal, errorToast: false })
      .then(data => setTimeoutMs(data.timeoutMs)).catch(() => {});
    return () => request.abort();
  }, [provider, task]);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (!running) return;
    const start = Date.now(), timer = setInterval(() => setElapsedSec(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [running]);
  const run = async <T,>(body: unknown): Promise<T | undefined> => {
    const request = new AbortController(); controller.current = request;
    setRunning(true); setError(''); setDiagnostics(undefined); setElapsedSec(0);
    try {
      return await apiJson<T>('/api/skills/execute', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: request.signal, errorToast: false });
    } catch (failure) {
      setError(request.signal.aborted ? 'Stopped waiting. Your draft was preserved; a shared provider request may finish in the background for retry.' : failure instanceof Error ? failure.message : 'Generation failed. Retry with the current draft.');
      if (failure instanceof ApiError) setDiagnostics(failure.diagnostics);
    } finally { if (controller.current === request) { setRunning(false); controller.current = undefined; } }
  };
  return { running, error, elapsedSec, timeoutMs, diagnostics, run, stop: () => controller.current?.abort() };
}
