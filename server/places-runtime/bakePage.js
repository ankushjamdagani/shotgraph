import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import * as kit from 'kit';
import { describe } from './describe.js';
import { validateEnvironment } from './environment.js';
import { applyPlaceEnvironment, configurePlaceRenderer, configureWorldShadows, loadPlace } from './loadPlace.js';
import {
  assertSupportedMaterial,
  getOwnerObject,
  hasNoShadow,
  materialSignature,
  mergeZone,
  TEXTURE_SLOTS,
  textureSignature,
} from './mergeZone.js';
import { fovFor, HEIGHT, makeShot, WIDTH } from './shot.js';

const HANDLED_EXPORTER_WARNINGS = [
  'THREE.GLTFExporter: Merged metalnessMap and roughnessMap textures.',
];

function createRenderer() {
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
  configurePlaceRenderer(r);
  return r;
}

function applyShot(spec, camera) {
  camera.fov = fovFor(spec.mm);
  camera.near = 0.05;
  camera.far = 400;
  camera.aspect = WIDTH / HEIGHT;
  camera.updateProjectionMatrix();
  camera.position.set(spec.position[0], spec.position[1], spec.position[2]);
  camera.lookAt(spec.target[0], spec.target[1], spec.target[2]);
  camera.updateMatrixWorld();
}

