// Merge repeated assemblies and repeated pieces within each owned id subtree.

export const TEXTURE_SLOTS = [
  'map',
  'roughnessMap',
  'metalnessMap',
  'bumpMap',
  'normalMap',
  'emissiveMap',
];

const UNSUPPORTED_TEXTURE_SLOTS = [
  'alphaMap',
  'lightMap',
  'aoMap',
  'displacementMap',
  'envMap',
];

const MIN_INSTANCING_SAVINGS_BYTES = 64 * 1024;
// `_listeners` appears once a renderer has drawn the material. What was in a picture must not change what is saved.
const IGNORED_MATERIAL_KEYS = new Set(['uuid', 'id', 'name', 'version', 'userData', '_listeners']);

function fnv1aBytes(bytes, seed = 0x811c9dc5) {
  let h = seed >>> 0;
  for (let i = 0; i < bytes.length; i += 1) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

function hashDual(bytes) {
  const h1 = fnv1aBytes(bytes, 0x811c9dc5).toString(16).padStart(8, '0');
  const h2 = fnv1aBytes(bytes, 0x9e3779b9).toString(16).padStart(8, '0');
  return `${h1}${h2}`;
}

function round1e6(n) {
  const r = Math.round(n * 1e6) / 1e6;
  return Object.is(r, -0) ? 0 : r;
}

function formatMatrix1e6(mat) {
  const e = mat.elements;
  const out = new Array(16);
  for (let i = 0; i < 16; i += 1) {
    out[i] = round1e6(e[i]);
  }
  return out.join(',');
}

export function hasNoShadow(obj, stopAt = null) {
  let cur = obj;
  while (cur) {
    if (cur.userData && cur.userData.noShadow) return true;
    if (cur === stopAt) break;
    cur = cur.parent;
  }
  return false;
}

export function getOwnerObject(obj, zoneRoot) {
  let cur = obj;
  while (cur) {
    if (cur.userData && typeof cur.userData.id === 'string' && cur.userData.id.trim()) {
      return cur;
    }
    if (cur === zoneRoot) break;
    cur = cur.parent;
  }
  return zoneRoot;
}

export function assertSupportedMaterial(mat, label, THREE) {
  if (!mat.isMeshStandardMaterial && !mat.isMeshBasicMaterial) {
    throw new Error(`Unsupported material type "${mat.type}" on material "${label}"`);
  }
  for (const slot of UNSUPPORTED_TEXTURE_SLOTS) {
    if (mat[slot]) {
      throw new Error(`Unsupported material feature "${slot}" on material "${label}"`);
    }
  }
  if (mat.flatShading) {
    throw new Error(`Unsupported material feature "flatShading" on material "${label}"`);
  }
  if (mat.wireframe) {
    throw new Error(`Unsupported material feature "wireframe" on material "${label}"`);
  }
  if (mat.fog === false) {
    throw new Error(`Unsupported material feature "fog=false" on material "${label}"`);
  }
  if (mat.toneMapped === false) {
    throw new Error(`Unsupported material feature "toneMapped=false" on material "${label}"`);
  }
  if (
    THREE &&
    typeof mat.onBeforeCompile === 'function' &&
    mat.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile
  ) {
    throw new Error(`Unsupported material feature "onBeforeCompile" on material "${label}"`);
  }
}

function getTexturePixelBytes(tex, { normalizeForCheck = false, greenOnly = false } = {}) {
  const img = tex.image;
  if (!img) return new Uint8Array(0);
  let rgba;
  const w = img.width || img.naturalWidth || 0;
  const h = img.height || img.naturalHeight || 0;
  if (img.data && img.data.buffer) {
    rgba = new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength);
  } else {
    if (w === 0 || h === 0) return new Uint8Array(0);
    if (!normalizeForCheck && typeof img.getContext === 'function') {
      const ctx = img.getContext('2d');
      if (ctx) {
        rgba = new Uint8Array(ctx.getImageData(0, 0, w, h).data.buffer);
      }
    }
    if (!rgba) {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, w, h);
      rgba = new Uint8Array(ctx.getImageData(0, 0, w, h).data.buffer);
    }
  }

  // For mergeZone grouping: hash the real RGBA values untouched
  if (!normalizeForCheck) {
    return rgba;
  }

  // For check comparison against saved PNG: normalize flipY, roughnessMap green channel, and <255 alpha RGB
  const flip = tex.flipY === true;
  if (greenOnly) {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y += 1) {
      const srcY = flip ? (h - 1 - y) : y;
      for (let x = 0; x < w; x += 1) {
        out[y * w + x] = rgba[(srcY * w + x) * 4 + 1];
      }
    }
    return out;
  }

  // For Canvas/ImageBitmap PNG round-trip in check, skip brittle exact hash here;
  // placePage.js verifies pixel content directly with a <= 2 LSB tolerance.
  if (!img.data) {
    return new Uint8Array(0);
  }

  const out = new Uint8Array(rgba.length);
  for (let y = 0; y < h; y += 1) {
    const srcY = flip ? (h - 1 - y) : y;
    for (let x = 0; x < w; x += 1) {
      const s = (srcY * w + x) * 4;
      const d = (y * w + x) * 4;
      const a = rgba[s + 3];
      if (a < 255) {
        out[d] = 0;
        out[d + 1] = 0;
        out[d + 2] = 0;
        out[d + 3] = a;
      } else {
        out[d] = rgba[s];
        out[d + 1] = rgba[s + 1];
        out[d + 2] = rgba[s + 2];
        out[d + 3] = a;
      }
    }
  }
  return out;
}

