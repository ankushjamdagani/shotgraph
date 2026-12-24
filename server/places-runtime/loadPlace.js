import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { validateEnvironment } from './environment.js';
import { TEXTURE_SLOTS } from './mergeZone.js';

const MAX_CONCURRENT_ZONES = 6;

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** The picture settings a place is made and checked with. */
export function configurePlaceRenderer(renderer) {
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
}

/** Uses the browser's own hashing where the page is a secure context; the headless bake page is not. */
async function sha256Of(buffer) {
  if (!globalThis.crypto?.subtle) return sha256BufferHex(buffer);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function sha256BufferHex(buffer) {
  const src = new Uint8Array(buffer);
  const bitLen = src.length * 8;
  const paddedLen = Math.ceil((src.length + 9) / 64) * 64;
  const data = new Uint8Array(paddedLen);
  data.set(src);
  data[src.length] = 0x80;
  const view = new DataView(data.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(off + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

function throwIfAborted(signal) {
  if (!signal?.aborted) return;
  if (signal.reason instanceof Error) throw signal.reason;
  throw new DOMException('Aborted', 'AbortError');
}

function restoreZoneMaterials(zoneObj, matRecords, zoneId) {
  zoneObj.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      const key = mat?.userData?.placeMatKey;
      if (!key || !matRecords || !Object.prototype.hasOwnProperty.call(matRecords, key)) {
        throw new Error(`Missing saved material key "${key || '(none)'}" in zone "${zoneId}"`);
      }
      const rec = matRecords[key];
      if (rec.envMapIntensity !== undefined) mat.envMapIntensity = rec.envMapIntensity;
      if (rec.depthWrite !== undefined) mat.depthWrite = rec.depthWrite;
      if (rec.alphaTest !== undefined) mat.alphaTest = rec.alphaTest;
      if (rec.side !== undefined) mat.side = rec.side;
      if (rec.transparent !== undefined) mat.transparent = rec.transparent;
      if (rec.opacity !== undefined) mat.opacity = rec.opacity;
      if (rec.textures) {
        for (const slot of TEXTURE_SLOTS) {
          const tex = mat[slot];
          const tRec = Object.prototype.hasOwnProperty.call(rec.textures, slot) ? rec.textures[slot] : null;
          if (tRec && !tex) {
            throw new Error(`Missing expected texture "${slot}" on material "${key}" in zone "${zoneId}"`);
          }
          if (tex && tRec) {
            if (tRec.anisotropy !== undefined) tex.anisotropy = tRec.anisotropy;
            if (tRec.magFilter !== undefined) tex.magFilter = tRec.magFilter;
            if (tRec.minFilter !== undefined) tex.minFilter = tRec.minFilter;
            if (tRec.wrapS !== undefined) tex.wrapS = tRec.wrapS;
            if (tRec.wrapT !== undefined) tex.wrapT = tRec.wrapT;
            tex.needsUpdate = true;
          } else if (tex && !tRec && (slot === 'metalnessMap' || slot === 'roughnessMap')) {
            mat[slot] = null;
          }
        }
      }
      mat.needsUpdate = true;
    }
  });
}

function buildLightFromRecord(rec) {
  let light;
  if (rec.type === 'PointLight') {
    light = new THREE.PointLight(0xffffff, rec.intensity, rec.distance ?? 0, rec.decay ?? 2);
  } else if (rec.type === 'SpotLight') {
    light = new THREE.SpotLight(
      0xffffff,
      rec.intensity,
      rec.distance ?? 0,
      rec.angle ?? Math.PI / 3,
      rec.penumbra ?? 0,
      rec.decay ?? 2,
    );
  } else if (rec.type === 'RectAreaLight') {
    light = new THREE.RectAreaLight(0xffffff, rec.intensity, rec.width ?? 1, rec.height ?? 1);
  } else if (rec.type === 'DirectionalLight') {
    light = new THREE.DirectionalLight(0xffffff, rec.intensity);
  } else {
    throw new Error(`Unsupported light type in manifest: ${rec.type}`);
  }

  if (Array.isArray(rec.color) && rec.color.length === 3) {
    light.color.setRGB(rec.color[0], rec.color[1], rec.color[2]);
  } else if (typeof rec.color === 'number') {
    light.color.setHex(rec.color);
  }

  light.castShadow = !!rec.castShadow;

  const mat = new THREE.Matrix4().fromArray(rec.worldMatrix);
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  mat.decompose(pos, quat, scale);
  light.position.copy(pos);
  light.quaternion.copy(quat);
  light.scale.copy(scale);
  light.updateMatrixWorld(true);

  if (rec.worldTarget && light.target) {
    light.target.position.set(rec.worldTarget[0], rec.worldTarget[1], rec.worldTarget[2]);
    light.target.updateMatrixWorld(true);
  }

  return light;
}

function disposeObjectSubtree(root) {
  if (!root) return;
  const disposedGeometries = new Set();
  const disposedMaterials = new Set();
  const disposedTextures = new Set();

  root.traverse((obj) => {
    if (obj.geometry && !disposedGeometries.has(obj.geometry)) {
      disposedGeometries.add(obj.geometry);
      obj.geometry.dispose();
    }
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat || disposedMaterials.has(mat)) continue;
        disposedMaterials.add(mat);
        for (const value of Object.values(mat)) {
          if (value && value.isTexture && !disposedTextures.has(value)) {
            disposedTextures.add(value);
            value.dispose();
          }
        }
        mat.dispose();
      }
    }
    if (obj.isLight) {
      obj.shadow?.map?.dispose?.();
      obj.dispose?.();
    }
  });
}

