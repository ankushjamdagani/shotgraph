import { createPortal } from 'react-dom';
import type { Vector3 } from 'three';
import { useEffect, useImperativeHandle, useRef, useState, type PointerEvent, type Ref } from 'react';
import type { PrevisRenderConfig } from '../../../../../../../server/src/domain/lightingRig';
import type { PlacePlan } from '../../../../../../../server/src/domain/placePlan';
import type { CameraPath } from '../../../../../../../server/src/domain/previs/camera';
import type { PrevisDetailLevel } from '../../../../../../../server/src/domain/previsDetail';
import type { LightRig } from '../../../../../../../server/src/domain/scene';
import type { PrevisLayout } from '../../../../../../../server/src/services/previsLayout';
import type { CameraSplineTrajectory } from '../../../../../utils/three/cameraSpline.js';
import { SetStage as StageEngine, type SnapOptions, type SnapVariant } from './stageEngine';
import type {
  StageDragChange,
  StageHandleMode,
  StagePictureDrag,
  StagePictureWheel,
  StageSelectionId,
  StageViewPreset,
} from './stageLogic';

export interface SetStageHandle {
  /** Frames the viewer camera on the scene from a corner, straight above, or the side. */
  viewFrom: (preset: StageViewPreset) => void;
  /** Frames the viewer camera on the given selection id. */
  goTo: (id: StageSelectionId) => void;
  /** Returns the viewer camera's current position and orbit target. */
  viewerPose: () => { position: [number, number, number]; target: [number, number, number] };
  /** Moves the playhead to `sec` seconds without triggering React state. */
  seek: (sec: number) => void;
  /** Renders variant thumbnails at 320px wide, one per event-loop turn, returning an abort callback. */
  snap: (variants: readonly SnapVariant[], options: SnapOptions) => () => void;
}

export interface SetStageProps {
  /** Stable identifier for the current shot (scopes the `snap` cache). */
  shotKey: string;
  /** Shot layout with people, things, and camera plan. */
  blocking?: PrevisLayout;
  /** Scene detail level (`'blocking'`, `'staging'`, or `'look'`). */
  detailLevel?: PrevisDetailLevel;
  /** Render lighting config used when no 3D set is staged. */
  renderConfig?: PrevisRenderConfig;
  /** Built 3D set to load and render around the shot. */
  place?: { projectId: string; placeId: string; versionId: string };
  /** Light rig applied when staging in a 3D set. */
  placeLight?: LightRig;
  /** Set plan used to fade walls between the viewer and the scene. */
  placePlan?: PlacePlan;
  /** Evaluated camera trajectory for the shot. */
  trajectory: CameraSplineTrajectory;
  /** Optional keyframed camera path drawn as a line with points in the set. */
  path?: CameraPath;
  /** Duration of the shot in seconds. */
  durationSec: number;
  /** Frame aspect ratio (e.g. `'16:9'`, `'2.39:1'`). */
  aspectRatio?: string;
  /** When false, `main` shows the set and `small` shows the camera's picture; when true, they swap. */
  swapped?: boolean;
  /** Currently selected item id (`'camera'`, `'target'`, `'mood'`, `'sun'`, `'object:...'`, `'part:...'`). */
  selected?: StageSelectionId;
  /** Transform handle mode (`'move'` or `'turn'`). */
  handleMode?: StageHandleMode;
  /** Subject name overlay mode in the set view. */
  names?: 'auto' | 'all' | 'hidden';
  /** Draws a rule-of-thirds grid overlay over the camera's picture. */
  showThirds?: boolean;
  /** Advances the playhead in the stage's animation loop while true. */
  isPlaying?: boolean;
  /** Moves the playhead to `sec` whenever `id` changes. */
  seek?: { sec: number; id: number };
  /** Portal target where the 2D `small` canvas is mounted (e.g. corner or phone sheet). */
  smallHost?: HTMLElement | null;
  /** Given, a drag over the set draws a way on the floor in place of turning the view. Two points or more. */
  onDrawPath?: (points: Vector3[]) => void;
  /** Imperative handle for `viewFrom`, `goTo`, `viewerPose`, `seek`, and `snap`. */
  stageRef?: Ref<SetStageHandle>;
  /** Where the set is seen from at first. Without it, from a corner above the people. */
  firstView?: ReturnType<SetStageHandle['viewerPose']>;
  /** Called when clicking an item or empty space in the set. */
  onSelect?: (id: StageSelectionId | undefined) => void;
  /** Called continuously while dragging a transform handle. */
  onDrag?: (change: StageDragChange) => void;
  /** Called once on release with the total move/turn delta. */
  onDrop?: (change: StageDragChange) => void;
  /** Called on pointer drag over the camera's picture. */
  onPictureDrag?: (drag: StagePictureDrag) => void;
  /** Called on wheel over the camera's picture when focused or large. */
  onPictureWheel?: (wheel: StagePictureWheel) => void;
  /** Called during playback with normalized progress and seconds. */
  onProgress?: (progress0to1: number, currentSec: number) => void;
  /** Called when playback reaches `durationSec`; stops instead of looping. */
  onEnded?: () => void;
  /** Called if WebGL cannot be initialized. */
  onUnavailable?: (unavailable: boolean) => void;
}

