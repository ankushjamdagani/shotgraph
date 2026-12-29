import * as THREE from 'three';
import { previsRenderConfig, type ShowTransform } from '../../../../server/src/domain/lightingRig';
import type { PrevisDetailLevel } from '../../../../server/src/domain/previsDetail';
import { rationalFrameRate } from '../../../../server/src/domain/timebase';
import type { PrevisLayout } from '../../../../server/src/services/previsLayout';
import type { RehearsalSnapshot } from '../../../../server/src/services/projectService';
import { applyPrevisCutaways, applyRehearsalBlocking, configurePrevisRenderer, createRehearsalTrajectory, disposePrevisRenderer, disposePrevisScene, setupPrevisScene, stagePlaceWithLight, updatePrevisSubjectMarkers } from './cameraSpline.js';
import { acquirePlace, type AcquiredPlace } from './placeCache.js';
import { createPrevisPost } from './previsPost.js';

type TrajectoryMove = Parameters<typeof createRehearsalTrajectory>[0];

export interface PrevisStills { startBase64: string; endBase64?: string }

export interface RehearsalClipBatch {
  from: number;
  standIns: string[];
  clean: string[];
  done: number;
  total: number;
}

export interface RenderRehearsalClipsOptions {
  projectId?: string;
  signal?: AbortSignal;
  batchSize?: number;
  onFrames?: (batch: RehearsalClipBatch) => Promise<void> | void;
}

export interface RenderedRehearsalClips {
  count: number;
  fps: number;
  durationSec: number;
}

type OffscreenRehearsal = Pick<RehearsalSnapshot, 'blocking' | 'aspectRatio' | 'camera' | 'durationSec'> & {
  detailLevel: PrevisDetailLevel;
  context?: RehearsalSnapshot['context'];
};

/** Long edge of the captured stills. */
export const STILL_LONG_EDGE = 1280;

export function stillSize(aspectRatio: string, longEdge = STILL_LONG_EDGE): { width: number; height: number } {
  const [w, h] = aspectRatio.split(':').map(Number);
  const ratio = Number.isFinite(w / h) && w / h > 0 ? w / h : 16 / 9;
  const width = ratio >= 1 ? longEdge : Math.round(longEdge * ratio);
  const height = ratio >= 1 ? Math.round(longEdge / ratio) : longEdge;
  return { width: Math.max(2, width), height: Math.max(2, height) };
}

function evenSize(aspectRatio: string, longEdge = STILL_LONG_EDGE): { width: number; height: number } {
  const { width, height } = stillSize(aspectRatio, longEdge);
  return {
    width: Math.max(2, Math.round(width / 2) * 2),
    height: Math.max(2, Math.round(height / 2) * 2),
  };
}

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  throw signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError');
}

/** JPEG without its data URL prefix. `toBlob` waits for idle time, which a hidden tab gets about once a second. */
function jpegBase64(canvas: HTMLCanvasElement): string {
  const url = canvas.toDataURL('image/jpeg', 0.92);
  return url.slice(url.indexOf(',') + 1);
}

/** Lets the page handle input between frames. Timers and animation frames are held back in a hidden tab; messages are not. */
function yieldToPage(): Promise<void> {
  return new Promise(resolve => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => { port1.close(); resolve(); };
    port2.postMessage(null);
  });
}

async function withRehearsalRenderer<T>(
  rehearsal: OffscreenRehearsal,
  transform: ShowTransform,
  { width, height, projectId, signal, sharp = false }: { width: number; height: number; projectId?: string; signal?: AbortSignal; sharp?: boolean },
  run: (ctx: {
    scene: THREE.Scene;
    renderer: THREE.WebGLRenderer;
    evaluate: (timeSec: number) => number;
    renderFrame: (focus: number) => void;
  }) => Promise<T>,
): Promise<T> {
  throwIfAborted(signal);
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
    throwIfAborted(signal);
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
    const trajectory = createRehearsalTrajectory(
      shot.cameraMovement as TrajectoryMove,
      durationSec,
      shot.lensFocalLength,
      shot.cameraOffset,
      shot.targetOffset,
      shot.shotType,
      rehearsal.blocking,
      width / height,
      rehearsal.context,
      shot.path,
    );
    post = createPrevisPost(renderer, scene, camera, shot.lensFocalLength, shot.aperture, rehearsal.context, !sharp);
    const evaluate = (timeSec: number): number => {
      const focus = trajectory.evaluate(timeSec, camera);
      if (trajectory.near !== undefined && camera.near !== trajectory.near) {
        camera.near = trajectory.near;
        camera.updateProjectionMatrix();
      }
      applyRehearsalBlocking(scene, timeSec, durationSec);
      applyPrevisCutaways(scene, camera, timeSec, durationSec);
      updatePrevisSubjectMarkers(scene, camera);
      return focus;
    };
    const renderFrame = (focus: number): void => {
      if (post) post.render(focus);
      else renderer.render(scene, camera);
    };
    return await run({ scene, renderer, evaluate, renderFrame });
  } finally {
    post?.dispose();
    disposePrevisScene(scene);
    disposePrevisRenderer(renderer);
    acquiredPlace?.release();
  }
}

