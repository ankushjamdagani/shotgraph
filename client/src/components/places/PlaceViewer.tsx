import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { placeFiles, placeFov, zoneFile, type BuiltPlace } from '../../../../server/src/domain/builtPlace';
import {
  applyPlaceEnvironment,
  configurePlaceRenderer,
  loadPlace,
  type PlaceCamera,
  type PlaceManifest,
  type PlaceStandInPose,
  type PlaceViewAbout,
} from '../../../../server/places-runtime/loadPlace.js';
import { mediaUrl } from '../timeline/productionAssembly';
import { Button, Dialog, DialogContent, DialogTitle } from '../ui';
import { fetchGzipZone, formatViewName } from './placeModel';
import { createStandInManager, type StandInManager } from './standIns';

export interface PlaceViewerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  place: BuiltPlace;
}

type ViewerStatus =
  | { kind: 'loading'; loaded: number; total: number }
  | { kind: 'ready' }
  | { kind: 'error'; message: string };

interface SavedView {
  key: string;
  label: string;
  camera: PlaceCamera;
}

export function PlaceViewer({ open, onOpenChange, projectId, place }: PlaceViewerProps) {
  // The dialog adds its content after this component's first effects, so loading waits for the element itself.
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<ViewerStatus>({ kind: 'loading', loaded: 0, total: 0 });
  const [views, setViews] = useState<SavedView[]>([]);
  const [activeView, setActiveView] = useState<string | null>(null);
  const [standInView, setStandInView] = useState<string | null>(null);
  const [showPeople, setShowPeople] = useState(true);
  const [hasStandIns, setHasStandIns] = useState(false);
  const [viewAbout, setViewAbout] = useState<Record<string, PlaceViewAbout>>({});
  const [attempt, setAttempt] = useState(0);

  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const mmRef = useRef(35);
  const renderNowRef = useRef<() => void>(() => {});
  const glideFrameRef = useRef<number | null>(null);
  const programmaticRef = useRef(false);
  const standInManagerRef = useRef<StandInManager | null>(null);
  const standInsScoutsRef = useRef<Record<string, PlaceStandInPose[]>>({});

  const stillSrc = mediaUrl(projectId, placeFiles(place.id, place.versionId).still);

  useEffect(() => {
    if (!open || !stage) return;
    // A canvas whose context was released can never draw again, so every run gets its own.
    const canvas = document.createElement('canvas');
    canvas.className = 'absolute inset-0 size-full outline-none';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', `3D view of ${place.name}`);
    canvas.style.visibility = 'hidden';
    stage.prepend(canvas);

    const controller = new AbortController();
    const { signal } = controller;

    setStatus({ kind: 'loading', loaded: 0, total: 0 });
    setViews([]);
    setActiveView(null);
    setStandInView(null);
    setHasStandIns(false);
    setViewAbout({});
    standInsScoutsRef.current = {};

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    } catch {
      canvas.remove();
      setStatus({ kind: 'error', message: '3D view is not available on this device.' });
      return;
    }

    configurePlaceRenderer(renderer);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.05, 400);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, canvas);
    controls.maxPolarAngle = Math.PI / 2;
    controlsRef.current = controls;

    const renderNow = () => {
      renderer.render(scene, camera);
    };
    renderNowRef.current = renderNow;

    const syncSize = () => {
      const rect = stage.getBoundingClientRect();
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height, false);
      const aspect = width / height;
      camera.aspect = aspect;
      camera.fov = placeFov(mmRef.current, aspect);
      camera.updateProjectionMatrix();
      renderNow();
    };

    const observer = new ResizeObserver(syncSize);
    observer.observe(stage);

    const onControlsStart = () => {
      if (glideFrameRef.current !== null) {
        cancelAnimationFrame(glideFrameRef.current);
        glideFrameRef.current = null;
      }
      setActiveView(null);
    };
    const onControlsChange = () => {
      if (!programmaticRef.current) setActiveView(null);
      renderNow();
    };
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('change', onControlsChange);

    let disposeEnv: (() => void) | undefined;
    let disposePlace: (() => void) | undefined;
    const standInManager = createStandInManager();
    standInManagerRef.current = standInManager;
    scene.add(standInManager.root);

    void (async () => {
      try {
        const manifestUrl = mediaUrl(projectId, placeFiles(place.id, place.versionId).manifest);
        const res = await fetch(manifestUrl, { signal });
        if (signal.aborted) return;
        if (!res.ok) throw new Error(`Could not load 3D place (${res.status}).`);
        const manifest = (await res.json()) as PlaceManifest;
        if (signal.aborted) return;

        const total = Array.isArray(manifest.zones) ? manifest.zones.length : 0;
        let loadedCount = 0;
        setStatus({ kind: 'loading', loaded: 0, total });

        disposeEnv = applyPlaceEnvironment(scene, renderer, manifest.environment);

        const loaded = await loadPlace({
          manifest,
          signal,
          fetchZone: async (zone) => {
            const url = mediaUrl(projectId, zoneFile(place.id, zone.sha256));
            const buffer = await fetchGzipZone(url, signal);
            loadedCount += 1;
            if (!signal.aborted) setStatus({ kind: 'loading', loaded: loadedCount, total });
            return buffer;
          },
        });

        if (signal.aborted) {
          loaded.dispose();
          return;
        }
        disposePlace = loaded.dispose;
        scene.add(loaded.root);

        const savedViews = Object.entries(manifest.views?.scouts ?? {}).map(([key, cam]) => ({
          key,
          label: formatViewName(key),
          camera: cam,
        }));
        setViews(savedViews);
        setViewAbout(manifest.views?.about ?? {});
        const standInScouts = manifest.views?.standIns?.scouts ?? {};
        standInsScoutsRef.current = standInScouts;
        setHasStandIns(Boolean(manifest.views?.standIns));

        const first = savedViews[0];
        if (first) {
          mmRef.current = first.camera.mm;
          camera.position.set(...first.camera.position);
          controls.target.set(...first.camera.target);
          programmaticRef.current = true;
          controls.update();
          programmaticRef.current = false;
          setActiveView(first.key);
          setStandInView(first.key);
          standInManager.update(standInScouts[first.key] ?? [], showPeople);
        }

        syncSize();
        canvas.style.visibility = '';
        setStatus({ kind: 'ready' });
      } catch (err) {
        if (signal.aborted) return;
        console.error('3D place failed to load', err);
        setStatus({ kind: 'error', message: 'This 3D place could not be opened.' });
      }
    })();

    return () => {
      controller.abort();
      if (glideFrameRef.current !== null) {
        cancelAnimationFrame(glideFrameRef.current);
        glideFrameRef.current = null;
      }
      observer.disconnect();
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('change', onControlsChange);
      controls.dispose();
      controlsRef.current = null;
      cameraRef.current = null;
      renderNowRef.current = () => {};
      standInManager.dispose();
      standInManagerRef.current = null;
      standInsScoutsRef.current = {};
      disposePlace?.();
      disposeEnv?.();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    };
    // A rename while the view is open must not load the place again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, stage, projectId, place.id, place.versionId, attempt]);

  useEffect(() => {
    const manager = standInManagerRef.current;
    if (!manager) return;
    const poses = standInView ? (standInsScoutsRef.current[standInView] ?? []) : [];
    manager.update(poses, showPeople);
    renderNowRef.current();
  }, [standInView, showPeople]);

  const moveToView = (view: SavedView) => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;

    if (glideFrameRef.current !== null) {
      cancelAnimationFrame(glideFrameRef.current);
      glideFrameRef.current = null;
    }

    setActiveView(view.key);
    setStandInView(view.key);

    const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      mmRef.current = view.camera.mm;
      camera.position.set(...view.camera.position);
      controls.target.set(...view.camera.target);
      camera.fov = placeFov(view.camera.mm, camera.aspect);
      camera.updateProjectionMatrix();
      programmaticRef.current = true;
      controls.update();
      programmaticRef.current = false;
      renderNowRef.current();
      return;
    }

    const startPos = camera.position.clone();
    const endPos = new THREE.Vector3(...view.camera.position);
    const startTarget = controls.target.clone();
    const endTarget = new THREE.Vector3(...view.camera.target);
    const startMm = mmRef.current;
    const endMm = view.camera.mm;
    const durationMs = 350;
    const startTime = performance.now();

    const step = (now: number) => {
      const raw = Math.min(1, (now - startTime) / durationMs);
      const t = 1 - (1 - raw) ** 3;
      camera.position.lerpVectors(startPos, endPos, t);
      controls.target.lerpVectors(startTarget, endTarget, t);
      const mm = startMm + (endMm - startMm) * t;
      mmRef.current = mm;
      camera.fov = placeFov(mm, camera.aspect);
      camera.updateProjectionMatrix();
      programmaticRef.current = true;
      controls.update();
      programmaticRef.current = false;
      renderNowRef.current();
      if (raw < 1) {
        glideFrameRef.current = requestAnimationFrame(step);
      } else {
        glideFrameRef.current = null;
      }
    };
    glideFrameRef.current = requestAnimationFrame(step);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[85vh] w-[calc(100%-40px)] max-w-6xl flex-col overflow-hidden bg-app p-0">
        <DialogTitle className="sr-only">{place.name}</DialogTitle>
        <div ref={setStage} className="relative flex-1 overflow-hidden bg-app">
          {status.kind !== 'ready' && (
            <img
              src={stillSrc}
              alt=""
              className="absolute inset-0 size-full object-cover opacity-50"
            />
          )}
          <div className="pointer-events-none absolute left-4 top-3 rounded-md bg-surface px-3 py-1.5 text-sm font-medium text-text-primary">
            {place.name}
          </div>
          {status.kind === 'loading' && (
            <div
              role="status"
              aria-live="polite"
              className="absolute inset-0 grid place-items-center"
            >
              <div className="rounded-lg border border-subtle bg-surface px-4 py-2.5 text-sm text-text-primary shadow-dialog">
                {status.total > 0 ? `Loading ${status.loaded} of ${status.total} parts` : 'Loading…'}
              </div>
            </div>
          )}
          {status.kind === 'error' && (
            <div
              role="alert"
              className="absolute inset-0 grid place-items-center p-6"
            >
              <div className="flex max-w-sm flex-col items-center gap-3 rounded-dialog border border-subtle bg-surface p-6 text-center shadow-dialog">
                <p className="text-sm text-text-primary">{status.message}</p>
                <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
                  Try again
                </Button>
              </div>
            </div>
          )}
          {status.kind === 'ready' && (views.length > 0 || hasStandIns) && (
            <div className="absolute bottom-4 left-1/2 flex max-w-[calc(100%-32px)] -translate-x-1/2 flex-col items-center gap-2">
              {activeView && viewAbout[activeView] && (
                <div className="rounded-lg border border-subtle bg-surface px-3 py-1.5 text-center shadow-dialog">
                  <p className="text-sm font-medium text-text-primary">{viewAbout[activeView].label}</p>
                  {viewAbout[activeView].why && (
                    <p className="mt-0.5 text-xs text-text-secondary">{viewAbout[activeView].why}</p>
                  )}
                </div>
              )}
              <div
                role="group"
                aria-label="Saved views"
                className="flex flex-wrap justify-center gap-1.5 rounded-lg border border-subtle bg-surface p-1.5 shadow-dialog"
              >
                {views.map((view) => (
                  <Button
                    key={view.key}
                    size="sm"
                    variant={activeView === view.key ? 'primary' : 'quiet'}
                    aria-pressed={activeView === view.key}
                    onClick={() => moveToView(view)}
                  >
                    {view.label}
                  </Button>
                ))}
                {hasStandIns && (
                  <Button
                    size="sm"
                    variant={showPeople ? 'primary' : 'quiet'}
                    aria-pressed={showPeople}
                    onClick={() => setShowPeople((prev) => !prev)}
                  >
                    People
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default PlaceViewer;
