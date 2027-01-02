import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import type { PrevisRenderConfig } from '../../../../../../../server/src/domain/lightingRig';
import type { PlacePlan } from '../../../../../../../server/src/domain/placePlan';
import type { CameraPath } from '../../../../../../../server/src/domain/previs/camera';
import type { PrevisDetailLevel } from '../../../../../../../server/src/domain/previsDetail';
import type { LightRig } from '../../../../../../../server/src/domain/scene';
import type { PrevisLayout } from '../../../../../../../server/src/services/previsLayout';
import {
  applyPrevisCutaways,
  applyRehearsalBlocking,
  CameraSplineTrajectory,
  configurePrevisRenderer,
  disposePrevisRenderer,
  disposePrevisScene,
  setupPrevisScene,
  stagePlaceWithLight,
  updatePrevisPlaceLight,
  updatePrevisSubjectMarkers,
} from '../../../../../utils/three/cameraSpline.js';
import { createPrevisProxy, isSharedPrevisGeometry } from '../../../../../utils/three/previsAppearance.js';
import { acquirePlace, type AcquiredPlace } from '../../../../../utils/three/placeCache.js';
import { isPhone } from '../../../../ui/usePhone';
import {
  buildSnapKey,
  computePictureViewport,
  fadedSetObjectIds,
  objectIdFromChain,
  parseSelectionId,
  selectionIdForObject,
  shadowNeedsUpdate,
  SnapCache,
  targetPixelRatio,
  viewPresetPose,
  whatToDraw,
  type StageDragChange,
  type StageDrawReason,
  type StageHandleMode,
  type StagePictureDrag,
  type StagePictureWheel,
  type StageSelectionId,
  type StageViewPreset,
} from './stageLogic';

export interface SetStageCallbacks {
  onSelect?: (id: StageSelectionId | undefined) => void;
  onDrag?: (change: StageDragChange) => void;
  onDrop?: (change: StageDragChange) => void;
  onPictureDrag?: (drag: StagePictureDrag) => void;
  onPictureWheel?: (wheel: StagePictureWheel) => void;
  onProgress?: (progress0to1: number, currentSec: number) => void;
  onEnded?: () => void;
  onPlaceState?: (state: 'idle' | 'loading' | 'ready' | 'error') => void;
  onUnavailable?: (unavailable: boolean) => void;
}

export interface SetStageState {
  shotKey: string;
  blocking?: PrevisLayout;
  detailLevel: PrevisDetailLevel;
  renderConfig?: PrevisRenderConfig;
  place?: { projectId: string; placeId: string; versionId: string };
  placeLight?: LightRig;
  placePlan?: PlacePlan;
  trajectory: CameraSplineTrajectory;
  path?: CameraPath;
  durationSec: number;
  aspectRatio: string;
  swapped: boolean;
  selected?: StageSelectionId;
  handleMode: StageHandleMode;
  names: 'auto' | 'all' | 'hidden';
  isPlaying: boolean;
}

export interface SnapVariant {
  key: string;
  trajectory?: CameraSplineTrajectory;
  object?: PrevisLayout['objects'][number];
  light?: LightRig;
  /** Whose eyes it sees through, who is left out of it. `null`: nobody, although the camera in use sees through somebody's. */
  rider?: string | null;
}

export interface SnapOptions {
  width?: number;
  signal?: AbortSignal;
  /** No URL: this one could not be drawn. */
  onReady: (key: string, dataUrl: string | undefined) => void;
}

class MaterialFader {
  private readonly clones = new WeakMap<THREE.Material, THREE.Material>();
  private readonly owned = new Set<THREE.Material>();
  private readonly swapped: Array<{ mesh: THREE.Mesh; original: THREE.Material | THREE.Material[] }> = [];

  private fadeCopy(mat: THREE.Material): THREE.Material {
    let copy = this.clones.get(mat);
    if (!copy) {
      copy = mat.clone();
      copy.transparent = true;
      copy.opacity = 0.12;
      copy.depthWrite = false;
      copy.needsUpdate = true;
      this.clones.set(mat, copy);
      this.owned.add(copy);
    }
    return copy;
  }

  apply(root: THREE.Object3D | undefined, fadedIds: ReadonlySet<string>): void {
    this.restore();
    if (!root || fadedIds.size === 0) return;
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.material) return;
      const id = objectIdFromChain(obj);
      if (!id || !fadedIds.has(id)) return;
      const original = obj.material;
      this.swapped.push({ mesh: obj, original });
      obj.material = Array.isArray(original)
        ? original.map((m) => this.fadeCopy(m))
        : this.fadeCopy(original);
    });
  }

  restore(): void {
    for (const { mesh, original } of this.swapped) {
      mesh.material = original;
    }
    this.swapped.length = 0;
  }

  dispose(): void {
    this.restore();
    for (const mat of this.owned) mat.dispose();
    this.owned.clear();
  }
}

function parseAspect(aspectRatio: string): number {
  const [w, h] = aspectRatio.split(':').map(Number);
  const ratio = w / h;
  return Number.isFinite(ratio) && ratio > 0 ? ratio : 16 / 9;
}

function sceneSubjectBox(blocking: PrevisLayout | undefined, camera?: readonly [number, number, number]): { center: THREE.Vector3; radius: number } {
  const objects = blocking?.objects ?? [];
  const performers = objects.filter((o) => o.kind === 'actor' || o.kind === 'bird' || o.kind === 'vehicle');
  const targets = performers.length ? performers : objects;
  if (!targets.length) return { center: new THREE.Vector3(0, 1, 0), radius: 4.5 };
  const box = new THREE.Box3();
  for (const obj of targets) {
    box.expandByPoint(new THREE.Vector3(...obj.position));
    if (obj.endPosition) box.expandByPoint(new THREE.Vector3(...obj.endPosition));
    for (const mark of obj.motion ?? []) box.expandByPoint(new THREE.Vector3(...mark.position));
  }
  // The camera belongs in the view too, unless it stands so far off that nobody else could be seen.
  const eye = camera && new THREE.Vector3(...camera);
  if (eye && box.distanceToPoint(eye) < 8) box.expandByPoint(eye);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  return { center, radius: Math.max(3.5, Math.hypot(size.x, size.y, size.z) * 1.4) };
}

function wrapDeg(deg: number): number {
  const v = ((deg + 180) % 360 + 360) % 360 - 180;
  return Math.abs(v) < 1e-4 ? 0 : v;
}

export class SetStage {
  private readonly mainCanvas: HTMLCanvasElement;
  private smallCanvas: HTMLCanvasElement | null = null;
  private namesLayer: HTMLDivElement | null = null;
  private readonly callbacks: SetStageCallbacks;

  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private readonly viewerCamera = new THREE.PerspectiveCamera(42, 1, 0.05, 2000);
  private readonly shotCamera = new THREE.PerspectiveCamera(42.5, 16 / 9, 0.1, 2000);

  private orbit: OrbitControls | null = null;
  private transform: TransformControls | null = null;
  private readonly handleDummy = new THREE.Object3D();
  private attachedSetCanvas: HTMLCanvasElement | null = null;
  private attachedPictureCanvas: HTMLCanvasElement | null = null;