/**
 * Renders the approved rehearsal at t = 0 and t = durationSec offscreen, at the rehearsal's aspect ratio.
 * Each frame is a pure function of its time: the same trajectory and blocking evaluation as the viewport and the
 * MP4 export. Returns PNG data URLs (end omitted when the shot is static, since both frames would be equal).
 */
export async function renderRehearsalStills(
  rehearsal: OffscreenRehearsal,
  transform: ShowTransform = 'aces_filmic',
  { longEdge, startOnly = false, projectId }: { longEdge?: number; startOnly?: boolean; projectId?: string } = {},
): Promise<PrevisStills> {
  const { width, height } = stillSize(rehearsal.aspectRatio, longEdge);
  return withRehearsalRenderer(rehearsal, transform, { width, height, projectId }, async ({ renderer, evaluate, renderFrame }) => {
    const capture = (timeSec: number) => {
      const focus = evaluate(timeSec);
      renderFrame(focus);
      return renderer.domElement.toDataURL('image/png');
    };
    const { camera: shot, durationSec } = rehearsal;
    const startBase64 = capture(0);
    const endBase64 = startOnly || !shot.path && shot.cameraMovement === 'static' && !rehearsal.blocking?.objects.some(object => object.motion || object.endPosition)
      ? undefined : capture(durationSec);
    return { startBase64, ...(endBase64 ? { endBase64 } : {}) };
  });
}

/**
 * Renders every frame of the approved rehearsal as both `standIns` (every performer) and `clean`
 * (blocking objects of kind `actor` and `bird` hidden; vehicles and set stay). Subject marker overlays are
 * hidden in both variants. A clip guides where things move, so it has no lens blur. Frames are yielded in batches to `onFrames` and the page gets a turn between frames.
 */
export async function renderRehearsalClips(
  rehearsal: OffscreenRehearsal & Pick<RehearsalSnapshot, 'fps'>,
  transform: ShowTransform = 'aces_filmic',
  { projectId, signal, batchSize = 12, onFrames }: RenderRehearsalClipsOptions = {},
): Promise<RenderedRehearsalClips> {
  const { width, height } = evenSize(rehearsal.aspectRatio, STILL_LONG_EDGE);
  const { exactFps } = rationalFrameRate(rehearsal.fps);
  const count = Math.max(1, Math.round(rehearsal.durationSec * exactFps));
  const clampedBatch = Math.max(1, batchSize);

  return withRehearsalRenderer(rehearsal, transform, { width, height, projectId, signal, sharp: true }, async ({ scene, renderer, evaluate, renderFrame }) => {
    const markers = (scene.userData.previsMarkers as THREE.Mesh[] | undefined) ?? [];
    const performers = scene.children.filter((child) => {
      const proxy = child.userData.previsProxy as PrevisLayout['objects'][number] | undefined;
      return proxy?.kind === 'actor' || proxy?.kind === 'bird';
    });

    let batchFrom = 0;
    let standIns: string[] = [];
    let clean: string[] = [];

    for (let i = 0; i < count; i++) {
      throwIfAborted(signal);
      const focus = evaluate(i / exactFps);
      for (const marker of markers) marker.visible = false;

      renderFrame(focus);
      standIns.push(jpegBase64(renderer.domElement));

      const prevVisible = performers.map((obj) => obj.visible);
      for (const obj of performers) obj.visible = false;
      renderFrame(focus);
      for (let k = 0; k < performers.length; k++) performers[k].visible = prevVisible[k];
      clean.push(jpegBase64(renderer.domElement));

      if (standIns.length >= clampedBatch || i === count - 1) {
        if (onFrames) {
          await onFrames({ from: batchFrom, standIns, clean, done: i + 1, total: count });
        }
        batchFrom = i + 1;
        standIns = [];
        clean = [];
      }

      if (i < count - 1) {
        await yieldToPage();
        throwIfAborted(signal);
      }
    }

    return { count, fps: rehearsal.fps, durationSec: count / exactFps };
  });
}
