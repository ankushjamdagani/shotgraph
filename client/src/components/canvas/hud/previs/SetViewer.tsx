import { lazy, Suspense, useMemo } from 'react';
import { PerspectiveCamera, Vector3 } from 'three';
import { isPerformer } from '../../../../../../server/src/domain/shotSet';
import { createRehearsalTrajectory } from '../../../../../../server/src/domain/previs/trajectory';
import { samplePrevisObject, samplePrevisStance } from '../../../../../../server/src/domain/previs/motion';
import { PREVIS_STANCES, type PrevisStance } from '../../../../../../server/src/services/previsLayout';
import type { PlaceBookmark } from '../../../../../../server/src/domain/builtPlace';
import type { PlaceStandInPose } from '../../../../../../server/places-runtime/loadPlace.js';
import { applyScoutPoseToPath, type ScoutPose } from '../../../places/scoutCamera';
import type { PrevisViewport3DProps } from '../../graph/PrevisViewport3D';
import { apiFetch } from '../../../../services/api';
import type { FilmProject } from '../../../../types';
import type { useCameraDraft } from './useCameraDraft';

const PlaceViewer = lazy(() => import('../../../places/PlaceViewer'));

/** Walks through the 3D set this camera stands in, and can put the camera where the user stopped. */
export function SetViewer({ project, label, camera, onUpdateProject }: {
  project: FilmProject; label?: string; camera: ReturnType<typeof useCameraDraft>; onUpdateProject: (project: FilmProject) => void;
}) {
  const {
    viewerOpen, setViewerOpen, stagedPlaceRef, moveType, plannedDuration, lens, cameraOffset, targetOffset, shotType,
    stageLayout, viewAspect, optics, path, playheadSec, placeLight, playing, recording, approving, changePath,
    panelBuiltPlace,
  } = camera;
  const scoutStart = useMemo(() => {
    if (!viewerOpen || !stagedPlaceRef) return undefined;
    const trajectory = createRehearsalTrajectory(
      moveType as PrevisViewport3DProps['moveType'],
      plannedDuration,
      lens,
      cameraOffset,
      targetOffset,
      shotType,
      stageLayout,
      viewAspect,
      optics,
      path,
    );
    const cam = new PerspectiveCamera();
    const dist = trajectory.evaluate(playheadSec, cam);
    const target = cam.getWorldDirection(new Vector3()).multiplyScalar(dist).add(cam.position);
    const start: ScoutPose = {
      position: cam.position.toArray() as [number, number, number],
      target: target.toArray() as [number, number, number],
      fov: cam.fov,
    };
    const progress = plannedDuration > 0 ? Math.max(0, Math.min(1, playheadSec / plannedDuration)) : 0;
    const people: PlaceStandInPose[] = (stageLayout?.objects ?? [])
      .filter(isPerformer)
      .map((obj) => {
        const sampled = samplePrevisObject(obj, progress);
        const stanceWeights = samplePrevisStance(obj, progress, plannedDuration);
        const stance = PREVIS_STANCES.reduce<PrevisStance>(
          (best, cand) => (stanceWeights[cand] > stanceWeights[best] ? cand : best),
          'stand',
        );
        const height = obj.size[1];
        return {
          name: obj.name,
          height,
          position: [
            sampled.position.x,
            sampled.position.y - height / 2,
            sampled.position.z,
          ] as [number, number, number],
          ...(obj.body ? { body: obj.body } : {}),
          stance,
          facingDeg: (sampled.yaw * 180) / Math.PI,
        };
      });
    return { start, people, keyframes: trajectory.keyframes };
  }, [viewerOpen, stagedPlaceRef, moveType, plannedDuration, lens, cameraOffset, targetOffset, shotType, stageLayout,
    viewAspect, optics, path, playheadSec]);
  const placeViewerShot = scoutStart && {
    label: label ?? 'Shot',
    aspect: viewAspect,
    optics,
    start: scoutStart.start,
    people: scoutStart.people,
    playheadSec,
    lightRig: placeLight,
    disabled: playing || recording || approving,
    onUse: (pose: ScoutPose, how: 'replace' | 'key') => changePath(applyScoutPoseToPath({
      pose, how, playheadSec, durationSec: plannedDuration, path, trajectoryKeyframes: scoutStart.keyframes,
    })),
  };

  return viewerOpen && panelBuiltPlace ? (
    <Suspense fallback={null}>
      <PlaceViewer
        open={viewerOpen}
        onOpenChange={setViewerOpen}
        projectId={project.id}
        place={panelBuiltPlace}
        shot={placeViewerShot}
        onSaveBookmarks={async (bookmarks: PlaceBookmark[]) => {
          try {
            const response = await apiFetch(
              `/api/projects/${project.id}/built-places/${encodeURIComponent(panelBuiltPlace.id)}`,
              {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ revision: project.revision ?? 0, bookmarks }),
              },
            );
            const result = (await response.json()) as { project?: FilmProject; error?: string };
            if (result.project) onUpdateProject(result.project);
            return { ok: true };
          } catch (error) {
            return {
              ok: false,
              message: error instanceof Error ? error.message : 'Could not save view.',
            };
          }
        }}
      />
    </Suspense>
  ) : null;
}
