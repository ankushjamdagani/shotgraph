import { useEffect, useState } from 'react';
import type { TakeRequest } from '../../../../../../server/src/domain/takeRequest';
import { apiJson } from '../../../../services/api';
import type { FilmProject } from '../../../../types';
import type { ShotVideoNoteInput } from './takeJobs';

/** What the next take would be made from. The server works it out the way it does when the take is made; nothing is saved or paid. */
export function useTakeRequest(
  project: Pick<FilmProject, 'id' | 'revision'>,
  nodeId: string,
  input: { modelId: string; reference?: string; seed?: number; note?: string; notes?: ShotVideoNoteInput[]; leaveOut?: string; after?: string },
  active: boolean,
) {
  const [answer, setAnswer] = useState<{ of?: string; request?: TakeRequest; failed?: string }>({});
  // Another model or picture is another list. While words are typed the last one stays.
  const of = `${nodeId} ${input.modelId} ${input.reference ?? ''} ${input.after ?? ''}`;
  const body = JSON.stringify({ nodeId, ...input });
  const ready = active && Boolean(input.modelId);
  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      apiJson<{ review: { request: TakeRequest } }>(`/api/projects/${project.id}/shot-video/comfyui/review`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: controller.signal, errorToast: false,
      }).then(({ review }) => { if (!controller.signal.aborted) setAnswer({ of, request: review.request }); },
        (error) => { if (!controller.signal.aborted) setAnswer({ of, failed: error instanceof Error ? error.message : 'The list could not be loaded.' }); });
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [ready, project.id, project.revision, body, of]);
  return ready && answer.of === of ? answer : {};
}
