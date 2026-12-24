import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  PLACE_BOOKMARK_MAX,
  placeFiles,
  placeFov,
  placeFovToMm,
  zoneFile,
  type BuiltPlace,
  type PlaceBookmark,
} from '../../../../server/src/domain/builtPlace';
import {
  verticalFov,
  verticalFovToFocalLengthMm,
  type CameraOptics,
} from '../../../../server/src/domain/previs/camera';
import { relightPlace, type PlaceEnvironment } from '../../../../server/src/domain/placeLight';
import type { LightRig } from '../../../../server/src/domain/scene';
import { stagePlaceWithLight } from '../../utils/three/cameraSpline';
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
import { Button, Dialog, DialogContent, DialogTitle, Input, Textarea } from '../ui';
import { fetchGzipZone, findZoneRootForObject, formatPartName, formatViewName, isClickNotDrag } from './placeModel';
import {
  atHeight,
  canvasFov,
  frameRect,
  lookBy,
  stepBy,
  type ScoutPose,
  type Vec3,
} from './scoutCamera';
import { createBoxNames, createStandInManager, type StandInManager } from './standIns';

export type ScoutMode = 'orbit' | 'walk' | 'fly';

export interface PlaceViewerShot {
  label: string;
  aspect: number;
  optics: CameraOptics;
  start: ScoutPose;
  people: PlaceStandInPose[];
  playheadSec: number;
  lightRig?: LightRig;
  disabled?: boolean;
  onUse: (pose: ScoutPose, how: 'replace' | 'key') => void;
}

export interface PlaceViewerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  place: BuiltPlace;
  activeJobPhase?: string | null;
  busy?: boolean;
  onRebuildPart?: (zoneId: string, ask: string) => Promise<{ ok: boolean; message?: string }>;
  onSetLocked?: (locked: string[]) => Promise<{ ok: boolean; message?: string }>;
  shot?: PlaceViewerShot;
  onSaveBookmarks?: (bookmarks: PlaceBookmark[]) => Promise<{ ok: boolean; message?: string }>;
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

const LENS_PRESETS = [18, 24, 35, 50, 85] as const;
const MOVE_KEYS = new Set(['w', 's', 'a', 'd', 'e', 'q']);

function clampCoord(v: number): number {
  return Math.max(-600, Math.min(600, Number(v.toFixed(4))));
}

function clampVec3(v: Vec3): Vec3 {
  return [clampCoord(v[0]), clampCoord(v[1]), clampCoord(v[2])];
}

