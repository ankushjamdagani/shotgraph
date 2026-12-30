import { useEffect, useMemo, useState } from 'react';
import type { ShotPlan } from '../../../../server/src/domain/storyboard';
import type { FilmProject, VersionNode } from '../../types';
import { projectShowTransform } from '../../utils/three/previsRenderConfigFor';
import { draftRehearsal } from './draftRehearsal';
import type { PipelineFlowModel } from './pipelineFlowModel';

/** Pictures by everything that shapes them, so a changed camera, set or light draws again. Null: it can't be drawn. */
const drawn = new Map<string, string | null>();
const KEEP = 200;
const LONG_EDGE = 640;

interface StillJob { key: string; projectId: string; rehearsal: NonNullable<ReturnType<typeof draftRehearsal>>; transform: ReturnType<typeof projectShowTransform> }

function stillJob(project: FilmProject, scene: VersionNode, previs: VersionNode, plan: ShotPlan, transform: StillJob['transform'], cameraId?: string): StillJob | undefined {
  const rehearsal = draftRehearsal(project, scene, previs, plan, cameraId);
  return rehearsal && { projectId: project.id, key: JSON.stringify([rehearsal, transform, project.id]), rehearsal, transform };
}

/** Draws one picture and keeps it. Drawing holds the page still for a moment, so callers draw one at a time. */
async function draw({ key, rehearsal, transform, projectId }: StillJob, wanted: ReadonlySet<string>, live: () => boolean) {
  let still: string | null = null;
  try {
    const { renderRehearsalStills } = await import('../../utils/three/previsFrames');
    if (!live()) return;
    const stills = await renderRehearsalStills(rehearsal, transform, { longEdge: LONG_EDGE, startOnly: true, projectId });
    if (!live()) return;
    still = stills.startBase64;
  } catch (error) {
    console.warn('Could not draw a draft camera.', error);
  }
  for (const old of drawn.keys()) if (drawn.size >= KEEP && !wanted.has(old)) drawn.delete(old);
  drawn.set(key, still);
}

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
        const job = stillJob(project, sceneNode, previsNode, plan, transform);
        return job ? [{ planId: plan.id, ...job }] : [];
      }),
    );
  }, [project, model]);
  const next = active ? jobs.find((job) => !drawn.has(job.key)) : undefined;

  useEffect(() => {
    if (!next) return;
    let live = true;
    const timer = setTimeout(async () => {
      await draw(next, new Set(jobs.map((job) => job.key)), () => live);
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

/** The picture of one camera of a shot, drawn when somebody looks at it. Undefined while it is drawn; null if it can't be. */
export function useCameraStill(project: FilmProject, scene?: VersionNode, previs?: VersionNode, plan?: ShotPlan, cameraId?: string): string | null | undefined {
  const [, redraw] = useState(0);
  const job = useMemo(
    () => (cameraId && scene && previs && plan ? stillJob(project, scene, previs, plan, projectShowTransform(project), cameraId) : undefined),
    [project, scene, previs, plan, cameraId],
  );
  useEffect(() => {
    if (!job || drawn.has(job.key)) return;
    let live = true;
    void draw(job, new Set([job.key]), () => live).then(() => { if (live) redraw((n) => n + 1); });
    return () => { live = false; };
  }, [job?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  return job && drawn.get(job.key);
}