export function textureSignature(tex, texCache = new WeakMap(), { normalizeForCheck = false, greenOnly = false, includePixels = true } = {}) {
  if (!tex) return 'none';
  let entry = texCache.get(tex);
  if (!entry) {
    entry = {};
    texCache.set(tex, entry);
  }
  const cacheKey = `${normalizeForCheck ? 1 : 0}:${greenOnly ? 1 : 0}:${includePixels ? 1 : 0}`;
  if (entry[cacheKey]) return entry[cacheKey];
  const pixelHash = includePixels ? hashDual(getTexturePixelBytes(tex, { normalizeForCheck, greenOnly })) : 'nopx';
  const w = tex.image?.width || tex.image?.naturalWidth || 0;
  const h = tex.image?.height || tex.image?.naturalHeight || 0;
  const sig = [
    pixelHash,
    w,
    h,
    tex.anisotropy,
    tex.magFilter,
    tex.minFilter,
    tex.wrapS,
    tex.wrapT,
    tex.colorSpace,
    normalizeForCheck ? 0 : (tex.flipY ? 1 : 0),
    tex.channel ?? 0,
    tex.repeat?.x ?? 1,
    tex.repeat?.y ?? 1,
    tex.offset?.x ?? 0,
    tex.offset?.y ?? 0,
    tex.rotation ?? 0,
    tex.center?.x ?? 0,
    tex.center?.y ?? 0,
  ].join('|');
  entry[cacheKey] = sig;
  return sig;
}

function serializePropValue(val, texCache, slotKey) {
  if (val === null) return 'null';
  if (val === undefined) return 'undef';
  const t = typeof val;
  if (t === 'number') return String(Object.is(val, -0) ? 0 : val);
  if (t === 'boolean' || t === 'string') return `${t}:${val}`;
  if (t === 'function') return 'fn';
  if (val.isTexture) {
    return `tex:${textureSignature(val, texCache, { normalizeForCheck: false, greenOnly: false, includePixels: true })}`;
  }
  if (val.isColor) return `col:${val.r},${val.g},${val.b}`;
  if (val.isVector2) return `v2:${val.x},${val.y}`;
  if (val.isVector3) return `v3:${val.x},${val.y},${val.z}`;
  if (val.isVector4) return `v4:${val.x},${val.y},${val.z},${val.w}`;
  if (val.isMatrix3 || val.isMatrix4) return `mat:${val.elements.join(',')}`;
  if (Array.isArray(val)) return `[${val.map((v) => serializePropValue(v, texCache, slotKey)).join(',')}]`;
  if (t === 'object') {
    const keys = Object.keys(val).sort();
    return `{${keys.map((k) => `${k}:${serializePropValue(val[k], texCache, k)}`).join(',')}}`;
  }
  return String(val);
}

