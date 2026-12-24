import * as THREE from 'three';
import { placeFiles, zoneFile } from '../../../../server/src/domain/builtPlace';
import { loadPlace, type PlaceManifest } from '../../../../server/places-runtime/loadPlace.js';
import { fetchGzipZone } from '../../components/places/placeModel';
import { mediaUrl } from '../../components/timeline/productionAssembly';

export interface PlaceCacheKey {
  projectId: string;
  placeId: string;
  versionId: string;
}

export interface CachedPlaceData {
  root: THREE.Group;
  environment?: unknown;
  dispose: () => void;
}

export interface AcquiredPlace {
  root: THREE.Group;
  environment?: unknown;
  release: () => void;
}

interface CacheEntry {
  promise?: Promise<CachedPlaceData>;
  loaded?: CachedPlaceData;
  refCount: number;
  timer?: ReturnType<typeof setTimeout>;
  controller?: AbortController;
  waiters: Set<() => void>;
}

const DEFAULT_DISPOSE_DELAY_MS = 30_000;

function makeAbortError(reason?: unknown): Error {
  if (reason instanceof Error) return reason;
  return new DOMException('Aborted', 'AbortError');
}

async function defaultLoadPlace(
  { projectId, placeId, versionId }: PlaceCacheKey,
  signal: AbortSignal,
): Promise<CachedPlaceData> {
  const manifestUrl = mediaUrl(projectId, placeFiles(placeId, versionId).manifest);
  const res = await fetch(manifestUrl, { signal });
  if (signal.aborted) throw makeAbortError(signal.reason);
  if (!res.ok) throw new Error(`Could not load 3D place (${res.status}).`);
  const manifest = (await res.json()) as PlaceManifest;
  if (signal.aborted) throw makeAbortError(signal.reason);

  const loaded = await loadPlace({
    manifest,
    signal,
    fetchZone: (zone) => fetchGzipZone(mediaUrl(projectId, zoneFile(placeId, zone.sha256)), signal),
  });
  return {
    root: loaded.root,
    environment: manifest.environment,
    dispose: loaded.dispose,
  };
}

export function createPlaceCache(options?: {
  load?: (key: PlaceCacheKey, signal: AbortSignal) => Promise<CachedPlaceData>;
  disposeDelayMs?: number;
}) {
  const load = options?.load ?? defaultLoadPlace;
  const disposeDelayMs = options?.disposeDelayMs ?? DEFAULT_DISPOSE_DELAY_MS;
  const entries = new Map<string, CacheEntry>();

  function cacheKey({ projectId, placeId, versionId }: PlaceCacheKey): string {
    return `${projectId}/${placeId}/${versionId}`;
  }

  function scheduleDispose(key: string, entry: CacheEntry) {
    if (entry.timer !== undefined) clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      if (entries.get(key) !== entry || entry.refCount > 0 || entry.waiters.size > 0) return;
      entries.delete(key);
      entry.loaded?.dispose();
    }, disposeDelayMs);
  }

  async function acquire(ref: PlaceCacheKey, { signal }: { signal?: AbortSignal } = {}): Promise<AcquiredPlace> {
    if (signal?.aborted) throw makeAbortError(signal.reason);
    const key = cacheKey(ref);
    let entry = entries.get(key);
    if (!entry) {
      const controller = new AbortController();
      const created: CacheEntry = {
        refCount: 0,
        controller,
        waiters: new Set(),
      };
      created.promise = load(ref, controller.signal)
        .then((data) => {
          if (entries.get(key) !== created) {
            data.dispose();
            throw makeAbortError();
          }
          created.loaded = data;
          created.promise = undefined;
          return data;
        })
        .catch((err) => {
          if (entries.get(key) === created) entries.delete(key);
          throw err;
        });
      entries.set(key, created);
      entry = created;
    }

    if (entry.timer !== undefined) {
      clearTimeout(entry.timer);
      entry.timer = undefined;
    }

    let data: CachedPlaceData;
    if (entry.loaded) {
      data = entry.loaded;
    } else {
      let onAbort: (() => void) | undefined;
      const waiterAbort = () => {
        onAbort?.();
      };
      entry.waiters.add(waiterAbort);
      try {
        data = await new Promise<CachedPlaceData>((resolve, reject) => {
          onAbort = () => {
            if (signal) signal.removeEventListener('abort', waiterAbort);
            reject(makeAbortError(signal?.reason));
          };
          if (signal) {
            if (signal.aborted) {
              onAbort();
              return;
            }
            signal.addEventListener('abort', waiterAbort, { once: true });
          }
          entry!.promise!.then(
            (resolved) => {
              if (signal) signal.removeEventListener('abort', waiterAbort);
              resolve(resolved);
            },
            (err) => {
              if (signal) signal.removeEventListener('abort', waiterAbort);
              reject(err);
            },
          );
        });
      } catch (err) {
        entry.waiters.delete(waiterAbort);
        if (entry.waiters.size === 0 && entry.refCount === 0 && !entry.loaded) {
          entry.controller?.abort();
          if (entries.get(key) === entry) entries.delete(key);
        }
        throw err;
      }
      entry.waiters.delete(waiterAbort);
    }

    entry.refCount += 1;
    let released = false;
    return {
      root: data.root.clone(),
      environment: data.environment,
      release: () => {
        if (released) return;
        released = true;
        entry!.refCount = Math.max(0, entry!.refCount - 1);
        if (entry!.refCount === 0 && entry!.waiters.size === 0) {
          scheduleDispose(key, entry!);
        }
      },
    };
  }

  function clear() {
    for (const entry of entries.values()) {
      if (entry.timer !== undefined) clearTimeout(entry.timer);
      entry.controller?.abort();
      entry.loaded?.dispose();
    }
    entries.clear();
  }

  return { acquire, clear, size: () => entries.size };
}

const sharedPlaceCache = createPlaceCache();

export function acquirePlace(ref: PlaceCacheKey, options?: { signal?: AbortSignal }): Promise<AcquiredPlace> {
  return sharedPlaceCache.acquire(ref, options);
}
