import { applyPlaceEnvironment, configurePlaceRenderer } from '../../../../server/places-runtime/loadPlace.js';
import { previsRenderConfig, type PrevisRenderConfig, type ShowTransform } from '../../../../server/src/domain/lightingRig';
import { relightPlace, resolvePlaceLampsVisible, type PlaceEnvironment } from '../../../../server/src/domain/placeLight';
import type { LightRig } from '../../../../server/src/domain/scene';
import type { PrevisDetailLevel } from '../../../../server/src/domain/previsDetail';
import type { PrevisLayout } from '../../../../server/src/services/previsLayout';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { isCutawayWall, previsCutawayWalls, resolvePrevisCameraSubjects } from './previsCamera.js';
import { previsDistanceTravelled, samplePrevisObject, samplePrevisPose, samplePrevisStance } from './previsMotion.js';
import { addPrevisSubjectMarkers } from './previsMarkers.js';
import { birdWingPose, createPrevisProxy, isSharedPrevisGeometry, poseActorRig, poseBirdWings, previsBirdNestled, previsRoofInhabited, type PrevisActorRig, type PrevisBirdRig } from './previsAppearance.js';

export { updatePrevisSubjectMarkers } from './previsMarkers.js';
export { CameraSplineTrajectory, createDefaultTrajectory, createRehearsalTrajectory } from '../../../../server/src/domain/previs/trajectory';

export interface SetupPrevisSceneOptions {
  place?: {
    root: THREE.Group;
    environment?: unknown;
  };
}

/**
 * Relights a place's environment for a scene's LightRig and switches its lamp fixtures on the clone only.
 * Shared by live viewports and still-frame capture so they cannot diverge.
 */
export function stagePlaceWithLight(
  place: { root: THREE.Group; environment?: unknown },
  lightRig?: LightRig,
): { root: THREE.Group; environment: PlaceEnvironment } {
  const baseEnv = (place.environment && typeof place.environment === 'object' ? place.environment : {}) as PlaceEnvironment;
  const environment = relightPlace(baseEnv, lightRig);
  const lightsGroup = place.root.getObjectByName('__place_lights__');
  if (lightsGroup) {
    if (lightsGroup.userData.__builtVisible === undefined) {
      lightsGroup.userData.__builtVisible = lightsGroup.visible;
    }
    const visible = resolvePlaceLampsVisible(baseEnv, lightRig);
    lightsGroup.visible = visible ?? Boolean(lightsGroup.userData.__builtVisible);
  }
  return { root: place.root, environment };
}

/**
 * Updates the lighting environment and lamps of an already-staged place scene without rebuilding its geometry.
 */
export function updatePrevisPlaceLight(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  place: { root: THREE.Group; environment?: unknown },
  lightRig?: LightRig,
): void {
  if (!scene.userData.previsStagedInPlace) return;
  const staged = stagePlaceWithLight(place, lightRig);
  scene.userData.previsPlaceEnvironment = staged.environment;
  configurePrevisRenderer(renderer, scene);
}

/** Draws a shot's people and things, less the one the camera rides in. */
function addBlocking(scene: THREE.Scene, blocking: PrevisLayout, detailLevel: PrevisDetailLevel, shadows = false): void {
  // Interior and under-car rigs sit inside the rig vehicle's proxy shell, which would fill the frame.
  // Hide that vehicle; its interior props (dash, wheel, seats) are separate objects and stay visible.
  // A head-mounted POV sits inside its wearer's head.
  const mount = blocking.camera?.mount;
  const rig = mount === 'interior' || mount === 'under' || mount === 'pov' ? resolvePrevisCameraSubjects(blocking)[0] : undefined;
  const wearerScale = rig && mount === 'pov' ? Math.max(...rig.size) : 0;
  const unmarked = new Set<PrevisLayout['objects'][number]>(rig ? [rig] : []);
  const nests = new Set<PrevisLayout['objects'][number]>();
  /** A steering wheel moves with its car. It is not in the wearer's hand. */
  const ridesAlong = ({ attachedTo }: PrevisLayout['objects'][number]) => blocking.objects.some(({ name, kind }) => kind === 'vehicle' && name === attachedTo);
  for (const proxy of blocking.objects) {
    const object = createPrevisProxy(proxy, detailLevel, {
      bareRoof: proxy.kind === 'building' && previsRoofInhabited(proxy, blocking.objects),
    });
    if (proxy === rig) object.visible = false;
    const birdRig = object.userData.previsBirdRig as PrevisBirdRig | undefined;
    if (birdRig && previsBirdNestled(proxy, blocking.objects)) {
      birdRig.nestled = true;
      poseBirdWings(birdRig, 0, 1, 0);
      unmarked.add(proxy);
      for (const nest of blocking.objects) if (nest.kind === 'prop' && previsBirdNestled(proxy, [nest])) nests.add(nest);
    }
    // Small props the POV wearer picks up (a crust in the beak) would fill the frame from a few centimetres away.
    if (rig && mount === 'pov' && proxy !== rig && (proxy.motion || proxy.endPosition) && !ridesAlong(proxy) && Math.max(...proxy.size) <= wearerScale * 2) {
      object.userData.previsPovCarry = { wearer: rig, radius: Math.max(0.3, wearerScale * 1.5) };
      object.userData.rehearsalMotion ??= proxy;
    }
    if (shadows) object.traverse((child) => {
      if (child instanceof THREE.Mesh) child.castShadow = child.receiveShadow = true;
    });
    scene.add(object);
  }
  addPrevisSubjectMarkers(scene, resolvePrevisCameraSubjects(blocking), unmarked, nests);
}

