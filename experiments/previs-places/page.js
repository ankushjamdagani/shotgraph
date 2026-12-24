import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import {
  DURATION,
  WIDTH,
  HEIGHT,
  fovFor,
  makeShot,
} from '/shot.js';
import { validateEnvironment } from '/environment.js';

let renderer;
let scene;
let camera;
let worldRoot;
let activeShot = null;
let standInGroup = null;
let standInMaterial = null;
let isPrevis = false;
let isPlace = false;
let previsApi = null;
let buildMs = 0;
let disabledShadowLights = 0;
let glRendererName = 'unknown';

function createSkyTexture(skyStops) {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  for (const [stop, color] of skyStops) {
    grad.addColorStop(stop, color);
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function hasNoShadowAncestor(obj, stopAt) {
  let cur = obj;
  while (cur) {
    if (cur.userData && cur.userData.noShadow) return true;
    if (cur === stopAt) break;
    cur = cur.parent;
  }
  return false;
}

function isMaterialOpaque(material) {
  const mats = Array.isArray(material) ? material : [material];
  return mats.every((m) => m && !m.transparent && (m.opacity === undefined || m.opacity >= 1));
}

export function createRenderer() {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  canvas.style.display = 'block';
  document.body.style.margin = '0';
  document.body.style.overflow = 'hidden';
  document.body.appendChild(canvas);

  const r = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  r.setSize(WIDTH, HEIGHT, false);
  r.setPixelRatio(1);
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.AgXToneMapping;
  r.toneMappingExposure = 1.35;
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFShadowMap;
  return r;
}

export function setupSharedEnvironment(targetScene = scene, targetRenderer = renderer, envInput = null) {
  const env = validateEnvironment(envInput);
  RectAreaLightUniformsLib.init();

  if (targetRenderer) {
    targetRenderer.toneMappingExposure = env.exposure;
  }

  const skyGeo = new THREE.SphereGeometry(300, 32, 24);
  const skyMat = new THREE.MeshBasicMaterial({
    map: createSkyTexture(env.sky),
    side: THREE.BackSide,
    fog: false,
    toneMapped: true,
    depthWrite: false,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.name = '__sky__';
  skyMesh.frustumCulled = false;
  targetScene.add(skyMesh);

  const pmrem = new THREE.PMREMGenerator(targetRenderer);
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(skyGeo, skyMat);
  envScene.add(envSky);
  const envRT = pmrem.fromScene(envScene, 0.04);
  targetScene.environment = envRT.texture;
  targetScene.environmentIntensity = env.skyLight;
  pmrem.dispose();

  const hemi = new THREE.HemisphereLight(env.ambient.sky, env.ambient.ground, env.ambient.intensity);
  targetScene.add(hemi);

  const { color: sunColor, intensity: sunIntensity, from, center, size } = env.sun;
  const dir = new THREE.DirectionalLight(sunColor, sunIntensity);
  // Far enough out that everything in the shadow area lies between the light and the far plane.
  const half = size / 2;
  const radius = half * Math.sqrt(3);
  const fromLength = Math.hypot(from[0], from[1], from[2]);
  const dist = Math.max(fromLength, radius + 1);
  dir.position.set(...center.map((c, i) => c + (from[i] / fromLength) * dist));
  dir.target.position.set(center[0], center[1], center[2]);
  targetScene.add(dir.target);
  dir.castShadow = true;
  dir.shadow.mapSize.set(2048, 2048);
  dir.shadow.camera.left = -half;
  dir.shadow.camera.right = half;
  dir.shadow.camera.top = half;
  dir.shadow.camera.bottom = -half;
  dir.shadow.camera.near = dist - radius;
  dir.shadow.camera.far = dist + radius;
  dir.shadow.normalBias = 0.03 * (size / 90);
  targetScene.add(dir);

  targetScene.fog = new THREE.Fog(env.fog.color, env.fog.near, env.fog.far);
}

export function configureWorldShadows(root) {
  let extraShadowLights = 0;
  let disabled = 0;
  root.traverse((obj) => {
    if (obj.isMesh && isMaterialOpaque(obj.material) && !hasNoShadowAncestor(obj, root)) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
    if (obj.isLight && obj.castShadow) {
      if (extraShadowLights < 4) {
        extraShadowLights += 1;
      } else {
        obj.castShadow = false;
        disabled += 1;
      }
    }
  });
  disabledShadowLights += disabled;
  return disabled;
}

function hidePrevisMarkers() {
  const markers = scene?.userData?.previsMarkers;
  if (Array.isArray(markers)) {
    for (const marker of markers) {
      marker.visible = false;
    }
  }
}

export function applyShot(spec, targetCamera = camera) {
  targetCamera.fov = fovFor(spec.mm);
  targetCamera.near = 0.05;
  targetCamera.far = 400;
  targetCamera.aspect = WIDTH / HEIGHT;
  targetCamera.updateProjectionMatrix();
  targetCamera.position.set(spec.position[0], spec.position[1], spec.position[2]);
  targetCamera.lookAt(spec.target[0], spec.target[1], spec.target[2]);
  targetCamera.updateMatrixWorld();
}

function renderAtTime(t) {
  if (worldRoot && worldRoot.userData && typeof worldRoot.userData.update === 'function') {
    worldRoot.userData.update(t);
  }
  if (isPrevis && previsApi) {
    previsApi.applyRehearsalBlocking(scene, t, DURATION);
    hidePrevisMarkers();
  }
}

window.initHarness = async function initHarness(config) {
  renderer = createRenderer();
  activeShot = makeShot(config.site);

  const gl = renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  glRendererName = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(fovFor(35), WIDTH / HEIGHT, 0.05, 400);

  const t0 = performance.now();

  if (config.mode === 'previs') {
    isPrevis = true;
    previsApi = await import('/previs-bundle.js');
    previsApi.setupPrevisScene(scene, config.layout, config.detailLevel);
    previsApi.configurePrevisRenderer(renderer, scene);
    hidePrevisMarkers();
    worldRoot = scene;
  } else if (config.mode === 'place') {
    isPlace = true;
    const placeMod = await import('/placePage.js');
    const loaded = await placeMod.loadSavedPlace('/place/manifest.json', '/place');
    worldRoot = loaded.root;
    setupSharedEnvironment(scene, renderer, loaded.manifest.environment);
    if (!worldRoot || !worldRoot.isObject3D) {
      throw new Error('World build() must return a THREE.Group / Object3D');
    }
    configureWorldShadows(worldRoot);
    scene.add(worldRoot);
  } else {
    const envInput = config.mode === 'json' ? config.worldJson?.environment : config.environment;
    setupSharedEnvironment(scene, renderer, envInput);
    const kit = await import('kit');
    if (config.mode === 'js') {
      const mod = await import('/world.js');
      if (typeof mod.build !== 'function') {
        throw new Error('World module must export function build({ THREE, kit, seed })');
      }
      worldRoot = await mod.build({ THREE, kit, seed: config.seed ?? 1 });
    } else if (config.mode === 'json') {
      const desc = await import('/describe.js');
      const fn = desc.describe || desc.default;
      if (typeof fn !== 'function') {
        throw new Error('describe.js must export describe(json, { THREE, kit, seed })');
      }
      worldRoot = await fn(config.worldJson, { THREE, kit, seed: config.seed ?? 1 });
    } else {
      throw new Error(`Unknown mode: ${config.mode}`);
    }
    if (!worldRoot || !worldRoot.isObject3D) {
      throw new Error('World build() must return a THREE.Group / Object3D');
    }
    configureWorldShadows(worldRoot);
    scene.add(worldRoot);
  }

  buildMs = performance.now() - t0;
  return { glRenderer: glRendererName, buildMs, disabledShadowLights };
};

window.renderTrack = function renderTrack(t) {
  renderAtTime(t);
  applyShot(activeShot.trackCamera(t));
  renderer.render(scene, camera);
};

window.renderScout = function renderScout(name) {
  const spec = activeShot.scouts[name];
  if (!spec) throw new Error(`Unknown scout: ${name}`);
  renderAtTime(0);
  applyShot(spec);
  renderer.render(scene, camera);
};

function updateStandInGroup(poses) {
  if (!standInGroup) {
    standInGroup = new THREE.Group();
    standInGroup.name = '__stand_ins__';
    standInGroup.visible = false;
    scene.add(standInGroup);
  }
  if (!standInMaterial) {
    standInMaterial = new THREE.MeshStandardMaterial({
      color: 0x8a8d91,
      roughness: 0.75,
      metalness: 0.05,
    });
  }
  while (standInGroup.children.length > 0) {
    const child = standInGroup.children.pop();
    child.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
    });
  }
  for (const pose of poses || []) {
    const h = pose.height;
    const headR = Math.min(h * 0.11, 0.13);
    const bodyR = Math.min(h * 0.14, 0.17);
    const bodyTotalH = Math.max(bodyR * 2.1, h - headR * 2.15);
    const cylLen = Math.max(0.01, bodyTotalH - 2 * bodyR);

    const figure = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(bodyR, cylLen, 8, 16), standInMaterial);
    body.position.y = bodyTotalH / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    figure.add(body);

    const head = new THREE.Mesh(new THREE.SphereGeometry(headR, 16, 12), standInMaterial);
    head.position.y = h - headR;
    head.castShadow = true;
    head.receiveShadow = true;
    figure.add(head);

    figure.position.set(pose.position[0], pose.position[1], pose.position[2]);
    standInGroup.add(figure);
  }
  standInGroup.visible = true;
}

window.renderTrackPng = function renderTrackPng(t) {
  if (standInGroup) standInGroup.visible = false;
  window.renderTrack(t);
  return renderer.domElement.toDataURL('image/png');
};

window.renderScoutPng = function renderScoutPng(name) {
  if (standInGroup) standInGroup.visible = false;
  window.renderScout(name);
  return renderer.domElement.toDataURL('image/png');
};

window.renderTrackStandInsPng = function renderTrackStandInsPng(t) {
  updateStandInGroup(activeShot.trackStandIns(t));
  window.renderTrack(t);
  const url = renderer.domElement.toDataURL('image/png');
  standInGroup.visible = false;
  return url;
};

window.renderScoutStandInsPng = function renderScoutStandInsPng(name) {
  const poses = activeShot.standIns?.scouts?.[name] ?? [];
  updateStandInGroup(poses);
  window.renderScout(name);
  const url = renderer.domElement.toDataURL('image/png');
  standInGroup.visible = false;
  return url;
};

window.renderTrackJpeg = function renderTrackJpeg(t, quality = 0.92) {
  window.renderTrack(t);
  return renderer.domElement.toDataURL('image/jpeg', quality);
};

export function readCanvasPixels(targetRenderer = renderer) {
  const gl = targetRenderer.getContext();
  const buf = new Uint8Array(WIDTH * HEIGHT * 4);
  gl.readPixels(0, 0, WIDTH, HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, buf);
  return buf;
}

function hashPixels(buf) {
  let h = 0x811c9dc5;
  for (let i = 0; i < buf.length; i += 1) {
    h ^= buf[i];
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

window.runDeterminismCheck = function runDeterminismCheck() {
  const times = [0, 3.375, 7.5];
  const forward = new Map();
  const forwardHashes = {};
  for (const t of times) {
    window.renderTrack(t);
    const px = readCanvasPixels();
    forward.set(t, px);
    forwardHashes[t] = hashPixels(px);
  }

  for (const t of [1.25, 5.0, 2.1]) {
    window.renderTrack(t);
  }

  let maxChannelDiff = 0;
  const reverseHashes = {};
  for (const t of [...times].reverse()) {
    window.renderTrack(t);
    const px = readCanvasPixels();
    reverseHashes[t] = hashPixels(px);
    const ref = forward.get(t);
    for (let i = 0; i < px.length; i += 1) {
      const d = Math.abs(px[i] - ref[i]);
      if (d > maxChannelDiff) maxChannelDiff = d;
    }
  }

  return {
    identical: maxChannelDiff === 0,
    maxChannelDiff,
    times,
    forwardHashes,
    reverseHashes,
  };
};

window.benchmarkFrames = function benchmarkFrames(count = 30) {
  const gl = renderer.getContext();
  const pixel = new Uint8Array(4);
  const t0 = performance.now();
  for (let i = 0; i < count; i += 1) {
    const t = (i / count) * DURATION;
    window.renderTrack(t);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  }
  const elapsed = performance.now() - t0;
  return elapsed / count;
};

window.collectMetrics = function collectMetrics() {
  window.renderTrack(0);
  worldRoot.updateMatrixWorld(true);

  const triangles = renderer.info.render.triangles;
  const drawCalls = renderer.info.render.calls;
  const textures = renderer.info.memory.textures;
  const geometries = renderer.info.memory.geometries;

  let objects = 0;
  let lights = 0;
  const idCounts = new Map();
  const boundsBelowGroundSet = new Set();
  const box = new THREE.Box3();

  worldRoot.traverse((obj) => {
    if (obj.name === '__sky__') return;
    objects += 1;
    if (obj.isLight) lights += 1;

    const rawId = obj.userData && typeof obj.userData.id === 'string' && obj.userData.id.trim()
      ? obj.userData.id.trim()
      : (!isPlace && typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : '');

    if (rawId) {
      idCounts.set(rawId, (idCounts.get(rawId) || 0) + 1);
      box.setFromObject(obj);
      if (!box.isEmpty() && box.min.y < -0.3) {
        boundsBelowGroundSet.add(rawId);
      }
    }
  });

  const ids = [...idCounts.keys()];
  const duplicateIds = [...idCounts.entries()].filter(([, c]) => c > 1).map(([id]) => id);
  const idSet = new Set(ids);
  const missingIds = (activeShot?.ids || []).filter((id) => !idSet.has(id));

  return {
    renderer: glRendererName,
    triangles,
    drawCalls,
    textures,
    geometries,
    objects,
    lights,
    ids,
    missingIds,
    duplicateIds,
    boundsBelowGround: [...boundsBelowGroundSet],
    buildMs,
    disabledShadowLights,
  };
};