export function materialSignature(mat, texCache = new WeakMap(), { normalizeForCheck = false, includePixels = true } = {}) {
  if (!mat) return 'none';

  if (normalizeForCheck) {
    const parts = [
      mat.isMeshStandardMaterial ? 'MeshStandardMaterial' : mat.type,
      mat.color ? `${mat.color.r.toFixed(6)},${mat.color.g.toFixed(6)},${mat.color.b.toFixed(6)}` : 'nc',
      (mat.opacity ?? 1).toFixed(6),
      mat.transparent ? 1 : 0,
      (mat.metalness ?? 0).toFixed(6),
      (mat.roughness ?? 1).toFixed(6),
      mat.emissive ? `${mat.emissive.r.toFixed(6)},${mat.emissive.g.toFixed(6)},${mat.emissive.b.toFixed(6)}` : 'ne',
      (mat.emissiveIntensity ?? 1).toFixed(6),
      (mat.bumpScale ?? 1).toFixed(6),
      (mat.normalMap && mat.normalScale) ? `${mat.normalScale.x.toFixed(6)},${mat.normalScale.y.toFixed(6)}` : 'nns',
      (mat.envMapIntensity ?? 1).toFixed(6),
      mat.depthWrite ? 1 : 0,
      (mat.alphaTest ?? 0).toFixed(6),
      mat.side ?? 0,
    ];
    for (const slot of TEXTURE_SLOTS) {
      parts.push(`${slot}:${textureSignature(mat[slot], texCache, {
        normalizeForCheck: true,
        greenOnly: slot === 'roughnessMap',
        includePixels,
      })}`);
    }
    return parts.join(';');
  }

  // Strict unrounded signature built from the material's own properties
  const keys = Object.keys(mat).sort();
  const parts = [`type:${mat.type}`];
  for (const k of keys) {
    if (IGNORED_MATERIAL_KEYS.has(k)) continue;
    const val = mat[k];
    if (val === undefined) continue;
    parts.push(`${k}=${serializePropValue(val, texCache, k)}`);
  }
  return parts.join(';');
}

function materialHasAnyTexture(mat) {
  return TEXTURE_SLOTS.some((slot) => Boolean(mat[slot]));
}

function geometryHash(geo, geoCache) {
  if (geoCache.has(geo)) return geoCache.get(geo);
  const attrNames = Object.keys(geo.attributes).sort();
  const parts = [];
  for (const name of attrNames) {
    const attr = geo.attributes[name];
    const bytes = new Uint8Array(attr.array.buffer, attr.array.byteOffset, attr.array.byteLength);
    parts.push(`${name}:${attr.array.constructor.name}:${attr.itemSize}:${attr.normalized ? 1 : 0}:${hashDual(bytes)}`);
  }
  if (geo.index) {
    const idx = geo.index;
    const bytes = new Uint8Array(idx.array.buffer, idx.array.byteOffset, idx.array.byteLength);
    parts.push(`index:${idx.array.constructor.name}:${hashDual(bytes)}`);
  } else {
    parts.push('index:none');
  }
  const sig = parts.join('|');
  geoCache.set(geo, sig);
  return sig;
}

function geometryVertexBytes(geo, dropUv = false) {
  let bytes = 0;
  for (const name of Object.keys(geo.attributes)) {
    if (dropUv && (name === 'uv' || name === 'uv1' || name === 'uv2')) continue;
    bytes += geo.attributes[name].array.byteLength;
  }
  if (geo.index) {
    bytes += geo.index.array.byteLength;
  }
  return bytes;
}

function stripUvFromGeometry(geo, THREE) {
  if (!geo.attributes.uv && !geo.attributes.uv1 && !geo.attributes.uv2) return geo;
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(geo.attributes)) {
    if (name === 'uv' || name === 'uv1' || name === 'uv2') continue;
    out.setAttribute(name, geo.attributes[name]);
  }
  if (geo.index) out.setIndex(geo.index);
  return out;
}

function isMatrixInstanceable(mat, THREE) {
  if (mat.determinant() <= 0) return false;
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  mat.decompose(pos, quat, scale);
  const recomposed = new THREE.Matrix4().compose(pos, quat, scale);
  const a = mat.elements;
  const b = recomposed.elements;
  for (let i = 0; i < 16; i += 1) {
    if (Math.abs(a[i] - b[i]) > 1e-5) return false;
  }
  return true;
}

