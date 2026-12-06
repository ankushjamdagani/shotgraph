import type { PrevisDetailLevel } from '../../../../../server/src/domain/previsDetail';
import type { RehearsalMove } from '../../../../../server/src/domain/rehearsalIntent';
import type { PrevisLayout } from '../../../../../server/src/services/previsLayout';
import { useRef, useEffect, useState } from 'react';
import * as THREE from 'three';
import {
  applyRehearsalBlocking,
  CameraSplineTrajectory,
  configurePrevisRenderer,
  createRehearsalTrajectory,
  disposePrevisScene,
  setupPrevisScene,
} from '../../../utils/three/cameraSpline.js';

export interface PrevisViewport3DProps {
  blocking?: PrevisLayout;
  detailLevel?: PrevisDetailLevel;
  moveType?: RehearsalMove;
  shotType?: string;
  durationSec?: number;
  viewMode?: 'viewfinder' | 'god_view';
  isPlaying?: boolean;
  aspectRatio?: string;
  lensLabel?: string;
  cameraOffset?: [number, number, number];
  targetOffset?: [number, number, number];
  apertureLabel?: string;
  showOverlay?: boolean;
  showScrubber?: boolean;
  onProgress?: (progress0to1: number, currentSec: number) => void;
}

export function PrevisViewport3D({
  blocking,
  detailLevel = 'blocking',
  moveType = 'static',
  durationSec = 3.5,
  shotType,
  viewMode = 'viewfinder',
  isPlaying = false,
  aspectRatio = '2.39:1',
  lensLabel = '35mm Prime',
  cameraOffset,
  targetOffset,
  apertureLabel = 'f/1.8',
  showOverlay = true,
  showScrubber = false,
  onProgress,
}: PrevisViewport3DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animFrameRef = useRef<number | null>(null);

  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const trajectoryRef = useRef<CameraSplineTrajectory | null>(null);

  const aspectParts = aspectRatio.split(':').map(Number);
  const ratio = aspectParts[0] / aspectParts[1];
  const viewAspect = Number.isFinite(ratio) && ratio > 0 ? ratio : 16 / 9;
  const [currentSec, setCurrentSec] = useState(0);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    if (!canvasRef.current) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: canvasRef.current, antialias: true, alpha: false });
      setUnavailable(false);
    } catch {
      setUnavailable(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    rendererRef.current = renderer;
    cameraRef.current = new THREE.PerspectiveCamera(42.5, 1, 0.1, 500);

    return () => {
      renderer.dispose();
      rendererRef.current = null;
      cameraRef.current = null;
    };
  }, []);

  useEffect(() => {
    const width = Math.max(1, Math.round(336 * Math.min(1, viewAspect)));
    const height = Math.max(1, Math.round(width / viewAspect));
    rendererRef.current?.setSize(width, height, false);
    if (cameraRef.current) {
      cameraRef.current.aspect = width / height;
      cameraRef.current.updateProjectionMatrix();
    }
  }, [viewAspect]);

  useEffect(() => {
    if (!rendererRef.current) return;
    const scene = new THREE.Scene();
    setupPrevisScene(scene, blocking, detailLevel);
    configurePrevisRenderer(rendererRef.current, scene);
    sceneRef.current = scene;
    return () => {
      disposePrevisScene(scene);
      sceneRef.current = null;
    };
  }, [blocking, detailLevel]);

  useEffect(() => {
    trajectoryRef.current = createRehearsalTrajectory(moveType, durationSec, lensLabel, cameraOffset, targetOffset, shotType, blocking, viewAspect);
  }, [moveType, durationSec, lensLabel, cameraOffset, targetOffset, shotType, blocking, viewAspect]);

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
  }, [isPlaying, durationSec, onProgress]);

  // Re-render frame when currentSec or viewMode updates
  useEffect(() => {
    if (cameraRef.current && sceneRef.current && rendererRef.current) {
      if (viewMode === 'viewfinder') {
        trajectoryRef.current?.evaluate(currentSec, cameraRef.current);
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
      applyRehearsalBlocking(sceneRef.current, currentSec, durationSec);
      rendererRef.current.render(sceneRef.current, cameraRef.current);
    }
  }, [currentSec, viewMode, durationSec, moveType, lensLabel, cameraOffset, targetOffset, shotType, blocking, detailLevel, viewAspect]);

  return (
    <div className="space-y-2">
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
                  {viewMode === 'viewfinder' ? 'Camera' : 'Stage'}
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
      {showScrubber && <label className="flex items-center gap-3 text-xs tabular-nums text-text-secondary">
        <span className="sr-only">Rehearsal playhead</span>
        <span aria-hidden="true">{Math.min(currentSec, durationSec).toFixed(2)}s</span>
        <input type="range" min={0} max={durationSec} step="0.01"
          value={Math.min(currentSec, durationSec)} onChange={event => setCurrentSec(Number(event.target.value))}
          className="min-w-0 flex-1 accent-current" />
        <span aria-hidden="true">{durationSec.toFixed(2)}s</span>
      </label>}
    </div>
  );
}