function isEditableElement(el: Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

function findGroundY(
  raycaster: THREE.Raycaster,
  x: number,
  fromY: number,
  z: number,
  roots: THREE.Object3D[],
): number | null {
  if (roots.length === 0) return null;
  raycaster.set(new THREE.Vector3(x, fromY, z), new THREE.Vector3(0, -1, 0));
  const hits = raycaster.intersectObjects(roots, true);
  const normal = new THREE.Vector3();
  const instanceMatrix = new THREE.Matrix4();
  for (const hit of hits) {
    if (!hit.face) continue;
    normal.copy(hit.face.normal);
    if (hit.instanceId !== undefined && hit.object instanceof THREE.InstancedMesh) {
      hit.object.getMatrixAt(hit.instanceId, instanceMatrix);
      normal.transformDirection(instanceMatrix);
    }
    normal.transformDirection(hit.object.matrixWorld);
    if (normal.y > 0.5) return hit.point.y;
  }
  return null;
}

/** Orbiting stays above the horizon, except for a view that already looks up from below its target: that must not move. */
function allowPose(controls: OrbitControls, pose: ScoutPose) {
  const [x, y, z] = pose.position.map((v, i) => v - pose.target[i]);
  controls.maxPolarAngle = Math.max(Math.PI / 2, Math.atan2(Math.hypot(x, z), y) + 1e-4);
}

function nextBookmarkId(existing: readonly PlaceBookmark[]): string {
  const used = new Set(existing.map((b) => b.id));
  for (let i = 1; i <= 1000; i += 1) {
    const candidate = `view_${Date.now().toString(36)}_${i}`;
    if (!used.has(candidate)) return candidate;
  }
  return `view_${Date.now().toString(36)}`;
}

function nextBookmarkName(existing: readonly PlaceBookmark[]): string {
  const used = new Set(existing.map((b) => b.name));
  let n = existing.length + 1;
  while (used.has(`View ${n}`)) n += 1;
  return `View ${n}`;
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
  shot,
  onSaveBookmarks,
}: PlaceViewerProps) {
  // The dialog adds its content after this component's first effects, so loading waits for the element itself.
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [status, setStatus] = useState<ViewerStatus>({ kind: 'loading', loaded: 0, total: 0 });
  const [views, setViews] = useState<SavedView[]>([]);
  const [activeView, setActiveView] = useState<string | null>(null);
  const [activeBookmarkId, setActiveBookmarkId] = useState<string | null>(null);
  const [standInView, setStandInView] = useState<string | null>(null);
  const [showPeople, setShowPeople] = useState(true);
  const [showNames, setShowNames] = useState(true);
  const [hasStandIns, setHasStandIns] = useState(false);
  const [viewAbout, setViewAbout] = useState<Record<string, PlaceViewAbout>>({});
  const [attempt, setAttempt] = useState(0);
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [rebuildAsk, setRebuildAsk] = useState('');
  const [partProblem, setPartProblem] = useState<string | null>(null);

  const [mode, setMode] = useState<ScoutMode>(() => (shot ? 'fly' : 'orbit'));
  const [showGuide, setShowGuide] = useState<boolean>(() => Boolean(shot));
  const [lensInput, setLensInput] = useState<string>('35');
  const [heightInput, setHeightInput] = useState<string>('1.7');

  const [renamingBookmarkId, setRenamingBookmarkId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [bookmarkError, setBookmarkError] = useState<string | null>(null);
  const [savingBookmarks, setSavingBookmarks] = useState(false);

  const shotPeople = shot?.people;
  const guideAspect = shot ? shot.aspect : 16 / 9;

  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const mmRef = useRef(35);
  const poseRef = useRef<ScoutPose>(
    shot?.start ?? { position: [0, 1.7, 5], target: [0, 1.7, 0], fov: placeFov(35, 16 / 9) },
  );
  const groundYRef = useRef(0);
  const renderNowRef = useRef<() => void>(() => {});
  const glideFrameRef = useRef<number | null>(null);
  const keyLoopRef = useRef<number | null>(null);
  const lastKeyTickRef = useRef<number>(0);
  const heldKeysRef = useRef<Set<string>>(new Set());
  const programmaticRef = useRef(false);
  const standInManagerRef = useRef<StandInManager | null>(null);
  const standInsScoutsRef = useRef<Record<string, PlaceStandInPose[]>>({});
  const sceneRef = useRef<THREE.Scene | null>(null);
  const zoneRootsRef = useRef<Map<string, THREE.Object3D>>(new Map());
  const boxNamesRef = useRef<THREE.Group | null>(null);
  const boxHelperRef = useRef<THREE.Box3Helper | null>(null);
  const lensFieldRef = useRef<HTMLInputElement>(null);
  const heightFieldRef = useRef<HTMLInputElement>(null);
  const groundRaycasterRef = useRef(new THREE.Raycaster());
  const savedCameraRef = useRef<{
    placeId: string;
    pose: ScoutPose;
    mm: number;
    mode: ScoutMode;
    activeView: string | null;
    activeBookmarkId: string | null;
    standInView: string | null;
  } | null>(null);

  /** What is on screen now, for effects that outlive the render that started them. */
  const latestRef = useRef({
    activeView,
    activeBookmarkId,
    standInView,
    showPeople,
    showNames,
    mode,
    showGuide,
    guideAspect,
    shot,
  });
  latestRef.current = {
    activeView,
    activeBookmarkId,
    standInView,
    showPeople,
    showNames,
    mode,
    showGuide,
    guideAspect,
    shot,
  };

  const currentVersion = place.versions.find((v) => v.id === place.versionId);
  const isDetailVersion = currentVersion?.kind === 'detail';
  const isJobRunning = Boolean(activeJobPhase);
  const controlsDisabled = busy || isJobRunning;
  const lockedSet = new Set(place.locked ?? []);
  const bookmarks = place.bookmarks ?? [];

  const stillSrc = mediaUrl(projectId, placeFiles(place.id, place.versionId).still);

  const fovToMm = (fovDeg: number, aspect: number): number => {
    const activeShot = latestRef.current.shot;
    if (activeShot) {
      return verticalFovToFocalLengthMm(fovDeg, activeShot.optics.gate.heightMm, activeShot.optics.projection);
    }
    return placeFovToMm(fovDeg, aspect);
  };

  const mmToFov = (mm: number, aspect: number): number => {
    const activeShot = latestRef.current.shot;
    if (activeShot) {
      return verticalFov(mm, activeShot.optics);
    }
    return placeFov(mm, aspect);
  };

  const showHeight = (pose: ScoutPose) => {
    if (document.activeElement === heightFieldRef.current) return;
    const h = Math.max(0.05, Math.min(60, pose.position[1] - groundYRef.current));
    setHeightInput(h.toFixed(2).replace(/\.?0+$/, ''));
  };

  const syncLensAndHeightInputs = (pose: ScoutPose) => {
    const cam = cameraRef.current;
    const aspect = latestRef.current.showGuide
      ? latestRef.current.guideAspect
      : (cam?.aspect ?? latestRef.current.guideAspect);
    const mm = fovToMm(pose.fov, aspect);
    mmRef.current = mm;
    // A field being typed in keeps its text, or "1.5" could never get past "1.".
    if (document.activeElement !== lensFieldRef.current) setLensInput(String(Math.round(mm * 10) / 10));
    showHeight(pose);
  };

  const applyCameraFov = (cam: THREE.PerspectiveCamera, frameFov: number) => {
    if (latestRef.current.showGuide) {
      cam.fov = canvasFov(frameFov, latestRef.current.guideAspect, cam.aspect, 0.9);
    } else {
      cam.fov = frameFov;
    }
    cam.updateProjectionMatrix();
  };

  const applyPose = (pose: ScoutPose, updateHeightGround = false) => {
    poseRef.current = pose;
    const cam = cameraRef.current;
    const controls = controlsRef.current;
    if (!cam || !controls) return;
    cam.position.set(...pose.position);
    if (latestRef.current.mode === 'orbit') {
      controls.target.set(...pose.target);
      allowPose(controls, pose);
      programmaticRef.current = true;
      controls.update();
      programmaticRef.current = false;
    } else {
      cam.lookAt(...pose.target);
      cam.updateMatrixWorld();
    }
    applyCameraFov(cam, pose.fov);
    if (updateHeightGround) {
      const hit = findGroundY(
        groundRaycasterRef.current,
        pose.position[0],
        pose.position[1] + 0.5,
        pose.position[2],
        [...zoneRootsRef.current.values()],
      );
      groundYRef.current = hit ?? 0;
    }
    syncLensAndHeightInputs(pose);
    renderNowRef.current();
  };

  useEffect(() => {
    if (!open || !stage) return;
    // A canvas whose context was released can never draw again, so every run gets its own.
    const canvas = document.createElement('canvas');
    canvas.tabIndex = 0;
    canvas.className =
      'absolute inset-0 size-full focus:outline-2 focus:outline-offset-[-2px] focus:outline-focus';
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
    const heldKeys = heldKeysRef.current;

    const prevCamera =
      savedCameraRef.current && savedCameraRef.current.placeId === place.id
        ? savedCameraRef.current
        : null;
    if (!prevCamera) {
      setActiveView(null);
      setActiveBookmarkId(null);
      setStandInView(null);
      setSelectedZoneId(null);
    }
    setHasStandIns(Boolean(latestRef.current.shot && latestRef.current.shot.people.length > 0));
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
    controls.enabled = latestRef.current.mode === 'orbit';
    controlsRef.current = controls;

    const renderNow = () => {
      renderer.render(scene, camera);
    };
    renderNowRef.current = renderNow;

    const syncSize = () => {
      const rect = stage.getBoundingClientRect();
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      setStageSize({ width, height });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height, false);
      const aspect = width / height;
      camera.aspect = aspect;
      if (!latestRef.current.shot && !latestRef.current.showGuide) {
        poseRef.current = {
          ...poseRef.current,
          fov: placeFov(mmRef.current, aspect),
        };
      }
      applyCameraFov(camera, poseRef.current.fov);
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
      if (!programmaticRef.current) {
        setActiveView(null);
        setActiveBookmarkId(null);
      }
      if (latestRef.current.mode === 'orbit') {
        poseRef.current = {
          position: camera.position.toArray() as Vec3,
          target: controls.target.toArray() as Vec3,
          fov: poseRef.current.fov,
        };
        const hit = findGroundY(
          groundRaycasterRef.current,
          poseRef.current.position[0],
          poseRef.current.position[1] + 0.5,
          poseRef.current.position[2],
          [...zoneRootsRef.current.values()],
        );
        groundYRef.current = hit ?? 0;
        showHeight(poseRef.current);
      }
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
    let lookDrag: { x: number; y: number } | null = null;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      canvas.focus({ preventScroll: true });
      pointerDown = { x: e.clientX, y: e.clientY };
      if (latestRef.current.mode !== 'orbit') {
        if (glideFrameRef.current !== null) {
          cancelAnimationFrame(glideFrameRef.current);
          glideFrameRef.current = null;
        }
        lookDrag = { x: e.clientX, y: e.clientY };
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if pointer capture is unavailable
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!lookDrag || latestRef.current.mode === 'orbit') return;
      const dx = e.clientX - lookDrag.x;
      const dy = e.clientY - lookDrag.y;
      lookDrag = { x: e.clientX, y: e.clientY };
      if (dx === 0 && dy === 0) return;
      setActiveView(null);
      setActiveBookmarkId(null);
      const next = lookBy(poseRef.current, dx, dy);
      applyPose(next, false);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (lookDrag) {
        lookDrag = null;
        try {
          if (canvas.hasPointerCapture(e.pointerId)) {
            canvas.releasePointerCapture(e.pointerId);
          }
        } catch {
          // Ignore
        }
      }
      if (e.button !== 0 || !pointerDown) return;
      const down = pointerDown;
      pointerDown = null;
      if (latestRef.current.mode !== 'orbit') return;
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

    const onPointerCancel = () => {
      lookDrag = null;
      pointerDown = null;
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerCancel);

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

        const activeShot = latestRef.current.shot;
        const placeEnv = activeShot
          ? relightPlace((manifest.environment ?? {}) as PlaceEnvironment, activeShot.lightRig)
          : manifest.environment;
        disposeEnv = applyPlaceEnvironment(scene, renderer, placeEnv);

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
        if (activeShot) {
          stagePlaceWithLight({ root: loaded.root, environment: manifest.environment }, activeShot.lightRig);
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

        setHasStandIns(
          activeShot ? activeShot.people.length > 0 : Boolean(manifest.views?.standIns),
        );

        if (prevCamera) {
          mmRef.current = prevCamera.mm;
          setMode(prevCamera.mode);
          controls.enabled = prevCamera.mode === 'orbit';
          setActiveView(prevCamera.activeView);
          setActiveBookmarkId(prevCamera.activeBookmarkId);
          const viewKey = prevCamera.standInView ?? savedViews[0]?.key ?? null;
          setStandInView(viewKey);
          if (activeShot) {
            standInManager.update(activeShot.people, latestRef.current.showPeople);
          } else {
            standInManager.update(viewKey ? (standInScouts[viewKey] ?? []) : [], latestRef.current.showPeople);
          }
          applyPose(prevCamera.pose, true);
        } else if (activeShot) {
          setActiveView(null);
          setActiveBookmarkId(null);
          setStandInView(null);
          standInManager.update(activeShot.people, latestRef.current.showPeople);
          applyPose(activeShot.start, true);
        } else {
          const first = savedViews[0];
          if (first) {
            mmRef.current = first.camera.mm;
            setActiveView(first.key);
            setActiveBookmarkId(null);
            setStandInView(first.key);
            standInManager.update(standInScouts[first.key] ?? [], latestRef.current.showPeople);
            const rect = stage.getBoundingClientRect();
            const aspect = Math.max(1, rect.width) / Math.max(1, rect.height);
            const fovAspect = latestRef.current.showGuide ? latestRef.current.guideAspect : aspect;
            applyPose(
              {
                position: [...first.camera.position],
                target: [...first.camera.target],
                fov: placeFov(first.camera.mm, fovAspect),
              },
              true,
            );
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
          pose: poseRef.current,
          mm: mmRef.current,
          mode: latestRef.current.mode,
          activeView: latestRef.current.activeView,
          activeBookmarkId: latestRef.current.activeBookmarkId,
          standInView: latestRef.current.standInView,
        };
      }
      controller.abort();
      if (glideFrameRef.current !== null) {
        cancelAnimationFrame(glideFrameRef.current);
        glideFrameRef.current = null;
      }
      if (keyLoopRef.current !== null) {
        cancelAnimationFrame(keyLoopRef.current);
        keyLoopRef.current = null;
      }
      heldKeys.clear();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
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

  // Update controls.enabled when mode changes, without moving the camera.
  useEffect(() => {
    const controls = controlsRef.current;
    const camera = cameraRef.current;
    if (!controls || !camera) return;
    controls.enabled = mode === 'orbit';
    if (mode === 'orbit') {
      controls.target.set(...poseRef.current.target);
      allowPose(controls, poseRef.current);
      programmaticRef.current = true;
      controls.update();
      programmaticRef.current = false;
      renderNowRef.current();
    } else if (mode === 'walk') {
      const hit = findGroundY(
        groundRaycasterRef.current,
        poseRef.current.position[0],
        poseRef.current.position[1] + 0.5,
        poseRef.current.position[2],
        [...zoneRootsRef.current.values()],
      );
      groundYRef.current = hit ?? groundYRef.current;
      showHeight(poseRef.current);
    }
    if (mode === 'orbit') {
      heldKeysRef.current.clear();
      if (keyLoopRef.current !== null) {
        cancelAnimationFrame(keyLoopRef.current);
        keyLoopRef.current = null;
      }
    }
  }, [mode]);

  // Update camera FOV when frame guide is toggled.
  useEffect(() => {
    const camera = cameraRef.current;
    if (!camera) return;
    if (!shot) {
      const aspect = showGuide ? guideAspect : camera.aspect;
      poseRef.current = { ...poseRef.current, fov: placeFov(mmRef.current, aspect) };
    }
    applyCameraFov(camera, poseRef.current.fov);
    renderNowRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showGuide, guideAspect]);

  // Keyboard movement loop for Walk and Fly modes.
  useEffect(() => {
    if (!open || status.kind !== 'ready') {
      heldKeysRef.current.clear();
      if (keyLoopRef.current !== null) {
        cancelAnimationFrame(keyLoopRef.current);
        keyLoopRef.current = null;
      }
      return;
    }

    const hasMoveKey = () => {
      for (const k of heldKeysRef.current) {
        if (MOVE_KEYS.has(k)) return true;
      }
      return false;
    };

    const tick = (now: number) => {
      if (!hasMoveKey() || latestRef.current.mode === 'orbit') {
        keyLoopRef.current = null;
        return;
      }
      const dtSec = lastKeyTickRef.current > 0 ? (now - lastKeyTickRef.current) / 1000 : 1 / 60;
      lastKeyTickRef.current = now;

      const activeMode = latestRef.current.mode;
      if (activeMode === 'walk') {
        const walkHeight = Math.max(0.05, poseRef.current.position[1] - groundYRef.current);
        const stepped = stepBy(poseRef.current, heldKeysRef.current, dtSec, 'walk');
        const hitY = findGroundY(
          groundRaycasterRef.current,
          stepped.position[0],
          groundYRef.current + walkHeight + 0.5,
          stepped.position[2],
          [...zoneRootsRef.current.values()],
        );
        if (hitY !== null && hitY <= groundYRef.current + 0.6) {
          groundYRef.current = hitY;
        }
        const finalPose = atHeight(stepped, groundYRef.current, walkHeight);
        applyPose(finalPose, false);
      } else if (activeMode === 'fly') {
        const stepped = stepBy(poseRef.current, heldKeysRef.current, dtSec, 'fly');
        applyPose(stepped, true);
      }

      setActiveView(null);
      setActiveBookmarkId(null);
      keyLoopRef.current = requestAnimationFrame(tick);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (latestRef.current.mode === 'orbit') return;
      if (e.ctrlKey || e.metaKey) return;
      if (isEditableElement(document.activeElement)) return;
      const lower = e.key.toLowerCase();
      if (lower === 'shift') {
        heldKeysRef.current.add('Shift');
        return;
      }
      if (!MOVE_KEYS.has(lower)) return;
      e.preventDefault();
      if (glideFrameRef.current !== null) {
        cancelAnimationFrame(glideFrameRef.current);
        glideFrameRef.current = null;
      }
      heldKeysRef.current.add(lower);
      if (keyLoopRef.current === null) {
        lastKeyTickRef.current = performance.now();
        keyLoopRef.current = requestAnimationFrame(tick);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const lower = e.key.toLowerCase();
      if (lower === 'shift') {
        heldKeysRef.current.delete('Shift');
        return;
      }
      heldKeysRef.current.delete(lower);
      if (!hasMoveKey() && keyLoopRef.current !== null) {
        cancelAnimationFrame(keyLoopRef.current);
        keyLoopRef.current = null;
      }
    };

    const clearKeys = () => {
      heldKeysRef.current.clear();
      if (keyLoopRef.current !== null) {
        cancelAnimationFrame(keyLoopRef.current);
        keyLoopRef.current = null;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearKeys);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearKeys);
      clearKeys();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, status.kind]);

  useEffect(() => {
    if (!open) {
      savedCameraRef.current = null;
      setSelectedZoneId(null);
      setRenamingBookmarkId(null);
      setBookmarkError(null);
      setMode(shot ? 'fly' : 'orbit');
      setShowGuide(Boolean(shot));
    }
  }, [open, shot]);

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
    if (shotPeople) {
      manager.update(shotPeople, showPeople);
    } else {
      const poses = standInView ? (standInsScoutsRef.current[standInView] ?? []) : [];
      manager.update(poses, showPeople);
    }
    renderNowRef.current();
  }, [standInView, showPeople, shotPeople]);

  useEffect(() => {
    if (boxNamesRef.current) boxNamesRef.current.visible = showNames;
    renderNowRef.current();
  }, [showNames]);

  const glideToPose = (endPose: ScoutPose, endMm: number) => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;

    if (glideFrameRef.current !== null) {
      cancelAnimationFrame(glideFrameRef.current);
      glideFrameRef.current = null;
    }

    const reducedMotion =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      mmRef.current = endMm;
      applyPose(endPose, true);
      return;
    }

    const startPos = new THREE.Vector3(...poseRef.current.position);
    const endPos = new THREE.Vector3(...endPose.position);
    const startTarget = new THREE.Vector3(...poseRef.current.target);
    const endTarget = new THREE.Vector3(...endPose.target);
    const startFov = poseRef.current.fov;
    const endFov = endPose.fov;
    const startMm = mmRef.current;
    const durationMs = 350;
    const startTime = performance.now();

    const step = (now: number) => {
      const raw = Math.min(1, (now - startTime) / durationMs);
      const t = 1 - (1 - raw) ** 3;
      const pos = startPos.clone().lerp(endPos, t);
      const tgt = startTarget.clone().lerp(endTarget, t);
      const fov = startFov + (endFov - startFov) * t;
      mmRef.current = startMm + (endMm - startMm) * t;
      applyPose(
        {
          position: [pos.x, pos.y, pos.z],
          target: [tgt.x, tgt.y, tgt.z],
          fov,
        },
        raw >= 1,
      );
      if (raw < 1) {
        glideFrameRef.current = requestAnimationFrame(step);
      } else {
        glideFrameRef.current = null;
      }
    };
    glideFrameRef.current = requestAnimationFrame(step);
  };

  const moveToView = (view: SavedView) => {
    setActiveView(view.key);
    setActiveBookmarkId(null);
    if (!shot) setStandInView(view.key);

    const cam = cameraRef.current;
    const aspect = showGuide ? guideAspect : (cam?.aspect ?? guideAspect);
    const endFov = placeFov(view.camera.mm, aspect);
    const endMm = fovToMm(endFov, aspect);
    glideToPose(
      {
        position: [...view.camera.position],
        target: [...view.camera.target],
        fov: endFov,
      },
      endMm,
    );
  };

  const moveToBookmark = (bm: PlaceBookmark) => {
    setActiveView(null);
    setActiveBookmarkId(bm.id);
    const cam = cameraRef.current;
    const aspect = showGuide ? guideAspect : (cam?.aspect ?? guideAspect);
    const endFov = placeFov(bm.mm, aspect);
    const endMm = fovToMm(endFov, aspect);
    glideToPose(
      {
        position: [...bm.position],
        target: [...bm.target],
        fov: endFov,
      },
      endMm,
    );
  };

  const setLensMm = (mm: number) => {
    const clamped = Math.max(8, Math.min(300, mm));
    mmRef.current = clamped;
    const cam = cameraRef.current;
    const aspect = showGuide ? guideAspect : (cam?.aspect ?? guideAspect);
    const nextFov = mmToFov(clamped, aspect);
    setActiveView(null);
    setActiveBookmarkId(null);
    applyPose({ ...poseRef.current, fov: nextFov }, false);
  };

  const setHeightM = (h: number) => {
    const clamped = Math.max(0.05, Math.min(60, h));
    setActiveView(null);
    setActiveBookmarkId(null);
    const next = atHeight(poseRef.current, groundYRef.current, clamped);
    applyPose(next, false);
  };

  const handleSaveBookmark = async () => {
    if (!onSaveBookmarks || controlsDisabled || savingBookmarks) return;
    if (bookmarks.length >= PLACE_BOOKMARK_MAX) {
      setBookmarkError(`You can save at most ${PLACE_BOOKMARK_MAX} views.`);
      return;
    }
    setBookmarkError(null);
    const cam = cameraRef.current;
    const aspect = showGuide ? guideAspect : (cam?.aspect ?? guideAspect);
    const mm = Math.max(8, Math.min(300, placeFovToMm(poseRef.current.fov, aspect)));
    const newBookmark: PlaceBookmark = {
      id: nextBookmarkId(bookmarks),
      name: nextBookmarkName(bookmarks),
      position: clampVec3(poseRef.current.position),
      target: clampVec3(poseRef.current.target),
      mm,
    };
    setSavingBookmarks(true);
    const res = await onSaveBookmarks([...bookmarks, newBookmark]);
    setSavingBookmarks(false);
    if (res.ok) {
      setActiveView(null);
      setActiveBookmarkId(newBookmark.id);
      setRenamingBookmarkId(newBookmark.id);
      setRenameText(newBookmark.name);
    } else {
      setBookmarkError(res.message ?? 'Could not save view.');
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveBookmarks || !renamingBookmarkId || savingBookmarks) return;
    const trimmed = renameText.trim();
    if (!trimmed) {
      setBookmarkError('Enter a name.');
      return;
    }
    setBookmarkError(null);
    const next = bookmarks.map((b) => (b.id === renamingBookmarkId ? { ...b, name: trimmed } : b));
    setSavingBookmarks(true);
    const res = await onSaveBookmarks(next);
    setSavingBookmarks(false);
    if (res.ok) {
      setRenamingBookmarkId(null);
    } else {
      setBookmarkError(res.message ?? 'Could not rename view.');
    }
  };

  const handleDeleteBookmark = async (id: string) => {
    if (!onSaveBookmarks || controlsDisabled || savingBookmarks) return;
    setBookmarkError(null);
    const next = bookmarks.filter((b) => b.id !== id);
    setSavingBookmarks(true);
    const res = await onSaveBookmarks(next);
    setSavingBookmarks(false);
    if (res.ok) {
      if (activeBookmarkId === id) setActiveBookmarkId(null);
      if (renamingBookmarkId === id) setRenamingBookmarkId(null);
    } else {
      setBookmarkError(res.message ?? 'Could not delete view.');
    }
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

  const guideRect =
    showGuide && stageSize.width > 0 && stageSize.height > 0
      ? frameRect(guideAspect, stageSize.width, stageSize.height, 0.9)
      : null;

  const activeLensRounded = Math.round(mmRef.current);
  const activeBookmark = bookmarks.find((b) => b.id === activeBookmarkId);
  const shotActionDisabled = Boolean(shot?.disabled || controlsDisabled);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onEscapeKeyDown={(e) => {
          if (renamingBookmarkId) {
            e.preventDefault();
            setRenamingBookmarkId(null);
            setBookmarkError(null);
            return;
          }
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
          {status.kind === 'ready' && guideRect && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-0">
              <div
                className="absolute left-0 right-0 top-0 bg-app/65"
                style={{ height: guideRect.top }}
              />
              <div
                className="absolute bottom-0 left-0 right-0 bg-app/65"
                style={{ top: guideRect.top + guideRect.height }}
              />
              <div
                className="absolute left-0 bg-app/65"
                style={{ top: guideRect.top, width: guideRect.left, height: guideRect.height }}
              />
              <div
                className="absolute right-0 bg-app/65"
                style={{
                  top: guideRect.top,
                  left: guideRect.left + guideRect.width,
                  height: guideRect.height,
                }}
              />
              <div
                className="absolute border border-text-primary/40"
                style={{
                  left: guideRect.left,
                  top: guideRect.top,
                  width: guideRect.width,
                  height: guideRect.height,
                }}
              />
            </div>
          )}
          <div className="pointer-events-none absolute left-4 top-3 flex items-center gap-2">
            <div className="rounded-md bg-surface px-3 py-1.5 text-sm font-medium text-text-primary">
              {place.name}
            </div>
            {shot && (
              <div className="rounded-md border border-subtle bg-surface px-3 py-1.5 text-xs text-text-secondary">
                {shot.label}
              </div>
            )}
            {activeJobPhase && (
              <div role="status" className="rounded-md border border-subtle bg-surface px-3 py-1.5 text-xs text-text-secondary shadow-dialog">
                {activeJobPhase}
              </div>
            )}
          </div>
          {status.kind === 'ready' && isDetailVersion && mode === 'orbit' && selectedZoneId && (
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
        {status.kind === 'ready' && (
          <div className="flex shrink-0 flex-col gap-2 border-t border-subtle bg-surface px-4 py-3">
            {/* Keeps its height without a caption, so the picture does not change size while looking around. */}
            {!shot && (views.length > 0 || hasStandIns) && (
              <div className="mx-auto min-h-10 max-w-3xl text-center">
                {activeView && viewAbout[activeView] && (
                  <>
                    <p className="text-sm font-medium text-text-primary">{viewAbout[activeView].label}</p>
                    {viewAbout[activeView].why && (
                      <p className="mt-0.5 text-xs text-text-secondary">{viewAbout[activeView].why}</p>
                    )}
                  </>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <div role="group" aria-label="Move" className="flex gap-1">
                  {(['orbit', 'walk', 'fly'] as const).map((m) => (
                    <Button
                      key={m}
                      size="sm"
                      variant={mode === m ? 'primary' : 'quiet'}
                      aria-pressed={mode === m}
                      onClick={() => setMode(m)}
                    >
                      {m === 'orbit' ? 'Orbit' : m === 'walk' ? 'Walk' : 'Fly'}
                    </Button>
                  ))}
                </div>
                <div role="group" aria-label="Lens" className="flex items-center gap-1">
                  {LENS_PRESETS.map((mm) => (
                    <Button
                      key={mm}
                      size="sm"
                      variant={activeLensRounded === mm ? 'secondary' : 'quiet'}
                      aria-pressed={activeLensRounded === mm}
                      onClick={() => setLensMm(mm)}
                    >
                      {mm}
                    </Button>
                  ))}
                  <label className="ml-1 flex items-center gap-1 text-xs text-text-secondary">
                    <span className="sr-only">Focal length (mm)</span>
                    <Input
                      type="number"
                      ref={lensFieldRef}
                      aria-label="Focal length (mm)"
                      onBlur={() => setLensInput(String(Math.round(mmRef.current * 10) / 10))}
                      min={8}
                      max={300}
                      step={1}
                      value={lensInput}
                      onChange={(e) => {
                        setLensInput(e.target.value);
                        const v = e.target.valueAsNumber;
                        if (Number.isFinite(v) && v >= 8 && v <= 300) {
                          setLensMm(v);
                        }
                      }}
                      className="h-7 w-16 px-2 text-xs tabular-nums"
                    />
                    <span>mm</span>
                  </label>
                </div>
                <label className="flex items-center gap-1 text-xs text-text-secondary">
                  <span>Height</span>
                  <Input
                    type="number"
                    ref={heightFieldRef}
                    aria-label="Height (m)"
                    onBlur={() => {
                      const h = Math.max(0.05, Math.min(60, poseRef.current.position[1] - groundYRef.current));
                      setHeightInput(h.toFixed(2).replace(/\.?0+$/, ''));
                    }}
                    min={0.05}
                    max={60}
                    step={0.1}
                    value={heightInput}
                    onChange={(e) => {
                      setHeightInput(e.target.value);
                      const v = e.target.valueAsNumber;
                      if (Number.isFinite(v) && v >= 0.05 && v <= 60) {
                        setHeightM(v);
                      }
                    }}
                    className="h-7 w-16 px-2 text-xs tabular-nums"
                  />
                  <span>m</span>
                </label>
                <div role="group" aria-label="Show" className="flex gap-1">
                  <Button
                    size="sm"
                    variant={showGuide ? 'secondary' : 'quiet'}
                    aria-pressed={showGuide}
                    onClick={() => setShowGuide((prev) => !prev)}
                  >
                    Frame
                  </Button>
                  {hasStandIns && (
                    <Button
                      size="sm"
                      variant={showPeople ? 'secondary' : 'quiet'}
                      aria-pressed={showPeople}
                      onClick={() => setShowPeople((prev) => !prev)}
                    >
                      People
                    </Button>
                  )}
                  {!isDetailVersion && (
                    <Button
                      size="sm"
                      variant={showNames ? 'secondary' : 'quiet'}
                      aria-pressed={showNames}
                      onClick={() => setShowNames((prev) => !prev)}
                    >
                      Names
                    </Button>
                  )}
                </div>
              </div>
              {shot && (
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={shotActionDisabled}
                    onClick={() => {
                      shot.onUse(poseRef.current, 'key');
                      onOpenChange(false);
                    }}
                  >
                    Add key at {shot.playheadSec.toFixed(2)} s
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={shotActionDisabled}
                    onClick={() => {
                      shot.onUse(poseRef.current, 'replace');
                      onOpenChange(false);
                    }}
                  >
                    Use as shot camera
                  </Button>
                </div>
              )}
            </div>
            {(views.length > 0 || bookmarks.length > 0 || onSaveBookmarks) && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div role="group" aria-label="Saved views" className="flex flex-wrap items-center gap-1">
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
                  {bookmarks.map((bm) => (
                    <Button
                      key={bm.id}
                      size="sm"
                      variant={activeBookmarkId === bm.id ? 'primary' : 'quiet'}
                      aria-pressed={activeBookmarkId === bm.id}
                      onClick={() => moveToBookmark(bm)}
                    >
                      {bm.name}
                    </Button>
                  ))}
                  {onSaveBookmarks && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={controlsDisabled || savingBookmarks}
                      onClick={() => void handleSaveBookmark()}
                    >
                      Save view
                    </Button>
                  )}
                  {activeBookmark && onSaveBookmarks && renamingBookmarkId !== activeBookmark.id && (
                    <>
                      <Button
                        size="sm"
                        variant="quiet"
                        disabled={controlsDisabled || savingBookmarks}
                        onClick={() => {
                          setBookmarkError(null);
                          setRenamingBookmarkId(activeBookmark.id);
                          setRenameText(activeBookmark.name);
                        }}
                      >
                        Rename
                      </Button>
                      <Button
                        size="sm"
                        variant="quiet"
                        disabled={controlsDisabled || savingBookmarks}
                        onClick={() => void handleDeleteBookmark(activeBookmark.id)}
                      >
                        Delete
                      </Button>
                    </>
                  )}
                  {renamingBookmarkId && (
                    <form onSubmit={(e) => void handleRenameSubmit(e)} className="ml-1 flex items-center gap-1">
                      <Input
                        type="text"
                        aria-label="View name"
                        autoFocus
                        maxLength={80}
                        value={renameText}
                        disabled={savingBookmarks}
                        onChange={(e) => setRenameText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            e.stopPropagation();
                            setRenamingBookmarkId(null);
                            setBookmarkError(null);
                          }
                        }}
                        className="h-7 w-36 px-2 text-xs"
                      />
                      <Button type="submit" size="sm" variant="secondary" disabled={savingBookmarks}>
                        Save
                      </Button>
                    </form>
                  )}
                </div>
                {bookmarkError && (
                  <p role="alert" className="text-xs text-danger">
                    {bookmarkError}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default PlaceViewer;