function attributeSetKey(geo, dropUv = false) {
  const names = Object.keys(geo.attributes)
    .filter((n) => !(dropUv && (n === 'uv' || n === 'uv1' || n === 'uv2')))
    .sort();
  const attrPart = names
    .map((n) => {
      const a = geo.attributes[n];
      return `${n}:${a.array.constructor.name}:${a.itemSize}:${a.normalized ? 1 : 0}`;
    })
    .join('|');
  const idxPart = geo.index ? geo.index.array.constructor.name : 'none';
  return `${attrPart};idx:${idxPart}`;
}

function mergePieces(pieces, THREE, dropUv = false) {
  const firstGeo = pieces[0].geometry;
  const attrNames = Object.keys(firstGeo.attributes)
    .filter((n) => !(dropUv && (n === 'uv' || n === 'uv1' || n === 'uv2')))
    .sort();
  const hasAnyIndex = pieces.some((p) => p.geometry.index !== null);

  let totalVerts = 0;
  let totalIndices = 0;
  for (const p of pieces) {
    const pos = p.geometry.attributes.position;
    totalVerts += pos.count;
    if (hasAnyIndex) {
      totalIndices += p.geometry.index ? p.geometry.index.count : pos.count;
    }
  }

  const outAttrs = {};
  for (const name of attrNames) {
    const sample = firstGeo.attributes[name];
    const Ctor = sample.array.constructor;
    outAttrs[name] = {
      itemSize: sample.itemSize,
      normalized: sample.normalized,
      array: new Ctor(totalVerts * sample.itemSize),
    };
  }

  const outIndex = hasAnyIndex
    ? (totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices))
    : null;

  const v3 = new THREE.Vector3();
  const n3 = new THREE.Vector3();
  const normalMat = new THREE.Matrix3();

  let vertOffset = 0;
  let idxOffset = 0;

  for (const p of pieces) {
    const geo = p.geometry;
    const posAttr = geo.attributes.position;
    const vCount = posAttr.count;
    const mat = p.localMatrix;
    const mirrored = mat.determinant() < 0;
    normalMat.getNormalMatrix(mat);

    for (const name of attrNames) {
      const src = geo.attributes[name];
      const dst = outAttrs[name].array;
      const itemSize = src.itemSize;

      if (name === 'position') {
        for (let i = 0; i < vCount; i += 1) {
          v3.fromBufferAttribute(src, i).applyMatrix4(mat);
          const o = (vertOffset + i) * 3;
          dst[o] = v3.x;
          dst[o + 1] = v3.y;
          dst[o + 2] = v3.z;
        }
      } else if (name === 'normal') {
        for (let i = 0; i < vCount; i += 1) {
          n3.fromBufferAttribute(src, i).applyMatrix3(normalMat).normalize();
          const o = (vertOffset + i) * 3;
          dst[o] = n3.x;
          dst[o + 1] = n3.y;
          dst[o + 2] = n3.z;
        }
      } else {
        dst.set(src.array, vertOffset * itemSize);
      }
    }

    if (outIndex) {
      if (geo.index) {
        const srcIdx = geo.index;
        const count = srcIdx.count;
        for (let i = 0; i < count; i += 3) {
          const a = srcIdx.getX(i) + vertOffset;
          const b = srcIdx.getX(i + 1) + vertOffset;
          const c = srcIdx.getX(i + 2) + vertOffset;
          if (mirrored) {
            outIndex[idxOffset + i] = a;
            outIndex[idxOffset + i + 1] = c;
            outIndex[idxOffset + i + 2] = b;
          } else {
            outIndex[idxOffset + i] = a;
            outIndex[idxOffset + i + 1] = b;
            outIndex[idxOffset + i + 2] = c;
          }
        }
        idxOffset += count;
      } else {
        for (let i = 0; i < vCount; i += 3) {
          const a = vertOffset + i;
          const b = vertOffset + i + 1;
          const c = vertOffset + i + 2;
          if (mirrored) {
            outIndex[idxOffset + i] = a;
            outIndex[idxOffset + i + 1] = c;
            outIndex[idxOffset + i + 2] = b;
          } else {
            outIndex[idxOffset + i] = a;
            outIndex[idxOffset + i + 1] = b;
            outIndex[idxOffset + i + 2] = c;
          }
        }
        idxOffset += vCount;
      }
    } else if (mirrored) {
      for (const name of attrNames) {
        const dst = outAttrs[name].array;
        const itemSize = outAttrs[name].itemSize;
        for (let i = 0; i < vCount; i += 3) {
          const i1 = (vertOffset + i + 1) * itemSize;
          const i2 = (vertOffset + i + 2) * itemSize;
          for (let k = 0; k < itemSize; k += 1) {
            const tmp = dst[i1 + k];
            dst[i1 + k] = dst[i2 + k];
            dst[i2 + k] = tmp;
          }
        }
      }
    }

    vertOffset += vCount;
  }

  const merged = new THREE.BufferGeometry();
  for (const name of attrNames) {
    const a = outAttrs[name];
    merged.setAttribute(name, new THREE.BufferAttribute(a.array, a.itemSize, a.normalized));
  }
  if (outIndex) {
    merged.setIndex(new THREE.BufferAttribute(outIndex, 1));
  }
  return merged;
}