/**
 * Builds procedural low-poly staging proxies for director blocking.
 */
export function setupPrevisScene(
  scene: THREE.Scene,
  blocking?: PrevisLayout,
  detailLevel: PrevisDetailLevel = 'blocking',
  renderConfig?: PrevisRenderConfig,
  options?: SetupPrevisSceneOptions,
): void {
  disposePrevisScene(scene);
  const look = detailLevel === 'look';
  const config = renderConfig ?? previsRenderConfig();
  scene.userData.previsDetailLevel = detailLevel;
  scene.userData.previsFocusSubject = resolvePrevisCameraSubjects(blocking)[0]?.name;
  scene.userData.previsLayout = blocking;
  scene.userData.previsRenderConfig = config;

  if (options?.place) {
    scene.userData.previsPlaceRoot = options.place.root;
    scene.userData.previsPlaceEnvironment = options.place.environment;
    scene.userData.previsStagedInPlace = true;
    scene.add(options.place.root);
    // Everything in the shot's own layout: the set has the scenery. Bare blocks are unreadable against a finished
    // place, so people are figures here even at Blocking detail.
    if (blocking) addBlocking(scene, blocking, detailLevel === 'blocking' ? 'staging' : detailLevel, true);
    return;
  }
  // Outdoors the backdrop is sky: a dark studio void would swallow a hawk or a sparrow seen from below.
  const exterior = (blocking?.objects ?? []).some(object => object.kind === 'building' || object.kind === 'road' || object.kind === 'bridge');
  scene.background = new THREE.Color(exterior ? (look ? 0x8a9bb0 : 0x5b6b7e) : look ? 0x28313a : 0x0a0c10);

  // Cover every object, including where moving vehicles travel, so chases do not drive off the world.
  const reach = (blocking?.objects ?? []).flatMap(object => [object.position, object.endPosition, ...(object.motion ?? []).map(mark => mark.position)]
    .filter((point): point is [number, number, number] => Boolean(point))
    .map(point => 2 * Math.max(Math.abs(point[0]), Math.abs(point[2])) + Math.max(...object.size)));
  const floorSpan = Math.min(1400, Math.max(30, ...reach));
  if (look) {
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(floorSpan, floorSpan),
      new THREE.MeshStandardMaterial({ color: 0x494c50, roughness: 0.86 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
  } else {
    const gridSpan = floorSpan > 40 ? Math.ceil(floorSpan / 10) * 10 : 10;
    const grid = new THREE.GridHelper(gridSpan, gridSpan > 10 ? Math.min(140, gridSpan / 5) : 20, detailLevel === 'staging' ? 0x52525b : 0x38bdf8, 0x27272a);
    scene.add(grid);
  }

  // Look gets image-based lighting from configurePrevisRenderer, so it needs less flat ambient.
  scene.add(new THREE.AmbientLight(0xffffff, look ? 0.2 : 0.35));

  const useConfig = look || Boolean(renderConfig);
  const keyColor = useConfig
    ? new THREE.Color(config.key.color[0], config.key.color[1], config.key.color[2])
    : new THREE.Color(0xfff8ee);
  const keyLight = new THREE.DirectionalLight(keyColor, useConfig ? config.key.intensity : 1.8);
  keyLight.position.set(
    config.key.direction[0] * 6,
    config.key.direction[1] * 6,
    config.key.direction[2] * 6,
  );
  keyLight.castShadow = look;
  if (look) {
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.normalBias = 0.025;
    keyLight.shadow.radius = config.shadowRadius;
  }
  scene.add(keyLight);

  const fillColor = useConfig
    ? new THREE.Color(config.fill.color[0], config.fill.color[1], config.fill.color[2])
    : new THREE.Color(0x93c5fd);
  const fillLight = new THREE.DirectionalLight(fillColor, useConfig ? config.fill.intensity : 0.8);
  fillLight.position.set(
    config.fill.direction[0] * 4,
    config.fill.direction[1] * 4,
    config.fill.direction[2] * 4,
  );
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(look ? 0xcde0ff : 0x38bdf8, look ? 1.15 : 1.4);
  rimLight.position.set(0, 3, -3);
  scene.add(rimLight);

  if (blocking) {
    addBlocking(scene, blocking, detailLevel);
    return;
  }

  if (detailLevel !== 'blocking') {
    scene.add(createPrevisProxy({
      name: 'Stand-in', kind: 'actor', shape: 'cylinder', color: '#75869b',
      position: [0, 0.9, 0], size: [0.52, 1.8, 0.36],
    }, detailLevel));
  } else {
    const mannequinGroup = new THREE.Group();
    mannequinGroup.position.set(0, 0, 0);

    const mannequinMat = new THREE.MeshStandardMaterial({
      color: 0x3f3f46,
      roughness: 0.4,
      metalness: 0.2,
    });

    const headGeo = new THREE.SphereGeometry(0.12, 16, 16);
    const head = new THREE.Mesh(headGeo, mannequinMat);
    head.position.y = 1.62;
    mannequinGroup.add(head);

    const torsoGeo = new THREE.CylinderGeometry(0.18, 0.14, 0.65, 12);
    const torso = new THREE.Mesh(torsoGeo, mannequinMat);
    torso.position.y = 1.22;
    mannequinGroup.add(torso);

    const legsGeo = new THREE.CylinderGeometry(0.14, 0.1, 0.9, 12);
    const legs = new THREE.Mesh(legsGeo, mannequinMat);
    legs.position.y = 0.45;
    mannequinGroup.add(legs);

    scene.add(mannequinGroup);
  }

  // Keep the demo props at the same marks as the demo stand-in.
  const pedestalGeo = new THREE.CylinderGeometry(0.3, 0.35, 0.8, 16);
  const pedestalMat = new THREE.MeshStandardMaterial({
    color: 0x18181b,
    roughness: 0.3,
    metalness: 0.8,
  });
  const pedestal = new THREE.Mesh(pedestalGeo, pedestalMat);
  pedestal.name = 'Demo pedestal';
  pedestal.castShadow = look;
  pedestal.receiveShadow = look;
  pedestal.position.set(0.65, 0.4, 0.3);
  scene.add(pedestal);

  const heroPropGeo = new THREE.TorusGeometry(0.1, 0.03, 16, 32);
  const heroPropMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.4,
    roughness: 0.1,
    metalness: 0.9,
  });
  const heroProp = new THREE.Mesh(heroPropGeo, heroPropMat);
  heroProp.name = 'Demo prop';
  heroProp.castShadow = look;
  heroProp.position.set(0.65, 0.92, 0.3);
  heroProp.rotation.x = Math.PI / 3;
  scene.add(heroProp);
}

