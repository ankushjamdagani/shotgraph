import type { CameraOptics } from '../../../../server/src/domain/previs/camera';
import * as THREE from 'three';
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { applyPrevisCutaways, applyRehearsalBlocking, CameraSplineTrajectory, updatePrevisSubjectMarkers, configurePrevisRenderer, disposePrevisRenderer } from './cameraSpline.js';

import { createPrevisPost } from './previsPost.js';

/**
 * Headless deterministic Constant Frame Rate H.264 MP4 render loop.
 * Each frame is a pure function of its timestamp, so output is identical across runs.
 * Throws when the browser cannot encode H.264 with WebCodecs.
 */
export async function renderPrevisAnimaticToMP4(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  trajectory: CameraSplineTrajectory,
  durationSec = 3.0,
  fps = 30,
  width = 640,
  height = 360,
  lensLabel?: string,
  apertureLabel?: string,
  optics?: CameraOptics,
): Promise<Blob> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    throw new Error('This browser could not encode the rehearsal as MP4.');
  }
  const totalFrames = Math.max(1, Math.ceil(durationSec * fps));

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  let post: ReturnType<typeof createPrevisPost>;
  try {
    configurePrevisRenderer(renderer, scene);
    renderer.setSize(width, height);
    post = createPrevisPost(renderer, scene, camera, lensLabel, apertureLabel, optics);

    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: { codec: 'avc', width, height },
      fastStart: 'in-memory',
    });

    let encodeError: Error | null = null;
    const encoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (e) => { encodeError = e; },
    });
    encoder.configure({
      codec: 'avc1.4d001f', // H.264 Main Level 3.1
      width,
      height,
      bitrate: 2_500_000,
      framerate: fps,
    });

    try {
      for (let f = 0; f < totalFrames; f++) {
        if (encodeError) throw encodeError;
        const timeSec = f === totalFrames - 1 && f > 0 ? durationSec : f / fps;
        const focus = trajectory.evaluate(timeSec, camera);
        // Match the viewfinder: a POV names its own near plane, and small subjects get their callout.
        if (trajectory.near !== undefined && camera.near !== trajectory.near) {
          camera.near = trajectory.near;
          camera.updateProjectionMatrix();
        }
        applyRehearsalBlocking(scene, timeSec, durationSec);
        applyPrevisCutaways(scene, camera, timeSec, durationSec);
        updatePrevisSubjectMarkers(scene, camera);
        if (post) post.render(focus);
        else renderer.render(scene, camera);

        // VideoFrame reads the canvas directly; no intermediate ImageBitmap copy.
        const videoFrame = new VideoFrame(renderer.domElement, {
          timestamp: Math.round((f * 1_000_000) / fps),
          duration: Math.round(1_000_000 / fps),
        });
        encoder.encode(videoFrame, { keyFrame: f % Math.round(fps * 2) === 0 });
        videoFrame.close();
      }
      await encoder.flush();
      if (encodeError) throw encodeError;
    } finally {
      if (encoder.state !== 'closed') encoder.close();
    }
    muxer.finalize();
    return new Blob([target.buffer], { type: 'video/mp4' });
  } catch (error) {
    throw new Error('This browser could not encode the rehearsal as MP4.', { cause: error });
  } finally {
    post?.dispose();
    disposePrevisRenderer(renderer);
  }
}