function isEligibleForMerge(obj) {
  if (!obj.isMesh) return false;
  if (obj.children && obj.children.length > 0) return false;
  if (obj.isSkinnedMesh) return false;
  if (Array.isArray(obj.material)) return false;
  const mat = obj.material;
  const geo = obj.geometry;
  if (!mat || !geo) return false;
  if (mat.transparent || (mat.opacity !== undefined && mat.opacity < 1)) return false;
  if (obj.isInstancedMesh && obj.instanceColor) return false;
  if (obj.userData && typeof obj.userData.id === 'string' && obj.userData.id.trim() !== '') return false;
  if (obj.morphTargetInfluences && obj.morphTargetInfluences.length > 0) return false;
  if (geo.morphAttributes && Object.keys(geo.morphAttributes).length > 0) return false;
  if (geo.attributes?.tangent) return false;
  const rawCount = geo.index ? geo.index.count : (geo.attributes?.position?.count || 0);
  if (geo.groups && geo.groups.length > 0) {
    let covered = 0;
    for (const g of geo.groups) {
      if (g.start !== covered) return false;
      covered += g.count;
    }
    if (covered !== rawCount) return false;
  }
  if (geo.drawRange && (geo.drawRange.start !== 0 || geo.drawRange.count < rawCount)) {
    return false;
  }
  for (const name of Object.keys(geo.attributes)) {
    if (geo.attributes[name].isInterleavedBufferAttribute) return false;
  }
  return true;
}

function removeEmptyUnidedGroups(root) {
  let removed = true;
  while (removed) {
    removed = false;
    const toRemove = [];
    root.traverse((obj) => {
      if (obj === root) return;
      if (obj.isMesh || obj.isLight) return;
      if (obj.userData && typeof obj.userData.id === 'string' && obj.userData.id.trim() !== '') return;
      if (obj.children.length === 0) {
        toRemove.push(obj);
      }
    });
    for (const obj of toRemove) {
      if (obj.parent) {
        obj.parent.remove(obj);
        removed = true;
      }
    }
  }
}

function conflictsWithRoots(node, rootSet) {
  let cur = node;
  while (cur) {
    if (rootSet.has(cur)) return true;
    cur = cur.parent;
  }
  let hasDescendant = false;
  node.traverse((child) => {
    if (rootSet.has(child)) hasDescendant = true;
  });
  return hasDescendant;
}

