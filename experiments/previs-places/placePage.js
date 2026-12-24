import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  WIDTH,
  HEIGHT,
  makeShot,
} from '/shot.js';
import { validateEnvironment } from '/environment.js';
import {
  createRenderer,
  setupSharedEnvironment,
  configureWorldShadows,
  applyShot,
  readCanvasPixels,
} from '/page.js';
import {
  assertSupportedMaterial,
  getOwnerObject,
  hasNoShadow,
  materialSignature,
  mergeZone,
  TEXTURE_SLOTS,
  textureSignature,
} from '/mergeZone.js';

/**
 * GLTFExporter warnings handled on purpose during bake:
 * 1. "THREE.GLTFExporter: Merged metalnessMap and roughnessMap textures."
 *    Expected: kit.js materials supply roughnessMap/metalnessMap separately, which glTF 2.0 packs into metallicRoughnessTexture.
 * Any other console.warn emitted by GLTFExporter fails the bake.
 */
const HANDLED_EXPORTER_WARNINGS = [
  'THREE.GLTFExporter: Merged metalnessMap and roughnessMap textures.',
];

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

function boxToPlain(box) {
  if (box.isEmpty()) {
    return { min: [0, 0, 0], max: [0, 0, 0] };
  }
  return {
    min: [box.min.x, box.min.y, box.min.z],
    max: [box.max.x, box.max.y, box.max.z],
  };
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function getZoneId(obj, fallbackIdx) {
  if (obj.userData && typeof obj.userData.id === 'string' && obj.userData.id.trim()) {
    return obj.userData.id.trim();
  }
  return `zone.${fallbackIdx}`;
}

function getLightType(light) {
  if (light.isPointLight) return 'PointLight';
  if (light.isSpotLight) return 'SpotLight';
  if (light.isRectAreaLight) return 'RectAreaLight';
  if (light.isDirectionalLight) return 'DirectionalLight';
  return light.type || 'Light';
}

function extractLightRecord(light, zoneId) {
  const targetPos = (light.isSpotLight || light.isDirectionalLight) && light.target
    ? light.target.getWorldPosition(new THREE.Vector3()).toArray()
    : null;
  return {
    zone: zoneId,
    type: getLightType(light),
    color: light.color ? [light.color.r, light.color.g, light.color.b] : [1, 1, 1],
    intensity: light.intensity ?? 1,
    distance: light.distance ?? null,
    decay: light.decay ?? null,
    angle: light.angle ?? null,
    penumbra: light.penumbra ?? null,
    width: light.width ?? null,
    height: light.height ?? null,
    castShadow: !!light.castShadow,
    worldMatrix: Array.from(light.matrixWorld.elements),
    worldTarget: targetPos,
  };
}

function stripLightsFromZone(zoneObj, zoneId) {
  const lights = [];
  if (zoneObj.isLight) {
    lights.push(extractLightRecord(zoneObj, zoneId));
    if (zoneObj.parent) zoneObj.parent.remove(zoneObj);
    if (zoneObj.target && zoneObj.target.parent) {
      zoneObj.target.parent.remove(zoneObj.target);
    }
    const emptyGroup = new THREE.Group();
    emptyGroup.userData = { id: zoneId };
    return { exportTarget: emptyGroup, lights };
  }

  const toRemove = [];
  zoneObj.traverse((obj) => {
    if (obj.isLight) {
      lights.push(extractLightRecord(obj, zoneId));
      toRemove.push(obj);
      if (obj.target && obj.target.parent) {
        toRemove.push(obj.target);
      }
    }
  });
  for (const obj of toRemove) {
    if (obj.parent) obj.parent.remove(obj);
  }

  zoneObj.traverse((obj) => {
    if (obj.isLight) {
      throw new Error(`Light remained in zone "${zoneId}" after stripping`);
    }
  });

  return { exportTarget: zoneObj, lights };
}

function collectAndTagMaterials(zoneObj, zoneId) {
  const matRecords = Object.create(null);
  const seen = new Map();
  let matIdx = 0;

  zoneObj.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat || seen.has(mat)) continue;
      const key = `${zoneId}#${matIdx}`;
      matIdx += 1;
      assertSupportedMaterial(mat, mat.name || key, THREE);
      seen.set(mat, key);
      mat.userData = mat.userData || {};
      mat.userData.placeMatKey = key;

      const textures = Object.create(null);
      for (const slot of TEXTURE_SLOTS) {
        const tex = mat[slot];
        if (tex) {
          textures[slot] = {
            anisotropy: tex.anisotropy,
            magFilter: tex.magFilter,
            minFilter: tex.minFilter,
            wrapS: tex.wrapS,
            wrapT: tex.wrapT,
          };
        }
      }

      matRecords[key] = {
        envMapIntensity: mat.envMapIntensity ?? 1,
        depthWrite: mat.depthWrite,
        alphaTest: mat.alphaTest ?? 0,
        side: mat.side,
        transparent: !!mat.transparent,
        opacity: mat.opacity ?? 1,
        textures,
      };
    }
  });

  return matRecords;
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

