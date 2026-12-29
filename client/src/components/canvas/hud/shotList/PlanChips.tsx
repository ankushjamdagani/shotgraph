import { approvedCameraOf } from '../../../../../../server/src/domain/shotCameras';
import { activeShot } from '../../../../../../server/src/domain/activeChoices';
import { useEffect, useState } from 'react';
import type { FilmProject, VersionNode } from '../../../../types';
import { apiJson } from '../../../../services/api';
import { currentGenerationRehearsal } from '../../../../../../server/src/services/rehearsalContext';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import type { KeyframesStatusResponse } from '../ShotFramesPanel';
import { planStatus } from './planStatus';

export function useShotStatuses(project: FilmProject, scene: VersionNode) {
  const [statuses, setStatuses] = useState<Record<string, KeyframesStatusResponse>>({});
  const ids = JSON.stringify([...new Set(scene.shotList?.flatMap(plan => activeShot(project, scene.id, plan.id)?.id ?? []))]);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    for (const id of JSON.parse(ids) as string[]) {
      void apiJson<KeyframesStatusResponse>(
        `/api/projects/${encodeURIComponent(project.id)}/nodes/${encodeURIComponent(id)}/keyframes/status`,
        { signal, errorToast: false },
      ).then(status => {
        if (!signal.aborted) setStatuses(previous => ({ ...previous, [id]: status }));
      }).catch(() => {
        if (!signal.aborted) setStatuses(previous => {
          const next = { ...previous };
          delete next[id];
          return next;
        });
      });
    }
    return () => controller.abort();
  }, [project.id, project.revision, ids]);
  return statuses;
}

export function PlanChips({ project, plan, previs, shot, status, onSpec, onPrevis, onFrames }: {
  project: FilmProject; plan: ShotPlan; previs?: VersionNode; shot?: VersionNode; status?: KeyframesStatusResponse;
  onSpec: () => void; onPrevis: () => void; onFrames: () => void;
}) {
  const rehearsal = approvedCameraOf(project, previs, plan.id)
    ? currentGenerationRehearsal(project, previs, plan.id) ? 'approved' : 'stale' : undefined;
  const states = planStatus(plan, shot, rehearsal, status);
  return <div className="flex justify-between text-[10px] leading-4">
    {([['Spec', states.spec, onSpec], ['Previs', states.previs, onPrevis], ['Frames', states.frames, onFrames]] as const)
      .map(([name, state, onClick]) => <button type="button" key={name} onClick={onClick}
        title={name + ' · ' + state} aria-label={name + ' ' + state}
        className="flex items-center gap-1 rounded px-0.5 py-1 text-text-secondary hover:bg-card hover:text-text-primary">
        <span aria-hidden className={`size-1.5 rounded-full border ${['stale','invalid','incomplete'].includes(state) ? 'border-amber-400 bg-amber-400' : ['ready','approved'].includes(state) ? 'border-emerald-400 bg-emerald-400' : state === 'none' ? 'border-text-muted' : 'border-text-secondary bg-text-secondary'}`} />
        {name}
      </button>)}
  </div>;
}