function mergeRepeatedAssemblies(zoneRoot, { THREE, texCache, geoCache, getOwnerInvWorld }) {
  const takenMeshes = new Set();
  const createdMeshes = new Set();
  const candidateGeos = new Set();

  const owners = [];
  const ownerSet = new Set();
  const addOwner = (o) => {
    if (!ownerSet.has(o)) {
      ownerSet.add(o);
      owners.push(o);
    }
  };
  addOwner(zoneRoot);
  zoneRoot.traverse((obj) => {
    if (obj.userData && typeof obj.userData.id === 'string' && obj.userData.id.trim() !== '') {
      addOwner(obj);
    }
  });

  for (const owner of owners) {
    const ownerInv = getOwnerInvWorld(owner);
    const bySig = new Map();

    function analyzeSubtree(node) {
      if (node !== owner && node.userData && typeof node.userData.id === 'string' && node.userData.id.trim() !== '') {
        return { eligible: false, meshes: [], byteSize: 0 };
      }
      if (node.isLight) {
        return { eligible: false, meshes: [], byteSize: 0 };
      }
      if (node.isMesh) {
        let eligible = isEligibleForMerge(node);
        const meshes = eligible ? [node] : [];
        let byteSize = eligible
          ? geometryVertexBytes(node.geometry, !materialHasAnyTexture(node.material)) * (node.isInstancedMesh ? node.count : 1)
          : 0;
        // Still visit children of a mesh
        for (const child of node.children) {
          const res = analyzeSubtree(child);
          if (!res.eligible) eligible = false;
        }
        return { eligible, meshes, byteSize };
      }

      let eligible = true;
      const meshes = [];
      let byteSize = 0;

      for (const child of node.children) {
        const res = analyzeSubtree(child);
        if (!res.eligible) {
          eligible = false;
        }
        for (const m of res.meshes) meshes.push(m);
        byteSize += res.byteSize;
      }

      if (eligible && node !== owner && meshes.length > 0) {
        const localToOwner = new THREE.Matrix4().multiplyMatrices(ownerInv, node.matrixWorld);
        if (isMatrixInstanceable(localToOwner, THREE)) {
          const rootInv = new THREE.Matrix4().copy(node.matrixWorld).invert();
          const meshParts = [];
          const instMat = new THREE.Matrix4();
          for (const m of meshes) {
            const gh = geometryHash(m.geometry, geoCache);
            const ms = materialSignature(m.material, texCache);
            const ns = hasNoShadow(m, owner) ? 1 : 0;
            const relMat = new THREE.Matrix4().multiplyMatrices(rootInv, m.matrixWorld);
            let instPart = '';
            if (m.isInstancedMesh) {
              const mats = [];
              for (let i = 0; i < m.count; i += 1) {
                m.getMatrixAt(i, instMat);
                mats.push(formatMatrix1e6(instMat));
              }
              instPart = `[${mats.join(';')}]`;
            }
            meshParts.push(`${gh}#${ms}#${ns}#${formatMatrix1e6(relMat)}${instPart}`);
          }
          const sig = meshParts.join('|');
          let group = bySig.get(sig);
          if (!group) {
            group = { sig, byteSize, meshCount: meshes.length, placements: [] };
            bySig.set(sig, group);
          }
          group.placements.push({ subtreeRoot: node, localToOwner, meshes });
        }
      }

      return { eligible, meshes, byteSize };
    }

    analyzeSubtree(owner);

    const candidates = [...bySig.values()]
      .filter((g) => g.placements.length >= 2)
      .sort((a, b) => (b.byteSize - a.byteSize) || (b.meshCount - a.meshCount));

    const takenRoots = new Set();

    for (const cand of candidates) {
      // Accept placements one at a time in first-appearance order, skipping any inside/around an already accepted one
      const accepted = [];
      const acceptedInGroup = new Set();
      for (const p of cand.placements) {
        if (conflictsWithRoots(p.subtreeRoot, takenRoots) || conflictsWithRoots(p.subtreeRoot, acceptedInGroup)) {
          continue;
        }
        accepted.push(p);
        acceptedInGroup.add(p.subtreeRoot);
      }
      if (accepted.length < 2) continue;

      const rep = accepted[0];
      const rootInv = new THREE.Matrix4().copy(rep.subtreeRoot.matrixWorld).invert();

      const byMat = new Map();
      for (const m of rep.meshes) {
        const ms = materialSignature(m.material, texCache);
        const ns = hasNoShadow(m, owner);
        const key = `${ms}::${ns ? 1 : 0}`;
        let bucket = byMat.get(key);
        if (!bucket) {
          bucket = { material: m.material, noShadow: ns, pieces: [] };
          byMat.set(key, bucket);
        }
        if (m.isInstancedMesh) {
          const instMat = new THREE.Matrix4();
          for (let i = 0; i < m.count; i += 1) {
            m.getMatrixAt(i, instMat);
            bucket.pieces.push({
              geometry: m.geometry,
              localMatrix: new THREE.Matrix4().multiplyMatrices(rootInv, m.matrixWorld).multiply(instMat),
            });
          }
        } else {
          bucket.pieces.push({
            geometry: m.geometry,
            localMatrix: new THREE.Matrix4().multiplyMatrices(rootInv, m.matrixWorld),
          });
        }
      }

      const mergedEntries = [];
      let totalMergedBytes = 0;

      for (const bucket of byMat.values()) {
        const dropUv = !materialHasAnyTexture(bucket.material);
        const byAttr = new Map();
        for (const p of bucket.pieces) {
          const ak = attributeSetKey(p.geometry, dropUv);
          let list = byAttr.get(ak);
          if (!list) {
            list = [];
            byAttr.set(ak, list);
          }
          list.push(p);
        }
        for (const attrPieces of byAttr.values()) {
          const mergedGeo = mergePieces(attrPieces, THREE, dropUv);
          totalMergedBytes += geometryVertexBytes(mergedGeo, false);
          mergedEntries.push({ geometry: mergedGeo, material: bucket.material, noShadow: bucket.noShadow });
        }
      }

      const savings = (accepted.length - 1) * totalMergedBytes;
      if (savings < MIN_INSTANCING_SAVINGS_BYTES) {
        for (const e of mergedEntries) e.geometry.dispose();
        continue;
      }

      for (const e of mergedEntries) {
        const instMesh = new THREE.InstancedMesh(e.geometry, e.material, accepted.length);
        for (let i = 0; i < accepted.length; i += 1) {
          instMesh.setMatrixAt(i, accepted[i].localToOwner);
        }
        instMesh.instanceMatrix.needsUpdate = true;
        instMesh.userData.placeMerged = true;
        if (e.noShadow) instMesh.userData.noShadow = true;
        owner.add(instMesh);
        createdMeshes.add(instMesh);
      }

      for (const p of accepted) {
        takenRoots.add(p.subtreeRoot);
        for (const m of p.meshes) {
          takenMeshes.add(m);
          candidateGeos.add(m.geometry);
        }
      }
    }
  }

  return { takenMeshes, createdMeshes, candidateGeos };
}

