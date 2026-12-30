import { useCallback, useEffect, useState } from 'react';
import { setCameraKey } from '../../../server/src/domain/setCameras';
import type { CameraRecheck } from '../../../server/src/services/recheckCameras';
import type { FilmProject } from '../types';
import { apiJson } from './api';
import { rebasedWrite } from './rebasedWrite';

export interface SetCameraList { versionId: string; changes: string; cameras: CameraRecheck[] }

type Open = (placeId: string) => void;
let open: Open | undefined;
/** The screen that lists the cameras of a changed 3D set, mounted once in Linear. */
export function onSetCameras(next: Open): () => void {
  open = next;
  return () => { if (open === next) open = undefined; };
}
/** Opens that list. False where there is none, as in the node workspace. */
export function openSetCameras(placeId: string): boolean {
  open?.(placeId);
  return Boolean(open);
}

/** `cameras` are named by their `setCameraKey`. */
export const keepSetCameras = (projectId: string, placeId: string, versionId: string, cameras: string[]) =>
  rebasedWrite(projectId, (revision, rebases) => apiJson<{ project: FilmProject; kept: string[] }>(`/api/projects/${projectId}/built-places/${placeId}/keep-cameras`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, errorToast: false, rebases, body: JSON.stringify({ versionId, cameras, revision }),
  }));

/** Which cameras still fit a changed 3D set. Those nobody held against its real shapes yet are checked at once. */
export function useSetCameras(project: FilmProject, placeId: string | undefined) {
  const [list, setList] = useState<{ projectId: string; placeId: string } & SetCameraList>();
  const [error, setError] = useState<string>();
  const [checking, setChecking] = useState(false);
  /** The versions a check was started for by itself. One that failed is tried again only when asked. */
  const [tried] = useState(() => new Set<string>());
  const [again, setAgain] = useState(0);
  const { id, revision } = project;
  useEffect(() => {
    if (!placeId) return;
    const ended = new AbortController();
    let started: string | undefined;
    const url = `/api/projects/${id}/built-places/${placeId}`;
    void (async () => {
      try {
        const known = await apiJson<SetCameraList>(`${url}/cameras`, { errorToast: false, signal: ended.signal });
        if (ended.signal.aborted) return;
        setList({ projectId: id, placeId, ...known });
        setError(undefined);
        const open = known.cameras.filter(({ fit }) => fit.fit === 'unchecked').map(setCameraKey);
        const key = [placeId, known.versionId, ...open].join();
        if (!open.length || tried.has(key)) return;
        tried.add(key);
        started = key;
        setChecking(true);
        const checked = await apiJson<SetCameraList>(`${url}/check-cameras`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', errorToast: false });
        started = undefined;
        if (!ended.signal.aborted) setList({ projectId: id, placeId, ...checked });
      } catch (cause) {
        if (ended.signal.aborted) return;
        started = undefined;
        setError(cause instanceof Error ? cause.message : 'The cameras could not be checked.');
      } finally {
        if (!ended.signal.aborted) setChecking(false);
      }
    })();
    return () => {
      ended.abort();
      // The next look at the list asks again. The server does not repeat what it has already checked.
      if (started) tried.delete(started);
    };
  }, [id, revision, placeId, again, tried]);
  const retry = useCallback(() => { tried.clear(); setAgain((count) => count + 1); }, [tried]);
  const current = list && list.projectId === id && list.placeId === placeId && list.versionId === project.builtPlaces?.[list.placeId]?.versionId;
  return { list: current ? list : undefined, error, checking: checking && Boolean(placeId), retry };
}