function accumulateOwnerMaterialStats(mesh, ownerId, matSig, noShadow, statsMap) {
  const geo = mesh.geometry;
  if (!geo || !geo.attributes?.position) return;
  const posAttr = geo.attributes.position;
  const normAttr = geo.attributes.normal || null;
  const idx = geo.index;
  const drawRangeStart = geo.drawRange?.start ?? 0;
  const rawCount = idx ? idx.count : posAttr.count;
  const drawRangeCount = Math.min(rawCount - drawRangeStart, geo.drawRange?.count ?? Infinity);
  if (drawRangeCount < 3) return;

  const key = `${ownerId}::${matSig}::${noShadow ? 1 : 0}`;
  let entry = statsMap.get(key);
  if (!entry) {
    entry = {
      ownerId,
      matSig,
      noShadow: !!noShadow,
      triangles: 0,
      area: 0,
      centroidSum: [0, 0, 0],
      normalSum: [0, 0, 0],
      normalDotSum: 0,
      negDotArea: 0,
    };
    statsMap.set(key, entry);
  }

  const instanceCount = mesh.isInstancedMesh ? mesh.count : 1;
  const instMat = new THREE.Matrix4();
  const worldMat = new THREE.Matrix4();
  const normalMat = new THREE.Matrix3();

  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const cross = new THREE.Vector3();
  const n0 = new THREE.Vector3();
  const n1 = new THREE.Vector3();
  const n2 = new THREE.Vector3();
  const nMean = new THREE.Vector3();
  const faceNormal = new THREE.Vector3();

  for (let instIdx = 0; instIdx < instanceCount; instIdx += 1) {
    if (mesh.isInstancedMesh) {
      mesh.getMatrixAt(instIdx, instMat);
      worldMat.multiplyMatrices(mesh.matrixWorld, instMat);
    } else {
      worldMat.copy(mesh.matrixWorld);
    }
    const mirrored = worldMat.determinant() < 0;
    normalMat.getNormalMatrix(worldMat);

    for (let i = drawRangeStart; i + 2 < drawRangeStart + drawRangeCount; i += 3) {
      const i0 = idx ? idx.getX(i) : i;
      const i1 = idx ? idx.getX(i + 1) : i + 1;
      const i2 = idx ? idx.getX(i + 2) : i + 2;

      v0.fromBufferAttribute(posAttr, i0).applyMatrix4(worldMat);
      v1.fromBufferAttribute(posAttr, i1).applyMatrix4(worldMat);
      v2.fromBufferAttribute(posAttr, i2).applyMatrix4(worldMat);

      e1.subVectors(v1, v0);
      e2.subVectors(v2, v0);
      cross.crossVectors(e1, e2);
      const triArea = 0.5 * cross.length();

      entry.triangles += 1;
      entry.area += triArea;
      entry.centroidSum[0] += ((v0.x + v1.x + v2.x) / 3) * triArea;
      entry.centroidSum[1] += ((v0.y + v1.y + v2.y) / 3) * triArea;
      entry.centroidSum[2] += ((v0.z + v1.z + v2.z) / 3) * triArea;

      faceNormal.copy(cross);
      if (faceNormal.lengthSq() > 0) {
        faceNormal.normalize();
        if (mirrored) faceNormal.negate();
      }

      if (normAttr) {
        n0.fromBufferAttribute(normAttr, i0).applyMatrix3(normalMat).normalize();
        n1.fromBufferAttribute(normAttr, i1).applyMatrix3(normalMat).normalize();
        n2.fromBufferAttribute(normAttr, i2).applyMatrix3(normalMat).normalize();
        nMean.copy(n0).add(n1).add(n2).multiplyScalar(1 / 3);
      } else {
        nMean.copy(faceNormal);
      }
      const dot = faceNormal.dot(nMean);
      entry.normalSum[0] += nMean.x * triArea;
      entry.normalSum[1] += nMean.y * triArea;
      entry.normalSum[2] += nMean.z * triArea;
      entry.normalDotSum += dot * triArea;
      if (dot < 0) entry.negDotArea += triArea;
    }
  }
}

/**
 * World bounds from every vertex of every instance. Box3.setFromObject transforms each geometry's
 * box instead, which is too large for tilted pieces and changes when pieces are merged.
 */
function exactBounds(root, target) {
  target.makeEmpty();
  root.updateWorldMatrix(true, true);
  const point = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  root.traverse((obj) => {
    const position = obj.isMesh && obj.geometry?.getAttribute('position');
    if (!position) return;
    const copies = obj.isInstancedMesh ? obj.count : 1;
    for (let c = 0; c < copies; c += 1) {
      matrix.copy(obj.matrixWorld);
      if (obj.isInstancedMesh) {
        obj.getMatrixAt(c, instanceMatrix);
        matrix.multiply(instanceMatrix);
      }
      for (let i = 0; i < position.count; i += 1) {
        target.expandByPoint(point.fromBufferAttribute(position, i).applyMatrix4(matrix));
      }
    }
  });
  return target;
}
const instanceMatrix = new THREE.Matrix4();