export function mergeZone(zoneRoot, { THREE }) {
  zoneRoot.updateMatrixWorld(true);

  // Validate all materials in the zone before merging
  zoneRoot.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (let i = 0; i < mats.length; i += 1) {
      if (mats[i]) {
        assertSupportedMaterial(mats[i], mats[i].name || `${obj.name || 'mesh'}#${i}`, THREE);
      }
    }
  });

  const texCache = new WeakMap();
  const geoCache = new WeakMap();
  const ownerInvWorldCache = new WeakMap();

  function getOwnerInvWorld(owner) {
    if (ownerInvWorldCache.has(owner)) return ownerInvWorldCache.get(owner);
    const inv = new THREE.Matrix4().copy(owner.matrixWorld).invert();
    ownerInvWorldCache.set(owner, inv);
    return inv;
  }

  const { takenMeshes, createdMeshes, candidateGeos } = mergeRepeatedAssemblies(zoneRoot, {
    THREE,
    texCache,
    geoCache,
    getOwnerInvWorld,
  });

  const ownerGroups = new Map();

  zoneRoot.traverse((obj) => {
    if (takenMeshes.has(obj) || createdMeshes.has(obj)) return;
    if (!isEligibleForMerge(obj)) return;
    const owner = getOwnerObject(obj, zoneRoot);
    const noShadow = hasNoShadow(obj, owner);
    const matSig = materialSignature(obj.material, texCache);
    const groupKey = `${matSig}::${noShadow ? 1 : 0}`;

    let matMap = ownerGroups.get(owner);
    if (!matMap) {
      matMap = new Map();
      ownerGroups.set(owner, matMap);
    }
    let group = matMap.get(groupKey);
    if (!group) {
      group = { material: obj.material, noShadow, pieces: [] };
      matMap.set(groupKey, group);
    }

    const ownerInv = getOwnerInvWorld(owner);
    if (obj.isInstancedMesh) {
      const instMat = new THREE.Matrix4();
      for (let i = 0; i < obj.count; i += 1) {
        obj.getMatrixAt(i, instMat);
        const localMatrix = new THREE.Matrix4().multiplyMatrices(ownerInv, obj.matrixWorld).multiply(instMat);
        group.pieces.push({
          geometry: obj.geometry,
          localMatrix,
          sourceMesh: obj,
        });
      }
    } else {
      const localMatrix = new THREE.Matrix4().multiplyMatrices(ownerInv, obj.matrixWorld);
      group.pieces.push({
        geometry: obj.geometry,
        localMatrix,
        sourceMesh: obj,
      });
    }
  });

  const meshesToRemove = new Set(takenMeshes);

  for (const [owner, matMap] of ownerGroups.entries()) {
    for (const group of matMap.values()) {
      const { material, noShadow, pieces } = group;
      if (pieces.length === 0) continue;

      const dropUv = !materialHasAnyTexture(material);

      if (pieces.length === 1 && !pieces[0].sourceMesh.isInstancedMesh) {
        const single = pieces[0].sourceMesh;
        if (dropUv && (single.geometry.attributes.uv || single.geometry.attributes.uv1 || single.geometry.attributes.uv2)) {
          candidateGeos.add(single.geometry);
          single.geometry = stripUvFromGeometry(single.geometry, THREE);
        }
        continue;
      }

      for (const p of pieces) {
        meshesToRemove.add(p.sourceMesh);
        candidateGeos.add(p.geometry);
      }

      const byGeo = new Map();
      for (const p of pieces) {
        const gh = geometryHash(p.geometry, geoCache);
        let list = byGeo.get(gh);
        if (!list) {
          list = [];
          byGeo.set(gh, list);
        }
        list.push(p);
      }

      const mergeBucket = [];

      for (const geoPieces of byGeo.values()) {
        const instanceable = [];
        const nonInstanceable = [];
        for (const p of geoPieces) {
          if (isMatrixInstanceable(p.localMatrix, THREE)) {
            instanceable.push(p);
          } else {
            nonInstanceable.push(p);
          }
        }

        const geoBytes = geometryVertexBytes(geoPieces[0].geometry, dropUv);
        const savings = (instanceable.length - 1) * geoBytes;

        if (instanceable.length > 1 && savings >= MIN_INSTANCING_SAVINGS_BYTES) {
          const instGeo = dropUv ? stripUvFromGeometry(instanceable[0].geometry, THREE) : instanceable[0].geometry;
          const instMesh = new THREE.InstancedMesh(instGeo, material, instanceable.length);
          for (let i = 0; i < instanceable.length; i += 1) {
            instMesh.setMatrixAt(i, instanceable[i].localMatrix);
          }
          instMesh.instanceMatrix.needsUpdate = true;
          instMesh.userData.placeMerged = true;
          if (noShadow) instMesh.userData.noShadow = true;
          owner.add(instMesh);
          mergeBucket.push(...nonInstanceable);
        } else {
          mergeBucket.push(...geoPieces);
        }
      }

      if (mergeBucket.length > 0) {
        const byAttrSet = new Map();
        for (const p of mergeBucket) {
          const key = attributeSetKey(p.geometry, dropUv);
          let list = byAttrSet.get(key);
          if (!list) {
            list = [];
            byAttrSet.set(key, list);
          }
          list.push(p);
        }

        for (const attrPieces of byAttrSet.values()) {
          const mergedGeo = mergePieces(attrPieces, THREE, dropUv);
          const mergedMesh = new THREE.Mesh(mergedGeo, material);
          mergedMesh.userData.placeMerged = true;
          if (noShadow) mergedMesh.userData.noShadow = true;
          owner.add(mergedMesh);
        }
      }
    }
  }

  for (const mesh of meshesToRemove) {
    if (mesh.parent) {
      mesh.parent.remove(mesh);
    }
  }

  removeEmptyUnidedGroups(zoneRoot);

  const stillUsedGeos = new Set();
  zoneRoot.traverse((obj) => {
    if (obj.isMesh && obj.geometry) stillUsedGeos.add(obj.geometry);
  });
  for (const geo of candidateGeos) {
    if (!stillUsedGeos.has(geo)) {
      geo.dispose();
    }
  }

  zoneRoot.updateMatrixWorld(true);
}
