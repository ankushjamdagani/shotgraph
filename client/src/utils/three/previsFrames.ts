import * as THREE from 'three';
import { previsRenderConfig, type ShowTransform } from '../../../../server/src/domain/lightingRig';
import type { RehearsalSnapshot } from '../../../../server/src/services/projectService';
import { applyPrevisCutaways, applyRehearsalBlocking, configurePrevisRenderer, createRehearsalTrajectory, disposePrevisRenderer, disposePrevisScene, setupPrevisScene, stagePlaceWithLight, updatePrevisSubjectMarkers } from './cameraSpline.js';
import { acquirePlace, type AcquiredPlace } from './placeCache.js';
import { createPrevisPost } from './previsPost.js';

type TrajectoryMove = Parameters<typeof createRehearsalTrajectory>[0];

export interface PrevisStills { startBase64: string; endBase64?: string }

/** Long edge of the captured stills. */
export const STILL_LONG_EDGE = 1280;

export function stillSize(aspectRatio: string, longEdge = STILL_LONG_EDGE): { width: number; height: number } {
  const [w, h] = aspectRatio.split(':').map(Number);
  const ratio = Number.isFinite(w / h) && w / h > 0 ? w / h : 16 / 9;
  const width = ratio >= 1 ? longEdge : Math.round(longEdge * ratio);
  const height = ratio >= 1 ? Math.round(longEdge / ratio) : longEdge;
  return { width: Math.max(2, width), height: Math.max(2, height) };
}

/**
 * Renders the approved rehearsal at t = 0 and t = durationSec offscreen, at the rehearsal's aspect ratio.
 * Each frame is a pure function of its time: the same trajectory and blocking evaluation as the viewport and the
 * MP4 export. Returns PNG data URLs (end omitted when the shot is static, since both frames would be equal).
 */
export async function renderRehearsalStills(
  rehearsal: Pick<RehearsalSnapshot, 'blocking' | 'detailLevel' | 'aspectRatio' | 'camera' | 'durationSec'> & {
    context?: RehearsalSnapshot['context'];
  },
  transform: ShowTransform = 'aces_filmic',
  { longEdge, startOnly = false, projectId }: { longEdge?: number; startOnly?: boolean; projectId?: string } = {},
): Promise<PrevisStills> {
  const { width, height } = stillSize(rehearsal.aspectRatio, longEdge);
  const builtPlace = rehearsal.context?.builtPlace;
  let acquiredPlace: AcquiredPlace | undefined;
  if (builtPlace) {
    if (!projectId) throw new Error('The 3D place could not be loaded.');
    try {
      acquiredPlace = await acquirePlace({ projectId, ...builtPlace });
    } catch {
      throw new Error('The 3D place could not be loaded.');
    }
  }
  const scene = new THREE.Scene();
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  let post: ReturnType<typeof createPrevisPost>;
  try {
    const lightRig = rehearsal.context?.scene?.environment?.lightRig;
    const renderConfig = previsRenderConfig(lightRig, transform);
    setupPrevisScene(
      scene,
      rehearsal.blocking,
      rehearsal.detailLevel,
      renderConfig,
      acquiredPlace ? { place: stagePlaceWithLight(acquiredPlace, lightRig) } : undefined,
    );
    configurePrevisRenderer(renderer, scene);
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    const camera = new THREE.PerspectiveCamera(42.5, width / height, 0.1, 2000);
    const { camera: shot, durationSec } = rehearsal;
    const trajectory = createRehearsalTrajectory(shot.cameraMovement as TrajectoryMove, durationSec, shot.lensFocalLength, shot.cameraOffset, shot.targetOffset, shot.shotType, rehearsal.blocking, width / height, rehearsal.context, shot.path);
    post = createPrevisPost(renderer, scene, camera, shot.lensFocalLength, shot.aperture, rehearsal.context);
    const capture = (timeSec: number) => {
      const focus = trajectory.evaluate(timeSec, camera);
      if (trajectory.near !== undefined && camera.near !== trajectory.near) {
        camera.near = trajectory.near;
        camera.updateProjectionMatrix();
      }
      applyRehearsalBlocking(scene, timeSec, durationSec);
      applyPrevisCutaways(scene, camera, timeSec, durationSec);
      updatePrevisSubjectMarkers(scene, camera);
      if (post) post.render(focus); else renderer.render(scene, camera);
      return renderer.domElement.toDataURL('image/png');
    };
    const startBase64 = capture(0);
    const endBase64 = startOnly || !shot.path && shot.cameraMovement === 'static' && !rehearsal.blocking?.objects.some(object => object.motion || object.endPosition)
      ? undefined : capture(durationSec);
    return { startBase64, ...(endBase64 ? { endBase64 } : {}) };
  } finally {
    post?.dispose();
    disposePrevisScene(scene);
    disposePrevisRenderer(renderer);
    acquiredPlace?.release();
  }
}
