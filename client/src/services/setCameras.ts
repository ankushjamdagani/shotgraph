import { useCallback, useEffect, useRef, useState } from 'react';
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

export const keepSetCameras = (projectId: string, placeId: string, versionId: string, cameras: string[]) =>
  rebasedWrite(projectId, (revision, rebases) => apiJson<{ project: FilmProject; kept: string[] }>(`/api/projects/${projectId}/built-places/${placeId}/keep-cameras`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, errorToast: false, rebases, body: JSON.stringify({ versionId, cameras, revision }),
  }));

/** Which cameras still fit a changed 3D set. Those nobody held against its real shapes yet are checked at once. */
export function useSetCameras(project: FilmProject, placeId: string | undefined) {
  const [list, setList] = useState<{ placeId: string } & SetCameraList>();
  const [error, setError] = useState<string>();
  const [checking, setChecking] = useState(false);
  /** The versions a check was started for by itself. One that failed is tried again only when asked. */
  const tried = useRef(new Set<string>());
  const [again, setAgain] = useState(0);
  const { id, revision } = project;
  useEffect(() => {
    if (!placeId) return;
    const ended = new AbortController();
    const url = `/api/projects/${id}/built-places/${placeId}`;
    void (async () => {
      try {
        const known = await apiJson<SetCameraList>(`${url}/cameras`, { errorToast: false, signal: ended.signal });
        if (ended.signal.aborted) return;
        setList({ placeId, ...known });
        setError(undefined);
        const open = known.cameras.filter(({ fit }) => fit.fit === 'unchecked').map(({ cameraId }) => cameraId);
        const key = [placeId, known.versionId, ...open].join();
        if (!open.length || tried.current.has(key)) return;
        tried.current.add(key);
        setChecking(true);
        const checked = await apiJson<SetCameraList>(`${url}/check-cameras`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', errorToast: false });
        setList((now) => now && now.placeId === placeId && now.versionId === checked.versionId ? { placeId, ...checked } : now);
      } catch (cause) {
        if (!ended.signal.aborted) setError(cause instanceof Error ? cause.message : 'The cameras could not be checked.');
      } finally {
        setChecking(false);
      }
    })();
    return () => ended.abort();
  }, [id, revision, placeId, again]);
  const retry = useCallback(() => { tried.current.clear(); setAgain((count) => count + 1); }, []);
  return { list: list?.placeId === placeId ? list : undefined, error, checking, retry };
}
