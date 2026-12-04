import type { PrevisLayout } from '../../../../../server/src/services/previsLayout';
import { useRef, useEffect, useState } from 'react';
import * as THREE from 'three';
import {
  CameraSplineTrajectory,
  createRehearsalTrajectory,
  setupPrevisScene,
} from '../../../utils/three/cameraSpline.js';

export interface PrevisViewport3DProps {
  blocking?: PrevisLayout;
  moveType?: 'push_in' | 'orbit' | 'crane' | 'dolly_zoom' | 'static';
  durationSec?: number;
  viewMode?: 'viewfinder' | 'god_view';
  isPlaying?: boolean;
  aspectRatio?: string;
  lensLabel?: string;
  cameraOffset?: [number, number, number];
  targetOffset?: [number, number, number];
  apertureLabel?: string;
  showOverlay?: boolean;
  onProgress?: (progress0to1: number, currentSec: number) => void;
}

export function PrevisViewport3D({
  blocking,
  moveType = 'static',
  durationSec = 3.5,
  viewMode = 'viewfinder',
  isPlaying = false,
  aspectRatio = '2.39:1',
  lensLabel = '35mm Prime',
  cameraOffset,
  targetOffset,
  apertureLabel = 'f/1.8',
  showOverlay = true,
  onProgress,
}: PrevisViewport3DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animFrameRef = useRef<number | null>(null);

  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const trajectoryRef = useRef<CameraSplineTrajectory>(
    createRehearsalTrajectory(moveType, durationSec, lensLabel, cameraOffset, targetOffset),
  );

  const aspectParts = aspectRatio.split(':').map(Number);
  const ratio = aspectParts[0] / aspectParts[1];
  const viewAspect = Number.isFinite(ratio) && ratio > 0 ? ratio : 16 / 9;
  const [currentSec, setCurrentSec] = useState(0);
  const [unavailable, setUnavailable] = useState(false);

  // Initialize Three.js scene
  useEffect(() => {
    if (!canvasRef.current) return;

    const width = Math.round(336 * Math.min(1, viewAspect));
    const height = Math.round(width / viewAspect);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0a0c10);
    setupPrevisScene(scene, blocking);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(42.5, width / height, 0.1, 100);
    cameraRef.current = camera;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: canvasRef.current, antialias: true, alpha: false });
      setUnavailable(false);
    } catch {
      setUnavailable(true);
      return;
    }
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    rendererRef.current = renderer;

    const trajectory = createRehearsalTrajectory(moveType, durationSec, lensLabel, cameraOffset, targetOffset);
    trajectoryRef.current = trajectory;

    if (viewMode === 'viewfinder') {
      trajectory.evaluate(0, camera);
    } else {
      camera.position.set(3.2, 3.4, 4.0);
      camera.lookAt(0, 1.0, 0);
      camera.fov = 50;
      camera.updateProjectionMatrix();
    }
    renderer.render(scene, camera);

    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      renderer.dispose();
      scene.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        object.geometry.dispose();
        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material];
        materials.forEach((mat) => mat.dispose());
      });
      sceneRef.current = null;
      cameraRef.current = null;
      rendererRef.current = null;
    };
  }, [blocking, viewAspect]);

  // Update trajectory when moveType or durationSec changes
  useEffect(() => {
    trajectoryRef.current = createRehearsalTrajectory(moveType, durationSec, lensLabel, cameraOffset, targetOffset);
    if (cameraRef.current && sceneRef.current && rendererRef.current) {
      if (viewMode === 'viewfinder') {
        trajectoryRef.current.evaluate(currentSec, cameraRef.current);
      } else {
        cameraRef.current.position.set(3.2, 3.4, 4.0);
        cameraRef.current.lookAt(0, 1.0, 0);
        cameraRef.current.fov = 50;
        cameraRef.current.updateProjectionMatrix();
      }
      rendererRef.current.render(sceneRef.current, cameraRef.current);
    }
  }, [moveType, durationSec, viewMode, lensLabel, cameraOffset, targetOffset, blocking, viewAspect]);

  // Animation playback loop
  useEffect(() => {
    if (!isPlaying) {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      return;
    }

    let lastTime = performance.now();
    const animate = (now: number) => {
      const dt = (now - lastTime) / 1000;
      lastTime = now;

      setCurrentSec((prev) => {
        const next = prev + dt;
        const bounded = next >= durationSec ? 0 : next;
        if (onProgress) {
          onProgress(bounded / durationSec, bounded);
        }
        return bounded;
      });

      animFrameRef.current = requestAnimationFrame(animate);
    };

    animFrameRef.current = requestAnimationFrame(animate);
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [blocking, isPlaying, durationSec, onProgress]);

  // Re-render frame when currentSec or viewMode updates
  useEffect(() => {
    if (cameraRef.current && sceneRef.current && rendererRef.current) {
      if (viewMode === 'viewfinder') {
        trajectoryRef.current.evaluate(currentSec, cameraRef.current);
      } else {
        // God view orbit / isometric overhead
        const angle = (currentSec / durationSec) * Math.PI * 0.4;
        const radius = 4.8;
        cameraRef.current.position.set(
          Math.sin(angle) * radius,
          3.2,
          Math.cos(angle) * radius,
        );
        cameraRef.current.lookAt(0, 1.0, 0);
        cameraRef.current.fov = 48;
        cameraRef.current.updateProjectionMatrix();
      }
      rendererRef.current.render(sceneRef.current, cameraRef.current);
    }
  }, [currentSec, viewMode, durationSec]);

  return (
    <div style={{ aspectRatio: viewAspect }} className="relative mx-auto w-full max-w-sm rounded-xl overflow-hidden bg-zinc-950 border border-amber-500/20 group/viewport shadow-inner">
      <canvas
        ref={canvasRef}
        className="nodrag w-full h-full block cursor-crosshair"
      />

      {unavailable && <p role="status" className="absolute inset-0 grid place-items-center p-3 text-center text-xs text-zinc-300">3D viewport unavailable. Enable WebGL to view the rehearsal.</p>}

      {/* Optical Viewfinder or God View Telemetry Overlay */}
      {showOverlay && (
        <div className="absolute inset-0 pointer-events-none p-2.5 flex flex-col justify-between font-mono text-[9px] select-none">
          {/* Top telemetry bar */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 bg-black/70 backdrop-blur-md px-2 py-0.5 rounded-full border border-amber-400/30 text-amber-300">
              <span className={`w-1.5 h-1.5 rounded-full ${isPlaying ? 'bg-red-500 animate-pulse' : 'bg-amber-400'}`} />
              <span className="font-bold tracking-wider uppercase">
                {viewMode === 'viewfinder' ? '3D VIEW' : 'GOD VIEW'}
              </span>
              <span className="text-zinc-400">·</span>
              <span className="text-zinc-300 font-bold">{lensLabel}</span>
              <span className="text-amber-400/80">{apertureLabel}</span>
            </div>

            <div className="bg-black/70 backdrop-blur-md px-2 py-0.5 rounded-full border border-white/10 text-zinc-300 font-bold">
              {currentSec.toFixed(1)}s / {durationSec.toFixed(1)}s
            </div>
          </div>

          {/* Viewfinder crosshairs (in viewfinder mode) */}
          {viewMode === 'viewfinder' && (
            <div className="absolute inset-0 m-4 flex items-center justify-center pointer-events-none">
              {/* Corner framing brackets */}
              <div className="absolute top-0 left-0 w-3 h-3 border-t-2 border-l-2 border-amber-400/70" />
              <div className="absolute top-0 right-0 w-3 h-3 border-t-2 border-r-2 border-amber-400/70" />
              <div className="absolute bottom-0 left-0 w-3 h-3 border-b-2 border-l-2 border-amber-400/70" />
              <div className="absolute bottom-0 right-0 w-3 h-3 border-b-2 border-r-2 border-amber-400/70" />
              {/* Center reticle */}
              <div className="w-2.5 h-2.5 border-t border-b border-amber-400/40" />
              <div className="w-2.5 h-2.5 border-l border-r border-amber-400/40 absolute" />
            </div>
          )}

          {/* God view stage label (in god view mode) */}
          {viewMode === 'god_view' && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="border border-dashed border-amber-400/30 rounded-lg p-2 text-center bg-black/30 backdrop-blur-[2px]">
                <span className="text-[10px] text-amber-300/80 font-bold tracking-wider">
                  STAGE BLOCKING GRID
                </span>
                <p className="text-[8px] text-zinc-400">
                  Mannequin + Pedestal + Spline Frustum
                </p>
              </div>
            </div>
          )}

          {/* Bottom telemetry bar */}
          <div className="flex items-center justify-between">
            <span className="bg-black/70 backdrop-blur-md px-2 py-0.5 rounded-full border border-white/10 text-zinc-400">
              {aspectRatio}
            </span>

            <span className="bg-amber-950/80 backdrop-blur-md px-2 py-0.5 rounded-full border border-amber-400/40 text-amber-300 font-bold tracking-wider uppercase">
              {moveType.replace('_', ' ')}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
