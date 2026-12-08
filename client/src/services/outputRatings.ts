import { useEffect, useSyncExternalStore } from 'react';
import { apiJson } from './api';

export type RatingOutputKind = 'node' | 'frame' | 'take' | 'voiceTake' | 'soundTake';
export type RatingValue = 'up' | 'down';

export interface RatedOutput {
  kind: RatingOutputKind;
  id: string;
  traceId: string;
}

export interface OutputRatingRecord {
  output: RatedOutput;
  value: RatingValue;
  note?: string;
  at: string;
}

export interface TraceHistoryEntry {
  traceId: string;
  action: string;
  skillId?: string;
  at: string;
  kind: 'generated' | 'manual-edit';
}

export interface ErrorTraceSummary {
  traceId: string;
  name: string;
  action?: string;
  start: string;
  cancelled?: boolean;
}

export type GenerationRowKind = 'generated' | 'manual-edit' | 'failed' | 'cancelled';

export interface GenerationRow {
  traceId: string;
  action: string;
  at: string;
  kind: GenerationRowKind;
  label: string;
}

export const GENERATION_KIND_LABELS: Record<GenerationRowKind, string> = {
  generated: 'Generated',
  'manual-edit': 'Edited by hand',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

export function outputRatingKey(output: Pick<RatedOutput, 'kind' | 'id'>): string {
  return `${output.kind}:${output.id}`;
}

/** Merge node `traceHistory` entries with failed/cancelled traces from `/traces?status=error`, newest first. */
export function mergeGenerationRows(
  history: TraceHistoryEntry[] = [],
  errorTraces: ErrorTraceSummary[] = [],
): GenerationRow[] {
  const seen = new Set<string>();
  const rows: Array<GenerationRow & { order: number }> = [];

  history.forEach((entry, index) => {
    if (!entry?.traceId) return;
    seen.add(`${entry.traceId}:${entry.kind}`);
    rows.push({
      traceId: entry.traceId,
      action: entry.action,
      at: entry.at,
      kind: entry.kind,
      label: GENERATION_KIND_LABELS[entry.kind],
      order: index,
    });
  });

  errorTraces.forEach((trace, index) => {
    if (!trace?.traceId) return;
    if (seen.has(`${trace.traceId}:generated`) || seen.has(`${trace.traceId}:manual-edit`)) return;
    const kind: GenerationRowKind = trace.cancelled ? 'cancelled' : 'failed';
    if (seen.has(`${trace.traceId}:${kind}`)) return;
    seen.add(`${trace.traceId}:${kind}`);
    rows.push({
      traceId: trace.traceId,
      action: trace.action ?? trace.name,
      at: trace.start,
      kind,
      label: GENERATION_KIND_LABELS[kind],
      order: history.length + index,
    });
  });

  rows.sort((a, b) => {
    const ta = Date.parse(a.at);
    const tb = Date.parse(b.at);
    if (Number.isFinite(tb) && Number.isFinite(ta) && tb !== ta) return tb - ta;
    return a.order - b.order;
  });

  return rows.map(({ order: _order, ...row }) => row);
}

type RatingsMap = Record<string, OutputRatingRecord>;
const EMPTY_RATINGS: RatingsMap = {};

type ProjectRatingsEntry = {
  ratings: RatingsMap;
  loaded: boolean;
  inflight?: Promise<RatingsMap>;
  nextClientSeq: number;
  keyClientSeq: Map<string, number>;
  keyServerVersion: Map<string, number>;
  listeners: Set<() => void>;
};

export type RatingsTransport = <T>(url: string, init?: RequestInit & { errorToast?: boolean }) => Promise<T>;

/** Create an isolated ratings store (exported for unit tests of concurrency and retry semantics). */
export function createRatingsRegistry(fetcher: RatingsTransport = apiJson) {
  const storeByProject = new Map<string, ProjectRatingsEntry>();

  function entryFor(projectId: string): ProjectRatingsEntry {
    let entry = storeByProject.get(projectId);
    if (!entry) {
      entry = {
        ratings: EMPTY_RATINGS,
        loaded: false,
        nextClientSeq: 0,
        keyClientSeq: new Map(),
        keyServerVersion: new Map(),
        listeners: new Set(),
      };
      storeByProject.set(projectId, entry);
    }
    return entry;
  }

  function notify(projectId: string) {
    storeByProject.get(projectId)?.listeners.forEach((fn) => fn());
  }

  async function refreshProjectRatings(projectId: string): Promise<RatingsMap> {
    const entry = entryFor(projectId);
    if (entry.inflight) return entry.inflight;
    const startClientSeq = entry.nextClientSeq;
    entry.inflight = fetcher<{ ratings?: RatingsMap; version?: number }>(
      `/api/projects/${projectId}/ratings`,
      { errorToast: false },
    )
      .then((data) => {
        const incoming = data.ratings ?? EMPTY_RATINGS;
        const serverVersion = typeof data.version === 'number' ? data.version : 0;
        const merged: RatingsMap = { ...entry.ratings };
        for (const [key, record] of Object.entries(incoming)) {
          const clientSeq = entry.keyClientSeq.get(key) ?? 0;
          const committedServerVer = entry.keyServerVersion.get(key) ?? -1;
          if (clientSeq > startClientSeq) continue;
          if (serverVersion < committedServerVer) continue;
          merged[key] = record;
          entry.keyServerVersion.set(key, serverVersion);
        }
        entry.ratings = merged;
        entry.loaded = true;
        notify(projectId);
        return entry.ratings;
      })
      .catch(() => entry.ratings)
      .finally(() => {
        entry.inflight = undefined;
      });
    return entry.inflight;
  }

  async function submitOutputRating(
    projectId: string,
    output: RatedOutput,
    value: RatingValue,
    note?: string,
  ): Promise<OutputRatingRecord> {
    const entry = entryFor(projectId);
    const key = outputRatingKey(output);
    const reqSeq = ++entry.nextClientSeq;
    const trimmedNote = value === 'down' ? note?.trim() || undefined : undefined;
    const data = await fetcher<{ rating: OutputRatingRecord; version?: number }>(
      `/api/projects/${projectId}/ratings`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          output,
          value,
          ...(trimmedNote ? { note: trimmedNote } : {}),
        }),
      },
    );
    const prevClientSeq = entry.keyClientSeq.get(key) ?? 0;
    const serverVer = typeof data.version === 'number' ? data.version : 0;
    const prevServerVer = entry.keyServerVersion.get(key) ?? -1;
    // Ignore stale/out-of-order responses that completed after a newer vote for the same output.
    if (reqSeq >= prevClientSeq && serverVer >= prevServerVer) {
      entry.keyClientSeq.set(key, reqSeq);
      entry.keyServerVersion.set(key, serverVer);
      entry.ratings = { ...entry.ratings, [key]: data.rating };
      notify(projectId);
    }
    return data.rating;
  }

  function ensureLoaded(projectId?: string) {
    if (!projectId) return;
    const entry = entryFor(projectId);
    if (!entry.loaded && !entry.inflight) {
      void refreshProjectRatings(projectId);
    }
  }

  function subscribe(projectId: string | undefined, listener: () => void) {
    if (!projectId) return () => {};
    const entry = entryFor(projectId);
    entry.listeners.add(listener);
    return () => {
      entry.listeners.delete(listener);
    };
  }

  function getSnapshot(projectId?: string): RatingsMap {
    return projectId ? entryFor(projectId).ratings : EMPTY_RATINGS;
  }

  return { refreshProjectRatings, submitOutputRating, ensureLoaded, subscribe, getSnapshot };
}

const defaultRegistry = createRatingsRegistry();

export const refreshProjectRatings = defaultRegistry.refreshProjectRatings;
export const submitOutputRating = defaultRegistry.submitOutputRating;

export function useProjectRatings(projectId?: string): RatingsMap {
  useEffect(() => {
    defaultRegistry.ensureLoaded(projectId);
  }, [projectId]);

  return useSyncExternalStore(
    (listener) => defaultRegistry.subscribe(projectId, listener),
    () => defaultRegistry.getSnapshot(projectId),
  );
}
