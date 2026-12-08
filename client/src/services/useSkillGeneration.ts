import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, apiJson } from './api';

const TRACE_ID_RE = /^[0-9a-f]{32}$/;

/** Pure store backing `useAppliedDrafts` so client unit tests can verify add/set/clear without a DOM. */
export function createAppliedDrafts() {
  let current: string[] = [];
  return {
    add: (draftId?: string) => {
      if (typeof draftId !== 'string' || !TRACE_ID_RE.test(draftId) || current.includes(draftId)) return;
      current = [...current, draftId];
    },
    set: (draftId?: string) => {
      current = typeof draftId === 'string' && TRACE_ID_RE.test(draftId) ? [draftId] : [];
    },
    list: () => current,
    clear: () => {
      current = [];
    },
  };
}

/** Tracks skill draft ids applied to a HUD's local draft until saved or discarded. */
export function useAppliedDrafts() {
  const storeRef = useRef<ReturnType<typeof createAppliedDrafts> | null>(null);
  if (!storeRef.current) storeRef.current = createAppliedDrafts();
  const add = useCallback((draftId?: string) => storeRef.current!.add(draftId), []);
  const set = useCallback((draftId?: string) => storeRef.current!.set(draftId), []);
  const list = useCallback(() => storeRef.current!.list(), []);
  const clear = useCallback(() => storeRef.current!.clear(), []);
  return useMemo(() => ({ add, set, list, clear }), [add, set, list, clear]);
}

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