function collectZoneStructure(zoneObj, zoneId, { withOwnerStats = false } = {}) {
  zoneObj.updateMatrixWorld(true);
  let triangles = 0;
  let meshes = 0;
  let instancedMeshCount = 0;
  let instances = 0;
  let transparentMeshes = 0;
  let noShadowTriangles = 0;
  const textureSets = {};
  for (const slot of TEXTURE_SLOTS) textureSets[slot] = new Set();

  const objects = [];
  const allIds = [];
  const coloredInstancedMeshes = [];
  const ownerMaterialStats = withOwnerStats ? new Map() : null;
  const texCache = new WeakMap();
  const box = new THREE.Box3();
  const tmpMat = new THREE.Matrix4();
  const tmpCol = new THREE.Color();

  zoneObj.traverse((obj) => {
    if (obj.isMesh) {
      const geo = obj.geometry;
      const rawCount = geo?.index ? geo.index.count : (geo?.attributes?.position?.count || 0);
      const start = geo?.drawRange?.start ?? 0;
      const activeCount = Math.max(0, Math.min(rawCount - start, geo?.drawRange?.count ?? Infinity));
      const count = obj.isInstancedMesh ? obj.count : 1;
      const triCount = Math.round((activeCount / 3) * count);
      triangles += triCount;
      if (hasNoShadow(obj, zoneObj)) {
        noShadowTriangles += triCount;
      }

      if (obj.isInstancedMesh) {
        instancedMeshCount += 1;
        instances += obj.count;
        if (obj.instanceColor) {
          const matrices = [];
          const colors = [];
          for (let i = 0; i < obj.count; i += 1) {
            obj.getMatrixAt(i, tmpMat);
            matrices.push(Array.from(tmpMat.elements));
            obj.getColorAt(i, tmpCol);
            colors.push([tmpCol.r, tmpCol.g, tmpCol.b]);
          }
          coloredInstancedMeshes.push({ count: obj.count, matrices, colors });
        }
      } else {
        meshes += 1;
      }

      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const isTransparent = mats.some((m) => m && (m.transparent || (m.opacity !== undefined && m.opacity < 1)));
      if (isTransparent) transparentMeshes += 1;

      for (const m of mats) {
        if (!m) continue;
        for (const slot of TEXTURE_SLOTS) {
          if (m[slot]) {
            textureSets[slot].add(textureSignature(m[slot], texCache, {
              normalizeForCheck: true,
              greenOnly: slot === 'roughnessMap',
              includePixels: true,
            }));
          }
        }
      }

      if (withOwnerStats && !Array.isArray(obj.material) && obj.material) {
        const ownerObj = getOwnerObject(obj, zoneObj);
        const ownerId = getZoneId(ownerObj, 0);
        const matSig = materialSignature(obj.material, texCache, { normalizeForCheck: true, includePixels: true });
        const ns = hasNoShadow(obj, zoneObj);
        accumulateOwnerMaterialStats(obj, ownerId, matSig, ns, ownerMaterialStats);
      }
    }

    const id = obj.userData && typeof obj.userData.id === 'string' && obj.userData.id.trim()
      ? obj.userData.id.trim()
      : null;
    if (id) {
      allIds.push(id);
      let parentId = null;
      let cur = obj.parent;
      while (cur) {
        if (cur.userData && typeof cur.userData.id === 'string' && cur.userData.id.trim()) {
          parentId = cur.userData.id.trim();
          break;
        }
        if (cur === zoneObj) break;
        cur = cur.parent;
      }
      exactBounds(obj, box);
      objects.push({
        id,
        parentId,
        worldMatrix: Array.from(obj.matrixWorld.elements),
        bounds: boxToPlain(box),
      });
    }
  });

  const zoneBox = exactBounds(zoneObj, new THREE.Box3());

  return {
    id: zoneId,
    draws: meshes + instancedMeshCount,
    triangles,
    meshes,
    instancedMeshCount,
    instances,
    transparentMeshes,
    noShadowTriangles,
    textureSets,
    bounds: boxToPlain(zoneBox),
    allIds,
    objects,
    coloredInstancedMeshes,
    ownerMaterialStats,
  };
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
      rec.decay ?? 2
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

export async function loadSavedPlace(manifestUrl = '/place/manifest.json', baseUrl = '/place') {
  const t0 = performance.now();
  const resp = await fetch(manifestUrl);
  if (!resp.ok) {
    throw new Error(`Failed to fetch manifest (${resp.status}): ${manifestUrl}`);
  }
  const manifest = await resp.json();

  const loader = new GLTFLoader();
  const root = new THREE.Group();
  root.userData.seed = manifest.seed ?? 1;

  const zoneObjects = [];
  for (const zInfo of manifest.zones || []) {
    const glbUrl = `${baseUrl}/${zInfo.file}`;
    const glbResp = await fetch(glbUrl);
    if (!glbResp.ok) {
      throw new Error(`Failed to fetch zone GLB (${glbResp.status}) for zone "${zInfo.id}": ${glbUrl}`);
    }
    const arrayBuffer = await glbResp.arrayBuffer();
    const actualSha = sha256BufferHex(arrayBuffer);
    if (!zInfo.sha256 || actualSha !== zInfo.sha256) {
      throw new Error(`GLB sha256 mismatch for zone "${zInfo.id}": expected ${zInfo.sha256}, got ${actualSha}`);
    }

    const gltf = await loader.parseAsync(arrayBuffer, glbUrl);
    const zoneObj = (gltf.scene.children.length === 1 && gltf.scene.children[0].userData?.id === zInfo.id)
      ? gltf.scene.children[0]
      : gltf.scene;
    restoreZoneMaterials(zoneObj, manifest.materials?.[zInfo.id], zInfo.id);
    root.add(zoneObj);
    zoneObjects.push({ id: zInfo.id, obj: zoneObj });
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
  root.updateMatrixWorld(true);

  const loadMs = performance.now() - t0;
  return { root, manifest, zoneObjects, lightsGroup, loadMs };
}

async function exportZoneGlbBase64(zoneObj) {
  const exporter = new GLTFExporter();
  const unhandledWarnings = [];
  const origWarn = console.warn;
  const origToBlob = HTMLCanvasElement.prototype.toBlob;
  let toBlobChain = Promise.resolve();

  HTMLCanvasElement.prototype.toBlob = function deterministicToBlob(callback, type, quality) {
    const canvas = this;
    toBlobChain = toBlobChain.then(() => new Promise((resolve) => {
      origToBlob.call(canvas, (blob) => {
        try {
          callback(blob);
        } finally {
          resolve();
        }
      }, type, quality);
    }));
  };

  console.warn = (...args) => {
    const msg = args.map((a) => String(a)).join(' ');
    if (HANDLED_EXPORTER_WARNINGS.some((w) => msg.includes(w))) {
      return;
    }
    unhandledWarnings.push(msg);
  };

  let buffer;
  try {
    buffer = await exporter.parseAsync(zoneObj, { binary: true, onlyVisible: false });
  } finally {
    console.warn = origWarn;
    HTMLCanvasElement.prototype.toBlob = origToBlob;
  }

  if (unhandledWarnings.length > 0) {
    throw new Error(`Unhandled GLTFExporter warning(s): ${unhandledWarnings.join(' | ')}`);
  }
  return arrayBufferToBase64(buffer);
}

window.bakePlace = async function bakePlace({ sourceJson, seed = 1, onlyZones = null, site }) {
  const shot = makeShot(site);
  const kit = await import('kit');
  const desc = await import('/describe.js');
  const fn = desc.describe || desc.default;
  const worldRoot = await fn(sourceJson, { THREE, kit, seed });
  configureWorldShadows(worldRoot);
  worldRoot.updateMatrixWorld(true);

  const onlySet = Array.isArray(onlyZones) && onlyZones.length > 0 ? new Set(onlyZones) : null;
  const bakedZones = [];
  const shadowStatesByZone = Object.create(null);

  const childrenCopy = [...worldRoot.children];
  for (let i = 0; i < childrenCopy.length; i += 1) {
    const zoneObj = childrenCopy[i];
    const zoneId = getZoneId(zoneObj, i);

    const zoneShadows = [];
    zoneObj.traverse((obj) => {
      if (obj.isLight) zoneShadows.push(!!obj.castShadow);
    });
    shadowStatesByZone[zoneId] = zoneShadows;

    if (onlySet && !onlySet.has(zoneId)) continue;

    const { exportTarget, lights } = stripLightsFromZone(zoneObj, zoneId);
    mergeZone(exportTarget, { THREE });
    const materials = collectAndTagMaterials(exportTarget, zoneId);
    const structure = collectZoneStructure(exportTarget, zoneId);
    const glbBase64 = await exportZoneGlbBase64(exportTarget);

    bakedZones.push({
      id: zoneId,
      lights,
      materials,
      structure: {
        draws: structure.draws,
        triangles: structure.triangles,
        meshes: structure.meshes,
        instances: structure.instances,
        bounds: structure.bounds,
        objects: structure.objects,
      },
      glbBase64,
    });
  }

  const bookmarks = {
    scouts: shot.scouts,
    track: shot.trackTimes.map((t) => ({ t, ...shot.trackCamera(t) })),
  };

  return { seed, zones: bakedZones, shadowStatesByZone, bookmarks };
};

function compareNumArrays(a, b, tol) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (Math.abs(a[i] - b[i]) > tol) return false;
  }
  return true;
}

