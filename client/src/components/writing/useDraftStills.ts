import { useEffect, useMemo, useState } from 'react';
import type { FilmProject } from '../../types';
import { projectShowTransform } from '../../utils/three/previsRenderConfigFor';
import { draftRehearsal } from './draftRehearsal';
import type { PipelineFlowModel } from './pipelineFlowModel';

/** Pictures by everything that shapes them, so a changed camera, set or light draws again. Null: it can't be drawn. */
const drawn = new Map<string, string | null>();
const KEEP = 200;
const LONG_EDGE = 640;

/**
 * A picture of each camera that is set up but not approved, by shot plan id. They are drawn here, one at a time,
 * and never saved or sent to a model: only an approved camera leaves the browser.
 */
export function useDraftStills(project: FilmProject, model: PipelineFlowModel, active: boolean): Record<string, string> {
  const [, redraw] = useState(0);
  const jobs = useMemo(() => {
    const transform = projectShowTransform(project);
    return model.scenes.flatMap(({ sceneNode, previsNode, shots }) =>
      shots.flatMap(({ plan, rehearsalState, emptyCamera }) => {
        if (!sceneNode || !previsNode || !plan || rehearsalState !== 'draft' || emptyCamera) return [];
        const rehearsal = draftRehearsal(project, sceneNode, previsNode, plan);
        return rehearsal
          ? [{ planId: plan.id, projectId: project.id, key: JSON.stringify([rehearsal, transform, project.id]), rehearsal, transform }]
          : [];
      }),
    );
  }, [project, model]);
  const next = active ? jobs.find((job) => !drawn.has(job.key)) : undefined;

  useEffect(() => {
    if (!next) return;
    let live = true;
    const timer = setTimeout(async () => {
      let still: string | null = null;
      try {
        const { renderRehearsalStills } = await import('../../utils/three/previsFrames');
        if (!live) return;
        const stills = await renderRehearsalStills(next.rehearsal, next.transform, {
          longEdge: LONG_EDGE,
          startOnly: true,
          projectId: next.projectId,
        });
        if (!live) return;
        still = stills.startBase64;
      } catch (error) {
        console.warn('Could not draw a draft camera.', error);
      }
      const wanted = new Set(jobs.map((job) => job.key));
      for (const key of drawn.keys()) if (drawn.size >= KEEP && !wanted.has(key)) drawn.delete(key);
      drawn.set(next.key, still);
      if (live) redraw((n) => n + 1);
    }, 120);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [next?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const stills: Record<string, string> = {};
  for (const { planId, key } of jobs) {
    const still = drawn.get(key);
    if (still) stills[planId] = still;
  }
  return stills;
}
