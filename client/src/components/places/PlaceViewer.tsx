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
import { Button, Dialog, DialogContent, DialogTitle, Textarea } from '../ui';
import { fetchGzipZone, findZoneRootForObject, formatPartName, formatViewName, isClickNotDrag } from './placeModel';
import { createBoxNames, createStandInManager, type StandInManager } from './standIns';

export interface PlaceViewerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  place: BuiltPlace;
  activeJobPhase?: string | null;
  busy?: boolean;
  onRebuildPart?: (zoneId: string, ask: string) => Promise<{ ok: boolean; message?: string }>;
  onSetLocked?: (locked: string[]) => Promise<{ ok: boolean; message?: string }>;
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

export function PlaceViewer({
  open,
  onOpenChange,
  projectId,
  place,
  activeJobPhase = null,
  busy = false,
  onRebuildPart,
  onSetLocked,
}: PlaceViewerProps) {
  // The dialog adds its content after this component's first effects, so loading waits for the element itself.
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<ViewerStatus>({ kind: 'loading', loaded: 0, total: 0 });
  const [views, setViews] = useState<SavedView[]>([]);
  const [activeView, setActiveView] = useState<string | null>(null);
  const [standInView, setStandInView] = useState<string | null>(null);
  const [showPeople, setShowPeople] = useState(true);
  const [showNames, setShowNames] = useState(true);
  const [hasStandIns, setHasStandIns] = useState(false);
  const [viewAbout, setViewAbout] = useState<Record<string, PlaceViewAbout>>({});
  const [attempt, setAttempt] = useState(0);
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [rebuildAsk, setRebuildAsk] = useState('');
  const [partProblem, setPartProblem] = useState<string | null>(null);

  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const mmRef = useRef(35);
  const renderNowRef = useRef<() => void>(() => {});
  const glideFrameRef = useRef<number | null>(null);
  const programmaticRef = useRef(false);
  const standInManagerRef = useRef<StandInManager | null>(null);
  const standInsScoutsRef = useRef<Record<string, PlaceStandInPose[]>>({});
  const sceneRef = useRef<THREE.Scene | null>(null);
  const zoneRootsRef = useRef<Map<string, THREE.Object3D>>(new Map());
  const boxNamesRef = useRef<THREE.Group | null>(null);
  /** What is on screen now, for effects that outlive the render that started them. */
  const latestRef = useRef({ activeView, standInView, showPeople, showNames });
  latestRef.current = { activeView, standInView, showPeople, showNames };
  const boxHelperRef = useRef<THREE.Box3Helper | null>(null);
  const savedCameraRef = useRef<{
    placeId: string;
    position: THREE.Vector3;
    target: THREE.Vector3;
    mm: number;
    activeView: string | null;
    standInView: string | null;
  } | null>(null);

  const currentVersion = place.versions.find((v) => v.id === place.versionId);
  const isDetailVersion = currentVersion?.kind === 'detail';
  const isJobRunning = Boolean(activeJobPhase);
  const controlsDisabled = busy || isJobRunning;
  const lockedSet = new Set(place.locked ?? []);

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
    setPartProblem(null);
    zoneRootsRef.current = new Map();

    const prevCamera =
      savedCameraRef.current && savedCameraRef.current.placeId === place.id
        ? savedCameraRef.current
        : null;
    if (!prevCamera) {
      setActiveView(null);
      setStandInView(null);
      setSelectedZoneId(null);
    }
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
    sceneRef.current = scene;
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
    };
    const onControlsChange = () => {
      if (!programmaticRef.current) setActiveView(null);
      renderNow();
    };
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('change', onControlsChange);

    let disposeEnv: (() => void) | undefined;
    let disposePlace: (() => void) | undefined;
    let disposeNames: (() => void) | undefined;
    const standInManager = createStandInManager();
    standInManagerRef.current = standInManager;
    scene.add(standInManager.root);

    const raycaster = new THREE.Raycaster();
    let pointerDown: { x: number; y: number } | null = null;
    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      pointerDown = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = (e: PointerEvent) => {
      if (e.button !== 0 || !pointerDown) return;
      const down = pointerDown;
      pointerDown = null;
      if (!isDetailVersion) return;
      if (!isClickNotDrag(down.x, down.y, e.clientX, e.clientY)) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(ndc, camera);
      const zoneEntries = [...zoneRootsRef.current.entries()];
      const roots = zoneEntries.map(([, root]) => root);
      const pickTargets: THREE.Object3D[] = [...roots];
      if (standInManager.root.visible) pickTargets.push(standInManager.root);
      const hits = raycaster.intersectObjects(pickTargets, true);
      if (hits.length === 0) {
        setSelectedZoneId(null);
        return;
      }
      const pickedRoot = findZoneRootForObject(hits[0].object, roots, standInManager.root);
      if (!pickedRoot) {
        setSelectedZoneId(null);
        return;
      }
      const matched = zoneEntries.find(([, root]) => root === pickedRoot);
      setSelectedZoneId(matched ? matched[0] : null);
      setPartProblem(null);
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);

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

        const nextZoneRoots = new Map<string, THREE.Object3D>();
        (manifest.zones ?? []).forEach((z, idx) => {
          const obj = loaded.root.children[idx];
          if (obj) nextZoneRoots.set(z.id, obj);
        });
        zoneRootsRef.current = nextZoneRoots;
        if (!isDetailVersion) {
          const names = createBoxNames(nextZoneRoots, formatPartName);
          names.root.visible = latestRef.current.showNames;
          scene.add(names.root);
          boxNamesRef.current = names.root;
          disposeNames = names.dispose;
        }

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

        if (prevCamera) {
          mmRef.current = prevCamera.mm;
          camera.position.copy(prevCamera.position);
          controls.target.copy(prevCamera.target);
          programmaticRef.current = true;
          controls.update();
          programmaticRef.current = false;
          const viewKey = prevCamera.standInView ?? savedViews[0]?.key ?? null;
          setActiveView(prevCamera.activeView);
          setStandInView(viewKey);
          standInManager.update(viewKey ? (standInScouts[viewKey] ?? []) : [], latestRef.current.showPeople);
        } else {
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
            standInManager.update(standInScouts[first.key] ?? [], latestRef.current.showPeople);
          }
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
      if (cameraRef.current && controlsRef.current) {
        savedCameraRef.current = {
          placeId: place.id,
          position: cameraRef.current.position.clone(),
          target: controlsRef.current.target.clone(),
          mm: mmRef.current,
          activeView: latestRef.current.activeView,
          standInView: latestRef.current.standInView,
        };
      }
      controller.abort();
      if (glideFrameRef.current !== null) {
        cancelAnimationFrame(glideFrameRef.current);
        glideFrameRef.current = null;
      }
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      observer.disconnect();
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('change', onControlsChange);
      controls.dispose();
      controlsRef.current = null;
      cameraRef.current = null;
      sceneRef.current = null;
      zoneRootsRef.current = new Map();
      if (boxHelperRef.current) {
        boxHelperRef.current.dispose();
        boxHelperRef.current = null;
      }
      renderNowRef.current = () => {};
      standInManager.dispose();
      standInManagerRef.current = null;
      standInsScoutsRef.current = {};
      boxNamesRef.current = null;
      disposeNames?.();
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
    if (!open) {
      savedCameraRef.current = null;
      setSelectedZoneId(null);
    }
  }, [open]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (boxHelperRef.current) {
      scene?.remove(boxHelperRef.current);
      boxHelperRef.current.dispose();
      boxHelperRef.current = null;
    }
    if (scene && isDetailVersion && selectedZoneId && status.kind === 'ready') {
      const root = zoneRootsRef.current.get(selectedZoneId);
      if (root) {
        const box = new THREE.Box3().setFromObject(root);
        if (!box.isEmpty()) {
          const helper = new THREE.Box3Helper(box, new THREE.Color('#f59e0b'));
          scene.add(helper);
          boxHelperRef.current = helper;
        }
      }
    }
    renderNowRef.current();
  }, [selectedZoneId, isDetailVersion, status.kind]);

  useEffect(() => {
    const manager = standInManagerRef.current;
    if (!manager) return;
    const poses = standInView ? (standInsScoutsRef.current[standInView] ?? []) : [];
    manager.update(poses, showPeople);
    renderNowRef.current();
  }, [standInView, showPeople]);

  useEffect(() => {
    if (boxNamesRef.current) boxNamesRef.current.visible = showNames;
    renderNowRef.current();
  }, [showNames]);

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

  const handleToggleLock = async () => {
    if (!selectedZoneId || !onSetLocked || controlsDisabled) return;
    setPartProblem(null);
    const current = new Set(place.locked ?? []);
    if (current.has(selectedZoneId)) current.delete(selectedZoneId);
    else current.add(selectedZoneId);
    const res = await onSetLocked([...current]);
    if (!res.ok) setPartProblem(res.message ?? 'Could not update lock.');
  };

  const handleRebuildSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedZoneId || !onRebuildPart || controlsDisabled) return;
    const trimmed = rebuildAsk.trim();
    if (!trimmed) {
      setPartProblem('Describe what should change.');
      return;
    }
    setPartProblem(null);
    const res = await onRebuildPart(selectedZoneId, trimmed);
    if (res.ok) {
      setRebuildAsk('');
    } else {
      setPartProblem(res.message ?? 'Could not start rebuild.');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onEscapeKeyDown={(e) => {
          if (selectedZoneId) {
            e.preventDefault();
            setSelectedZoneId(null);
          }
        }}
        className="flex h-[85vh] w-[calc(100%-40px)] max-w-6xl flex-col overflow-hidden bg-app p-0"
      >
        <DialogTitle className="sr-only">{place.name}</DialogTitle>
        <div ref={setStage} className="relative flex-1 overflow-hidden bg-app">
          {status.kind !== 'ready' && (
            <img
              src={stillSrc}
              alt=""
              className="absolute inset-0 size-full object-cover opacity-50"
            />
          )}
          <div className="pointer-events-none absolute left-4 top-3 flex items-center gap-2">
            <div className="rounded-md bg-surface px-3 py-1.5 text-sm font-medium text-text-primary">
              {place.name}
            </div>
            {activeJobPhase && (
              <div role="status" className="rounded-md border border-subtle bg-surface px-3 py-1.5 text-xs text-text-secondary shadow-dialog">
                {activeJobPhase}
              </div>
            )}
          </div>
          {status.kind === 'ready' && isDetailVersion && selectedZoneId && (
            <div className="absolute right-4 top-14 w-72 rounded-lg border border-subtle bg-surface p-3 shadow-dialog">
              <div className="flex items-center justify-between gap-2">
                <h3 className="truncate text-sm font-semibold text-text-primary">
                  {formatPartName(selectedZoneId)}
                </h3>
                <button
                  type="button"
                  aria-label="Clear selection"
                  onClick={() => setSelectedZoneId(null)}
                  className="text-xs text-text-secondary hover:text-text-primary"
                >
                  Close
                </button>
              </div>
              <label className="mt-2.5 flex items-center justify-between gap-2 text-xs text-text-primary">
                <span>
                  <span className="block font-medium">Lock</span>
                  <span className="block text-text-secondary">Locked parts cannot be rebuilt.</span>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-label="Lock"
                  checked={lockedSet.has(selectedZoneId)}
                  disabled={controlsDisabled}
                  onChange={() => void handleToggleLock()}
                />
              </label>
              <form onSubmit={(e) => void handleRebuildSubmit(e)} className="mt-3 space-y-2 border-t border-subtle pt-2.5">
                <p className="text-xs font-medium text-text-primary">Rebuild this part</p>
                <Textarea
                  aria-label="What should change?"
                  placeholder="What should change?"
                  maxLength={2000}
                  value={rebuildAsk}
                  disabled={controlsDisabled || lockedSet.has(selectedZoneId)}
                  onChange={(e) => setRebuildAsk(e.target.value)}
                />
                {partProblem && (
                  <p role="alert" className="text-xs text-danger">{partProblem}</p>
                )}
                <div className="flex justify-end">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={controlsDisabled || lockedSet.has(selectedZoneId) || !rebuildAsk.trim()}
                  >
                    Rebuild
                  </Button>
                </div>
              </form>
            </div>
          )}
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
        </div>
        {status.kind === 'ready' && (views.length > 0 || hasStandIns) && (
          <div className="flex shrink-0 flex-col items-center gap-2 border-t border-subtle bg-surface px-4 py-3">
            {/* Keeps its height without a caption, so the picture does not change size while looking around. */}
            <div className="min-h-14 max-w-3xl text-center">
              {activeView && viewAbout[activeView] && (
                <>
                  <p className="text-sm font-medium text-text-primary">{viewAbout[activeView].label}</p>
                  {viewAbout[activeView].why && (
                    <p className="mt-0.5 text-xs text-text-secondary">{viewAbout[activeView].why}</p>
                  )}
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5">
              <div role="group" aria-label="Saved views" className="flex flex-wrap justify-center gap-1">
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
              </div>
              <div role="group" aria-label="Show" className="flex gap-1">
                {hasStandIns && (
                  <Button size="sm" variant={showPeople ? 'secondary' : 'quiet'} aria-pressed={showPeople} onClick={() => setShowPeople((prev) => !prev)}>
                    People
                  </Button>
                )}
                {!isDetailVersion && (
                  <Button size="sm" variant={showNames ? 'secondary' : 'quiet'} aria-pressed={showNames} onClick={() => setShowNames((prev) => !prev)}>
                    Names
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default PlaceViewer;