function ThirdsGrid() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      <div className="absolute inset-y-0 left-1/3 w-px bg-white/25" />
      <div className="absolute inset-y-0 left-2/3 w-px bg-white/25" />
      <div className="absolute inset-x-0 top-1/3 h-px bg-white/25" />
      <div className="absolute inset-x-0 top-2/3 h-px bg-white/25" />
    </div>
  );
}

/** Lies over the set while a way is drawn on its floor. */
function DrawOnFloor({ pointAt, onDraw }: { pointAt: (x: number, y: number) => Vector3 | undefined; onDraw: (points: Vector3[]) => void }) {
  const points = useRef<Vector3[]>([]);
  const [trace, setTrace] = useState('');
  const add = (event: PointerEvent<HTMLDivElement>) => {
    const point = pointAt(event.clientX, event.clientY);
    if (!point || (points.current.at(-1)?.distanceTo(point) ?? 1) < 0.04) return;
    points.current.push(point);
    const box = event.currentTarget.getBoundingClientRect();
    setTrace((drawn) => `${drawn} ${event.clientX - box.left},${event.clientY - box.top}`);
  };
  return (
    <div
      className="absolute inset-0 z-10 cursor-crosshair touch-none"
      aria-label="Draw the camera’s way on the floor"
      onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); points.current = []; setTrace(''); add(event); }}
      onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) add(event); }}
      onPointerCancel={() => { points.current = []; setTrace(''); }}
      onPointerUp={(event) => { add(event); if (points.current.length > 1) onDraw(points.current); points.current = []; setTrace(''); }}
    >
      <svg aria-hidden className="pointer-events-none size-full"><polyline points={trace} fill="none" stroke="#ffd479" strokeWidth="3" /></svg>
    </div>
  );
}

