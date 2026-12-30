import { useEffect, useState } from 'react';
import type { FrameRefinement } from '../../../../../../server/src/domain/storyboard';
import { apiFetch } from '../../../../services/api';
import type { FilmProject } from '../../../../types';
import type { FrameInputs } from './frameNotes';

/** What a frame would be made from right now. The server works it out the way it does when the frame is made; nothing is saved. */
export function useFrameInputs(project: Pick<FilmProject, 'id' | 'revision'>, shotId: string, which: 'start' | 'end', providerId: string | undefined, refinement: FrameRefinement, active = true) {
  const [answer, setAnswer] = useState<{ inputs?: FrameInputs; failed?: boolean; which?: string }>({});
  const body = JSON.stringify({ which, providerId, refinement });
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      apiFetch(`/api/projects/${project.id}/nodes/${shotId}/keyframes/inputs`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: controller.signal, errorToast: false,
      }).then(async (response) => {
        const inputs = await response.json() as FrameInputs;
        if (!controller.signal.aborted) setAnswer({ inputs, which });
      }).catch(() => { if (!controller.signal.aborted) setAnswer({ failed: true, which }); });
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [active, project.id, project.revision, shotId, which, body]);
  // What the other end is made from says nothing about this one, and neither does a list from before a failed try.
  return answer.which === which ? answer : {};
}