function collectLightsFromRoot(root, zoneIdsOrdered) {
  root.updateMatrixWorld(true);
  const lights = [];
  root.traverse((obj) => {
    if (!obj.isLight) return;
    let zoneId = obj.userData?.zone;
    if (!zoneId) {
      for (let i = 0; i < root.children.length; i += 1) {
        const top = root.children[i];
        if (top.name === '__place_lights__') continue;
        let found = false;
        top.traverse((c) => { if (c === obj) found = true; });
        if (found) {
          zoneId = zoneIdsOrdered[i] || getZoneId(top, i);
          break;
        }
      }
    }
    lights.push(extractLightRecord(obj, zoneId || 'unknown'));
  });
  return lights;
}

function renderAmplifiedDiffDataUrl(bufA, bufB) {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(WIDTH, HEIGHT);
  const out = img.data;

  for (let y = 0; y < HEIGHT; y += 1) {
    const srcY = HEIGHT - 1 - y;
    for (let x = 0; x < WIDTH; x += 1) {
      const srcIdx = (srcY * WIDTH + x) * 4;
      const dstIdx = (y * WIDTH + x) * 4;
      out[dstIdx] = Math.min(255, Math.abs(bufA[srcIdx] - bufB[srcIdx]) * 8);
      out[dstIdx + 1] = Math.min(255, Math.abs(bufA[srcIdx + 1] - bufB[srcIdx + 1]) * 8);
      out[dstIdx + 2] = Math.min(255, Math.abs(bufA[srcIdx + 2] - bufB[srcIdx + 2]) * 8);
      out[dstIdx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

function computePixelMetrics(bufA, bufB) {
  const totalPixels = WIDTH * HEIGHT;
  let sumAbs = 0;
  let over16 = 0;
  for (let i = 0; i < bufA.length; i += 4) {
    const dr = Math.abs(bufA[i] - bufB[i]);
    const dg = Math.abs(bufA[i + 1] - bufB[i + 1]);
    const db = Math.abs(bufA[i + 2] - bufB[i + 2]);
    sumAbs += dr + dg + db;
    if (dr > 16 || dg > 16 || db > 16) {
      over16 += 1;
    }
  }
  return {
    meanAbsDiff: sumAbs / (totalPixels * 3),
    shareOver16Pct: (over16 / totalPixels) * 100,
  };
}

function findSmallestMarkedMergedMesh(loadedB, filterFn) {
  let best = null;
  let bestTris = Infinity;
  for (const z of loadedB.zoneObjects) {
    z.obj.traverse((obj) => {
      if (!obj.isMesh || obj.isInstancedMesh) return;
      if (obj.userData?.placeMerged !== true) return;
      if (!filterFn(obj)) return;
      const geo = obj.geometry;
      const cnt = geo?.index ? geo.index.count : (geo?.attributes?.position?.count || 0);
      const tris = Math.floor(cnt / 3);
      if (tris < bestTris) {
        bestTris = tris;
        best = obj;
      }
    });
  }
  return best;
}

function applyBreak(breakMode, loadedB) {
  if (!breakMode) return;
  if (breakMode === 'light') {
    const firstLight = loadedB.lightsGroup.children.find((c) => c.isLight);
    if (!firstLight) throw new Error('--break light: no light found to drop');
    loadedB.lightsGroup.remove(firstLight);
    return;
  }
  if (breakMode === 'zone') {
    if (loadedB.zoneObjects.length === 0) throw new Error('--break zone: no zone found to drop');
    const z = loadedB.zoneObjects.shift();
    loadedB.root.remove(z.obj);
    return;
  }
  if (breakMode === 'id') {
    for (const z of loadedB.zoneObjects) {
      let target = null;
      z.obj.traverse((obj) => {
        if (!target && obj !== z.obj && obj.userData && obj.userData.id) {
          target = obj;
        }
      });
      if (target) {
        delete target.userData.id;
        return;
      }
    }
    throw new Error('--break id: no nested id found to drop');
  }
  if (breakMode === 'color') {
    for (const z of loadedB.zoneObjects) {
      let target = null;
      z.obj.traverse((obj) => {
        if (!target && obj.isInstancedMesh && obj.instanceColor && obj.count > 0) {
          target = obj;
        }
      });
      if (target) {
        const c = new THREE.Color();
        target.getColorAt(0, c);
        target.setColorAt(0, new THREE.Color(1 - c.r, 1 - c.g, 1 - c.b));
        target.instanceColor.needsUpdate = true;
        return;
      }
    }
    throw new Error('--break color: no InstancedMesh with instanceColor found to damage');
  }
  if (breakMode === 'shadow') {
    for (const z of loadedB.zoneObjects) {
      let target = null;
      z.obj.traverse((obj) => {
        if (!target && obj.userData && obj.userData.noShadow) {
          target = obj;
        }
      });
      if (target) {
        delete target.userData.noShadow;
        return;
      }
    }
    throw new Error('--break shadow: no object with userData.noShadow found to damage');
  }
  if (breakMode === 'normals') {
    const target = findSmallestMarkedMergedMesh(loadedB, (obj) => Boolean(obj.geometry?.attributes?.normal));
    if (!target) {
      throw new Error('--break normals: no marked merged non-instanced mesh with normals found');
    }
    const norm = target.geometry.attributes.normal;
    for (let i = 0; i < norm.array.length; i += 1) {
      norm.array[i] = -norm.array[i];
    }
    norm.needsUpdate = true;
    return;
  }
  if (breakMode === 'piece') {
    const target = findSmallestMarkedMergedMesh(loadedB, (obj) => {
      const geo = obj.geometry;
      const cnt = geo?.index ? geo.index.count : (geo?.attributes?.position?.count || 0);
      return cnt >= 6;
    });
    if (!target) {
      throw new Error('--break piece: no marked merged non-instanced mesh with >= 2 triangles found');
    }
    const geo = target.geometry;
    if (geo.index) {
      const oldIdx = geo.index;
      const newCount = oldIdx.count - 3;
      const Ctor = oldIdx.array.constructor;
      const nextArr = new Ctor(newCount);
      nextArr.set(oldIdx.array.subarray(0, newCount));
      geo.setIndex(new THREE.BufferAttribute(nextArr, 1));
    } else {
      const oldPos = geo.attributes.position;
      const newCount = oldPos.count - 3;
      for (const name of Object.keys(geo.attributes)) {
        const attr = geo.attributes[name];
        const Ctor = attr.array.constructor;
        const nextArr = new Ctor(newCount * attr.itemSize);
        nextArr.set(attr.array.subarray(0, newCount * attr.itemSize));
        geo.setAttribute(name, new THREE.BufferAttribute(nextArr, attr.itemSize, attr.normalized));
      }
    }
    return;
  }
  throw new Error(`Unknown --break mode: ${breakMode}`);
}

function findDups(ids) {
  const seen = new Set();
  const dups = [];
  for (const id of ids) {
    if (seen.has(id)) dups.push(id);
    seen.add(id);
  }
  return [...new Set(dups)];
}

function closeWithRelOrAbs(a, b, tolRel = 1e-3, tolAbs = 1e-3) {
  const limit = Math.max(tolAbs, tolRel * Math.max(Math.abs(a), Math.abs(b)));
  return Math.abs(a - b) <= limit;
}

window.runPlaceCheck = async function runPlaceCheck({ sourceJson, seed = 1, breakMode = null, site }) {
  const shot = makeShot(site);
  const renderer = createRenderer();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, WIDTH / HEIGHT, 0.05, 400);

  const kit = await import('kit');
  const desc = await import('/describe.js');
  const fn = desc.describe || desc.default;

  const rootA = await fn(sourceJson, { THREE, kit, seed });
  configureWorldShadows(rootA);
  rootA.updateMatrixWorld(true);

  const loadedB = await loadSavedPlace('/place/manifest.json', '/place');
  const rootB = loadedB.root;
  const envA = validateEnvironment(sourceJson.environment);
  const envB = validateEnvironment(loadedB.manifest.environment);
  setupSharedEnvironment(scene, renderer, envA);
  let lIdx = 0;
  for (const child of loadedB.lightsGroup.children) {
    if (child.isLight) {
      child.userData = child.userData || {};
      child.userData.zone = loadedB.manifest.lights[lIdx]?.zone || 'unknown';
      lIdx += 1;
    }
  }

  applyBreak(breakMode, loadedB);
  configureWorldShadows(rootB);
  rootB.updateMatrixWorld(true);

  const structureDiffs = [];
  if (JSON.stringify(envA) !== JSON.stringify(envB)) {
    structureDiffs.push('Environment in manifest.json differs from source.json');
  }
  const zonesA = rootA.children.map((obj, i) => collectZoneStructure(obj, getZoneId(obj, i), { withOwnerStats: true }));
  const zonesB = loadedB.zoneObjects.map((z) => collectZoneStructure(z.obj, z.id, { withOwnerStats: true }));

  const dupsA = findDups(zonesA.flatMap((z) => z.allIds));
  const dupsB = findDups(zonesB.flatMap((z) => z.allIds));
  if (dupsA.length > 0) structureDiffs.push(`Duplicate ids in source tree A: [${dupsA.join(',')}]`);
  if (dupsB.length > 0) structureDiffs.push(`Duplicate ids in loaded tree B: [${dupsB.join(',')}]`);

  const zoneIdsA = zonesA.map((z) => z.id);
  const zoneIdsB = zonesB.map((z) => z.id);
  if (JSON.stringify(zoneIdsA) !== JSON.stringify(zoneIdsB)) {
    structureDiffs.push(`Zone ids mismatch: A=[${zoneIdsA.join(',')}] B=[${zoneIdsB.join(',')}]`);
  }

  const manifestZoneMap = new Map((loadedB.manifest.zones || []).map((z) => [z.id, z]));
  const mapB = new Map(zonesB.map((z) => [z.id, z]));
  const TOL_MM = 0.001;
  const TOL_INST = 1e-4;
  const TOL_COLOR = 1e-5;

  for (const za of zonesA) {
    const zb = mapB.get(za.id);
    if (!zb) continue;

    // Compare loaded mesh and instance counts against manifest
    const mEntry = manifestZoneMap.get(za.id);
    if (mEntry) {
      if (zb.meshes !== mEntry.meshes) {
        structureDiffs.push(`${za.id}: loaded meshes=${zb.meshes} differs from manifest=${mEntry.meshes}`);
      }
      if (zb.instances !== mEntry.instances) {
        structureDiffs.push(`${za.id}: loaded instances=${zb.instances} differs from manifest=${mEntry.instances}`);
      }
    }

    if (za.triangles !== zb.triangles) structureDiffs.push(`${za.id}: triangles A=${za.triangles} B=${zb.triangles}`);
    if (za.noShadowTriangles !== zb.noShadowTriangles) {
      structureDiffs.push(`${za.id}: noShadowTriangles A=${za.noShadowTriangles} B=${zb.noShadowTriangles}`);
    }
    if (za.transparentMeshes !== zb.transparentMeshes) {
      structureDiffs.push(`${za.id}: transparentMeshes A=${za.transparentMeshes} B=${zb.transparentMeshes}`);
    }
    for (const slot of TEXTURE_SLOTS) {
      const setA = za.textureSets[slot];
      const setB = zb.textureSets[slot];
      const missing = [...setA].filter((s) => !setB.has(s));
      const extra = [...setB].filter((s) => !setA.has(s));
      if (missing.length > 0 || extra.length > 0) {
        structureDiffs.push(
          `${za.id}: texture.${slot} content mismatch (A=${setA.size}, B=${setB.size}, missing=${missing.length}, extra=${extra.length})`
        );
      }
    }

    // Compare per-(ownerId, materialSignature) triangle count, surface area, centroid, and mean normal
    const keysA = [...za.ownerMaterialStats.keys()].sort();
    const keysB = [...zb.ownerMaterialStats.keys()].sort();
    if (JSON.stringify(keysA) !== JSON.stringify(keysB)) {
      const onlyA = keysA.filter((k) => !zb.ownerMaterialStats.has(k));
      const onlyB = keysB.filter((k) => !za.ownerMaterialStats.has(k));
      structureDiffs.push(
        `${za.id}: owner+material keys mismatch (A=${keysA.length}, B=${keysB.length}, onlyA=${onlyA.length}, onlyB=${onlyB.length}) ` +
        `sampleA=[${onlyA[0] || ''}] sampleB=[${onlyB[0] || ''}]`
      );
    } else {
      for (const k of keysA) {
        const sa = za.ownerMaterialStats.get(k);
        const sb = zb.ownerMaterialStats.get(k);
        if (sa.triangles !== sb.triangles) {
          structureDiffs.push(`${za.id}/${sa.ownerId}: triangles A=${sa.triangles} B=${sb.triangles}`);
          continue;
        }
        if (!closeWithRelOrAbs(sa.area, sb.area, 1e-3, 1e-4)) {
          structureDiffs.push(`${za.id}/${sa.ownerId}: surface area A=${sa.area.toFixed(4)} B=${sb.area.toFixed(4)}`);
          continue;
        }
        if (sa.area > 0) {
          const negTol = Math.max(1e-4, 1e-5 * sa.area);
          if (Math.abs(sa.negDotArea - sb.negDotArea) > negTol) {
            structureDiffs.push(
              `${za.id}/${sa.ownerId}: negDotArea A=${sa.negDotArea.toFixed(6)} B=${sb.negDotArea.toFixed(6)}`
            );
            continue;
          }
          const da = sa.normalDotSum / sa.area;
          const db = sb.normalDotSum / sb.area;
          if (!closeWithRelOrAbs(da, db, 1e-3, 1e-3)) {
            structureDiffs.push(`${za.id}/${sa.ownerId}: normalDot A=${da.toFixed(4)} B=${db.toFixed(4)}`);
            continue;
          }
          for (let axis = 0; axis < 3; axis += 1) {
            const ca = sa.centroidSum[axis] / sa.area;
            const cb = sb.centroidSum[axis] / sb.area;
            if (!closeWithRelOrAbs(ca, cb, 1e-3, TOL_MM)) {
              structureDiffs.push(`${za.id}/${sa.ownerId}: centroid[${axis}] A=${ca.toFixed(4)} B=${cb.toFixed(4)}`);
              break;
            }
            const na = sa.normalSum[axis] / sa.area;
            const nb = sb.normalSum[axis] / sb.area;
            if (!closeWithRelOrAbs(na, nb, 1e-3, 1e-3)) {
              structureDiffs.push(`${za.id}/${sa.ownerId}: meanNormal[${axis}] A=${na.toFixed(4)} B=${nb.toFixed(4)}`);
              break;
            }
          }
        }
      }
    }

    // Compare coloured InstancedMesh transforms and colours
    if (za.coloredInstancedMeshes.length !== zb.coloredInstancedMeshes.length) {
      structureDiffs.push(`${za.id}: coloredInstancedMeshes count A=${za.coloredInstancedMeshes.length} B=${zb.coloredInstancedMeshes.length}`);
    } else {
      for (let i = 0; i < za.coloredInstancedMeshes.length; i += 1) {
        const ia = za.coloredInstancedMeshes[i];
        const ib = zb.coloredInstancedMeshes[i];
        if (ia.count !== ib.count) {
          structureDiffs.push(`${za.id}: coloredInstancedMesh[${i}].count A=${ia.count} B=${ib.count}`);
          continue;
        }
        for (let k = 0; k < ia.count; k += 1) {
          if (!compareNumArrays(ia.matrices[k], ib.matrices[k], TOL_INST)) {
            structureDiffs.push(`${za.id}: coloredInstancedMesh[${i}].matrix[${k}] differs > 1e-4`);
            break;
          }
          if (!compareNumArrays(ia.colors[k], ib.colors[k], TOL_INST)) {
            structureDiffs.push(`${za.id}: coloredInstancedMesh[${i}].color[${k}] differs > 1e-4`);
            break;
          }
        }
      }
    }

    const objsA = new Map(za.objects.map((o) => [o.id, o]));
    const objsB = new Map(zb.objects.map((o) => [o.id, o]));
    const idsA = [...objsA.keys()].sort();
    const idsB = [...objsB.keys()].sort();
    if (JSON.stringify(idsA) !== JSON.stringify(idsB)) {
      const missing = idsA.filter((id) => !objsB.has(id));
      const extra = idsB.filter((id) => !objsA.has(id));
      structureDiffs.push(`${za.id}: object ids mismatch missing=[${missing.join(',')}] extra=[${extra.join(',')}]`);
    }
    for (const id of idsA) {
      const oa = objsA.get(id);
      const ob = objsB.get(id);
      if (!ob) continue;
      if (oa.parentId !== ob.parentId) {
        structureDiffs.push(`${za.id}/${id}: parentId A=${oa.parentId} B=${ob.parentId}`);
      }
      if (!compareNumArrays(oa.worldMatrix, ob.worldMatrix, TOL_MM)) {
        structureDiffs.push(`${za.id}/${id}: worldMatrix differs > 1mm`);
      }
      if (!compareNumArrays(oa.bounds.min, ob.bounds.min, TOL_MM) || !compareNumArrays(oa.bounds.max, ob.bounds.max, TOL_MM)) {
        structureDiffs.push(`${za.id}/${id}: bounds differ > 1mm`);
      }
    }
  }

  const lightsA = collectLightsFromRoot(rootA, zoneIdsA);
  const lightsB = collectLightsFromRoot(rootB, zoneIdsB);
  if (lightsA.length !== lightsB.length) {
    structureDiffs.push(`Lights count mismatch: A=${lightsA.length} B=${lightsB.length}`);
  } else {
    for (let i = 0; i < lightsA.length; i += 1) {
      const la = lightsA[i];
      const lb = lightsB[i];
      for (const k of ['zone', 'type', 'castShadow']) {
        if (la[k] !== lb[k]) structureDiffs.push(`light[${i}].${k}: A=${la[k]} B=${lb[k]}`);
      }
      if (!compareNumArrays(la.color, lb.color, TOL_COLOR)) {
        structureDiffs.push(`light[${i}].color: A=[${la.color.join(',')}] B=[${lb.color.join(',')}]`);
      }
      for (const k of ['intensity', 'distance', 'decay', 'angle', 'penumbra', 'width', 'height']) {
        if ((la[k] === null) !== (lb[k] === null) || (la[k] !== null && Math.abs(la[k] - lb[k]) > 1e-4)) {
          structureDiffs.push(`light[${i}].${k}: A=${la[k]} B=${lb[k]}`);
        }
      }
      if (!compareNumArrays(la.worldMatrix, lb.worldMatrix, TOL_MM)) {
        structureDiffs.push(`light[${i}].worldMatrix differs > 1mm`);
      }
      if ((la.worldTarget === null) !== (lb.worldTarget === null) ||
          (la.worldTarget && !compareNumArrays(la.worldTarget, lb.worldTarget, TOL_MM))) {
        structureDiffs.push(`light[${i}].worldTarget differs > 1mm`);
      }
    }
  }

  const views = [
    ...Object.entries(shot.scouts).map(([name, spec]) => ({ name: `scout-${name}`, spec })),
    ...shot.trackTimes.map((t) => ({ name: `track-${t.toFixed(2)}`, spec: shot.trackCamera(t) })),
  ];

  const pictures = [];
  for (const v of views) {
    applyShot(v.spec, camera);

    scene.add(rootA);
    renderer.render(scene, camera);
    const bufA = readCanvasPixels(renderer);
    const aPng = renderer.domElement.toDataURL('image/png');
    scene.remove(rootA);

    scene.add(rootB);
    renderer.render(scene, camera);
    const bufB = readCanvasPixels(renderer);
    const bPng = renderer.domElement.toDataURL('image/png');
    scene.remove(rootB);

    const { meanAbsDiff, shareOver16Pct } = computePixelMetrics(bufA, bufB);
    const diffPng = renderAmplifiedDiffDataUrl(bufA, bufB);
    const passed = meanAbsDiff <= 1.0 && shareOver16Pct <= 0.5;

    pictures.push({
      view: v.name,
      meanAbsDiff: Number(meanAbsDiff.toFixed(4)),
      shareOver16Pct: Number(shareOver16Pct.toFixed(4)),
      passed,
      aPng,
      bPng,
      diffPng,
    });
  }

  const structureOk = structureDiffs.length === 0;
  const picturesOk = pictures.every((p) => p.passed);

  return {
    ok: structureOk && picturesOk,
    structureOk,
    picturesOk,
    structureDiffs,
    loadMs: Number(loadedB.loadMs.toFixed(2)),
    pictures,
  };
};