function readCanvasPixels(renderer) {
  const gl = renderer.getContext();
  const buf = new Uint8Array(WIDTH * HEIGHT * 4);
  gl.readPixels(0, 0, WIDTH, HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, buf);
  return buf;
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

const instanceMatrix = new THREE.Matrix4();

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

    const id = !obj.isLight && obj.userData && typeof obj.userData.id === 'string' && obj.userData.id.trim()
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

window.bakePlace = async function bakePlace({ sourceJson, views, renderViews = false }) {
  const shot = makeShot(views);
  const seed = sourceJson.seed ?? 1;
  const environment = validateEnvironment(sourceJson.environment);
  const worldRoot = await describe(sourceJson, { THREE, kit, seed });
  configureWorldShadows(worldRoot);
  worldRoot.updateMatrixWorld(true);

  const renderer = createRenderer();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, WIDTH / HEIGHT, 0.05, 400);
  const disposeEnv = applyPlaceEnvironment(scene, renderer, environment);

  let stillDataUrl;
  const viewDataUrls = renderViews ? {} : undefined;
  try {
    scene.add(worldRoot);
    if (renderViews) {
      for (const [name, spec] of Object.entries(shot.scouts)) {
        applyShot(spec, camera);
        renderer.render(scene, camera);
        const dataUrl = renderer.domElement.toDataURL('image/jpeg', 0.92);
        viewDataUrls[`scout-${name}`] = dataUrl;
        if (stillDataUrl === undefined) stillDataUrl = dataUrl;
      }
      for (const t of shot.trackTimes) {
        applyShot(shot.trackCamera(t), camera);
        renderer.render(scene, camera);
        viewDataUrls[`track-${t.toFixed(2)}`] = renderer.domElement.toDataURL('image/jpeg', 0.92);
      }
    } else {
      const firstScoutName = Object.keys(shot.scouts)[0];
      const firstScoutSpec = shot.scouts[firstScoutName];
      applyShot(firstScoutSpec, camera);
      renderer.render(scene, camera);
      stillDataUrl = renderer.domElement.toDataURL('image/jpeg', 0.92);
    }
    scene.remove(worldRoot);
  } finally {
    disposeEnv();
    renderer.dispose();
    renderer.domElement.remove();
  }

  const bakedZones = [];
  const allIds = [];
  const childrenCopy = [...worldRoot.children];
  for (let i = 0; i < childrenCopy.length; i += 1) {
    const zoneObj = childrenCopy[i];
    const zoneId = getZoneId(zoneObj, i);
    const { exportTarget, lights } = stripLightsFromZone(zoneObj, zoneId);
    mergeZone(exportTarget, { THREE });
    const materials = collectAndTagMaterials(exportTarget, zoneId);
    const structure = collectZoneStructure(exportTarget, zoneId);
    allIds.push(...structure.allIds);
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

  return {
    seed,
    environment,
    zones: bakedZones,
    stillDataUrl,
    ...(viewDataUrls ? { viewDataUrls } : {}),
    ids: allIds,
  };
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

function findSmallestMarkedMergedMesh(zoneObjects, filterFn) {
  let best = null;
  let bestTris = Infinity;
  for (const z of zoneObjects) {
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

function applyTestBreak(breakMode, root, zoneObjects, lightsGroup) {
  if (!breakMode) return;
  if (breakMode === 'light') {
    const firstLight = lightsGroup?.children.find((c) => c.isLight);
    if (!firstLight) throw new Error('test break light: no light found to drop');
    lightsGroup.remove(firstLight);
    return;
  }
  if (breakMode === 'zone') {
    if (zoneObjects.length === 0) throw new Error('test break zone: no zone found to drop');
    const z = zoneObjects.shift();
    root.remove(z.obj);
    return;
  }
  if (breakMode === 'color') {
    for (const z of zoneObjects) {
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
    for (const z of zoneObjects) {
      let mesh = null;
      z.obj.traverse((obj) => {
        if (!mesh && obj.isMesh && obj.material && !Array.isArray(obj.material) && obj.material.color) {
          mesh = obj;
        }
      });
      if (mesh) {
        const c = mesh.material.color;
        mesh.material.color.setRGB(1 - c.r, 1 - c.g, 1 - c.b);
        mesh.material.needsUpdate = true;
        return;
      }
    }
    throw new Error('test break color: no mesh or instanced mesh found to shift color');
  }
  if (breakMode === 'piece') {
    const target = findSmallestMarkedMergedMesh(zoneObjects, (obj) => {
      const geo = obj.geometry;
      const cnt = geo?.index ? geo.index.count : (geo?.attributes?.position?.count || 0);
      return cnt >= 6;
    });
    if (!target) {
      throw new Error('test break piece: no marked merged non-instanced mesh with >= 2 triangles found');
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
  throw new Error(`Unknown test break mode: ${breakMode}`);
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

window.checkSavedPlace = async function checkSavedPlace({ sourceJson, views, manifest, breakMode = null }) {
  const shot = makeShot(views);
  const seed = sourceJson.seed ?? 1;
  const renderer = createRenderer();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, WIDTH / HEIGHT, 0.05, 400);

  const rootA = await describe(sourceJson, { THREE, kit, seed });
  configureWorldShadows(rootA);
  rootA.updateMatrixWorld(true);

  const loaded = await loadPlace({
    manifest,
    fetchZone: async (zone) => {
      const resp = await fetch(`/place/${zone.file}`);
      if (!resp.ok) {
        throw new Error(`Failed to fetch zone (${resp.status}) for "${zone.id}": ${zone.file}`);
      }
      return resp.arrayBuffer();
    },
  });

  const rootB = loaded.root;
  const envA = validateEnvironment(sourceJson.environment);
  const envB = validateEnvironment(manifest.environment);
  const disposeEnv = applyPlaceEnvironment(scene, renderer, envA);

  const lightsGroup = rootB.children.find((c) => c.name === '__place_lights__') || null;
  const zoneObjects = (manifest.zones || []).map((z, idx) => ({
    id: z.id,
    obj: rootB.children[idx],
  })).filter((z) => z.obj && z.obj !== lightsGroup);

  if (lightsGroup) {
    let lIdx = 0;
    for (const child of lightsGroup.children) {
      if (child.isLight) {
        child.userData = child.userData || {};
        child.userData.zone = manifest.lights?.[lIdx]?.zone || 'unknown';
        lIdx += 1;
      }
    }
  }

  applyTestBreak(breakMode, rootB, zoneObjects, lightsGroup);
  rootB.updateMatrixWorld(true);

  const structureDiffs = [];
  if (JSON.stringify(envA) !== JSON.stringify(envB)) {
    structureDiffs.push('Environment in manifest.json differs from source');
  }

  const zonesA = rootA.children.map((obj, i) => collectZoneStructure(obj, getZoneId(obj, i), { withOwnerStats: true }));
  const zonesB = zoneObjects.map((z) => collectZoneStructure(z.obj, z.id, { withOwnerStats: true }));

  const dupsA = findDups(zonesA.flatMap((z) => z.allIds));
  const dupsB = findDups(zonesB.flatMap((z) => z.allIds));
  if (dupsA.length > 0) structureDiffs.push(`Duplicate ids in source tree: [${dupsA.join(',')}]`);
  if (dupsB.length > 0) structureDiffs.push(`Duplicate ids in loaded tree: [${dupsB.join(',')}]`);

  const zoneIdsA = zonesA.map((z) => z.id);
  const zoneIdsB = zonesB.map((z) => z.id);
  if (JSON.stringify(zoneIdsA) !== JSON.stringify(zoneIdsB)) {
    structureDiffs.push(`Zone ids mismatch: expected [${zoneIdsA.join(',')}], got [${zoneIdsB.join(',')}]`);
  }

  const manifestZoneMap = new Map((manifest.zones || []).map((z) => [z.id, z]));
  const mapB = new Map(zonesB.map((z) => [z.id, z]));
  const TOL_MM = 0.001;
  const TOL_INST = 1e-4;
  const TOL_COLOR = 1e-5;

  for (const za of zonesA) {
    const zb = mapB.get(za.id);
    if (!zb) continue;

    const mEntry = manifestZoneMap.get(za.id);
    if (mEntry) {
      if (zb.meshes !== mEntry.meshes) {
        structureDiffs.push(`${za.id}: loaded meshes=${zb.meshes} differs from manifest=${mEntry.meshes}`);
      }
      if (zb.instances !== mEntry.instances) {
        structureDiffs.push(`${za.id}: loaded instances=${zb.instances} differs from manifest=${mEntry.instances}`);
      }
    }

    if (za.triangles !== zb.triangles) structureDiffs.push(`${za.id}: triangles expected=${za.triangles} got=${zb.triangles}`);
    if (za.noShadowTriangles !== zb.noShadowTriangles) {
      structureDiffs.push(`${za.id}: noShadowTriangles expected=${za.noShadowTriangles} got=${zb.noShadowTriangles}`);
    }
    if (za.transparentMeshes !== zb.transparentMeshes) {
      structureDiffs.push(`${za.id}: transparentMeshes expected=${za.transparentMeshes} got=${zb.transparentMeshes}`);
    }
    for (const slot of TEXTURE_SLOTS) {
      const setA = za.textureSets[slot];
      const setB = zb.textureSets[slot];
      const missing = [...setA].filter((s) => !setB.has(s));
      const extra = [...setB].filter((s) => !setA.has(s));
      if (missing.length > 0 || extra.length > 0) {
        structureDiffs.push(
          `${za.id}: texture.${slot} mismatch (expected=${setA.size}, got=${setB.size}, missing=${missing.length}, extra=${extra.length})`,
        );
      }
    }

    const keysA = [...za.ownerMaterialStats.keys()].sort();
    const keysB = [...zb.ownerMaterialStats.keys()].sort();
    if (JSON.stringify(keysA) !== JSON.stringify(keysB)) {
      const onlyA = keysA.filter((k) => !zb.ownerMaterialStats.has(k));
      const onlyB = keysB.filter((k) => !za.ownerMaterialStats.has(k));
      structureDiffs.push(
        `${za.id}: owner+material keys mismatch (expected=${keysA.length}, got=${keysB.length}, missing=${onlyA.length}, extra=${onlyB.length})`,
      );
    } else {
      for (const k of keysA) {
        const sa = za.ownerMaterialStats.get(k);
        const sb = zb.ownerMaterialStats.get(k);
        if (sa.triangles !== sb.triangles) {
          structureDiffs.push(`${za.id}/${sa.ownerId}: triangles expected=${sa.triangles} got=${sb.triangles}`);
          continue;
        }
        if (!closeWithRelOrAbs(sa.area, sb.area, 1e-3, 1e-4)) {
          structureDiffs.push(`${za.id}/${sa.ownerId}: surface area expected=${sa.area.toFixed(4)} got=${sb.area.toFixed(4)}`);
          continue;
        }
        if (sa.area > 0) {
          const negTol = Math.max(1e-4, 1e-5 * sa.area);
          if (Math.abs(sa.negDotArea - sb.negDotArea) > negTol) {
            structureDiffs.push(
              `${za.id}/${sa.ownerId}: negDotArea expected=${sa.negDotArea.toFixed(6)} got=${sb.negDotArea.toFixed(6)}`,
            );
            continue;
          }
          const da = sa.normalDotSum / sa.area;
          const db = sb.normalDotSum / sb.area;
          if (!closeWithRelOrAbs(da, db, 1e-3, 1e-3)) {
            structureDiffs.push(`${za.id}/${sa.ownerId}: normalDot expected=${da.toFixed(4)} got=${db.toFixed(4)}`);
            continue;
          }
          for (let axis = 0; axis < 3; axis += 1) {
            const ca = sa.centroidSum[axis] / sa.area;
            const cb = sb.centroidSum[axis] / sb.area;
            if (!closeWithRelOrAbs(ca, cb, 1e-3, TOL_MM)) {
              structureDiffs.push(`${za.id}/${sa.ownerId}: centroid[${axis}] expected=${ca.toFixed(4)} got=${cb.toFixed(4)}`);
              break;
            }
            const na = sa.normalSum[axis] / sa.area;
            const nb = sb.normalSum[axis] / sb.area;
            if (!closeWithRelOrAbs(na, nb, 1e-3, 1e-3)) {
              structureDiffs.push(`${za.id}/${sa.ownerId}: meanNormal[${axis}] expected=${na.toFixed(4)} got=${nb.toFixed(4)}`);
              break;
            }
          }
        }
      }
    }

    if (za.coloredInstancedMeshes.length !== zb.coloredInstancedMeshes.length) {
      structureDiffs.push(`${za.id}: coloredInstancedMeshes count expected=${za.coloredInstancedMeshes.length} got=${zb.coloredInstancedMeshes.length}`);
    } else {
      for (let i = 0; i < za.coloredInstancedMeshes.length; i += 1) {
        const ia = za.coloredInstancedMeshes[i];
        const ib = zb.coloredInstancedMeshes[i];
        if (ia.count !== ib.count) {
          structureDiffs.push(`${za.id}: coloredInstancedMesh[${i}].count expected=${ia.count} got=${ib.count}`);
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
        structureDiffs.push(`${za.id}/${id}: parentId expected=${oa.parentId} got=${ob.parentId}`);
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
    structureDiffs.push(`Lights count mismatch: expected=${lightsA.length} got=${lightsB.length}`);
  } else {
    for (let i = 0; i < lightsA.length; i += 1) {
      const la = lightsA[i];
      const lb = lightsB[i];
      for (const k of ['zone', 'type', 'castShadow']) {
        if (la[k] !== lb[k]) structureDiffs.push(`light[${i}].${k}: expected=${la[k]} got=${lb[k]}`);
      }
      if (!compareNumArrays(la.color, lb.color, TOL_COLOR)) {
        structureDiffs.push(`light[${i}].color: expected=[${la.color.join(',')}] got=[${lb.color.join(',')}]`);
      }
      for (const k of ['intensity', 'distance', 'decay', 'angle', 'penumbra', 'width', 'height']) {
        if ((la[k] === null) !== (lb[k] === null) || (la[k] !== null && Math.abs(la[k] - lb[k]) > 1e-4)) {
          structureDiffs.push(`light[${i}].${k}: expected=${la[k]} got=${lb[k]}`);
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

  const viewSpecs = [
    ...Object.entries(shot.scouts).map(([name, spec]) => ({ name: `scout-${name}`, spec })),
    ...shot.trackTimes.map((t) => ({ name: `track-${t.toFixed(2)}`, spec: shot.trackCamera(t) })),
  ];

  const pictures = [];
  try {
    for (const v of viewSpecs) {
      applyShot(v.spec, camera);

      scene.add(rootA);
      renderer.render(scene, camera);
      const bufA = readCanvasPixels(renderer);
      scene.remove(rootA);

      scene.add(rootB);
      renderer.render(scene, camera);
      const bufB = readCanvasPixels(renderer);
      scene.remove(rootB);

      const { meanAbsDiff, shareOver16Pct } = computePixelMetrics(bufA, bufB);
      const passed = meanAbsDiff <= 1.0 && shareOver16Pct <= 0.5;
      pictures.push({
        view: v.name,
        meanAbsDiff: Number(meanAbsDiff.toFixed(4)),
        shareOver16Pct: Number(shareOver16Pct.toFixed(4)),
        passed,
      });
    }
  } finally {
    disposeEnv();
    loaded.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  }

  const structureOk = structureDiffs.length === 0;
  const picturesOk = pictures.every((p) => p.passed);
  return {
    ok: structureOk && picturesOk,
    structureOk,
    picturesOk,
    structureDiffs,
    views: pictures,
  };
};

/** Follows lines through the drawn shapes of a saved set. Which of them matter is decided by the server. */
window.lookAtCameras = async function lookAtCameras({ manifest, cameras }) {
  const { root } = await loadPlace({
    manifest,
    fetchZone: async (zone) => {
      const resp = await fetch(`/place/${zone.file}`);
      if (!resp.ok) throw new Error(`Failed to fetch zone (${resp.status}) for "${zone.id}": ${zone.file}`);
      return resp.arrayBuffer();
    },
  });
  root.updateMatrixWorld(true);

  const meshes = [];
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
    // One looks through glass, and walks past it in the plan's terms as well.
    if (materials.every((m) => m.transparent || m.opacity < 1 || m.transmission > 0)) return;
    // Both sides of a face count: a camera inside a wall sees its back.
    for (const m of materials) m.side = THREE.DoubleSide;
    meshes.push(obj);
  });
  const idsOf = (mesh) => {
    const ids = [];
    for (let at = mesh; at && at !== root; at = at.parent) {
      const id = typeof at.userData?.id === 'string' ? at.userData.id.trim() : '';
      if (id && ids[ids.length - 1] !== id) ids.push(id);
    }
    return ids;
  };
  const unique = (lists) => [...new Map(lists.map((ids) => [ids.join('/'), ids])).values()];

  const ray = new THREE.Raycaster();
  const cast = (from, direction, near, far) => {
    ray.set(from, direction);
    ray.near = near;
    ray.far = far;
    return ray.intersectObjects(meshes, false);
  };
  const vector = (p) => new THREE.Vector3(p[0], p[1], p[2]);
  const between = (a, b, near = 0, short = 0) => {
    const line = b.clone().sub(a);
    const length = line.length();
    if (length - short <= near) return [];
    return cast(a, line.normalize(), near, length - short);
  };

  // Not along the axes, where a line would run along the edges of walls.
  const DIRECTIONS = [[1, 0.013, 0.021], [0.017, 1, 0.029], [0.023, 0.011, -1]].map((d) => vector(d).normalize());
  const normal = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  const normalMatrix = new THREE.Matrix3();
  /** Things a point is inside of: a line out of it leaves them more often than it enters them, whichever way it goes. */
  const insideOf = (point) => {
    const votes = new Map();
    for (const direction of DIRECTIONS) {
      const crossings = new Map();
      for (const hit of cast(point, direction, 0, Infinity)) {
        matrix.copy(hit.object.matrixWorld);
        if (hit.object.isInstancedMesh) {
          const own = new THREE.Matrix4();
          hit.object.getMatrixAt(hit.instanceId, own);
          matrix.multiply(own);
        }
        normal.copy(hit.face.normal).applyMatrix3(normalMatrix.getNormalMatrix(matrix));
        const ids = idsOf(hit.object);
        const key = ids.join('/');
        const entry = crossings.get(key) ?? { ids, out: 0 };
        entry.out += normal.dot(direction) > 0 ? 1 : -1;
        crossings.set(key, entry);
      }
      for (const [key, { ids, out }] of crossings) {
        if (out <= 0) continue;
        votes.set(key, { ids, count: (votes.get(key)?.count ?? 0) + 1 });
      }
    }
    return [...votes.values()].filter(({ count }) => count >= 2).map(({ ids }) => ids);
  };
  const owners = (hits) => hits.map((hit) => idsOf(hit.object));

  return cameras.map((camera) => {
    const path = camera.path.map(vector);
    return {
      id: camera.id,
      path: path.map((at, i) => unique([...insideOf(at), ...(i ? owners(between(path[i - 1], at)) : [])])),
      // What touches the point itself is what the person sits on or leans against.
      sights: camera.sights.map(({ from, to }) => to.map((point) => unique(owners(between(vector(from), vector(point), 0.05, 0.15))))),
      walks: camera.walks.map((walk) => walk.map((now, i) => {
        if (!now) return null;
        const chest = vector(now.position);
        const before = walk[i - 1] ? vector(walk[i - 1].position) : null;
        const down = cast(chest, new THREE.Vector3(0, -1, 0), 0, 50)[0];
        return {
          through: unique([...insideOf(chest), ...(before && before.distanceTo(chest) > 0.01 ? owners(between(before, chest)) : [])]),
          drop: down ? down.distance - (now.position[1] - now.feet[1]) : null,
        };
      })),
    };
  });
};