function createSkyTexture(skyStops) {
  const canvas = typeof document !== 'undefined'
    ? document.createElement('canvas')
    : new OffscreenCanvas(4, 256);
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

export function configureWorldShadows(root) {
  let extraShadowLights = 0;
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
      }
    }
  });
}

export async function loadPlace({ manifest, fetchZone, signal } = {}) {
  if (!manifest || typeof manifest !== 'object') {
    throw new Error('loadPlace requires a manifest object');
  }
  if (typeof fetchZone !== 'function') {
    throw new Error('loadPlace requires a fetchZone function');
  }
  throwIfAborted(signal);

  const zones = Array.isArray(manifest.zones) ? manifest.zones : [];
  const parsedZones = new Array(zones.length);
  const loader = new GLTFLoader();
  let nextIndex = 0;

  async function worker() {
    while (true) {
      throwIfAborted(signal);
      const idx = nextIndex;
      nextIndex += 1;
      if (idx >= zones.length) return;

      const zInfo = zones[idx];
      const arrayBuffer = await fetchZone(zInfo);
      throwIfAborted(signal);

      const actualSha = await sha256Of(arrayBuffer);
      if (!zInfo.sha256 || actualSha !== zInfo.sha256) {
        throw new Error(`GLB sha256 mismatch for zone "${zInfo.id}": expected ${zInfo.sha256}, got ${actualSha}`);
      }

      const gltf = await loader.parseAsync(arrayBuffer, '');
      const zoneObj = (gltf.scene.children.length === 1 && gltf.scene.children[0].userData?.id === zInfo.id)
        ? gltf.scene.children[0]
        : gltf.scene;
      restoreZoneMaterials(zoneObj, manifest.materials?.[zInfo.id], zInfo.id);
      parsedZones[idx] = zoneObj;
    }
  }

  try {
    const workerCount = Math.min(MAX_CONCURRENT_ZONES, zones.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    throwIfAborted(signal);
  } catch (err) {
    for (const z of parsedZones) {
      if (z) disposeObjectSubtree(z);
    }
    throw err;
  }

  const root = new THREE.Group();
  root.userData.seed = manifest.seed ?? 1;

  for (const zoneObj of parsedZones) {
    root.add(zoneObj);
  }

  const lightsGroup = new THREE.Group();
  lightsGroup.name = '__place_lights__';
  for (const rec of manifest.lights || []) {
    const light = buildLightFromRecord(rec);
    lightsGroup.add(light);
    if (light.target) {
      lightsGroup.add(light.target);
    }
  }
  root.add(lightsGroup);
  configureWorldShadows(root);
  root.updateMatrixWorld(true);

  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    disposeObjectSubtree(root);
    root.clear();
  }

  return { root, dispose };
}

export function applyPlaceEnvironment(scene, renderer, environment = null) {
  const env = validateEnvironment(environment);
  RectAreaLightUniformsLib.init();

  const prevExposure = renderer ? renderer.toneMappingExposure : null;
  if (renderer) {
    renderer.toneMappingExposure = env.exposure;
  }

  const skyGeo = new THREE.SphereGeometry(300, 32, 24);
  const skyTex = createSkyTexture(env.sky);
  const skyMat = new THREE.MeshBasicMaterial({
    map: skyTex,
    side: THREE.BackSide,
    fog: false,
    toneMapped: true,
    depthWrite: false,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.name = '__sky__';
  skyMesh.frustumCulled = false;
  scene.add(skyMesh);

  let envRT = null;
  if (renderer) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const envSky = new THREE.Mesh(skyGeo, skyMat);
    envScene.add(envSky);
    envRT = pmrem.fromScene(envScene, 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = env.skyLight;
    pmrem.dispose();
  }

  const hemi = new THREE.HemisphereLight(env.ambient.sky, env.ambient.ground, env.ambient.intensity);
  scene.add(hemi);

  const { color: sunColor, intensity: sunIntensity, from, center, size } = env.sun;
  const dir = new THREE.DirectionalLight(sunColor, sunIntensity);
  const half = size / 2;
  const radius = half * Math.sqrt(3);
  const fromLength = Math.hypot(from[0], from[1], from[2]);
  const dist = Math.max(fromLength, radius + 1);
  dir.position.set(...center.map((c, i) => c + (from[i] / fromLength) * dist));
  dir.target.position.set(center[0], center[1], center[2]);
  scene.add(dir.target);
  dir.castShadow = true;
  dir.shadow.mapSize.set(2048, 2048);
  dir.shadow.camera.left = -half;
  dir.shadow.camera.right = half;
  dir.shadow.camera.top = half;
  dir.shadow.camera.bottom = -half;
  dir.shadow.camera.near = dist - radius;
  dir.shadow.camera.far = dist + radius;
  dir.shadow.normalBias = 0.03 * (size / 90);
  scene.add(dir);

  scene.fog = new THREE.Fog(env.fog.color, env.fog.near, env.fog.far);

  let disposed = false;
  return function dispose() {
    if (disposed) return;
    disposed = true;
    scene.remove(skyMesh);
    scene.remove(hemi);
    scene.remove(dir);
    scene.remove(dir.target);
    scene.environment = null;
    scene.fog = null;
    if (renderer && prevExposure !== null) {
      renderer.toneMappingExposure = prevExposure;
    }
    skyGeo.dispose();
    skyMat.dispose();
    skyTex.dispose();
    envRT?.dispose();
    hemi.dispose?.();
    dir.shadow?.map?.dispose?.();
    dir.dispose?.();
  };
}