export function SetStage({
  shotKey,
  blocking,
  detailLevel = 'look',
  renderConfig,
  place,
  placeLight,
  placePlan,
  trajectory,
  path,
  durationSec,
  aspectRatio = '16:9',
  swapped = false,
  selected,
  handleMode = 'move',
  names = 'auto',
  showThirds = false,
  isPlaying = false,
  seek,
  smallHost,
  onDrawPath,
  stageRef,
  onSelect,
  onDrag,
  onDrop,
  onPictureDrag,
  onPictureWheel,
  onProgress,
  onEnded,
  onUnavailable,
  firstView,
}: SetStageProps) {
  const mainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [smallCanvas, setSmallCanvas] = useState<HTMLCanvasElement | null>(null);
  const [namesLayer, setNamesLayer] = useState<HTMLDivElement | null>(null);
  const engineRef = useRef<StageEngine | null>(null);
  const firstViewRef = useRef(firstView);

  const [unavailable, setUnavailable] = useState(false);
  const [placeState, setPlaceState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');

  const callbacksRef = useRef({
    onSelect,
    onDrag,
    onDrop,
    onPictureDrag,
    onPictureWheel,
    onProgress,
    onEnded,
    onUnavailable,
  });
  callbacksRef.current = {
    onSelect,
    onDrag,
    onDrop,
    onPictureDrag,
    onPictureWheel,
    onProgress,
    onEnded,
    onUnavailable,
  };

  useEffect(() => {
    const canvas = mainCanvasRef.current;
    if (!canvas) return;
    const engine = new StageEngine(canvas, {
      onSelect: (id) => callbacksRef.current.onSelect?.(id),
      onDrag: (change) => callbacksRef.current.onDrag?.(change),
      onDrop: (change) => callbacksRef.current.onDrop?.(change),
      onPictureDrag: (drag) => callbacksRef.current.onPictureDrag?.(drag),
      onPictureWheel: (wheel) => callbacksRef.current.onPictureWheel?.(wheel),
      onProgress: (p, sec) => callbacksRef.current.onProgress?.(p, sec),
      onEnded: () => callbacksRef.current.onEnded?.(),
      onPlaceState: (next) => setPlaceState(next),
      onUnavailable: (next) => {
        setUnavailable(next);
        callbacksRef.current.onUnavailable?.(next);
      },
    });
    if (firstViewRef.current) engine.setViewerPose(firstViewRef.current);
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.setSmallCanvas(smallCanvas);
  }, [smallCanvas]);

  useEffect(() => {
    engineRef.current?.setNamesLayer(namesLayer);
  }, [namesLayer]);

  useEffect(() => {
    engineRef.current?.update({
      shotKey,
      blocking,
      detailLevel,
      renderConfig,
      place,
      placeLight,
      placePlan,
      trajectory,
      path,
      durationSec,
      aspectRatio,
      swapped,
      selected,
      handleMode,
      names,
      isPlaying,
    });
  }, [
    shotKey,
    blocking,
    detailLevel,
    renderConfig,
    place,
    placeLight,
    placePlan,
    trajectory,
    path,
    durationSec,
    aspectRatio,
    swapped,
    selected,
    handleMode,
    names,
    isPlaying,
  ]);

  useEffect(() => {
    if (seek) engineRef.current?.seek(seek.sec);
  }, [seek]);

  useImperativeHandle(stageRef, () => ({
    viewFrom: (preset) => engineRef.current?.viewFrom(preset),
    goTo: (id) => engineRef.current?.goTo(id),
    viewerPose: () => engineRef.current?.viewerPose() ?? { position: [0, 1.4, 3], target: [0, 1.2, 0] },
    seek: (sec) => engineRef.current?.seek(sec),
    snap: (variants, options) => engineRef.current?.snap(variants, options) ?? (() => {}),
  }), []);

  return (
    <div className="relative h-full w-full overflow-hidden bg-zinc-950">
      <canvas
        ref={mainCanvasRef}
        tabIndex={swapped ? 0 : -1}
        className="block h-full w-full touch-none outline-none"
      />
      {!swapped && <div ref={setNamesLayer} aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden" />}
      {!swapped && onDrawPath && <DrawOnFloor pointAt={(x, y) => engineRef.current?.floorPoint(x, y)} onDraw={onDrawPath} />}
      {swapped && showThirds && <ThirdsGrid />}
      {unavailable && (
        <p role="status" className="absolute inset-0 grid place-items-center p-3 text-center text-xs text-zinc-300">
          3D viewport unavailable. Enable WebGL to view the rehearsal.
        </p>
      )}
      {placeState === 'loading' && (
        <p role="status" className="pointer-events-none absolute left-2 top-2 rounded bg-black/75 px-2 py-1 text-xs text-white">
          Loading 3D set…
        </p>
      )}
      {placeState === 'error' && (
        <div role="alert" className="absolute left-2 top-2 flex items-center gap-2 rounded bg-black/80 px-2.5 py-1.5 text-xs text-white">
          <span>The 3D set could not be loaded.</span>
          <button type="button" className="underline" onClick={() => engineRef.current?.retryPlace()}>
            Try again
          </button>
        </div>
      )}
      {smallHost && createPortal(
        <div className="relative h-full w-full overflow-hidden bg-black">
          <canvas
            ref={setSmallCanvas}
            tabIndex={swapped ? -1 : 0}
            className="block h-full w-full touch-none outline-none"
          />
          {swapped && <div ref={setNamesLayer} aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden" />}
          {!swapped && showThirds && <ThirdsGrid />}
        </div>,
        smallHost,
      )}
    </div>
  );
}