// One prefiltered room environment per renderer, reused across scenes and tiers.
const roomEnvironments = new WeakMap<THREE.WebGLRenderer, THREE.Texture>();

function roomEnvironment(renderer: THREE.WebGLRenderer) {
  let texture = roomEnvironments.get(renderer);
  if (!texture) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    texture = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    roomEnvironments.set(renderer, texture);
  }
  return texture;
}

function threeToneMapping(transform?: ShowTransform): THREE.ToneMapping {
  if (transform === 'agx') return THREE.AgXToneMapping;
  if (transform === 'neutral') return THREE.NeutralToneMapping;
  return THREE.ACESFilmicToneMapping;
}

export function configurePrevisRenderer(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  const prevDisposeEnv = scene.userData.previsPlaceDisposeEnv as (() => void) | undefined;
  if (prevDisposeEnv) {
    prevDisposeEnv();
    delete scene.userData.previsPlaceDisposeEnv;
  }
  if (scene.userData.previsStagedInPlace) {
    configurePlaceRenderer(renderer);
    scene.userData.previsPlaceDisposeEnv = applyPlaceEnvironment(
      scene,
      renderer,
      scene.userData.previsPlaceEnvironment,
    );
    return;
  }
  const look = scene.userData.previsDetailLevel === 'look';
  const config = scene.userData.previsRenderConfig as PrevisRenderConfig | undefined;
  renderer.shadowMap.enabled = look;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = look ? threeToneMapping(config?.toneMapping) : THREE.NoToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  scene.environment = look ? roomEnvironment(renderer) : null;
  scene.environmentIntensity = 0.45;
}

