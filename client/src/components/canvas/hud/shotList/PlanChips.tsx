import { useEffect, useState } from 'react';
import type { FilmProject, VersionNode } from '../../../../types';
import { apiJson } from '../../../../services/api';
import { currentGenerationRehearsal } from '../../../../../../server/src/services/rehearsalContext';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import type { KeyframesStatusResponse } from '../ShotFramesPanel';
import { planStatus } from './planStatus';

export function useShotStatuses(project: FilmProject, scene: VersionNode) {
  const [statuses, setStatuses] = useState<Record<string, KeyframesStatusResponse>>({});
  const ids = JSON.stringify([...new Set(scene.shotList?.flatMap(plan => plan.linkedShotId ? [plan.linkedShotId] : []))]);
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

export function PlanChips({ project, plan, previs, status, onSpec, onPrevis, onFrames }: {
  project: FilmProject; plan: ShotPlan; previs?: VersionNode; status?: KeyframesStatusResponse;
  onSpec: () => void; onPrevis: () => void; onFrames: () => void;
}) {
  const shot = project.nodes[plan.linkedShotId ?? ''];
  const rehearsal = previs?.previsShots?.[plan.id]?.approvedRehearsal
    ? currentGenerationRehearsal(project, previs, plan.id) ? 'approved' : 'stale' : undefined;
  const states = planStatus(plan, shot, rehearsal, status);
  return <div className="grid gap-0.5 text-[10px] leading-4">
    {([['Spec', states.spec, onSpec], ['Previs', states.previs, onPrevis], ['Frames', states.frames, onFrames]] as const)
      .map(([name, state, onClick]) => <button type="button" key={name} onClick={onClick}
        className="flex justify-between gap-1 rounded bg-card px-1 hover:underline">
        {name}<span className={['stale','invalid','incomplete'].includes(state) ? 'text-amber-500' : 'text-text-muted'}>{state}</span>
      </button>)}
  </div>;
}