  private readonly setOnly = new THREE.Group();
  private camBody!: THREE.Group;
  private aimMesh!: THREE.Mesh;
  private coneLines!: THREE.LineSegments;
  private sightLine!: THREE.LineSegments;
  private trailLine!: THREE.Line;
  private trailPoints!: THREE.Points;
  private halo!: THREE.BoxHelper;
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];

  private readonly fader = new MaterialFader();
  private lastFadedIds = new Set<string>();
  private readonly snapCaches = new Map<string, SnapCache>();
  private snapOffscreen: HTMLCanvasElement | null = null;
  private snapWaiters: Array<() => void> = [];

  private state: SetStageState | null = null;
  private timeSec = 0;
  private mainSize = { width: 1, height: 1 };
  private smallSize = { width: 0, height: 0 };

  private placeKey = '';
  private placeAttempt = 0;
  private placeState: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
  private placeAbort: AbortController | null = null;
  private acquiredPlace: { key: string; place: AcquiredPlace } | null = null;
  private lastSceneSignature = '';
  private lastLightSignature = '';

  private rafId: number | null = null;
  private playLastMs: number | undefined;
  private pendingReason: StageDrawReason | null = null;
  private pendingShadow = false;
  private interactive = false;
  private sharpTimer: number | undefined;
  private contextLost = false;
  private disposed = false;

  private dragState: {
    id: StageSelectionId;
    mode: StageHandleMode;
    startPos: THREE.Vector3;
    startQuat: THREE.Quaternion;
    startEuler: THREE.Euler;
    startCameraPos: THREE.Vector3;
    startTargetPos: THREE.Vector3;
    draggedObj?: THREE.Object3D;
    lastChange: StageDragChange;
  } | null = null;

  private liveCameraOverride: { position: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private hasInitialViewerPose = false;
  /** What the viewer goes around. It outlives the controls, which are made anew whenever the set changes its canvas. */
  private readonly viewerTarget = new THREE.Vector3(0, 1, 0);
  private rider: THREE.Object3D | undefined;

  private resizeObserver: ResizeObserver | null = null;
  private setPointerStart: THREE.Vector2 | null = null;
  private pictureDragLast: { x: number; y: number } | null = null;
  private readonly raycaster = new THREE.Raycaster();
  private nameLabels = new Map<string, HTMLSpanElement>();

  constructor(mainCanvas: HTMLCanvasElement, callbacks: SetStageCallbacks = {}) {
    this.mainCanvas = mainCanvas;
    this.callbacks = callbacks;
    this.initRenderer();
    this.initSetOnlyObjects();
    this.bindLifecycle();
  }

  private initRenderer(): void {
    try {
      const renderer = new THREE.WebGLRenderer({ canvas: this.mainCanvas, antialias: true, alpha: false });
      renderer.autoClear = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.setPixelRatio(targetPixelRatio({ interactive: false, isPhone: isPhone(), devicePixelRatio: window.devicePixelRatio || 1 }));
      this.renderer = renderer;
      this.callbacks.onUnavailable?.(false);
    } catch {
      this.renderer = null;
      this.callbacks.onUnavailable?.(true);
    }
  }

  private initSetOnlyObjects(): void {
    const camGroup = new THREE.Group();
    const boxGeo = new THREE.BoxGeometry(0.16, 0.16, 0.26);
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.4 });
    const body = new THREE.Mesh(boxGeo, bodyMat);
    body.position.set(0, 0, 0.14);
    camGroup.add(body);

    const lensGeo = new THREE.CylinderGeometry(0.055, 0.07, 0.1, 20);
    const lensMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.3, metalness: 0.4 });
    const lens = new THREE.Mesh(lensGeo, lensMat);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0, 0, -0.04);
    camGroup.add(lens);

    const reelGeo = new THREE.CylinderGeometry(0.065, 0.065, 0.05, 20);
    const reelMat = new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.4 });
    for (const z of [0.07, 0.21]) {
      const reel = new THREE.Mesh(reelGeo, reelMat);
      reel.rotation.z = Math.PI / 2;
      reel.position.set(0, 0.14, z);
      camGroup.add(reel);
    }
    camGroup.traverse((child) => {
      child.userData.stageId = 'camera';
    });
    this.camBody = camGroup;

    const coneGeo = new THREE.BufferGeometry();
    coneGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(8 * 6), 3));
    const coneMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 });
    this.coneLines = new THREE.LineSegments(coneGeo, coneMat);
    this.coneLines.frustumCulled = false;
    this.coneLines.raycast = () => {};

    const sightGeo = new THREE.BufferGeometry();
    sightGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    const sightMat = new THREE.LineBasicMaterial({ color: 0xffd479, transparent: true, opacity: 0.8 });
    this.sightLine = new THREE.LineSegments(sightGeo, sightMat);
    this.sightLine.frustumCulled = false;
    this.sightLine.raycast = () => {};

    const aimGeo = new THREE.SphereGeometry(0.055, 16, 12);
    const aimMat = new THREE.MeshBasicMaterial({ color: 0xffd479, depthTest: false });
    this.aimMesh = new THREE.Mesh(aimGeo, aimMat);
    this.aimMesh.renderOrder = 5;
    this.aimMesh.userData.stageId = 'target';

    const trailGeo = new THREE.BufferGeometry();
    const trailMat = new THREE.LineBasicMaterial({ color: 0xffd479, transparent: true, opacity: 0.9 });
    this.trailLine = new THREE.Line(trailGeo, trailMat);
    this.trailLine.frustumCulled = false;
    this.trailLine.raycast = () => {};

    const ptsMat = new THREE.PointsMaterial({ color: 0xffd479, size: 6, sizeAttenuation: false });
    this.trailPoints = new THREE.Points(trailGeo, ptsMat);
    this.trailPoints.frustumCulled = false;
    this.trailPoints.raycast = () => {};

    this.halo = new THREE.BoxHelper(new THREE.Object3D(), 0xffffff);
    this.halo.raycast = () => {};
    this.halo.visible = false;

    this.ownedGeometries.push(boxGeo, lensGeo, reelGeo, coneGeo, sightGeo, aimGeo, trailGeo);
    this.ownedMaterials.push(bodyMat, lensMat, reelMat, coneMat, sightMat, aimMat, trailMat, ptsMat, this.halo.material as THREE.Material);
    this.setOnly.add(this.camBody, this.coneLines, this.sightLine, this.aimMesh, this.trailLine, this.trailPoints, this.halo);
  }

  private bindLifecycle(): void {
    this.mainCanvas.addEventListener('webglcontextlost', this.onContextLost);
    this.mainCanvas.addEventListener('webglcontextrestored', this.onContextRestored);
    this.resizeObserver = new ResizeObserver(() => this.measureSizes());
    this.resizeObserver.observe(this.mainCanvas);
    window.addEventListener('keydown', this.onWindowKeyDown);
    this.measureSizes();
  }

  private onContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  };

  private onContextRestored = (): void => {
    this.contextLost = false;
    this.rebuildScene(true);
    this.scheduleDraw('init');
  };

  private measureSizes(): void {
    const mr = this.mainCanvas.getBoundingClientRect();
    const mw = Math.max(1, Math.round(mr.width));
    const mh = Math.max(1, Math.round(mr.height));
    let changed = false;
    if (mw !== this.mainSize.width || mh !== this.mainSize.height) {
      this.mainSize = { width: mw, height: mh };
      this.renderer?.setSize(mw, mh, false);
      this.viewerCamera.aspect = mw / mh;
      this.viewerCamera.updateProjectionMatrix();
      changed = true;
    }
    if (this.smallCanvas) {
      const sr = this.smallCanvas.getBoundingClientRect();
      const sw = Math.max(0, Math.round(sr.width));
      const sh = Math.max(0, Math.round(sr.height));
      if (sw !== this.smallSize.width || sh !== this.smallSize.height) {
        this.smallSize = { width: sw, height: sh };
        changed = true;
      }
    } else if (this.smallSize.width !== 0 || this.smallSize.height !== 0) {
      this.smallSize = { width: 0, height: 0 };
      changed = true;
    }
    if (changed) this.scheduleDraw('resize');
  }

  setSmallCanvas(canvas: HTMLCanvasElement | null): void {
    if (this.smallCanvas === canvas) return;
    if (this.smallCanvas) this.resizeObserver?.unobserve(this.smallCanvas);
    this.smallCanvas = canvas;
    if (canvas) this.resizeObserver?.observe(canvas);
    this.syncInputTargets();
    this.measureSizes();
    this.scheduleDraw('resize');
  }

  setNamesLayer(el: HTMLDivElement | null): void {
    if (this.namesLayer === el) return;
    if (this.namesLayer) this.namesLayer.replaceChildren();
    this.nameLabels.clear();
    this.namesLayer = el;
    this.updateNamesOverlay();
  }

  retryPlace(): void {
    if (!this.state?.place) return;
    this.placeAttempt += 1;
    this.loadPlace(this.state.place);
  }

  private loadPlace(place: { projectId: string; placeId: string; versionId: string } | undefined): void {
    const nextKey = place ? `${place.projectId}/${place.placeId}/${place.versionId}` : '';
    if (nextKey === this.placeKey && this.placeState !== 'error' && this.placeAttempt === 0) return;

    this.placeAbort?.abort();
    this.placeAbort = null;
    this.placeKey = nextKey;

    if (!place) {
      this.acquiredPlace?.place.release();
      this.acquiredPlace = null;
      this.setPlaceState('idle');
      this.rebuildScene();
      return;
    }

    const controller = new AbortController();
    this.placeAbort = controller;
    this.setPlaceState('loading');
    void acquirePlace(place, { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted || this.disposed) {
          result.release();
          return;
        }
        this.acquiredPlace?.place.release();
        this.acquiredPlace = { key: nextKey, place: result };
        this.setPlaceState('ready');
        this.rebuildScene();
        this.scheduleDraw('scene');
      })
      .catch(() => {
        if (controller.signal.aborted || this.disposed) return;
        this.acquiredPlace?.place.release();
        this.acquiredPlace = null;
        this.setPlaceState('error');
        this.rebuildScene();
        this.scheduleDraw('scene');
      });
  }

  private setPlaceState(next: 'idle' | 'loading' | 'ready' | 'error'): void {
    if (this.placeState === next) return;
    this.placeState = next;
    this.callbacks.onPlaceState?.(next);
  }

  update(next: SetStageState): void {
    if (this.disposed) return;
    const prev = this.state;
    this.state = next;

    if (!this.hasInitialViewerPose) {
      this.hasInitialViewerPose = true;
      const { center, radius } = sceneSubjectBox(next.blocking, next.trajectory.keyframes[0]?.position);
      const pose = viewPresetPose('corner', [center.x, center.y, center.z], radius);
      this.viewerCamera.position.set(...pose.position);
      this.viewerCamera.lookAt(...pose.target);
      this.viewerTarget.set(...pose.target);
      this.orbit?.update();
    }

    const nextPlaceKey = next.place ? `${next.place.projectId}/${next.place.placeId}/${next.place.versionId}` : '';
    if (nextPlaceKey !== this.placeKey) {
      this.placeAttempt = 0;
      this.loadPlace(next.place);
    }

    const sceneSig = this.sceneSignature(next);
    const lightSig = JSON.stringify(next.placeLight ?? null);

    let reason: StageDrawReason | null = null;
    if (sceneSig !== this.lastSceneSignature) {
      this.rebuildScene();
      reason = 'scene';
    } else if (lightSig !== this.lastLightSignature && this.acquiredPlace?.place && this.scene.userData.previsStagedInPlace && this.renderer) {
      this.lastLightSignature = lightSig;
      updatePrevisPlaceLight(this.scene, this.renderer, this.acquiredPlace.place, next.placeLight);
      reason = 'scene';
    }

    if (prev?.swapped !== next.swapped) {
      this.syncInputTargets();
      reason = reason ?? 'resize';
    }

    if (prev?.selected !== next.selected || prev?.handleMode !== next.handleMode) {
      this.syncTransformAttachment();
      reason = reason ?? 'viewer';
    }

    if (prev?.trajectory !== next.trajectory || prev?.path !== next.path || prev?.aspectRatio !== next.aspectRatio || prev?.durationSec !== next.durationSec) {
      this.updateTrailGeometry();
      reason = reason ?? 'camera';
    }

    if (prev?.isPlaying !== next.isPlaying) {
      if (next.isPlaying) {
        this.playLastMs = undefined;
        this.setInteractive(true);
        reason = reason ?? 'time';
      } else {
        this.playLastMs = undefined;
        this.releaseInteractiveSoon();
      }
    }

    // The plan of the set says which walls may be seen through, and arrives after the set itself.
    if (prev?.placePlan !== next.placePlan) reason = reason ?? (next.swapped ? 'resize' : 'viewer');

    if (reason || !prev) {
      this.scheduleDraw(reason ?? 'init');
    } else if (prev.names !== next.names) {
      this.updateNamesOverlay();
    }
  }

  /** Everything the scene is built from. Of the camera only whom it rides on and whom it names: turning it builds nothing anew. */
  private sceneSignature({ blocking, detailLevel, place, renderConfig }: SetStageState): string {
    return JSON.stringify({
      objects: blocking?.objects ?? null,
      camera: [blocking?.camera?.mount, blocking?.camera?.subjects],
      detailLevel,
      renderConfig: place ? null : (renderConfig ?? null),
      placeKey: this.acquiredPlace?.key ?? '',
    });
  }

  seek(sec: number): void {
    const duration = Math.max(0.01, this.state?.durationSec ?? 3);
    this.timeSec = THREE.MathUtils.clamp(sec, 0, duration);
    this.scheduleDraw('time');
  }

  viewFrom(preset: StageViewPreset): void {
    const { center, radius } = sceneSubjectBox(this.state?.blocking, this.state?.trajectory.keyframes[0]?.position);
    const pose = viewPresetPose(preset, [center.x, center.y, center.z], radius);
    this.viewerCamera.position.set(...pose.position);
    if (this.orbit) {
      this.viewerTarget.set(...pose.target);
      this.orbit.update();
    } else {
      this.viewerCamera.lookAt(...pose.target);
    }
    this.scheduleDraw('viewer');
  }

  goTo(id: StageSelectionId): void {
    const targetObj = this.findObjectForSelection(id);
    if (!targetObj) return;
    const box = new THREE.Box3().setFromObject(targetObj);
    const center = box.isEmpty() ? targetObj.getWorldPosition(new THREE.Vector3()) : box.getCenter(new THREE.Vector3());
    const size = box.isEmpty() ? new THREE.Vector3(1, 1, 1) : box.getSize(new THREE.Vector3());
    const dist = Math.max(1.2, Math.max(size.x, size.y, size.z) * 2.4);
    const currentTarget = this.viewerTarget;
    const offset = this.viewerCamera.position.clone().sub(currentTarget);
    if (offset.lengthSq() < 1e-5) offset.set(1, 0.7, 1);
    offset.setLength(dist);
    this.viewerCamera.position.copy(center).add(offset);
    if (this.orbit) {
      this.viewerTarget.copy(center);
      this.orbit.update();
    } else {
      this.viewerCamera.lookAt(center);
    }
    this.scheduleDraw('viewer');
  }

  /** Looks at the set from where somebody looked before. */
  setViewerPose(pose: { position: readonly [number, number, number]; target: readonly [number, number, number] }): void {
    this.hasInitialViewerPose = true;
    this.viewerCamera.position.set(...pose.position);
    this.viewerCamera.lookAt(...pose.target);
    this.viewerTarget.set(...pose.target);
    this.orbit?.update();
    this.scheduleDraw('viewer');
  }

  viewerPose(): { position: [number, number, number]; target: [number, number, number] } {
    const pos = this.viewerCamera.position;
    const target = this.viewerTarget;
    return {
      position: [pos.x, pos.y, pos.z],
      target: [target.x, target.y, target.z],
    };
  }

  /** Where on the floor somebody points in the set. Nothing when they point at the sky. */
  floorPoint(clientX: number, clientY: number): THREE.Vector3 | undefined {
    const rect = this.attachedSetCanvas?.getBoundingClientRect();
    if (!rect?.width || !rect.height) return undefined;
    this.raycaster.setFromCamera(new THREE.Vector2(2 * (clientX - rect.left) / rect.width - 1, 1 - 2 * (clientY - rect.top) / rect.height), this.viewerCamera);
    const point = this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    return point && point.length() < 600 ? point : undefined;
  }

  select(id: StageSelectionId | undefined): void {
    if (!this.state) return;
    this.state = { ...this.state, selected: id };
    this.syncTransformAttachment();
    this.scheduleDraw('viewer');
  }

  private rebuildScene(force = false): void {
    if (!this.renderer || !this.state) return;
    if (!force && this.state.place && this.placeState === 'loading') return;
    this.lastSceneSignature = this.sceneSignature(this.state);
    this.lastLightSignature = JSON.stringify(this.state.placeLight ?? null);

    this.fader.restore();
    this.setOnly.removeFromParent();
    this.handleDummy.removeFromParent();
    this.transform?.detach();
    this.transform?.getHelper().removeFromParent();

    const activePlace = this.acquiredPlace?.key === this.placeKey ? this.acquiredPlace.place : undefined;
    const nonPlaceConfig = this.state.place ? undefined : this.state.renderConfig;
    setupPrevisScene(
      this.scene,
      this.state.blocking,
      this.state.detailLevel,
      nonPlaceConfig,
      activePlace ? { place: stagePlaceWithLight(activePlace, this.state.placeLight) } : undefined,
    );
    configurePrevisRenderer(this.renderer, this.scene);
    // Whoever the camera rides in or on is left out of its picture, but stands in the set like everybody else.
    this.rider = this.scene.children.find((child) => child.userData.previsProxy && !child.visible);
    this.scene.add(this.setOnly);
    this.scene.add(this.handleDummy);
    if (this.transform) this.scene.add(this.transform.getHelper());
    this.updateTrailGeometry();
    this.syncInputTargets();
    this.syncTransformAttachment();
  }

  private syncInputTargets(): void {
    const swapped = this.state?.swapped ?? false;
    const nextSetCanvas = swapped ? this.smallCanvas : this.mainCanvas;
    const nextPicCanvas = swapped ? this.mainCanvas : this.smallCanvas;

    if (nextSetCanvas !== this.attachedSetCanvas) {
      this.detachSetInputs();
      this.attachedSetCanvas = nextSetCanvas;
      if (nextSetCanvas) this.attachSetInputs(nextSetCanvas);
    }

    if (nextPicCanvas !== this.attachedPictureCanvas) {
      this.detachPictureInputs();
      this.attachedPictureCanvas = nextPicCanvas;
      if (nextPicCanvas) this.attachPictureInputs(nextPicCanvas);
    }
  }

  private attachSetInputs(canvas: HTMLCanvasElement): void {
    const orbit = new OrbitControls(this.viewerCamera, canvas);
    orbit.target = this.viewerTarget;
    orbit.maxPolarAngle = Math.PI / 2;
    orbit.enableDamping = false;
    orbit.update();
    orbit.addEventListener('start', this.onOrbitStart);
    orbit.addEventListener('change', this.onOrbitChange);
    orbit.addEventListener('end', this.onOrbitEnd);
    this.orbit = orbit;

    const transform = new TransformControls(this.viewerCamera, canvas);
    transform.addEventListener('mouseDown', this.onTransformStart);
    transform.addEventListener('objectChange', this.onTransformChange);
    transform.addEventListener('mouseUp', this.onTransformEnd);
    this.scene.add(transform.getHelper());
    this.transform = transform;
    this.syncTransformAttachment();

    canvas.addEventListener('pointerdown', this.onSetPointerDown, true);
    canvas.addEventListener('pointerup', this.onSetPointerUp, true);
    canvas.addEventListener('pointercancel', this.onSetPointerCancel);
    canvas.addEventListener('dblclick', this.onSetDoubleClick);
  }

  private detachSetInputs(): void {
    const canvas = this.attachedSetCanvas;
    if (canvas) {
      canvas.removeEventListener('pointerdown', this.onSetPointerDown, true);
      canvas.removeEventListener('pointerup', this.onSetPointerUp, true);
      canvas.removeEventListener('pointercancel', this.onSetPointerCancel);
      canvas.removeEventListener('dblclick', this.onSetDoubleClick);
    }
    if (this.transform) {
      this.transform.removeEventListener('mouseDown', this.onTransformStart);
      this.transform.removeEventListener('objectChange', this.onTransformChange);
      this.transform.removeEventListener('mouseUp', this.onTransformEnd);
      this.transform.detach();
      this.transform.getHelper().removeFromParent();
      this.transform.dispose();
      this.transform = null;
    }
    if (this.orbit) {
      this.orbit.removeEventListener('start', this.onOrbitStart);
      this.orbit.removeEventListener('change', this.onOrbitChange);
      this.orbit.removeEventListener('end', this.onOrbitEnd);
      this.orbit.dispose();
      this.orbit = null;
    }
    this.attachedSetCanvas = null;
  }

  private attachPictureInputs(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('pointerdown', this.onPicPointerDown);
    canvas.addEventListener('pointermove', this.onPicPointerMove);
    canvas.addEventListener('pointerup', this.onPicPointerUp);
    canvas.addEventListener('pointercancel', this.onPicPointerCancel);
    canvas.addEventListener('wheel', this.onPicWheel, { passive: false });
  }

  private detachPictureInputs(): void {
    const canvas = this.attachedPictureCanvas;
    if (!canvas) return;
    canvas.removeEventListener('pointerdown', this.onPicPointerDown);
    canvas.removeEventListener('pointermove', this.onPicPointerMove);
    canvas.removeEventListener('pointerup', this.onPicPointerUp);
    canvas.removeEventListener('pointercancel', this.onPicPointerCancel);
    canvas.removeEventListener('wheel', this.onPicWheel);
    this.attachedPictureCanvas = null;
    this.pictureDragLast = null;
  }

  private onOrbitStart = (): void => {
    this.setInteractive(true);
  };

  private onOrbitChange = (): void => {
    this.scheduleDraw('viewer');
  };

  private onOrbitEnd = (): void => {
    this.releaseInteractiveSoon();
  };

  private onSetPointerDown = (e: PointerEvent): void => {
    if (e.button === 0) this.setPointerStart = new THREE.Vector2(e.clientX, e.clientY);
  };

  private onSetPointerUp = (e: PointerEvent): void => {
    const start = this.setPointerStart;
    this.setPointerStart = null;
    if (!start || e.button !== 0 || this.transform?.dragging) return;
    if (start.distanceTo(new THREE.Vector2(e.clientX, e.clientY)) >= 4) return;
    const hit = this.pickAtPointer(e);
    const next: StageSelectionId = hit ?? 'camera';
    this.callbacks.onSelect?.(next);
  };

  private onSetDoubleClick = (e: MouseEvent): void => {
    const hit = this.pickAtPointer(e);
    if (hit) {
      this.callbacks.onSelect?.(hit);
      this.goTo(hit);
    }
  };

  private onSetPointerCancel = (): void => {
    this.setPointerStart = null;
    if (this.dragState) this.cancelActiveDrag();
  };

  private onWindowKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && this.dragState) {
      e.preventDefault();
      e.stopPropagation();
      this.cancelActiveDrag();
    }
  };

  private pickAtPointer(e: MouseEvent): StageSelectionId | undefined {
    const canvas = this.attachedSetCanvas;
    if (!canvas) return undefined;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return undefined;
    const ndc = new THREE.Vector2(
      (2 * (e.clientX - rect.left)) / rect.width - 1,
      1 - (2 * (e.clientY - rect.top)) / rect.height,
    );
    this.raycaster.setFromCamera(ndc, this.viewerCamera);

    const targets: THREE.Object3D[] = [this.camBody, this.aimMesh];
    for (const child of this.scene.children) {
      if (child.userData.previsProxy && child.visible) targets.push(child);
    }
    const placeRoot = this.scene.userData.previsPlaceRoot as THREE.Object3D | undefined;
    if (placeRoot) targets.push(placeRoot);

    const hits = this.raycaster.intersectObjects(targets, true);
    for (const hit of hits) {
      let cur: THREE.Object3D | null = hit.object;
      let visible = true;
      while (cur) {
        if (!cur.visible) {
          visible = false;
          break;
        }
        cur = cur.parent;
      }
      if (!visible) continue;

      cur = hit.object;
      while (cur) {
        if (cur.userData.stageId === 'camera') return 'camera';
        if (cur.userData.stageId === 'target') return 'target';
        if (cur.userData.previsProxy) {
          return selectionIdForObject(cur.userData.previsProxy as PrevisLayout['objects'][number]);
        }
        cur = cur.parent;
      }
      const partId = objectIdFromChain(hit.object);
      if (partId && !this.lastFadedIds.has(partId)) {
        return `part:${partId}`;
      }
    }
    return undefined;
  }

  private onPicPointerDown = (e: PointerEvent): void => {
    const canvas = this.attachedPictureCanvas;
    if (!canvas || e.button !== 0) return;
    canvas.focus();
    canvas.setPointerCapture(e.pointerId);
    this.pictureDragLast = { x: e.clientX, y: e.clientY };
    this.setInteractive(true);
    this.callbacks.onPictureDrag?.({ dx: 0, dy: 0, phase: 'start' });
  };

  private onPicPointerMove = (e: PointerEvent): void => {
    if (!this.pictureDragLast) return;
    const dx = e.clientX - this.pictureDragLast.x;
    const dy = e.clientY - this.pictureDragLast.y;
    this.pictureDragLast = { x: e.clientX, y: e.clientY };
    this.callbacks.onPictureDrag?.({ dx, dy, phase: 'move' });
  };

  private onPicPointerUp = (): void => {
    if (!this.pictureDragLast) return;
    this.pictureDragLast = null;
    this.releaseInteractiveSoon();
    this.callbacks.onPictureDrag?.({ dx: 0, dy: 0, phase: 'end' });
  };

  private onPicPointerCancel = (): void => {
    if (!this.pictureDragLast) return;
    this.pictureDragLast = null;
    this.releaseInteractiveSoon();
    this.callbacks.onPictureDrag?.({ dx: 0, dy: 0, phase: 'cancel' });
  };

  private onPicWheel = (e: WheelEvent): void => {
    const canvas = this.attachedPictureCanvas;
    if (!canvas || !this.state) return;
    const large = this.state.swapped;
    if (!large && document.activeElement !== canvas) return;
    e.preventDefault();
    this.callbacks.onPictureWheel?.({ deltaY: e.deltaY, deltaX: e.deltaX });
  };

  private syncTransformAttachment(): void {
    const transform = this.transform;
    const state = this.state;
    if (!transform || !state || this.dragState) return;
    const parsed = parseSelectionId(state.selected);
    const mode = state.handleMode;

    if (parsed.kind === 'camera' || parsed.kind === 'target') {
      const { position, target } = this.currentShotPose();
      this.handleDummy.position.copy(parsed.kind === 'camera' ? position : target);
      this.handleDummy.quaternion.copy(this.shotCamera.quaternion);
      this.handleDummy.scale.set(1, 1, 1);
      transform.setMode(mode === 'turn' ? 'rotate' : 'translate');
      transform.setSpace(mode === 'turn' ? 'local' : 'world');
      transform.showX = true;
      transform.showY = true;
      transform.showZ = mode === 'move';
      transform.attach(this.handleDummy);
      return;
    }

    if (parsed.kind === 'object') {
      const obj = this.findObjectForSelection(state.selected!);
      if (obj && obj.visible) {
        const proxy = obj.userData.previsProxy as PrevisLayout['objects'][number];
        const isPerson = proxy.kind === 'actor' || proxy.kind === 'bird';
        transform.setMode(mode === 'turn' ? 'rotate' : 'translate');
        transform.setSpace('world');
        transform.showX = mode === 'move';
        transform.showY = mode === 'turn' || !isPerson;
        transform.showZ = mode === 'move';
        transform.attach(obj);
        return;
      }
    }

    transform.detach();
  }

  private onTransformStart = (): void => {
    const obj = this.transform?.object;
    const state = this.state;
    if (!obj || !state || !state.selected) return;
    if (this.orbit) this.orbit.enabled = false;
    this.setInteractive(true);

    const { position: camPos, target: targetPos } = this.currentShotPose();
    const startEuler = new THREE.Euler().setFromQuaternion(obj.quaternion, 'YXZ');
    this.dragState = {
      id: state.selected,
      mode: state.handleMode,
      startPos: obj.position.clone(),
      startQuat: obj.quaternion.clone(),
      startEuler,
      startCameraPos: camPos.clone(),
      startTargetPos: targetPos.clone(),
      draggedObj: obj === this.handleDummy ? undefined : obj,
      lastChange: { id: state.selected, mode: state.handleMode, move: [0, 0, 0], turn: [0, 0] },
    };
  };

  private onTransformChange = (): void => {
    const drag = this.dragState;
    const obj = this.transform?.object;
    if (!drag || !obj) return;

    const euler = new THREE.Euler().setFromQuaternion(obj.quaternion, 'YXZ');
    const move: [number, number, number] = drag.mode === 'move'
      ? [obj.position.x - drag.startPos.x, obj.position.y - drag.startPos.y, obj.position.z - drag.startPos.z]
      : [0, 0, 0];
    const dTurn = drag.mode === 'turn' ? wrapDeg(THREE.MathUtils.radToDeg(euler.y - drag.startEuler.y)) : 0;
    const dTilt = drag.mode === 'turn' && (drag.id === 'camera' || drag.id === 'target')
      ? wrapDeg(THREE.MathUtils.radToDeg(euler.x - drag.startEuler.x))
      : 0;
    const turn: [number, number] = [dTurn, dTilt];

    if (drag.id === 'camera') {
      if (drag.mode === 'move') {
        const nextCam = drag.startCameraPos.clone().add(new THREE.Vector3(...move));
        const nextTarget = drag.startTargetPos.clone().add(new THREE.Vector3(...move));
        this.liveCameraOverride = { position: nextCam, target: nextTarget };
      } else {
        const dist = drag.startCameraPos.distanceTo(drag.startTargetPos);
        const dir = new THREE.Vector3(0, 0, -dist).applyQuaternion(obj.quaternion);
        this.liveCameraOverride = {
          position: drag.startCameraPos.clone(),
          target: drag.startCameraPos.clone().add(dir),
        };
      }
    } else if (drag.id === 'target') {
      if (drag.mode === 'move') {
        this.liveCameraOverride = {
          position: drag.startCameraPos.clone(),
          target: drag.startTargetPos.clone().add(new THREE.Vector3(...move)),
        };
      }
    }

    drag.lastChange = { id: drag.id, mode: drag.mode, move, turn };
    this.callbacks.onDrag?.(drag.lastChange);
    this.scheduleDraw(drag.id === 'camera' || drag.id === 'target' ? 'camera' : 'scene');
  };

  private onTransformEnd = (): void => {
    const drag = this.dragState;
    if (!drag) return;
    this.dragState = null;
    this.liveCameraOverride = null;
    if (this.orbit) this.orbit.enabled = true;
    this.releaseInteractiveSoon();

    const changed = drag.lastChange.move.some((v) => Math.abs(v) > 1e-5) || drag.lastChange.turn.some((v) => Math.abs(v) > 1e-3);
    if (changed) this.callbacks.onDrop?.(drag.lastChange);
    this.syncTransformAttachment();
    this.scheduleDraw('camera');
  };

  private cancelActiveDrag(): void {
    const drag = this.dragState;
    if (!drag) return;
    const obj = this.transform?.object;
    if (obj) {
      obj.position.copy(drag.startPos);
      obj.quaternion.copy(drag.startQuat);
    }
    this.transform?.reset();
    this.dragState = null;
    this.liveCameraOverride = null;
    if (this.orbit) this.orbit.enabled = true;
    this.releaseInteractiveSoon();
    this.syncTransformAttachment();
    this.scheduleDraw('scene');
  }

  private findObjectForSelection(id: StageSelectionId): THREE.Object3D | undefined {
    const parsed = parseSelectionId(id);
    if (parsed.kind === 'camera') return this.camBody;
    if (parsed.kind === 'target') return this.aimMesh;
    if (parsed.kind === 'object') {
      return this.scene.children.find((child) => {
        const proxy = child.userData.previsProxy as PrevisLayout['objects'][number] | undefined;
        return proxy && (proxy.id === parsed.key || proxy.name === parsed.key);
      });
    }
    if (parsed.kind === 'part') {
      let found: THREE.Object3D | undefined;
      const placeRoot = this.scene.userData.previsPlaceRoot as THREE.Object3D | undefined;
      placeRoot?.traverse((child) => {
        if (!found && child.userData?.id === parsed.key) found = child;
      });
      return found;
    }
    return undefined;
  }

  private setInteractive(active: boolean): void {
    if (this.sharpTimer !== undefined) {
      window.clearTimeout(this.sharpTimer);
      this.sharpTimer = undefined;
    }
    if (this.interactive === active) return;
    this.interactive = active;
    this.renderer?.setPixelRatio(
      targetPixelRatio({
        interactive: active,
        isPhone: isPhone(),
        devicePixelRatio: window.devicePixelRatio || 1,
      }),
    );
    // Another ratio empties the canvas.
    this.scheduleDraw('resize');
  }

  private releaseInteractiveSoon(): void {
    if (this.sharpTimer !== undefined) window.clearTimeout(this.sharpTimer);
    this.sharpTimer = window.setTimeout(() => {
      this.sharpTimer = undefined;
      if (this.disposed || this.dragState || this.pictureDragLast || this.state?.isPlaying) return;
      this.setInteractive(false);
    }, 150);
  }

  private currentShotPose(): { position: THREE.Vector3; target: THREE.Vector3 } {
    if (this.liveCameraOverride) return this.liveCameraOverride;
    const state = this.state;
    if (!state) return { position: new THREE.Vector3(0, 1.4, 3), target: new THREE.Vector3(0, 1.2, 0) };
    const dist = state.trajectory.evaluate(this.timeSec, this.shotCamera);
    const dir = this.shotCamera.getWorldDirection(new THREE.Vector3());
    return {
      position: this.shotCamera.position.clone(),
      target: this.shotCamera.position.clone().addScaledVector(dir, dist),
    };
  }

  private updateTrailGeometry(): void {
    const state = this.state;
    if (!state) return;
    const points: THREE.Vector3[] = [];
    if (state.path?.keys.length) {
      for (const k of state.path.keys) points.push(new THREE.Vector3(...k.position));
    } else {
      const steps = 24;
      const probe = new THREE.PerspectiveCamera();
      for (let i = 0; i <= steps; i += 1) {
        state.trajectory.evaluate((i / steps) * Math.max(0.01, state.durationSec), probe);
        points.push(probe.position.clone());
      }
    }
    this.trailLine.geometry.setFromPoints(points);
    this.trailLine.visible = points.length >= 2;
    this.trailPoints.visible = Boolean(state.path?.keys.length);
  }

  private updateSetOnlyVisuals(): void {
    const { position, target } = this.currentShotPose();
    this.shotCamera.position.copy(position);
    this.shotCamera.lookAt(target);
    this.shotCamera.updateMatrixWorld();

    this.camBody.position.copy(position);
    this.camBody.quaternion.copy(this.shotCamera.quaternion);
    this.aimMesh.position.copy(target);
    // The handles stand on the camera or where it looks, wherever the time or a change has taken them.
    if (!this.dragState && this.transform?.object === this.handleDummy) {
      this.handleDummy.position.copy(this.state?.selected === 'target' ? target : position);
      this.handleDummy.quaternion.copy(this.shotCamera.quaternion);
    }

    const sightAttr = this.sightLine.geometry.getAttribute('position') as THREE.BufferAttribute;
    sightAttr.setXYZ(0, position.x, position.y, position.z);
    sightAttr.setXYZ(1, target.x, target.y, target.z);
    sightAttr.needsUpdate = true;

    const d = Math.min(3.2, Math.max(0.2, position.distanceTo(target)));
    const aspect = parseAspect(this.state?.aspectRatio ?? '16:9');
    const hh = d * Math.tan(THREE.MathUtils.degToRad(this.shotCamera.fov / 2));
    const ww = hh * aspect;
    const corners = [
      new THREE.Vector3(-ww, -hh, -d),
      new THREE.Vector3(ww, -hh, -d),
      new THREE.Vector3(ww, hh, -d),
      new THREE.Vector3(-ww, hh, -d),
    ].map((c) => c.applyMatrix4(this.shotCamera.matrixWorld));

    const coneAttr = this.coneLines.geometry.getAttribute('position') as THREE.BufferAttribute;
    let idx = 0;
    for (let i = 0; i < 4; i += 1) {
      const a = corners[i]!;
      const b = corners[(i + 1) % 4]!;
      coneAttr.setXYZ(idx++, position.x, position.y, position.z);
      coneAttr.setXYZ(idx++, a.x, a.y, a.z);
      coneAttr.setXYZ(idx++, a.x, a.y, a.z);
      coneAttr.setXYZ(idx++, b.x, b.y, b.z);
    }
    coneAttr.needsUpdate = true;

    const selected = this.state?.selected;
    if (selected && selected !== 'camera' && selected !== 'target' && selected !== 'mood') {
      const obj = this.findObjectForSelection(selected);
      if (obj && obj.visible) {
        this.halo.setFromObject(obj);
        this.halo.visible = true;
      } else {
        this.halo.visible = false;
      }
    } else {
      this.halo.visible = false;
    }
  }

  private scheduleDraw(reason: StageDrawReason): void {
    if (this.disposed || this.contextLost) return;
    const order: Record<StageDrawReason, number> = { viewer: 0, camera: 1, resize: 2, time: 3, scene: 4, init: 5 };
    if (!this.pendingReason || order[reason] > order[this.pendingReason]) {
      this.pendingReason = reason;
    }
    if (shadowNeedsUpdate(reason)) this.pendingShadow = true;
    if (this.rafId === null) {
      this.rafId = requestAnimationFrame(this.onAnimationFrame);
    }
  }

  private onAnimationFrame = (nowMs: number): void => {
    this.rafId = null;
    if (this.disposed || this.contextLost) return;

    const state = this.state;
    if (state?.isPlaying) {
      const dt = this.playLastMs === undefined ? 0 : (nowMs - this.playLastMs) / 1000;
      this.playLastMs = nowMs;
      const duration = Math.max(0.01, state.durationSec);
      const next = this.timeSec + dt;
      if (next >= duration && this.callbacks.onEnded) {
        this.timeSec = duration;
        this.pendingReason = 'time';
        this.pendingShadow = true;
        this.renderFrame();
        this.callbacks.onProgress?.(1, duration);
        this.callbacks.onEnded();
        return;
      }
      this.timeSec = next >= duration ? 0 : next;
      this.pendingReason = 'time';
      this.pendingShadow = true;
      this.callbacks.onProgress?.(this.timeSec / duration, this.timeSec);
      this.rafId = requestAnimationFrame(this.onAnimationFrame);
    }

    this.renderFrame();
  };

  private renderFrame(): void {
    const renderer = this.renderer;
    const state = this.state;
    if (!renderer || !state || this.contextLost) return;

    const reason = this.pendingReason ?? 'init';
    const needsShadow = this.pendingShadow;
    this.pendingReason = null;
    this.pendingShadow = false;

    const hasSmall = Boolean(this.smallCanvas && this.smallSize.width > 4 && this.smallSize.height > 4);
    const plan = whatToDraw({ reason, swapped: state.swapped, hasSmall });
    if (!plan.drawSmall && !plan.drawMain) return;

    const duration = Math.max(0.01, state.durationSec);
    applyRehearsalBlocking(this.scene, this.timeSec, duration, this.dragState?.draggedObj);

    const viewAspect = parseAspect(state.aspectRatio);
    const dist = state.trajectory.evaluate(this.timeSec, this.shotCamera);
    if (this.liveCameraOverride) {
      this.shotCamera.position.copy(this.liveCameraOverride.position);
      this.shotCamera.lookAt(this.liveCameraOverride.target);
      this.shotCamera.updateMatrixWorld();
    }
    const near = state.trajectory.near ?? THREE.MathUtils.clamp(dist * 0.12, 0.01, 0.1);
    if (this.shotCamera.near !== near) {
      this.shotCamera.near = near;
    }
    this.shotCamera.aspect = viewAspect;
    this.shotCamera.updateProjectionMatrix();

    if (needsShadow) {
      renderer.shadowMap.needsUpdate = true;
    }

    const dpr = renderer.getPixelRatio();
    const mw = this.mainSize.width;
    const mh = this.mainSize.height;

    if (plan.drawSmall && this.smallCanvas) {
      const sw = Math.min(mw, this.smallSize.width);
      const sh = Math.min(mh, this.smallSize.height);
      if (state.swapped) {
        this.renderSetPass(renderer, 0, 0, sw, sh);
      } else {
        this.renderShotPass(renderer, 0, 0, sw, sh, viewAspect, duration);
      }
      const sPxW = Math.max(1, Math.round(sw * dpr));
      const sPxH = Math.max(1, Math.round(sh * dpr));
      if (this.smallCanvas.width !== sPxW || this.smallCanvas.height !== sPxH) {
        this.smallCanvas.width = sPxW;
        this.smallCanvas.height = sPxH;
      }
      const ctx = this.smallCanvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, sPxW, sPxH);
        ctx.drawImage(
          renderer.domElement,
          0,
          renderer.domElement.height - sPxH,
          sPxW,
          sPxH,
          0,
          0,
          sPxW,
          sPxH,
        );
      }
    }

    if (plan.drawMain) {
      if (!state.swapped) {
        this.renderSetPass(renderer, 0, 0, mw, mh);
      } else {
        this.renderShotPass(renderer, 0, 0, mw, mh, viewAspect, duration);
      }
    }

    this.updateNamesOverlay();
    if (!this.dragState && !this.state?.isPlaying && this.snapWaiters.length) {
      const waiters = this.snapWaiters.splice(0);
      for (const wake of waiters) wake();
    }
  }

  private renderSetPass(renderer: THREE.WebGLRenderer, x: number, y: number, width: number, height: number): void {
    const state = this.state!;
    const duration = Math.max(0.01, state.durationSec);
    this.viewerCamera.aspect = width / Math.max(1, height);
    this.viewerCamera.updateProjectionMatrix();

    if (this.rider) this.rider.visible = true;
    this.updateSetOnlyVisuals();
    this.setOnly.visible = true;
    if (this.transform) this.transform.getHelper().visible = Boolean(this.transform.object);

    applyPrevisCutaways(this.scene, undefined, this.timeSec, duration);
    updatePrevisSubjectMarkers(this.scene, this.viewerCamera);

    // Everybody is to be seen from head to foot, and the camera.
    const targets: Array<[number, number, number]> = [this.shotCamera.position.toArray()];
    for (const child of this.scene.children) {
      if (child.userData.previsProxy?.kind !== 'actor') continue;
      const { x: px, y: py, z: pz } = child.position;
      const half = child.userData.previsProxy.size[1] * 0.45;
      targets.push([px, py + half, pz], [px, py - half, pz]);
    }
    if (targets.length === 1) targets.push(this.viewerTarget.toArray());
    if (state.selected) {
      const selObj = this.findObjectForSelection(state.selected);
      if (selObj) {
        const p = selObj.getWorldPosition(new THREE.Vector3());
        targets.push([p.x, p.y, p.z]);
      }
    }
    const faded = state.placePlan
      ? fadedSetObjectIds(
          state.placePlan.objects,
          [this.viewerCamera.position.x, this.viewerCamera.position.y, this.viewerCamera.position.z],
          targets,
        )
      : new Set<string>();
    this.lastFadedIds = faded;
    this.fader.apply(this.scene.userData.previsPlaceRoot as THREE.Object3D | undefined, faded);

    renderer.setViewport(x, y, width, height);
    renderer.setScissor(x, y, width, height);
    renderer.setScissorTest(true);
    renderer.setClearColor(0x141210, 1);
    renderer.clear();
    renderer.render(this.scene, this.viewerCamera);

    this.fader.restore();
  }

  private renderShotPass(
    renderer: THREE.WebGLRenderer,
    x: number,
    y: number,
    width: number,
    height: number,
    viewAspect: number,
    duration: number,
  ): void {
    this.fader.restore();
    if (this.rider) this.rider.visible = false;
    this.setOnly.visible = false;
    if (this.transform) this.transform.getHelper().visible = false;

    applyPrevisCutaways(this.scene, this.shotCamera, this.timeSec, duration);
    updatePrevisSubjectMarkers(this.scene, this.shotCamera);

    renderer.setViewport(x, y, width, height);
    renderer.setScissor(x, y, width, height);
    renderer.setScissorTest(true);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();

    const fitted = computePictureViewport(width, height, viewAspect);
    renderer.setViewport(x + fitted.x, y + fitted.y, fitted.width, fitted.height);
    renderer.setScissor(x + fitted.x, y + fitted.y, fitted.width, fitted.height);
    renderer.render(this.scene, this.shotCamera);
  }

  private updateNamesOverlay(): void {
    const layer = this.namesLayer;
    const state = this.state;
    if (!layer) return;
    if (!state || state.names === 'hidden' || state.isPlaying || !state.blocking) {
      if (this.nameLabels.size) {
        layer.replaceChildren();
        this.nameLabels.clear();
      }
      return;
    }

    const w = layer.clientWidth;
    const h = layer.clientHeight;
    if (w <= 0 || h <= 0) return;

    const activeIds = new Set<string>();
    for (const child of this.scene.children) {
      const proxy = child.userData.previsProxy as PrevisLayout['objects'][number] | undefined;
      if (!proxy || !child.visible) continue;
      const selId = selectionIdForObject(proxy);
      const isSelected = state.selected === selId;
      if (state.names === 'auto' && !isSelected && !['actor', 'prop', 'bird', 'vehicle'].includes(proxy.kind ?? '')) continue;

      const pos = child.getWorldPosition(new THREE.Vector3());
      const projected = pos.project(this.viewerCamera);
      if (Math.abs(projected.z) > 1 || Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1) continue;

      activeIds.add(selId);
      let span = this.nameLabels.get(selId);
      if (!span) {
        span = document.createElement('span');
        span.textContent = proxy.name;
        span.className = 'absolute -translate-x-1/2 -translate-y-full truncate rounded border px-1.5 py-0.5 text-xs shadow';
        layer.appendChild(span);
        this.nameLabels.set(selId, span);
      }
      const px = ((projected.x + 1) * w) / 2;
      const py = ((1 - projected.y) * h) / 2 - 6;
      span.style.left = `${Math.max(24, Math.min(w - 24, px))}px`;
      span.style.top = `${Math.max(20, Math.min(h - 4, py))}px`;
      span.style.background = isSelected ? '#ffb020' : '#101010e6';
      span.style.color = isSelected ? '#151515' : '#ffffff';
      span.style.borderColor = proxy.color;
    }

    for (const [id, span] of this.nameLabels) {
      if (!activeIds.has(id)) {
        span.remove();
        this.nameLabels.delete(id);
      }
    }
  }

  snap(variants: readonly SnapVariant[], options: SnapOptions): () => void {
    const controller = new AbortController();
    const signal = options.signal;
    const onExternalAbort = () => controller.abort();
    signal?.addEventListener('abort', onExternalAbort, { once: true });

    const width = Math.max(16, Math.min(options.width ?? 320, this.mainSize.width || 320));
    const viewAspect = parseAspect(this.state?.aspectRatio ?? '16:9');
    const height = Math.max(16, Math.min(Math.round(width / viewAspect), this.mainSize.height || 180));

    const shotKey = this.state?.shotKey ?? 'default';
    let cache = this.snapCaches.get(shotKey);
    if (!cache) {
      cache = new SnapCache(60);
      this.snapCaches.set(shotKey, cache);
    }

    const channel = new MessageChannel();
    const queue = [...variants];
    const sceneKey = `${this.lastSceneSignature}|${this.lastLightSignature}`;

    const cleanup = () => {
      signal?.removeEventListener('abort', onExternalAbort);
      channel.port1.onmessage = null;
      channel.port1.close();
      channel.port2.close();
    };

    const nextTurn = () => {
      if (controller.signal.aborted || this.disposed) {
        cleanup();
        return;
      }
      if (this.dragState || this.pictureDragLast || this.state?.isPlaying) {
        this.snapWaiters.push(nextTurn);
        return;
      }
      channel.port2.postMessage(null);
    };

    channel.port1.onmessage = () => {
      if (controller.signal.aborted || this.disposed) {
        cleanup();
        return;
      }
      if (this.dragState || this.pictureDragLast || this.state?.isPlaying) {
        this.snapWaiters.push(nextTurn);
        return;
      }
      const variant = queue.shift();
      if (!variant) {
        cleanup();
        return;
      }

      const key = buildSnapKey({
        shotKey,
        // The same choice shows something else once the camera was moved.
        variantKey: JSON.stringify([variant.key, variant.trajectory?.keyframes, variant.object, variant.light, variant.rider]),
        timeSec: this.timeSec,
        width,
        height,
        sceneKey,
      });

      const cached = cache!.get(key);
      if (cached) {
        options.onReady(variant.key, cached);
      } else {
        const dataUrl = this.renderSnapVariant(variant, width, height, viewAspect);
        if (dataUrl) cache!.set(key, dataUrl);
        options.onReady(variant.key, dataUrl);
      }

      if (queue.length > 0) nextTurn();
      else cleanup();
    };

    nextTurn();
    return () => {
      controller.abort();
      cleanup();
    };
  }

  private renderSnapVariant(
    variant: SnapVariant,
    width: number,
    height: number,
    viewAspect: number,
  ): string | undefined {
    const renderer = this.renderer;
    const state = this.state;
    if (!renderer || !state || this.contextLost) return undefined;

    const activePlace = this.acquiredPlace?.key === this.placeKey ? this.acquiredPlace.place : undefined;
    const duration = Math.max(0.01, state.durationSec);
    const ratio = renderer.getPixelRatio();
    const savedRider = this.rider;

    let swappedOriginal: THREE.Object3D | undefined;
    let tempObject: THREE.Object3D | undefined;

    try {
      if (variant.object) {
        swappedOriginal = this.scene.children.find((c) => {
          const p = c.userData.previsProxy as PrevisLayout['objects'][number] | undefined;
          return p && (p.name === variant.object!.name || (variant.object!.id && p.id === variant.object!.id));
        });
        if (swappedOriginal) swappedOriginal.visible = false;
        tempObject = createPrevisProxy(variant.object, state.detailLevel === 'blocking' ? 'staging' : state.detailLevel);
        if (activePlace) {
          tempObject.traverse((child) => {
            if (child instanceof THREE.Mesh) child.castShadow = child.receiveShadow = true;
          });
        }
        this.scene.add(tempObject);
        applyRehearsalBlocking(this.scene, this.timeSec, duration);
      }

      if (variant.light && activePlace && this.scene.userData.previsStagedInPlace) {
        updatePrevisPlaceLight(this.scene, renderer, activePlace, variant.light);
      }

      if (variant.rider !== undefined) {
        if (this.rider) this.rider.visible = true;
        this.rider = variant.rider === null ? undefined : this.scene.children.find((child) => child.userData.previsProxy?.name === variant.rider);
      }

      const traj = variant.trajectory ?? state.trajectory;
      const dist = traj.evaluate(this.timeSec, this.shotCamera);
      this.shotCamera.near = traj.near ?? THREE.MathUtils.clamp(dist * 0.12, 0.01, 0.1);
      this.shotCamera.aspect = viewAspect;
      this.shotCamera.updateProjectionMatrix();

      renderer.shadowMap.needsUpdate = Boolean(variant.object || variant.light);
      // Exactly this many pixels, without touching the ratio: a new one would empty the canvas.
      this.renderShotPass(renderer, 0, 0, width / ratio, height / ratio, viewAspect, duration);

      this.snapOffscreen ??= document.createElement('canvas');
      if (this.snapOffscreen.width !== width || this.snapOffscreen.height !== height) {
        this.snapOffscreen.width = width;
        this.snapOffscreen.height = height;
      }
      const ctx = this.snapOffscreen.getContext('2d');
      if (!ctx) return undefined;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(
        renderer.domElement,
        0,
        renderer.domElement.height - height,
        width,
        height,
        0,
        0,
        width,
        height,
      );
      return this.snapOffscreen.toDataURL('image/jpeg', 0.85);
    } catch (error) {
      // One choice that cannot be drawn must not keep the others from being drawn.
      console.warn('A picture of a choice could not be drawn.', error);
      return undefined;
    } finally {
      if (tempObject) {
        tempObject.removeFromParent();
        tempObject.traverse((child) => {
          if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) {
            if (!isSharedPrevisGeometry(child.geometry)) child.geometry.dispose();
            for (const mat of [child.material].flat()) mat.dispose();
          }
        });
      }
      if (swappedOriginal) swappedOriginal.visible = true;
      if (variant.object) applyRehearsalBlocking(this.scene, this.timeSec, duration);
      if (variant.light && activePlace && this.scene.userData.previsStagedInPlace) {
        updatePrevisPlaceLight(this.scene, renderer, activePlace, state.placeLight);
      }
      if (this.rider && this.rider !== savedRider) this.rider.visible = true;
      this.rider = savedRider;
      // Only what the picture was drawn over has to be drawn again.
      const changed = Boolean(variant.object || variant.light);
      this.pendingReason = state.swapped || this.pendingReason ? 'resize' : 'viewer';
      this.pendingShadow ||= changed;
      this.renderFrame();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.sharpTimer !== undefined) {
      window.clearTimeout(this.sharpTimer);
      this.sharpTimer = undefined;
    }
    this.placeAbort?.abort();
    this.placeAbort = null;
    this.acquiredPlace?.place.release();
    this.acquiredPlace = null;

    this.mainCanvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.mainCanvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    window.removeEventListener('keydown', this.onWindowKeyDown);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;

    this.detachSetInputs();
    this.detachPictureInputs();
    this.fader.dispose();
    this.snapCaches.clear();
    this.snapWaiters.length = 0;

    this.setOnly.removeFromParent();
    for (const geo of this.ownedGeometries) geo.dispose();
    for (const mat of this.ownedMaterials) mat.dispose();
    this.ownedGeometries.length = 0;
    this.ownedMaterials.length = 0;

    disposePrevisScene(this.scene);
    if (this.renderer) {
      disposePrevisRenderer(this.renderer);
      this.renderer = null;
    }
    if (this.namesLayer) this.namesLayer.replaceChildren();
    this.nameLabels.clear();
  }
}