/** Disposes the renderer and the environment map cached for it. */
export function disposePrevisRenderer(renderer: THREE.WebGLRenderer) {
  roomEnvironments.get(renderer)?.dispose();
  roomEnvironments.delete(renderer);
  renderer.dispose();
  // A browser keeps about 16 contexts and then takes away the oldest, which may be a view still on the page. A canvas
  // that stays on the page is used again (React runs effects twice in development), so that one keeps its context.
  if (!renderer.domElement.isConnected) renderer.forceContextLoss();
}

export function disposePrevisScene(scene: THREE.Scene) {
  const placeRoot = scene.userData.previsPlaceRoot as THREE.Object3D | undefined;
  if (placeRoot) {
    placeRoot.removeFromParent();
    delete scene.userData.previsPlaceRoot;
  }
  const disposePlaceEnv = scene.userData.previsPlaceDisposeEnv as (() => void) | undefined;
  if (disposePlaceEnv) {
    disposePlaceEnv();
    delete scene.userData.previsPlaceDisposeEnv;
  }
  delete scene.userData.previsPlaceEnvironment;
  delete scene.userData.previsStagedInPlace;

  const materials = new Set<THREE.Material>();
  scene.traverse(object => {
    const rig = object.userData.previsActorRig as PrevisActorRig | undefined;
    if (rig) {
      rig.mixer.stopAllAction();
      rig.mixer.uncacheRoot(rig.mixer.getRoot());
    }
    if (object instanceof THREE.DirectionalLight) object.dispose();
    if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
      if (!isSharedPrevisGeometry(object.geometry)) object.geometry.dispose();
      for (const material of [object.material].flat()) materials.add(material);
    }
  });
  for (const material of materials) material.dispose();
  // The environment map belongs to the renderer cache, not the scene.
  scene.environment = null;
  scene.clear();
}

/**
 * Pulls a set's wild walls out of the picture where they would stand between the planned lens and the framed
 * subjects (see `previsCutawayWalls`). Pass no camera (an orbit or edit view) to put every wall back. A pure function
 * of the camera position and the playhead, so exports and frame captures match the live viewport.
 */
export function applyPrevisCutaways(scene: THREE.Scene, camera: THREE.Camera | undefined, timeSec: number, durationSec: number) {
  // Only walls of the shot's own, such as a carriage's. The set's walls are not among its objects and always stay.
  const layout = scene.userData.previsLayout as PrevisLayout | undefined;
  if (!layout) return;
  const progress = THREE.MathUtils.clamp(timeSec / Math.max(0.01, durationSec), 0, 1);
  const hidden = new Set(camera ? previsCutawayWalls(layout, camera.position, progress) : []);
  for (const object of scene.children) {
    const proxy = object.userData.previsProxy as PrevisLayout['objects'][number] | undefined;
    if (proxy && isCutawayWall(proxy)) object.visible = !hidden.has(proxy);
  }
}

export function applyRehearsalBlocking(scene: THREE.Scene, timeSec: number, durationSec: number, draggedObject?: THREE.Object3D) {
  const duration = Math.max(0.01, durationSec);
  const sec = THREE.MathUtils.clamp(timeSec, 0, duration);
  const progress = sec / duration;
  for (const object of scene.children) {
    const motion = object.userData.rehearsalMotion;
    if (!motion || object === draggedObject) continue;
    const carry = object.userData.previsPovCarry as { wearer: PrevisLayout['objects'][number]; radius: number } | undefined;
    if (carry) {
      object.visible = samplePrevisObject(motion, progress).position
        .distanceTo(samplePrevisObject(carry.wearer, progress).position) > carry.radius;
    }
    const bird = object.userData.previsBirdRig as PrevisBirdRig | undefined;
    if (bird) {
      const flight = samplePrevisPose(motion, progress, duration);
      object.position.copy(flight.position);
      object.rotation.order = 'YXZ';
      object.rotation.set(-flight.pitch, flight.yaw, -flight.bank);
      const wings = birdWingPose(bird.span, flight.speed, flight.pitch, sec);
      poseBirdWings(bird, wings.flap, wings.fold, bird.nestled ? 0 : wings.perched);
      continue;
    }
    const pose = samplePrevisObject(motion, progress);
    object.position.copy(pose.position);
    object.rotation.y = pose.yaw;
    const rig = object.userData.previsActorRig as PrevisActorRig | undefined;
    if (!rig) continue;
    const epsilon = 0.001;
    const next = samplePrevisObject(motion, (sec + epsilon) / duration).position;
    const speed = Math.hypot(next.x - pose.position.x, next.z - pose.position.z) / epsilon;
    const stride = motion.size[1] * rig.strideFactor;
    const phase = (previsDistanceTravelled(motion, progress, pose.position) / stride) % 1;
    const stanceWeights = samplePrevisStance(motion, progress, duration);
    poseActorRig(rig, sec, speed, phase, stanceWeights);
  }
}
