import { useSyncExternalStore } from 'react';
import type { ShowTransform } from '../../../server/src/domain/lightingRig';
import type { RehearsalSnapshot } from '../../../server/src/services/projectService';
import type { FilmProject } from '../types';
import type { ApiFetchLike } from './rehearsalApproval';
import { ApiError } from './api';

export type MoveClipState =
  | { kind: 'waiting' }
  | { kind: 'working'; progress: number }
  | { kind: 'failed'; message: string };

export interface CaptureMoveClipsInput {
  projectId: string;
  previsId: string;
  planId: string;
  rehearsal: RehearsalSnapshot;
  transform: ShowTransform;
  apiFetch: ApiFetchLike;
  onUpdateProject: (project: FilmProject) => void;
  /** Test seam for offscreen rendering. */
  renderClips?: typeof import('../utils/three/previsFrames').renderRehearsalClips;
  /** Test seam for retry backoff. */
  retryDelayMs?: number;
}

interface QueueEntry {
  key: string;
  captureId: string;
  input: CaptureMoveClipsInput;
  controller: AbortController;
  resolve: () => void;
}

const DEFAULT_RETRY_DELAY_MS = 250;
const MAX_RETRIES = 2;
const BATCH_SIZE = 12;
/** A save elsewhere can hold the newest project back for a while, so attaching waits for it far longer. */
const ATTACH_RETRIES = 20;
const DEFAULT_ATTACH_DELAY_MS = 1000;

const states = new Map<string, MoveClipState>();
const latestEntryForKey = new Map<string, QueueEntry>();
const listeners = new Set<() => void>();
const pending: QueueEntry[] = [];
let active: QueueEntry | undefined;
let draining = false;

export function moveClipKey(projectId: string, previsId: string, planId: string): string {
  return `${projectId}:${previsId}:${planId}`;
}

