import { isPhone } from '../../ui/usePhone';
import type { CameraOptics } from '../../../../../server/src/domain/previs/camera';
import type { PrevisRenderConfig } from '../../../../../server/src/domain/lightingRig';
import type { LightRig } from '../../../../../server/src/domain/scene';
import type { PrevisDetailLevel } from '../../../../../server/src/domain/previsDetail';
import type { RehearsalMove } from '../../../../../server/src/domain/rehearsalIntent';
import type { PrevisLayout } from '../../../../../server/src/services/previsLayout';
import { useCallback, useMemo, useRef, useEffect, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { acquirePlace, type AcquiredPlace } from '../../../utils/three/placeCache.js';
import { createPrevisPost } from '../../../utils/three/previsPost.js';
import {
  applyPrevisCutaways,
  applyRehearsalBlocking,
  updatePrevisSubjectMarkers,
  CameraSplineTrajectory,
  configurePrevisRenderer,
  createRehearsalTrajectory,
  disposePrevisRenderer,
  disposePrevisScene,
  setupPrevisScene,
  stagePlaceWithLight,
  updatePrevisPlaceLight,
} from '../../../utils/three/cameraSpline.js';

export interface PrevisViewport3DProps {
  blocking?: PrevisLayout;
  detailLevel?: PrevisDetailLevel;
  renderConfig?: PrevisRenderConfig;
  moveType?: RehearsalMove;
  shotType?: string;
  durationSec?: number;
  viewMode?: 'viewfinder' | 'god_view';
  isPlaying?: boolean;
  optics?: CameraOptics;
  aspectRatio?: string;
  lensLabel?: string;
  path?: import("../../../../../server/src/domain/previs/camera").CameraPath;
  cameraOffset?: [number, number, number];
  targetOffset?: [number, number, number];
  apertureLabel?: string;
  onUnavailable?: (value:boolean)=>void;
  names?: 'auto'|'all'|'hidden';
  hoveredObject?: number;
  selectedObject?: number;
  onSelectObject?: (index: number) => void;
  showOverlay?: boolean;
  showScrubber?: boolean;
  transformMode?: 'translate' | 'rotate' | 'scale';
  pathHandle?: [number, number, number];
  onMoveHandle?: (point: [number, number, number]) => void;
  onDrawPath?: (points: THREE.Vector3[]) => void;
  onBlockingChange?: (layout: PrevisLayout) => void;
  onProgress?: (progress0to1: number, currentSec: number) => void;
  /** Built 3D set to load and render around the shot's performers. */
  place?: { projectId: string; placeId: string; versionId: string };
  /** Light rig applied when staging in a 3D set. */
  placeLight?: LightRig;
  /** Fill the parent at the frame's aspect ratio instead of a small fixed-width frame. */
  fill?: boolean;
  /** Set with a new `id` to move the playhead to `sec`. */
  seek?: { sec: number; id: number };
  /** Called once when playback reaches the end. With it set, playback stops there instead of looping. */
  onEnded?: () => void;
}

function performerPoints(blocking: PrevisLayout | undefined): [number, number, number][] {
  if (!blocking?.objects.length) return [];
  const performers = blocking.objects.filter(
    (object) => object.kind === 'actor' || object.kind === 'bird' || object.kind === 'vehicle',
  );
  const targets = performers.length ? performers : blocking.objects;
  return targets.flatMap((object) => [
    object.position,
    ...(object.endPosition ? [object.endPosition] : []),
    ...(object.motion ?? []).map((mark) => mark.position),
  ]);
}

function performerOrbitCenter(blocking: PrevisLayout | undefined): THREE.Vector3 {
  const points = performerPoints(blocking);
  if (!points.length) return new THREE.Vector3(0, 1, 0);
  const box = new THREE.Box3();
  for (const point of points) box.expandByPoint(new THREE.Vector3(...point));
  return box.getCenter(new THREE.Vector3());
}

function performerOrbitRadius(blocking: PrevisLayout | undefined): number {
  const points = performerPoints(blocking);
  if (!points.length) return 4.8;
  const box = new THREE.Box3();
  for (const point of points) box.expandByPoint(new THREE.Vector3(...point));
  const size = box.getSize(new THREE.Vector3());
  return Math.max(4, Math.hypot(size.x, size.z) * 1.5);
}

export function PrevisViewport3D({
  blocking,
  detailLevel = 'blocking',
  renderConfig: renderConfigProp,
  moveType = 'static',
  durationSec = 3.5,
  shotType,
  viewMode = 'viewfinder',
  isPlaying = false,
  optics,
  aspectRatio = '2.39:1',
  lensLabel = '35mm Prime',
  path,
  cameraOffset,
  targetOffset,
  apertureLabel = 'f/2.8',
  names, hoveredObject, onUnavailable, selectedObject, onSelectObject, showOverlay = true,
  showScrubber = false,
  onProgress,
  onBlockingChange,
  transformMode = 'translate',
  onDrawPath,
  pathHandle,
  onMoveHandle,
  place,
  placeLight: placeLightProp,
  fill = false,
  seek: seekRequest,
  onEnded,
}: PrevisViewport3DProps) {
  // Callers build the config per render; rebuild the stage only when its content changes.
  const selectRef = useRef(onSelectObject);
  selectRef.current = onSelectObject;
  const renderConfigKey = renderConfigProp ? JSON.stringify(renderConfigProp) : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const renderConfig = useMemo(() => renderConfigProp, [renderConfigKey]);
  const placeLightKey = placeLightProp ? JSON.stringify(placeLightProp) : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const placeLight = useMemo(() => placeLightProp, [placeLightKey]);
  const placeLightRef = useRef(placeLight);
  placeLightRef.current = placeLight;
  const placeLightKeyRef = useRef(placeLightKey);
  placeLightKeyRef.current = placeLightKey;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const trajectoryRef = useRef<CameraSplineTrajectory | null>(null);
  const orbitRef = useRef<OrbitControls | null>(null);
  const transformHelperRef = useRef<THREE.Object3D | null>(null);
  const draggedRef = useRef<THREE.Object3D | undefined>(undefined);
  const postRef = useRef<ReturnType<typeof createPrevisPost>>(undefined);
  const moveHandle = useRef(onMoveHandle);
  moveHandle.current = onMoveHandle;
  const canEditBlocking = Boolean(onBlockingChange);
  // The playhead lives in a ref so playback renders without a React re-render per frame.
  const timeRef = useRef(0);
  const frameInputs = useRef({ staged: Boolean(place), blocking, viewMode, durationSec, onProgress, onBlockingChange, onEnded });
  frameInputs.current = { staged: Boolean(place), blocking, viewMode, durationSec, onProgress, onBlockingChange, onEnded };

  const aspectParts = aspectRatio.split(':').map(Number);
  const ratio = aspectParts[0] / aspectParts[1];
  const viewAspect = Number.isFinite(ratio) && ratio > 0 ? ratio : 16 / 9;
  const [currentSec, setCurrentSec] = useState(0);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(()=>onUnavailable?.(unavailable),[unavailable,onUnavailable]);

  const placeKey = place ? `${place.projectId}/${place.placeId}/${place.versionId}` : '';
  const [placeAttempt, setPlaceAttempt] = useState(0);
  const [placeState, setPlaceState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [loadedPlace, setLoadedPlace] = useState<{ key: string; place: AcquiredPlace } | null>(null);

  useEffect(() => {
    if (!place) {
      setPlaceState('idle');
      setLoadedPlace((prev) => {
        prev?.place.release();
        return null;
      });
      return;
    }
    const controller = new AbortController();
    let acquired: AcquiredPlace | undefined;
    setPlaceState('loading');
    void acquirePlace(place, { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) {
          result.release();
          return;
        }
        acquired = result;
        setLoadedPlace((prev) => {
          prev?.place.release();
          return { key: placeKey, place: result };
        });
        setPlaceState('ready');
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setLoadedPlace((prev) => {
          prev?.place.release();
          return null;
        });
        setPlaceState('error');
      });
    return () => {
      controller.abort();
      if (acquired) {
        acquired.release();
      }
    };
    // Only reload when the place identity or retry attempt changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeKey, placeAttempt]);

  const activePlace = loadedPlace && loadedPlace.key === placeKey ? loadedPlace.place : undefined;

  const captions = useRef<HTMLDivElement>(null);
  const refreshNames = useRef(()=>{});
  const renderFrame = useCallback(() => {
    const camera = cameraRef.current, scene = sceneRef.current, renderer = rendererRef.current;
    if (!camera || !scene || !renderer) return;
    const { viewMode: mode, durationSec: duration, staged, blocking: layout } = frameInputs.current;
    const sec = Math.min(duration, timeRef.current);
    let focus = 3;
    if (mode === 'viewfinder') {
      focus = trajectoryRef.current?.evaluate(sec, camera) ?? focus;
      // Close framings of small subjects (a sparrow at 40 cm) would clip against a fixed 10 cm near plane.
      // A head-mounted POV names its own near plane (centimetres from a nest wall).
      const near = trajectoryRef.current?.near ?? THREE.MathUtils.clamp(focus * 0.12, 0.01, 0.1);
      if (camera.near !== near) {
        camera.near = near;
        camera.updateProjectionMatrix();
      }
    } else if (orbitRef.current) {
      focus = camera.position.distanceTo(orbitRef.current.target);
    } else {
      // Keep the scripted orbit during playback.
      const angle = (sec / duration) * Math.PI * 0.4;
      const center = staged ? performerOrbitCenter(layout) : new THREE.Vector3(0, 1.0, 0);
      const radius = staged ? performerOrbitRadius(layout) : 4.8;
      camera.position.set(center.x + Math.sin(angle) * radius, center.y + 2.2, center.z + Math.cos(angle) * radius);
      camera.lookAt(center);
      focus = Math.hypot(radius, 2.2);
      camera.fov = 48;
      camera.updateProjectionMatrix();
    }
    applyRehearsalBlocking(scene, sec, duration, draggedRef.current);
    applyPrevisCutaways(scene, mode === 'viewfinder' ? camera : undefined, sec, duration);
    updatePrevisSubjectMarkers(scene, camera);
    if (postRef.current) postRef.current.render(focus);
    else renderer.render(scene, camera);
    refreshNames.current();
  }, []);

  const seek = useCallback((sec: number) => {
    timeRef.current = sec;
    setCurrentSec(sec);
    renderFrame();
    const { durationSec: duration, onProgress: report } = frameInputs.current;
    report?.(duration > 0 ? sec / duration : 0, sec);
  }, [renderFrame]);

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

    // It is drawn 960 wide whatever its size on the page, which is enough for the whole width of a phone.
    renderer.setPixelRatio(isPhone() ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    rendererRef.current = renderer;
    cameraRef.current = new THREE.PerspectiveCamera(42.5, 1, 0.1, 2000);

    return () => {
      renderer.setAnimationLoop(null);
      disposePrevisRenderer(renderer);
      rendererRef.current = null;
      cameraRef.current = null;
    };
  }, []);

  useEffect(() => {
    const width = Math.max(1, Math.round((fill ? 960 : 336) * Math.min(1, viewAspect)));
    const height = Math.max(1, Math.round(width / viewAspect));
    rendererRef.current?.setSize(width, height, false);
    postRef.current?.setSize(width, height);
    if (cameraRef.current) {
      cameraRef.current.aspect = width / height;
      cameraRef.current.updateProjectionMatrix();
    }
  }, [viewAspect, fill]);

  const nonPlaceRenderConfig = placeKey ? undefined : renderConfig;

  useEffect(() => {
    if (!rendererRef.current) return;
    if (placeKey && placeState === 'loading') return;
    const scene = new THREE.Scene();
    setupPrevisScene(
      scene,
      blocking,
      detailLevel,
      nonPlaceRenderConfig,
      activePlace ? { place: stagePlaceWithLight(activePlace, placeLightRef.current) } : undefined,
    );
    configurePrevisRenderer(rendererRef.current, scene);
    scene.userData.__appliedPlaceLight = placeLightKeyRef.current;
    sceneRef.current = scene;
    return () => {
      transformHelperRef.current?.removeFromParent();
      disposePrevisScene(scene);
      sceneRef.current = null;
    };
  }, [blocking, detailLevel, nonPlaceRenderConfig, activePlace, placeKey, placeState]);

  useEffect(() => {
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    if (!renderer || !scene || !activePlace || placeState === 'loading') return;
    if (!scene.userData.previsStagedInPlace) return;
    if (scene.userData.__appliedPlaceLight === placeLightKey) return;
    scene.userData.__appliedPlaceLight = placeLightKey;
    updatePrevisPlaceLight(scene, renderer, activePlace, placeLight);
    renderFrame();
  }, [placeLight, placeLightKey, activePlace, placeState, renderFrame]);

  useEffect(() => {
    trajectoryRef.current = createRehearsalTrajectory(moveType, durationSec, lensLabel, cameraOffset, targetOffset, shotType, blocking, viewAspect, optics, path);
  }, [moveType, durationSec, lensLabel, cameraOffset, targetOffset, shotType, blocking, viewAspect, optics, path]);

  useEffect(() => {
    const renderer = rendererRef.current, scene = sceneRef.current, camera = cameraRef.current;
    if (!renderer || !scene || !camera) return;
    const post = createPrevisPost(renderer, scene, camera, lensLabel, apertureLabel, optics);
    postRef.current = post;
    return () => {
      post?.dispose();
      postRef.current = undefined;
    };
  }, [blocking, detailLevel, lensLabel, apertureLabel, optics, activePlace, placeState]);

  useEffect(() => {
    const camera = cameraRef.current, canvas = canvasRef.current;
    if (!camera || !canvas || viewMode !== 'god_view' || isPlaying) return;
    // Read through the ref: moving a stand-in must not reset the view the user has orbited to.
    const layout = frameInputs.current.blocking;
    const target = placeKey ? performerOrbitCenter(layout) : new THREE.Vector3(0, 1, 0);
    const radius = placeKey ? performerOrbitRadius(layout) : 4.8;
    camera.position.set(target.x, target.y + (placeKey ? Math.max(2.2, radius * 0.65) : 2.2), target.z + radius);
    camera.fov = 48;
    camera.updateProjectionMatrix();
    const orbit = new OrbitControls(camera, canvas);
    orbit.target.copy(target);
    orbit.maxPolarAngle = Math.PI / 2;
    orbit.update();
    orbitRef.current = orbit;
    orbit.addEventListener('change', renderFrame);
    return () => {
      orbit.removeEventListener('change', renderFrame);
      orbit.dispose();
      orbitRef.current = null;
    };
  }, [isPlaying, viewMode, renderFrame, placeKey]);

  useEffect(() => {
    const orbit = orbitRef.current, scene = sceneRef.current, canvas = canvasRef.current;
    if (!orbit || !scene || !canvas || (!pathHandle && (!blocking || !canEditBlocking))) return;
    const camera = orbit.object as THREE.PerspectiveCamera;
    const transform = new TransformControls(camera, canvas);
    transform.setMode(transformMode);
    if (transformMode === 'rotate') transform.showX = transform.showZ = false;
    transform.setSpace('world');
    transform.showY = Boolean(pathHandle) || transformMode !== 'translate';
    transform.showXY = false;
    transform.showYZ = false;
    const helper = transform.getHelper();
    scene.add(helper);
    transformHelperRef.current = helper;

    const handle = new THREE.Object3D();
    if (pathHandle) {
      handle.position.set(...pathHandle);
      scene.add(handle);
      transform.attach(handle);
    }
    const roots = scene.children.filter(object => blocking?.objects.includes(object.userData.previsProxy));
    const selected = roots.find(root => selectedObject !== undefined && root.userData.previsProxy === blocking?.objects[selectedObject]);
    if (selected && !pathHandle) transform.attach(selected);
    const selectable = new Set(roots);
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const start = new THREE.Vector2();
    const dragStart = new THREE.Vector3();
    const startScale = new THREE.Vector3();
    let startYaw = 0;
    const onPointerDown = (event: PointerEvent) => start.set(event.clientX, event.clientY);
    const onPointerUp = (event: PointerEvent) => {
      if (pathHandle || event.button !== 0 || transform.dragging || start.distanceTo(pointer.set(event.clientX, event.clientY)) > 4) return;
      const rect = canvas.getBoundingClientRect();
      pointer.set(2 * (event.clientX - rect.left) / rect.width - 1, 1 - 2 * (event.clientY - rect.top) / rect.height);
      raycaster.setFromCamera(pointer, camera);
      let hit: THREE.Object3D | undefined = raycaster.intersectObjects(roots, true)[0]?.object;
      while (hit && !selectable.has(hit)) hit = hit.parent ?? undefined;
      if (hit) { transform.attach(hit); selectRef.current?.(blocking!.objects.indexOf(hit.userData.previsProxy)); }
      else transform.detach();
      renderFrame();
    };
    const onDragStart = () => {
      if (!transform.object) return;
      draggedRef.current = transform.object;
      dragStart.copy(transform.object.position);
      startScale.copy(transform.object.scale);
      startYaw = transform.object.rotation.y;
      orbit.enabled = false;
    };
    const onDragEnd = () => {
      const object = draggedRef.current;
      draggedRef.current = undefined;
      orbit.enabled = true;
      const change = frameInputs.current.onBlockingChange;
      if (object === handle) {
        if (!dragStart.equals(handle.position)) moveHandle.current?.(handle.position.toArray());
        return;
      }
      if (!blocking || !object || !change || (dragStart.equals(object.position) && startScale.equals(object.scale) && startYaw === object.rotation.y)) return;
      const progress = timeRef.current / Math.max(0.01, frameInputs.current.durationSec);
      change({
        ...blocking,
        objects: blocking.objects.map(proxy => {
          if (proxy.name !== object.name || proxy !== object.userData.previsProxy) return proxy;
          if (transformMode === 'scale') {
            const ratio = object.scale.clone().divide(startScale).toArray();
            return { ...proxy, size: proxy.size.map((n,i) => THREE.MathUtils.clamp(n * Math.abs(ratio[i]), 0.01, 600)) as typeof proxy.size };
          }
          if (transformMode === 'rotate') {
            const facingDeg = THREE.MathUtils.radToDeg(object.rotation.y) % 360;
            if (!proxy.motion) return { ...proxy, facingDeg };
            const nearest = proxy.motion.reduce((a,b) => Math.abs(a.at-progress) <= Math.abs(b.at-progress) ? a : b);
            return { ...proxy, motion: proxy.motion.map(m => m === nearest ? { ...m, facingDeg, lookAt: undefined } : m) };
          }
          // The dragged object sits at its interpolated pose for the playhead, so
          // apply the drag distance to the stored marks rather than its absolute position.
          const dx = object.position.x - dragStart.x, dz = object.position.z - dragStart.z;
          const move = ([x, y, z]: PrevisLayout['objects'][number]['position']): PrevisLayout['objects'][number]['position'] => [
            THREE.MathUtils.clamp(x + dx, -600, 600), y, THREE.MathUtils.clamp(z + dz, -600, 600),
          ];
          if (!proxy.motion) {
            return { ...proxy, position: move(proxy.position), ...(proxy.endPosition ? { endPosition: move(proxy.endPosition) } : {}) };
          }
          const nearest = proxy.motion.reduce((best, mark) => Math.abs(mark.at - progress) < Math.abs(best.at - progress) ? mark : best);
          return { ...proxy, motion: proxy.motion.map(mark => mark === nearest ? { ...mark, position: move(mark.position) } : mark) };
        }),
      });
    };
    const onPointerCancel = () => {
      if (!draggedRef.current) return;
      draggedRef.current = undefined;
      transform.reset();
      transform.pointerUp(null);
      transform.detach();
      orbit.enabled = true;
      renderFrame();
    };
    canvas.addEventListener('pointerdown', onPointerDown, true);
    canvas.addEventListener('pointerup', onPointerUp, true);
    canvas.addEventListener('pointercancel', onPointerCancel);
    transform.addEventListener('mouseDown', onDragStart);
    transform.addEventListener('mouseUp', onDragEnd);
    transform.addEventListener('objectChange', renderFrame);
    return () => {
      handle.removeFromParent();
      canvas.removeEventListener('pointerdown', onPointerDown, true);
      canvas.removeEventListener('pointerup', onPointerUp, true);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      transform.removeEventListener('mouseDown', onDragStart);
      transform.removeEventListener('mouseUp', onDragEnd);
      transform.removeEventListener('objectChange', renderFrame);
      draggedRef.current = undefined;
      orbit.enabled = true;
      scene.remove(helper);
      transformHelperRef.current = null;
      transform.dispose();
      if (orbitRef.current === orbit) canvas.style.touchAction = 'none';
    };
  }, [selectedObject, blocking, canEditBlocking, detailLevel, isPlaying, viewMode, renderFrame, transformMode, renderConfig, pathHandle]);

  // The path is an editor overlay only. Project the pointer onto the stage floor.
  const stroke = useRef<THREE.Vector3[]>([]);
  const [trace, setTrace] = useState('');
  const draw = (event: React.PointerEvent<HTMLDivElement>) => {
    const camera = cameraRef.current;
    if (!camera) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(2*x/rect.width-1, 1-2*y/rect.height), camera);
    const point = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),0), new THREE.Vector3());
    if (!point || point.length() > 600 || (stroke.current.at(-1)?.distanceTo(point) ?? 1) < 0.04) return;
    stroke.current.push(point);
    setTrace(old => old + ' ' + x + ',' + y);
  };
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || viewMode !== 'god_view' || !path?.keys.length) return;
    const geometry = new THREE.BufferGeometry().setFromPoints(path.keys.map(key => new THREE.Vector3(...key.position)));
    const material = new THREE.LineBasicMaterial({ color: 0xffb020, depthTest: false });
    const line = new THREE.Line(geometry, material);
    line.renderOrder = 100;
    scene.add(line);
    renderFrame();
    return () => { line.removeFromParent(); geometry.dispose(); material.dispose(); };
  }, [viewMode, path, blocking, detailLevel, renderConfig, renderFrame]);

  // Redraw the still frame whenever the scene, camera plan or view changes.
  useEffect(() => {
    renderFrame();
  }, [renderFrame, viewMode, durationSec, moveType, lensLabel, cameraOffset, targetOffset, shotType, blocking, detailLevel, renderConfig, viewAspect, optics, apertureLabel, path, isPlaying, canEditBlocking, pathHandle, transformMode, activePlace, placeState]);

  // Playback: advance the ref-held playhead inside the renderer's loop and only
  // push the HUD clock to React when its displayed tenth changes.
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || !isPlaying) return;
    let last: number | undefined;
    renderer.setAnimationLoop((now: number) => {
      const { durationSec: duration, onProgress: report, onEnded: ended } = frameInputs.current;
      const dt = last === undefined ? 0 : (now - last) / 1000;
      last = now;
      const next = timeRef.current + dt;
      if (next >= duration && ended) {
        timeRef.current = duration;
        renderFrame();
        report?.(1, duration);
        setCurrentSec(duration);
        renderer.setAnimationLoop(null);
        ended();
        return;
      }
      const bounded = next >= duration ? 0 : next;
      const shownBefore = Math.floor(timeRef.current * 10);
      timeRef.current = bounded;
      renderFrame();
      report?.(bounded / duration, bounded);
      if (Math.floor(bounded * 10) !== shownBefore) setCurrentSec(bounded);
    });
    return () => renderer.setAnimationLoop(null);
  }, [isPlaying, renderFrame]);

  useEffect(() => {
    if (seekRequest) seek(Math.min(Math.max(seekRequest.sec, 0), frameInputs.current.durationSec));
  }, [seekRequest, seek]);

  // DOM-only annotations keep exported frames and approval captures clean.
  useEffect(()=>{
    const layer=captions.current, canvas=canvasRef.current, camera=cameraRef.current, scene=sceneRef.current;
    const surface=canvas?.closest<HTMLElement>('[data-camera-surface]') ?? canvas;
    if (!names || names==='hidden' || isPlaying || !blocking || !surface || !canvas || !camera || !scene || !layer) return;
    const roots=scene.children.filter(o=>blocking.objects.includes(o.userData.previsProxy));
    const ray=new THREE.Raycaster();
    let hover=-1;
    const labels=roots.map(root=>{
      const index=blocking.objects.indexOf(root.userData.previsProxy);
      const object=blocking.objects[index];
      const name=document.createElement('span');
      name.textContent=object.name;
      name.className='absolute max-w-[90%] truncate rounded border px-1.5 py-0.5 text-xs shadow';
      const box=document.createElement('div');
      box.className='absolute rounded-md border border-amber-400 bg-amber-400/5';
      layer.append(box,name);
      return {root,index,object,name,box};
    });
    const update=()=>{
      const w=layer.clientWidth,h=layer.clientHeight;
      const placed:DOMRect[]=[];
      const priority=(i:number)=>i===hover || i===hoveredObject ? 2 : i===selectedObject ? 1 : 0;
      for(const {root,index,object,name,box} of labels.sort((a,b)=>priority(b.index)-priority(a.index))){
        const active=priority(index)>0;
        box.hidden=true;
        name.hidden=true;
        if(!root.visible || (!active && names==='auto' && (viewMode!=='god_view' || !['actor','prop','bird','vehicle'].includes(object.kind??'')))) continue;
        const pos=root.getWorldPosition(new THREE.Vector3());
        const projected=pos.clone().project(camera);
        if(Math.abs(projected.z)>1 || Math.abs(projected.x)>1 || Math.abs(projected.y)>1) continue;
        const x=(projected.x+1)*w/2,y=(1-projected.y)*h/2;
        const scale=h/(2*Math.tan(camera.fov*Math.PI/360)*Math.max(.01,pos.distanceTo(camera.position)));
        const bw=Math.max(20,object.size[0]*scale+8),bh=Math.max(20,object.size[1]*scale+8);
        if(active) {
          box.hidden=false;
          Object.assign(box.style,{left:x-bw/2+'px',top:y-bh/2+'px',width:bw+'px',height:bh+'px'});
        }
        name.hidden=false;
        name.style.background=active?'#ffb020':'#101010e6';
        name.style.color=active?'#151515':'white';
        name.style.borderColor=object.color;
        const width=name.offsetWidth,height=name.offsetHeight;
        const left=Math.max(2,Math.min(w-width-2,x-width/2));
        let top=Math.max(2,Math.min(h-height-2,y-bh/2-height-3));
        while(placed.some(r=>left<r.right+2 && left+width>r.left-2 && top<r.bottom+2 && top+height>r.top-2)) top+=height+3;
        if(top+height>h){name.hidden=true;continue;}
        placed.push(new DOMRect(left,top,width,height));
        name.style.left=left+'px';name.style.top=top+'px';
      }
    };
    const pick=(ev:MouseEvent)=>{
      const rect=canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(2*(ev.clientX-rect.left)/rect.width-1,1-2*(ev.clientY-rect.top)/rect.height),camera);
      let root:THREE.Object3D|null=ray.intersectObjects(roots,true)[0]?.object ?? null;
      while(root && !roots.includes(root)) root=root.parent;
      return root?.visible ? blocking.objects.indexOf(root.userData.previsProxy) : -1;
    };
    const move=(e:PointerEvent)=>{if(e.buttons)return;const next=pick(e);if(next!==hover){hover=next;update();}};
    const leave=()=>{hover=-1;update();};
    const focus=(e:MouseEvent)=>{
      const root=labels.find(item=>item.index===pick(e))?.root;
      const orbit=orbitRef.current;
      if(!root || !orbit)return;
      const offset=camera.position.clone().sub(orbit.target).setLength(Math.max(1,Math.max(...root.userData.previsProxy.size)*2));
      root.getWorldPosition(orbit.target);
      camera.position.copy(orbit.target).add(offset);orbit.update();
    };
    refreshNames.current=update;
    const observer=new ResizeObserver(update);observer.observe(layer);
    surface.addEventListener('pointermove',move);
    surface.addEventListener('pointerleave',leave);
    canvas.addEventListener('dblclick',focus);
    update();
    return ()=>{observer.disconnect();layer.replaceChildren();refreshNames.current=()=>{};
      surface.removeEventListener('pointermove',move);surface.removeEventListener('pointerleave',leave);canvas.removeEventListener('dblclick',focus);};
  },[names,hoveredObject,selectedObject,isPlaying,blocking,viewMode,detailLevel,renderConfig]);
  const frame = (
      <div style={fill ? { aspectRatio: viewAspect, width: `min(100cqw, calc(100cqh * ${viewAspect}))` } : { aspectRatio: viewAspect }}
        className={`relative mx-auto overflow-hidden bg-zinc-950 group/viewport shadow-inner ${fill ? 'rounded-lg border border-subtle' : 'w-full max-w-sm rounded-xl border border-amber-500/20'}`}>
        <canvas
          ref={canvasRef}
          className="nodrag w-full h-full block cursor-crosshair"
        />

        <div ref={captions} aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden"/>
        {onDrawPath && <div className="absolute inset-0 touch-none cursor-crosshair" aria-label="Draw camera path"
          onPointerDown={e => {
            e.currentTarget.setPointerCapture(e.pointerId);
            stroke.current = [];
            setTrace('');
            draw(e);
          }}
          onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) draw(e); }}
          onPointerCancel={() => setTrace('')}
          onPointerUp={e => {
            draw(e);
            if (stroke.current.length > 1) onDrawPath(stroke.current);
            setTrace('');
          }}>
          <svg className="pointer-events-none size-full"><polyline points={trace} fill="none" stroke="#ffb020" strokeWidth="3" /></svg>
        </div>}
        {unavailable && <p role="status" className="absolute inset-0 grid place-items-center p-3 text-center text-xs text-zinc-300">3D viewport unavailable. Enable WebGL to view the rehearsal.</p>}
        {placeState === 'loading' && (
          <p role="status" className="pointer-events-none absolute left-2 top-2 rounded bg-black/75 px-2 py-1 text-xs text-white">
            Loading 3D set…
          </p>
        )}
        {placeState === 'error' && (
          <div role="alert" className="absolute left-2 top-2 flex items-center gap-2 rounded bg-black/80 px-2.5 py-1.5 text-xs text-white">
            <span>The 3D set could not be loaded.</span>
            <button type="button" className="underline" onClick={() => setPlaceAttempt((n) => n + 1)}>
              Try again
            </button>
          </div>
        )}

        {/* Optical Viewfinder or God View Telemetry Overlay */}
        {showOverlay && (
          <div className="absolute inset-0 pointer-events-none p-2.5 flex flex-col justify-between font-mono text-xs select-none">
            {/* Top telemetry bar */}
            {!fill && <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 whitespace-nowrap bg-black/70 backdrop-blur-md px-2 py-0.5 rounded-full border border-amber-400/30 text-amber-300">
                <span className={`w-1.5 h-1.5 rounded-full ${isPlaying ? 'bg-red-500 animate-pulse' : 'bg-amber-400'}`} />
                <span className="font-bold tracking-wider uppercase">
                  {viewMode === 'viewfinder' ? 'Camera' : 'Stage'}
                </span>
                <span className="text-zinc-400">·</span>
                {viewAspect >= 1 && !path && <span className="text-zinc-300 font-bold">{lensLabel}</span>}
                {viewAspect >= 1 && <span className="text-amber-400/80">{apertureLabel}</span>}
              </div>

              <div className="bg-black/70 backdrop-blur-md px-2 py-0.5 rounded-full border border-white/10 text-zinc-300 font-bold">
                {currentSec.toFixed(2)}s / {durationSec.toFixed(2)}s
              </div>
            </div>}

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
            {!fill && <div className="flex items-center justify-between">
              <span className="bg-black/70 backdrop-blur-md px-2 py-0.5 rounded-full border border-white/10 text-zinc-400">
                {aspectRatio}
              </span>

              <span className="bg-amber-950/80 backdrop-blur-md px-2 py-0.5 rounded-full border border-amber-400/40 text-amber-300 font-bold tracking-wider uppercase">
                {path ? 'Custom path' : moveType.replace('_', ' ')}
              </span>
            </div>}
          </div>
        )}
      </div>
  );
  if (fill) return <div className="grid h-full min-h-0 w-full place-items-center" style={{ containerType: 'size' }}>{frame}</div>;
  return (
    <div className="space-y-2">
      {frame}
      {showScrubber && <label className="flex items-center gap-3 text-xs tabular-nums text-text-secondary">
        <span className="sr-only">Rehearsal playhead</span>
        <span aria-hidden="true">{Math.min(currentSec, durationSec).toFixed(2)}s</span>
        <input type="range" min={0} max={durationSec} step="0.01"
          value={Math.min(currentSec, durationSec)} onChange={event => seek(Number(event.target.value))}
          className="min-w-0 flex-1 accent-current" />
        <span aria-hidden="true">{durationSec.toFixed(2)}s</span>
      </label>}
    </div>
  );
}