export function getMoveClipState(key: string): MoveClipState | undefined {
  return states.get(key);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify(): void {
  for (const listener of listeners) listener();
}

export function useMoveClipState(key: string): MoveClipState | undefined {
  return useSyncExternalStore(
    subscribe,
    () => getMoveClipState(key),
    () => undefined,
  );
}

function makeCaptureId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`.slice(0, 20);
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
    || (error instanceof Error && error.name === 'AbortError');
}

/** A newer approval queued its own capture. Any other 409 is only a project that moved on, which is worth another try. */
function approvalReplaced(error: unknown): boolean {
  return error instanceof ApiError && Boolean((error.body as { approvalReplaced?: boolean } | undefined)?.approvalReplaced);
}

function throwIfAborted(signal: AbortSignal): void {
  if (!signal.aborted) return;
  throw signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError');
}

async function sleep(ms: number, signal: AbortSignal): Promise<void> {
  throwIfAborted(signal);
  if (ms <= 0) return;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function postJson<T>(
  apiFetch: ApiFetchLike,
  url: string,
  body: unknown,
  signal: AbortSignal,
  rebases = false,
): Promise<T> {
  throwIfAborted(signal);
  const response = await apiFetch(url, {
    method: 'POST',
    errorToast: false,
    ...(rebases ? { rebases } : {}),
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(data?.error || 'Move clip request failed.', response.status, data?.diagnostics, data?.traceId, true, data);
  }
  return data as T;
}

async function withRetries<T>(
  fn: () => Promise<T>,
  signal: AbortSignal,
  delayMs: number,
  retries = MAX_RETRIES,
): Promise<T> {
  let attempt = 0;
  while (true) {
    throwIfAborted(signal);
    try {
      return await fn();
    } catch (error) {
      if (isAbortError(error) || signal.aborted || approvalReplaced(error) || attempt >= retries) {
        throw error;
      }
      attempt += 1;
      await sleep(delayMs, signal);
    }
  }
}

async function runEntry(entry: QueueEntry): Promise<void> {
  const { key, captureId, input, controller } = entry;
  const { signal } = controller;
  const baseUrl = `/api/projects/${encodeURIComponent(input.projectId)}/nodes/${encodeURIComponent(input.previsId)}/shots/${encodeURIComponent(input.planId)}/move-clips`;
  const retryDelay = input.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;

  const setIfCurrent = (next: MoveClipState | undefined) => {
    if (latestEntryForKey.get(key) !== entry) return;
    if (next) states.set(key, next);
    else states.delete(key);
    notify();
  };

  try {
    throwIfAborted(signal);
    setIfCurrent({ kind: 'working', progress: 0 });

    const renderClips = input.renderClips ?? (await import('../utils/three/previsFrames.js')).renderRehearsalClips;
    const rendered = await renderClips(input.rehearsal, input.transform, {
      projectId: input.projectId,
      signal,
      batchSize: BATCH_SIZE,
      onFrames: async ({ from, standIns, clean, done, total }) => {
        await withRetries(
          () => postJson(input.apiFetch, `${baseUrl}/frames`, {
            rehearsalId: input.rehearsal.id,
            captureId,
            variant: 'standIns',
            from,
            frames: standIns,
          }, signal),
          signal,
          retryDelay,
        );
        await withRetries(
          () => postJson(input.apiFetch, `${baseUrl}/frames`, {
            rehearsalId: input.rehearsal.id,
            captureId,
            variant: 'clean',
            from,
            frames: clean,
          }, signal),
          signal,
          retryDelay,
        );
        setIfCurrent({ kind: 'working', progress: Math.min(0.85, (done / total) * 0.85) });
      },
    });

    setIfCurrent({ kind: 'working', progress: 0.85 });
    const encoded = await withRetries(
      () => postJson<{ clips: NonNullable<RehearsalSnapshot['clips']> }>(input.apiFetch, `${baseUrl}/encode`, {
        rehearsalId: input.rehearsal.id,
        captureId,
        fps: rendered.fps,
        count: rendered.count,
      }, signal),
      signal,
      retryDelay,
    );

    setIfCurrent({ kind: 'working', progress: 0.95 });
    const attached = await withRetries(
      () => postJson<{ project: FilmProject }>(input.apiFetch, `${baseUrl}/attach`, {
        rehearsalId: input.rehearsal.id,
        captureId,
        clips: encoded.clips,
      }, signal, true),
      signal,
      input.retryDelayMs ?? DEFAULT_ATTACH_DELAY_MS,
      ATTACH_RETRIES,
    );

    setIfCurrent(undefined);
    if (latestEntryForKey.get(key) === entry) {
      input.onUpdateProject(attached.project);
    }
  } catch (error) {
    if (isAbortError(error) || signal.aborted) {
      setIfCurrent(undefined);
      return;
    }
    if (approvalReplaced(error)) {
      setIfCurrent(undefined);
      return;
    }
    setIfCurrent({
      kind: 'failed',
      message: error instanceof Error ? error.message : 'Could not capture move clip.',
    });
  }
}

async function drainQueue(): Promise<void> {
  if (draining) return;
  draining = true;
  try {
    while (pending.length > 0) {
      const next = pending.shift()!;
      active = next;
      try {
        await runEntry(next);
      } finally {
        active = undefined;
        next.resolve();
      }
    }
  } finally {
    draining = false;
  }
}

/**
 * Enqueues a move-clip capture for `(projectId, previsId, planId)`. If a capture for the same key
 * is already waiting or running, it is aborted and replaced. Never rejects; failures are exposed via
 * `useMoveClipState(key)`.
 */
export function captureMoveClips(input: CaptureMoveClipsInput): Promise<void> {
  const key = moveClipKey(input.projectId, input.previsId, input.planId);
  if (active?.key === key) {
    active.controller.abort();
  }
  for (let i = pending.length - 1; i >= 0; i--) {
    if (pending[i].key === key) {
      const [removed] = pending.splice(i, 1);
      removed.controller.abort();
      removed.resolve();
    }
  }

  let resolvePromise!: () => void;
  const promise = new Promise<void>((resolve) => {
    resolvePromise = resolve;
  });
  const entry: QueueEntry = {
    key,
    captureId: makeCaptureId(),
    input,
    controller: new AbortController(),
    resolve: resolvePromise,
  };
  latestEntryForKey.set(key, entry);
  pending.push(entry);
  states.set(key, { kind: 'waiting' });
  notify();
  void drainQueue();
  return promise;
}
