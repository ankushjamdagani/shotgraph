import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------------------------------------------------------------------------
// Deterministic PRNG & Hashing
// ---------------------------------------------------------------------------

export function hash(str) {
  let h = 2166136261 >>> 0;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function rng(seed) {
  let a = (typeof seed === 'string' ? hash(seed) : (seed >>> 0)) || 1;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Geometry & Material Caches
// ---------------------------------------------------------------------------

const _matCache = new Map();
const _geoCache = new Map();

function colorHex(c) {
  if (c instanceof THREE.Color) return c.getHexString();
  if (typeof c === 'number') return (c >>> 0).toString(16).padStart(6, '0');
  if (typeof c === 'string') return new THREE.Color(c).getHexString();
  return 'ffffff';
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function makeTexture(canvas, { srgb = false, repeat = [1, 1], anisotropy = 8 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function adjustColor(hex, dr, dg, db) {
  const c = new THREE.Color(hex).convertLinearToSRGB(); // canvas fills are sRGB
  const r = Math.min(255, Math.max(0, Math.round(c.r * 255 + dr)));
  const g = Math.min(255, Math.max(0, Math.round(c.g * 255 + dg)));
  const b = Math.min(255, Math.max(0, Math.round(c.b * 255 + db)));
  return `rgb(${r},${g},${b})`;
}

// ---------------------------------------------------------------------------
// Cached Material Makers
// ---------------------------------------------------------------------------

export const mat = {
  paint(color = 0xcccccc, { rough = 0.42, metal = 0.08, wear = 0 } = {}) {
    const key = `paint:${colorHex(color)}:${rough}:${metal}:${wear}`;
    if (_matCache.has(key)) return _matCache.get(key);
    const opts = {
      color: new THREE.Color(color),
      roughness: rough,
      metalness: metal,
      clearcoat: wear > 0 ? 0.1 : 0.25,
      clearcoatRoughness: 0.35,
    };
    if (wear > 0) {
      const rand = rng(hash(key));
      const size = 256;
      const rc = makeCanvas(size, size);
      const rctx = rc.getContext('2d');
      const baseR = Math.round(rough * 255);
      rctx.fillStyle = `rgb(${baseR},${baseR},${baseR})`;
      rctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 400 * wear; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const r = 2 + rand() * 14;
        const v = Math.min(255, Math.max(20, Math.round(baseR + (rand() - 0.3) * 120 * wear)));
        rctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
        rctx.beginPath();
        rctx.arc(x, y, r, 0, Math.PI * 2);
        rctx.fill();
      }
      opts.roughnessMap = makeTexture(rc, { repeat: [0.5, 0.5] });
      opts.bumpMap = opts.roughnessMap;
      opts.bumpScale = 0.004 * wear;
    }
    const m = new THREE.MeshPhysicalMaterial(opts);
    _matCache.set(key, m);
    return m;
  },

  metal(color = 0xbfc5cc, { rough = 0.25 } = {}) {
    const key = `metal:${colorHex(color)}:${rough}`;
    if (_matCache.has(key)) return _matCache.get(key);
    const m = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color),
      metalness: 0.9,
      roughness: rough,
    });
    _matCache.set(key, m);
    return m;
  },

  glass({ tint = 0xd8eef5, opacity = 0.35 } = {}) {
    const key = `glass:${colorHex(tint)}:${opacity}`;
    if (_matCache.has(key)) return _matCache.get(key);
    const m = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(tint),
      transparent: true,
      opacity,
      depthWrite: false,
      roughness: 0.06,
      metalness: 0.1,
      reflectivity: 0.95,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.5,
    });
    _matCache.set(key, m);
    return m;
  },

  emissive(color = 0xffffff, intensity = 1.5) {
    const key = `emissive:${colorHex(color)}:${intensity}`;
    if (_matCache.has(key)) return _matCache.get(key);
    const c = new THREE.Color(color);
    const m = new THREE.MeshStandardMaterial({
      color: c,
      emissive: c,
      emissiveIntensity: intensity,
      roughness: 0.25,
      metalness: 0.05,
    });
    _matCache.set(key, m);
    return m;
  },

  rubber() {
    const key = 'rubber';
    if (_matCache.has(key)) return _matCache.get(key);
    const m = new THREE.MeshStandardMaterial({
      color: 0x1e2022,
      roughness: 0.88,
      metalness: 0.02,
    });
    _matCache.set(key, m);
    return m;
  },

  plastic(color = 0xdddddd) {
    const key = `plastic:${colorHex(color)}`;
    if (_matCache.has(key)) return _matCache.get(key);
    const m = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color),
      roughness: 0.36,
      metalness: 0.02,
    });
    _matCache.set(key, m);
    return m;
  },

  wood(color = 0x7c5338) {
    const key = `wood:${colorHex(color)}`;
    if (_matCache.has(key)) return _matCache.get(key);
    const rand = rng(hash(key));
    const size = 256;
    const cc = makeCanvas(size, size);
    const rc = makeCanvas(size, size);
    const cctx = cc.getContext('2d');
    const rctx = rc.getContext('2d');

    cctx.fillStyle = `#${colorHex(color)}`;
    cctx.fillRect(0, 0, size, size);
    rctx.fillStyle = 'rgb(180,180,180)';
    rctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 140; i++) {
      const x = rand() * size;
      const w = 1 + rand() * 3;
      const d = (rand() - 0.5) * 32;
      cctx.fillStyle = adjustColor(color, d, d * 0.8, d * 0.6);
      cctx.fillRect(x, 0, w, size);
      const rv = Math.round(160 + rand() * 60);
      rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rctx.fillRect(x, 0, w, size);
    }
    const map = makeTexture(cc, { srgb: true, repeat: [1, 0.5] });
    const roughMap = makeTexture(rc, { repeat: [1, 0.5] });
    const m = new THREE.MeshStandardMaterial({
      map,
      roughnessMap: roughMap,
      bumpMap: roughMap,
      bumpScale: 0.004,
      roughness: 0.78,
      metalness: 0.02,
    });
    _matCache.set(key, m);
    return m;
  },

  asphalt({ seed = 1, scale = 1 } = {}) {
    const key = `asphalt:${seed}:${scale}`;
    if (_matCache.has(key)) return _matCache.get(key);
    const rand = rng(seed);
    const size = 512;
    const cc = makeCanvas(size, size);
    const rc = makeCanvas(size, size);
    const bc = makeCanvas(size, size);
    const cctx = cc.getContext('2d');
    const rctx = rc.getContext('2d');
    const bctx = bc.getContext('2d');

    cctx.fillStyle = '#55565a';
    cctx.fillRect(0, 0, size, size);
    rctx.fillStyle = 'rgb(215,215,215)';
    rctx.fillRect(0, 0, size, size);
    bctx.fillStyle = 'rgb(128,128,128)';
    bctx.fillRect(0, 0, size, size);

    // Subtle tonal patches
    for (let i = 0; i < 40; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 18 + rand() * 55;
      const v = Math.round(68 + rand() * 30);
      cctx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.22)`;
      cctx.beginPath();
      cctx.arc(x, y, r, 0, Math.PI * 2);
      cctx.fill();
    }
    // Aggregate speckles
    for (let i = 0; i < 7000; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const sz = 1 + rand() * 2.2;
      const v = Math.round(62 + rand() * 52);
      cctx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
      cctx.fillRect(x, y, sz, sz);
      const bv = Math.round(80 + rand() * 140);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(x, y, sz, sz);
      const rv = Math.round(175 + rand() * 70);
      rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rctx.fillRect(x, y, sz, sz);
    }

    const rep = 0.5 / scale; // 2m tile at scale=1
    const map = makeTexture(cc, { srgb: true, repeat: [rep, rep] });
    const roughMap = makeTexture(rc, { repeat: [rep, rep] });
    const bumpMap = makeTexture(bc, { repeat: [rep, rep] });
    const m = new THREE.MeshStandardMaterial({
      map,
      roughnessMap: roughMap,
      bumpMap,
      bumpScale: 0.008,
      roughness: 0.9,
      metalness: 0.03,
    });
    _matCache.set(key, m);
    return m;
  },

  concrete({ seed = 1 } = {}) {
    const key = `concrete:${seed}`;
    if (_matCache.has(key)) return _matCache.get(key);
    const rand = rng(seed);
    const size = 512;
    const cc = makeCanvas(size, size);
    const rc = makeCanvas(size, size);
    const bc = makeCanvas(size, size);
    const cctx = cc.getContext('2d');
    const rctx = rc.getContext('2d');
    const bctx = bc.getContext('2d');

    cctx.fillStyle = '#928f88';
    cctx.fillRect(0, 0, size, size);
    rctx.fillStyle = 'rgb(215,215,215)';
    rctx.fillRect(0, 0, size, size);
    bctx.fillStyle = 'rgb(128,128,128)';
    bctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 90; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 14 + rand() * 45;
      const v = Math.round(130 + rand() * 30);
      cctx.fillStyle = `rgba(${v},${v - 2},${v - 6},0.18)`;
      cctx.beginPath();
      cctx.arc(x, y, r, 0, Math.PI * 2);
      cctx.fill();
    }
    for (let i = 0; i < 3500; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const sz = 1 + rand() * 2;
      const v = Math.round(110 + rand() * 55);
      cctx.fillStyle = `rgba(${v},${v - 2},${v - 5},0.35)`;
      cctx.fillRect(x, y, sz, sz);
      const bv = Math.round(90 + rand() * 90);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(x, y, sz, sz);
    }

    const rep = 0.5; // 2m tile
    const map = makeTexture(cc, { srgb: true, repeat: [rep, rep] });
    const roughMap = makeTexture(rc, { repeat: [rep, rep] });
    const bumpMap = makeTexture(bc, { repeat: [rep, rep] });
    const m = new THREE.MeshStandardMaterial({
      map,
      roughnessMap: roughMap,
      bumpMap,
      bumpScale: 0.006,
      roughness: 0.88,
      metalness: 0.02,
    });
    _matCache.set(key, m);
    return m;
  },

  brick({ color = 0x8b4336, mortar = 0xb5afa6, seed = 1 } = {}) {
    const key = `brick:${colorHex(color)}:${colorHex(mortar)}:${seed}`;
    if (_matCache.has(key)) return _matCache.get(key);
    const rand = rng(seed);
    const size = 512;
    const cc = makeCanvas(size, size);
    const rc = makeCanvas(size, size);
    const bc = makeCanvas(size, size);
    const cctx = cc.getContext('2d');
    const rctx = rc.getContext('2d');
    const bctx = bc.getContext('2d');

    cctx.fillStyle = `#${colorHex(mortar)}`;
    cctx.fillRect(0, 0, size, size);
    rctx.fillStyle = 'rgb(235,235,235)';
    rctx.fillRect(0, 0, size, size);
    bctx.fillStyle = 'rgb(75,75,75)';
    bctx.fillRect(0, 0, size, size);

    const rows = 12;
    const cols = 6;
    const rowH = size / rows;
    const colW = size / cols;
    const gap = 4;

    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * (colW * 0.5);
      for (let c = -1; c <= cols; c++) {
        const x = c * colW + offset + gap * 0.5;
        const y = r * rowH + gap * 0.5;
        const w = colW - gap;
        const h = rowH - gap;
        const delta = (rand() - 0.5) * 34;
        cctx.fillStyle = adjustColor(color, delta, delta * 0.6, delta * 0.5);
        cctx.fillRect(x, y, w, h);
        const rv = Math.round(170 + rand() * 45);
        rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
        rctx.fillRect(x, y, w, h);
        const bv = Math.round(185 + rand() * 50);
        bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
        bctx.fillRect(x, y, w, h);
      }
    }

    const rep = 0.65; // ~1.54m per tile
    const map = makeTexture(cc, { srgb: true, repeat: [rep, rep] });
    const roughMap = makeTexture(rc, { repeat: [rep, rep] });
    const bumpMap = makeTexture(bc, { repeat: [rep, rep] });
    const m = new THREE.MeshStandardMaterial({
      map,
      roughnessMap: roughMap,
      bumpMap,
      bumpScale: 0.012,
      roughness: 0.85,
      metalness: 0.02,
    });
    _matCache.set(key, m);
    return m;
  },

  stucco(color = 0xd6cfc2) {
    const key = `stucco:${colorHex(color)}`;
    if (_matCache.has(key)) return _matCache.get(key);
    const rand = rng(hash(key));
    const size = 256;
    const cc = makeCanvas(size, size);
    const rc = makeCanvas(size, size);
    const bc = makeCanvas(size, size);
    const cctx = cc.getContext('2d');
    const rctx = rc.getContext('2d');
    const bctx = bc.getContext('2d');

    cctx.fillStyle = `#${colorHex(color)}`;
    cctx.fillRect(0, 0, size, size);
    rctx.fillStyle = 'rgb(220,220,220)';
    rctx.fillRect(0, 0, size, size);
    bctx.fillStyle = 'rgb(128,128,128)';
    bctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 1800; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 1 + rand() * 4;
      const d = (rand() - 0.5) * 18;
      cctx.fillStyle = adjustColor(color, d, d, d);
      cctx.beginPath();
      cctx.arc(x, y, r, 0, Math.PI * 2);
      cctx.fill();
      const bv = Math.round(105 + rand() * 50);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(x, y, r, r);
    }

    const rep = 0.8;
    const map = makeTexture(cc, { srgb: true, repeat: [rep, rep] });
    const roughMap = makeTexture(rc, { repeat: [rep, rep] });
    const bumpMap = makeTexture(bc, { repeat: [rep, rep] });
    const m = new THREE.MeshStandardMaterial({
      map,
      roughnessMap: roughMap,
      bumpMap,
      bumpScale: 0.008,
      roughness: 0.9,
      metalness: 0.01,
    });
    _matCache.set(key, m);
    return m;
  },

  fabricStripes(a = 0xb5332a, b = 0xf2ece1) {
    const key = `fabric:${colorHex(a)}:${colorHex(b)}`;
    if (_matCache.has(key)) return _matCache.get(key);
    const size = 256;
    const cc = makeCanvas(size, size);
    const rc = makeCanvas(size, size);
    const cctx = cc.getContext('2d');
    const rctx = rc.getContext('2d');

    const stripes = 4;
    const sw = size / stripes;
    for (let i = 0; i < stripes; i++) {
      cctx.fillStyle = `#${colorHex(i % 2 === 0 ? a : b)}`;
      cctx.fillRect(i * sw, 0, sw, size);
    }
    rctx.fillStyle = 'rgb(225,225,225)';
    rctx.fillRect(0, 0, size, size);
    // Subtle weave
    cctx.fillStyle = 'rgba(0,0,0,0.05)';
    for (let y = 0; y < size; y += 4) {
      cctx.fillRect(0, y, size, 1);
    }

    const map = makeTexture(cc, { srgb: true, repeat: [1.5, 1.5] });
    const roughMap = makeTexture(rc, { repeat: [1.5, 1.5] });
    const m = new THREE.MeshStandardMaterial({
      map,
      roughnessMap: roughMap,
      roughness: 0.86,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    _matCache.set(key, m);
    return m;
  },
};

// ---------------------------------------------------------------------------
// UV Helpers & Primitives
// ---------------------------------------------------------------------------

function applyMetreBoxUVs(geo, w, h, d) {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  if (!pos || !norm || !uv) return;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const nz = Math.abs(norm.getZ(i));
    if (nx >= ny && nx >= nz) {
      uv.setXY(i, z + d * 0.5, y + h * 0.5);
    } else if (ny >= nx && ny >= nz) {
      uv.setXY(i, x + w * 0.5, z + d * 0.5);
    } else {
      uv.setXY(i, x + w * 0.5, y + h * 0.5);
    }
  }
  uv.needsUpdate = true;
}

export function box(w, h, d, material, { bevel = 0.01 } = {}) {
  const b = Math.min(bevel, Math.min(w, h, d) * 0.45);
  const key = `box:${w.toFixed(4)}:${h.toFixed(4)}:${d.toFixed(4)}:${b.toFixed(4)}`;
  let geo = _geoCache.get(key);
  if (!geo) {
    if (b > 0.0005) {
      geo = new RoundedBoxGeometry(w, h, d, 2, b);
    } else {
      geo = new THREE.BoxGeometry(w, h, d);
    }
    applyMetreBoxUVs(geo, w, h, d);
    _geoCache.set(key, geo);
  }
  return new THREE.Mesh(geo, material);
}

function toVec2Array(pts) {
  return pts.map((p) => (Array.isArray(p) ? new THREE.Vector2(p[0], p[1]) : new THREE.Vector2(p.x, p.y)));
}

export function extrude(points2D, depth, material, { bevel = 0.005, holes = [] } = {}) {
  const shape = new THREE.Shape(toVec2Array(points2D));
  if (holes && holes.length) {
    for (const h of holes) {
      shape.holes.push(new THREE.Path(toVec2Array(h)));
    }
  }
  const b = Math.max(0, bevel);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: b > 0,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 2,
    curveSegments: 12,
  });
  return new THREE.Mesh(geo, material);
}

export function lathe(points2D, material, { segments = 24 } = {}) {
  const geo = new THREE.LatheGeometry(toVec2Array(points2D), segments);
  return new THREE.Mesh(geo, material);
}

export function tube(points3D, radius, material, { segments = 24, radialSegments = 10, closed = false } = {}) {
  const pts = points3D.map((p) => (Array.isArray(p) ? new THREE.Vector3(p[0], p[1], p[2]) : p));
  const curve = new THREE.CatmullRomCurve3(pts, closed);
  const geo = new THREE.TubeGeometry(curve, segments, radius, radialSegments, closed);
  return new THREE.Mesh(geo, material);
}

export function panel(w, h, material) {
  const key = `panel:${w.toFixed(4)}:${h.toFixed(4)}`;
  let geo = _geoCache.get(key);
  if (!geo) {
    geo = new THREE.PlaneGeometry(w, h);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * w, uv.getY(i) * h);
    }
    uv.needsUpdate = true;
    _geoCache.set(key, geo);
  }
  return new THREE.Mesh(geo, material);
}

// ---------------------------------------------------------------------------
// Sign & Raised Letters
// ---------------------------------------------------------------------------

export function sign(
  textOrLines,
  {
    w = 2.0,
    h = 0.6,
    bg = '#1b2638',
    fg = '#f5efe4',
    font = 'bold condensed sans',
    border = false,
    lit = 0,
    align = 'center',
    weather = 0,
    light = false,
    depth = 0.04,
  } = {}
) {
  const lines = Array.isArray(textOrLines) ? textOrLines : [String(textOrLines ?? '')];
  const pxPerM = Math.max(256, Math.min(512, Math.floor(2048 / Math.max(w, h, 1))));
  const cw = Math.min(2048, Math.max(128, Math.round(w * pxPerM)));
  const ch = Math.min(2048, Math.max(64, Math.round(h * pxPerM)));

  const canvas = makeCanvas(cw, ch);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = typeof bg === 'number' ? `#${colorHex(bg)}` : bg;
  ctx.fillRect(0, 0, cw, ch);

  if (border) {
    const bw = Math.max(4, Math.round(Math.min(cw, ch) * 0.04));
    ctx.strokeStyle = typeof border === 'string' ? border : (typeof fg === 'number' ? `#${colorHex(fg)}` : fg);
    ctx.lineWidth = bw;
    ctx.strokeRect(bw * 1.2, bw * 1.2, cw - bw * 2.4, ch - bw * 2.4);
  }

  const fgCol = typeof fg === 'number' ? `#${colorHex(fg)}` : fg;
  ctx.fillStyle = fgCol;
  ctx.textBaseline = 'middle';
  ctx.textAlign = align;

  const fontLower = String(font).toLowerCase();
  const weight = fontLower.includes('bold') ? '700' : '500';
  const family = fontLower.includes('serif')
    ? 'Georgia, "Times New Roman", serif'
    : fontLower.includes('mono')
    ? '"Courier New", monospace'
    : fontLower.includes('condensed')
    ? '"Arial Narrow", "Helvetica Neue", Arial, sans-serif'
    : '"Helvetica Neue", Arial, sans-serif';

  const padX = cw * 0.08;
  const padY = ch * 0.12;
  const availW = cw - padX * 2;
  const availH = ch - padY * 2;
  const lineCount = Math.max(1, lines.length);
  let fontSize = Math.floor((availH / lineCount) * 0.85);

  // Shrink until every line fits
  for (let iter = 0; iter < 40 && fontSize > 10; iter++) {
    ctx.font = `${weight} ${fontSize}px ${family}`;
    let maxW = 0;
    for (const line of lines) {
      maxW = Math.max(maxW, ctx.measureText(line).width);
    }
    if (maxW <= availW && fontSize * lineCount * 1.15 <= availH) break;
    fontSize = Math.floor(fontSize * 0.9);
  }

  ctx.font = `${weight} ${fontSize}px ${family}`;
  const xPos = align === 'left' ? padX : align === 'right' ? cw - padX : cw / 2;
  const lineStep = availH / lineCount;
  for (let i = 0; i < lines.length; i++) {
    const yPos = padY + lineStep * (i + 0.5);
    ctx.fillText(lines[i], xPos, yPos);
  }

  if (weather > 0) {
    const rand = rng(hash(lines.join('|') + cw + ch));
    ctx.fillStyle = `rgba(30,26,20,${0.12 * Math.min(1, weather)})`;
    for (let i = 0; i < 40 * weather; i++) {
      const rx = rand() * cw;
      const ry = rand() * ch;
      ctx.fillRect(rx, ry, 2 + rand() * 8, 8 + rand() * (ch * 0.3));
    }
  }

  const tex = makeTexture(canvas, { srgb: true, repeat: [1, 1] });
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;

  const g = new THREE.Group();
  const body = box(w, h, depth, mat.metal(0x2d3238, { rough: 0.45 }), { bevel: 0.005 });
  g.add(body);

  const faceMat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: lit > 0 ? 0.35 : 0.55,
    metalness: 0.05,
    ...(lit > 0
      ? {
          emissive: new THREE.Color(0xffffff),
          emissiveMap: tex,
          emissiveIntensity: lit,
        }
      : {}),
  });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.98, h * 0.96), faceMat);
  face.position.z = depth * 0.5 + 0.001;
  g.add(face);

  if (light && lit > 0) {
    const rect = new THREE.RectAreaLight(new THREE.Color(fgCol), Math.min(4, lit * 1.2), w * 0.85, h * 0.85);
    rect.position.set(0, 0, depth * 0.5 + 0.05);
    rect.lookAt(0, 0, depth * 0.5 + 2);
    g.add(rect);
  }
  return g;
}

// Geometric 5x7 pixel-block stroke glyphs for crisp 3D raised lettering
const GLYPHS = {
  A: [[1,0,3,1],[0,1,1,6],[4,1,1,6],[1,3,3,1]],
  B: [[0,0,1,7],[1,0,3,1],[1,3,3,1],[1,6,3,1],[4,1,1,2],[4,4,1,2]],
  C: [[1,0,4,1],[0,1,1,5],[1,6,4,1]],
  D: [[0,0,1,7],[1,0,3,1],[1,6,3,1],[4,1,1,5]],
  E: [[0,0,1,7],[1,0,4,1],[1,3,3,1],[1,6,4,1]],
  F: [[0,0,1,7],[1,0,4,1],[1,3,3,1]],
  G: [[1,0,4,1],[0,1,1,5],[1,6,3,1],[4,3,1,4],[3,3,1,1]],
  H: [[0,0,1,7],[4,0,1,7],[1,3,3,1]],
  I: [[1,0,3,1],[2,1,1,5],[1,6,3,1]],
  J: [[3,0,1,6],[1,6,2,1],[0,4,1,2]],
  K: [[0,0,1,7],[1,3,1,1],[2,2,1,1],[3,0,1,2],[2,4,1,1],[3,5,1,2]],
  L: [[0,0,1,7],[1,6,4,1]],
  M: [[0,0,1,7],[4,0,1,7],[1,1,1,2],[3,1,1,2],[2,2,1,2]],
  N: [[0,0,1,7],[4,0,1,7],[1,1,1,2],[2,3,1,2],[3,4,1,2]],
  O: [[1,0,3,1],[0,1,1,5],[4,1,1,5],[1,6,3,1]],
  P: [[0,0,1,7],[1,0,3,1],[4,1,1,2],[1,3,3,1]],
  Q: [[1,0,3,1],[0,1,1,5],[4,1,1,4],[1,6,3,1],[3,5,2,2]],
  R: [[0,0,1,7],[1,0,3,1],[4,1,1,2],[1,3,3,1],[3,4,1,1],[4,5,1,2]],
  S: [[1,0,4,1],[0,1,1,2],[1,3,3,1],[4,4,1,2],[0,6,4,1]],
  T: [[0,0,5,1],[2,1,1,6]],
  U: [[0,0,1,6],[4,0,1,6],[1,6,3,1]],
  V: [[0,0,1,5],[4,0,1,5],[1,5,1,1],[3,5,1,1],[2,6,1,1]],
  W: [[0,0,1,6],[4,0,1,6],[2,2,1,4],[1,6,1,1],[3,6,1,1]],
  X: [[0,0,1,2],[4,0,1,2],[1,2,1,1],[3,2,1,1],[2,3,1,1],[1,4,1,1],[3,4,1,1],[0,5,1,2],[4,5,1,2]],
  Y: [[0,0,1,3],[4,0,1,3],[1,3,1,1],[3,3,1,1],[2,4,1,3]],
  Z: [[0,0,5,1],[3,1,1,1],[2,2,1,1],[1,3,1,1],[0,4,1,3],[1,6,4,1]],
  '0': [[1,0,3,1],[0,1,1,5],[4,1,1,5],[1,6,3,1]],
  '1': [[2,0,1,7],[1,1,1,1],[1,6,3,1]],
  '2': [[1,0,3,1],[4,1,1,2],[2,3,2,1],[1,4,1,1],[0,5,1,2],[1,6,4,1]],
  '3': [[0,0,4,1],[4,1,1,2],[1,3,3,1],[4,4,1,2],[0,6,4,1]],
  '4': [[0,0,1,4],[4,0,1,7],[1,3,3,1]],
  '5': [[0,0,5,1],[0,1,1,2],[1,3,3,1],[4,4,1,2],[0,6,4,1]],
  '6': [[1,0,4,1],[0,1,1,5],[1,3,3,1],[4,4,1,2],[1,6,3,1]],
  '7': [[0,0,5,1],[4,1,1,2],[3,3,1,2],[2,5,1,2]],
  '8': [[1,0,3,1],[0,1,1,2],[4,1,1,2],[1,3,3,1],[0,4,1,2],[4,4,1,2],[1,6,3,1]],
  '9': [[1,0,3,1],[0,1,1,2],[4,1,1,5],[1,3,3,1],[0,6,4,1]],
  '•': [[2,3,1.2,1.2]],
  '.': [[2,6,1,1]],
  '-': [[1,3,3,1]],
  '/': [[3,0,1,2],[2,2,1,2],[1,4,1,3]],
  '&': [[1,0,2,1],[0,1,1,2],[1,3,2,1],[0,4,1,2],[1,6,3,1],[3,4,1,2],[4,5,1,2]],
  "'": [[2,0,1,2]],
  ' ': [],
};

export function letters(text, { height = 0.35, depth = 0.05, color = 0xf0e6d2, lit = 0 } = {}) {
  const str = String(text ?? '').toUpperCase();
  const material = lit > 0 ? mat.emissive(color, lit) : mat.paint(color, { rough: 0.35, metal: 0.15 });
  const cell = height / 7;
  const charW = cell * 5;
  const gap = cell * 1.4;
  const totalW = Math.max(0.05, str.length * charW + Math.max(0, str.length - 1) * gap);
  const geos = [];

  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    const rects = GLYPHS[ch] || GLYPHS[' '];
    const ox = -totalW / 2 + i * (charW + gap);
    for (const [rx, ry, rw, rh] of rects) {
      const bw = rw * cell;
      const bh = rh * cell;
      const g = new THREE.BoxGeometry(bw, bh, depth);
      g.translate(ox + rx * cell + bw / 2, height / 2 - ry * cell - bh / 2, depth / 2);
      geos.push(g);
    }
  }

  if (geos.length === 0) {
    return new THREE.Group();
  }
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  const mesh = new THREE.Mesh(merged, material);
  return mesh;
}

// ---------------------------------------------------------------------------
// Architectural Windows & Doors
// ---------------------------------------------------------------------------

export function window_(
  w,
  h,
  { cols = 2, rows = 2, frame = 0x3b352f, frameDepth = 0.12, glass: glassOpts = {}, lit = 0, interior = false } = {}
) {
  const g = new THREE.Group();
  const fMat = mat.paint(frame, { rough: 0.5, metal: 0.1 });
  const ft = 0.045;

  // Outer frame
  const top = box(w, ft, frameDepth, fMat, { bevel: 0.004 });
  top.position.set(0, h / 2 - ft / 2, 0);
  const bot = box(w, ft, frameDepth, fMat, { bevel: 0.004 });
  bot.position.set(0, -h / 2 + ft / 2, 0);
  const left = box(ft, h - ft * 2, frameDepth, fMat, { bevel: 0.004 });
  left.position.set(-w / 2 + ft / 2, 0, 0);
  const right = box(ft, h - ft * 2, frameDepth, fMat, { bevel: 0.004 });
  right.position.set(w / 2 - ft / 2, 0, 0);
  g.add(top, bot, left, right);

  // Projecting sill
  const sill = box(w + 0.08, 0.04, frameDepth + 0.08, mat.concrete({ seed: 3 }), { bevel: 0.005 });
  sill.position.set(0, -h / 2 - 0.015, 0.03);
  g.add(sill);

  // Mullions
  const innerW = w - ft * 2;
  const innerH = h - ft * 2;
  const mThick = 0.025;
  for (let c = 1; c < cols; c++) {
    const x = -innerW / 2 + (innerW * c) / cols;
    const m = box(mThick, innerH, frameDepth * 0.65, fMat, { bevel: 0.002 });
    m.position.set(x, 0, 0);
    g.add(m);
  }
  for (let r = 1; r < rows; r++) {
    const y = -innerH / 2 + (innerH * r) / rows;
    const m = box(innerW, mThick, frameDepth * 0.65, fMat, { bevel: 0.002 });
    m.position.set(0, y, 0);
    g.add(m);
  }

  // Glazing
  const gMesh = panel(innerW, innerH, mat.glass({ tint: 0xd8eef5, opacity: 0.32, ...glassOpts }));
  gMesh.position.set(0, 0, -frameDepth * 0.1);
  g.add(gMesh);

  // Lit / interior backing
  if (lit > 0 || interior) {
    const backMat = lit > 0
      ? mat.emissive(0xffd28a, lit)
      : mat.paint(0x232528, { rough: 0.9 });
    const back = panel(innerW, innerH, backMat);
    back.position.set(0, 0, -frameDepth * 0.45);
    g.add(back);
  }

  return g;
}

export function door(w = 1.0, h = 2.15, { frame = 0x3a322c, glass: hasGlass = true, handle = 'bar', sign: doorSign = null } = {}) {
  const g = new THREE.Group();
  const fMat = mat.paint(frame, { rough: 0.4, metal: 0.25 });
  const cMat = mat.metal(0xd5dbe0, { rough: 0.18 });
  const jw = 0.055;
  const fd = 0.12;

  // Frame jambs & header
  const left = box(jw, h, fd, fMat, { bevel: 0.004 });
  left.position.set(-w / 2 + jw / 2, h / 2, 0);
  const right = box(jw, h, fd, fMat, { bevel: 0.004 });
  right.position.set(w / 2 - jw / 2, h / 2, 0);
  const head = box(w, jw, fd, fMat, { bevel: 0.004 });
  head.position.set(0, h - jw / 2, 0);
  const thresh = box(w, 0.025, fd + 0.04, cMat, { bevel: 0.003 });
  thresh.position.set(0, 0.0125, 0.01);
  g.add(left, right, head, thresh);

  // Door leaf
  const leafW = w - jw * 2 - 0.01;
  const leafH = h - jw - 0.03;
  const leafD = 0.045;
  const stileW = 0.085;
  const kickH = 0.24;

  const kick = box(leafW, kickH, leafD, fMat, { bevel: 0.003 });
  kick.position.set(0, 0.025 + kickH / 2, -0.01);
  const topRail = box(leafW, 0.09, leafD, fMat, { bevel: 0.003 });
  topRail.position.set(0, 0.025 + leafH - 0.045, -0.01);
  const lStile = box(stileW, leafH - kickH - 0.09, leafD, fMat, { bevel: 0.003 });
  lStile.position.set(-leafW / 2 + stileW / 2, 0.025 + kickH + (leafH - kickH - 0.09) / 2, -0.01);
  const rStile = box(stileW, leafH - kickH - 0.09, leafD, fMat, { bevel: 0.003 });
  rStile.position.set(leafW / 2 - stileW / 2, 0.025 + kickH + (leafH - kickH - 0.09) / 2, -0.01);
  g.add(kick, topRail, lStile, rStile);

  const glassW = leafW - stileW * 2;
  const glassH = leafH - kickH - 0.09;
  const glassY = 0.025 + kickH + glassH / 2;

  if (hasGlass) {
    const gl = panel(glassW, glassH, mat.glass({ tint: 0xd8eef5, opacity: 0.35 }));
    gl.position.set(0, glassY, -0.01);
    g.add(gl);
  } else {
    const mid = box(glassW, glassH, leafD * 0.7, fMat, { bevel: 0.002 });
    mid.position.set(0, glassY, -0.01);
    g.add(mid);
  }

  // Handle
  if (handle === 'bar') {
    const bar = box(leafW * 0.76, 0.035, 0.05, cMat, { bevel: 0.01 });
    bar.position.set(0, 1.0, 0.035);
    g.add(bar);
  } else {
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 10), cMat);
    knob.position.set(leafW / 2 - stileW * 0.5, 0.98, 0.04);
    g.add(knob);
  }

  // Optional sign (e.g. OPEN)
  if (doorSign) {
    const s = sign(doorSign, {
      w: Math.min(0.42, glassW * 0.75),
      h: 0.16,
      bg: '#8a1c18',
      fg: '#fff3d6',
      border: '#fff3d6',
      lit: 1.4,
      depth: 0.015,
    });
    s.position.set(0, glassY + glassH * 0.18, -0.02);
    g.add(s);
  }

  return g;
}

// ---------------------------------------------------------------------------
// Shelf (InstancedMesh stock)
// ---------------------------------------------------------------------------

export function shelf(w = 1.6, h = 1.8, d = 0.45, { rows = 4, seed = 1, kinds = ['can', 'box', 'bottle'] } = {}) {
  const g = new THREE.Group();
  const rand = rng(seed);
  const frameMat = mat.paint(0xd8d3c8, { rough: 0.45, metal: 0.3 });
  const trimMat = mat.paint(0x3a3e42, { rough: 0.4, metal: 0.4 });

  // 4 uprights + back panel
  const postW = 0.035;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const post = box(postW, h, postW, trimMat, { bevel: 0.004 });
      post.position.set(sx * (w / 2 - postW / 2), h / 2, sz * (d / 2 - postW / 2));
      g.add(post);
    }
  }
  const back = box(w - 0.02, h - 0.04, 0.02, frameMat, { bevel: 0.002 });
  back.position.set(0, h / 2, -d / 2 + 0.01);
  g.add(back);

  const shelfYs = [];
  for (let r = 0; r < rows; r++) {
    const sy = 0.14 + (r * (h - 0.32)) / Math.max(1, rows - 1);
    shelfYs.push(sy);
    const plank = box(w, 0.025, d, frameMat, { bevel: 0.003 });
    plank.position.set(0, sy, 0);
    g.add(plank);
    const rail = box(w, 0.03, 0.012, trimMat, { bevel: 0.002 });
    rail.position.set(0, sy + 0.015, d / 2 - 0.006);
    g.add(rail);
  }

  // Collect item transforms per kind
  const items = { can: [], box: [], bottle: [] };
  const palette = [0xc9382b, 0x2b5d8c, 0xd99b26, 0x2e7a48, 0xe8dfd1, 0x9e3b68, 0xd96226];

  for (let r = 0; r < rows; r++) {
    const baseY = shelfYs[r] + 0.0125;
    let cx = -w / 2 + 0.08;
    while (cx < w / 2 - 0.08) {
      const kind = kinds[Math.floor(rand() * kinds.length)] || 'can';
      const col = palette[Math.floor(rand() * palette.length)];
      const depthRows = rand() > 0.4 ? 2 : 1;
      for (let dz = 0; dz < depthRows; dz++) {
        const z = d / 2 - 0.08 - dz * 0.12;
        if (kind === 'can') {
          items.can.push({ x: cx, y: baseY, z, s: 0.9 + rand() * 0.2, col });
        } else if (kind === 'box') {
          items.box.push({ x: cx, y: baseY, z, s: 0.85 + rand() * 0.3, col });
        } else {
          items.bottle.push({ x: cx, y: baseY, z, s: 0.9 + rand() * 0.2, col });
        }
      }
      cx += 0.085 + rand() * 0.035;
    }
  }

  const dummy = new THREE.Object3D();
  const cObj = new THREE.Color();
  const itemMat = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.15 });
  const labelMat = new THREE.MeshStandardMaterial({ color: 0xf4efe4, roughness: 0.6 });

  if (items.can.length > 0) {
    const canGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.12, 10);
    canGeo.translate(0, 0.06, 0);
    const lblGeo = new THREE.CylinderGeometry(0.033, 0.033, 0.06, 10);
    lblGeo.translate(0, 0.06, 0);
    const inst = new THREE.InstancedMesh(canGeo, itemMat, items.can.length);
    const lbls = new THREE.InstancedMesh(lblGeo, labelMat, items.can.length);
    items.can.forEach((it, i) => {
      dummy.position.set(it.x, it.y, it.z);
      dummy.scale.set(1, it.s, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      inst.setColorAt(i, cObj.setHex(it.col));
      lbls.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    lbls.instanceMatrix.needsUpdate = true;
    g.add(inst, lbls);
  }

  if (items.box.length > 0) {
    const boxGeo = new THREE.BoxGeometry(0.075, 0.17, 0.055);
    boxGeo.translate(0, 0.085, 0);
    const inst = new THREE.InstancedMesh(boxGeo, itemMat, items.box.length);
    items.box.forEach((it, i) => {
      dummy.position.set(it.x, it.y, it.z);
      dummy.scale.set(1, it.s, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      inst.setColorAt(i, cObj.setHex(it.col));
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    g.add(inst);
  }

  if (items.bottle.length > 0) {
    const botGeo = new THREE.LatheGeometry(
      toVec2Array([[0, 0], [0.032, 0], [0.032, 0.13], [0.015, 0.18], [0.015, 0.22], [0, 0.22]]),
      10
    );
    const inst = new THREE.InstancedMesh(botGeo, itemMat, items.bottle.length);
    items.bottle.forEach((it, i) => {
      dummy.position.set(it.x, it.y, it.z);
      dummy.scale.set(1, it.s, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      inst.setColorAt(i, cObj.setHex(it.col));
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    g.add(inst);
  }

  return g;
}

// ---------------------------------------------------------------------------
// Tube Light
// ---------------------------------------------------------------------------

export function tubeLight(length = 1.5, { color = 0xdffff0, intensity = 24, light = true } = {}) {
  const g = new THREE.Group();
  const housingMat = mat.metal(0xc8cdd2, { rough: 0.35 });
  const capMat = mat.plastic(0xe8ecee);
  const glowMat = mat.emissive(color, 3.0);

  const housing = box(length, 0.055, 0.18, housingMat, { bevel: 0.005 });
  housing.position.y = -0.0275;
  g.add(housing);

  for (const sx of [-1, 1]) {
    const cap = box(0.03, 0.075, 0.19, capMat, { bevel: 0.004 });
    cap.position.set(sx * (length / 2 - 0.015), -0.04, 0);
    g.add(cap);
  }

  const tubeGeo = new THREE.CylinderGeometry(0.018, 0.018, length - 0.06, 10);
  tubeGeo.rotateZ(Math.PI / 2);
  for (const sz of [-0.045, 0.045]) {
    const t = new THREE.Mesh(tubeGeo, glowMat);
    t.position.set(0, -0.075, sz);
    t.userData.noShadow = true;
    g.add(t);
  }

  if (light) {
    const rect = new THREE.RectAreaLight(new THREE.Color(color), intensity, length * 0.9, 0.24);
    rect.position.set(0, -0.1, 0);
    rect.lookAt(0, -5, 0);
    g.add(rect);
  }

  return g;
}

// ---------------------------------------------------------------------------
// 1970s Fuel Pump
// ---------------------------------------------------------------------------

function makePumpDialTexture(grade, digits) {
  const cw = 512;
  const ch = 320;
  const c = makeCanvas(cw, ch);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#efe9da';
  ctx.fillRect(0, 0, cw, ch);

  ctx.strokeStyle = '#222';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, cw - 20, ch - 20);

  // Price & Gallons windows
  const dStr = String(digits || '0492').padStart(4, '0');
  const drawRow = (label, val, y) => {
    ctx.fillStyle = '#222';
    ctx.font = 'bold 24px "Arial Narrow", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(label, 32, y + 34);
    ctx.fillStyle = '#181a1c';
    ctx.fillRect(230, y, 240, 52);
    ctx.fillStyle = '#f5f2e8';
    ctx.font = 'bold 38px "Courier New", monospace';
    ctx.textAlign = 'center';
    for (let i = 0; i < 4; i++) {
      ctx.strokeStyle = '#444';
      ctx.lineWidth = 2;
      ctx.strokeRect(234 + i * 58, y + 4, 54, 44);
      ctx.fillText(val[i] || '0', 261 + i * 58, y + 38);
    }
  };
  drawRow('THIS SALE $', dStr, 36);
  drawRow('GALLONS', '0940', 110);

  ctx.fillStyle = '#1f2328';
  ctx.font = 'bold 26px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${grade}  •  52.9¢ / GAL`, cw / 2, 232);

  // Grade plate strip
  ctx.fillStyle = '#b82921';
  ctx.fillRect(40, 254, cw - 80, 44);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 28px Arial, sans-serif';
  ctx.fillText(grade.toUpperCase(), cw / 2, 286);

  const tex = makeTexture(c, { srgb: true, repeat: [1, 1] });
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export function pump({ color = 0xc82820, trim = 0xf2ede4, grade = 'REGULAR', digits = '0492', seed = 1 } = {}) {
  const g = new THREE.Group();
  const bodyMat = mat.paint(color, { rough: 0.35, metal: 0.12, wear: 0.15 });
  const trimMat = mat.paint(trim, { rough: 0.32, metal: 0.08 });
  const chromeMat = mat.metal(0xdce2e8, { rough: 0.15 });
  const darkMat = mat.metal(0x25282c, { rough: 0.55 });
  const glassMat = mat.glass({ tint: 0xe6f2f5, opacity: 0.28 });

  // Base plinth (0..0.10)
  const plinth = box(0.95, 0.10, 0.60, darkMat, { bevel: 0.01 });
  plinth.position.y = 0.05;
  g.add(plinth);

  // Lower cabinet (0.10..0.95)
  const lower = box(0.90, 0.85, 0.55, bodyMat, { bevel: 0.018 });
  lower.position.y = 0.525;
  g.add(lower);

  // Mid chrome belt (0.95..1.00)
  const belt = box(0.94, 0.05, 0.59, chromeMat, { bevel: 0.008 });
  belt.position.y = 0.975;
  g.add(belt);

  // Upper dial housing (1.00..1.52)
  const upper = box(0.88, 0.52, 0.52, trimMat, { bevel: 0.015 });
  upper.position.y = 1.26;
  g.add(upper);

  // Rounded top crown (1.52..1.75)
  const topProfile = [
    [-0.44, 0],
    [-0.44, 0.08],
    [-0.36, 0.18],
    [-0.20, 0.23],
    [0.20, 0.23],
    [0.36, 0.18],
    [0.44, 0.08],
    [0.44, 0],
  ];
  const crown = extrude(topProfile, 0.50, bodyMat, { bevel: 0.012 });
  crown.position.set(0, 1.52, -0.25);
  g.add(crown);

  // Side seams on -X and +X
  for (const sx of [-1, 1]) {
    const seam = box(0.012, 0.78, 0.44, chromeMat, { bevel: 0.002 });
    seam.position.set(sx * 0.452, 0.525, 0);
    g.add(seam);
  }

  // Front (+Z) and Back (-Z) dial faces, glass, & lower door panels
  const dialTex = makePumpDialTexture(grade, digits);
  const dialMat = new THREE.MeshStandardMaterial({
    map: dialTex,
    emissive: new THREE.Color(0xfff4dc),
    emissiveMap: dialTex,
    emissiveIntensity: 0.55,
    roughness: 0.4,
  });

  for (const sz of [-1, 1]) {
    const rotY = sz === 1 ? 0 : Math.PI;
    // Lower door trim
    const doorTrim = box(0.72, 0.68, 0.015, trimMat, { bevel: 0.005 });
    doorTrim.position.set(0, 0.52, sz * 0.278);
    g.add(doorTrim);

    // Dial face
    const dial = new THREE.Mesh(new THREE.PlaneGeometry(0.70, 0.40), dialMat);
    dial.position.set(0, 1.26, sz * 0.264);
    dial.rotation.y = rotY;
    g.add(dial);

    // Chrome bezel frame (4 strips) + glass over dial
    const bzT = 0.022;
    const bzTop = box(0.74, bzT, 0.02, chromeMat, { bevel: 0.003 });
    bzTop.position.set(0, 1.26 + 0.21, sz * 0.266);
    const bzBot = box(0.74, bzT, 0.02, chromeMat, { bevel: 0.003 });
    bzBot.position.set(0, 1.26 - 0.21, sz * 0.266);
    const bzL = box(bzT, 0.40, 0.02, chromeMat, { bevel: 0.003 });
    bzL.position.set(-0.36, 1.26, sz * 0.266);
    const bzR = box(bzT, 0.40, 0.02, chromeMat, { bevel: 0.003 });
    bzR.position.set(0.36, 1.26, sz * 0.266);
    const gl = new THREE.Mesh(new THREE.PlaneGeometry(0.70, 0.40), glassMat);
    gl.position.set(0, 1.26, sz * 0.274);
    gl.rotation.y = rotY;
    g.add(bzTop, bzBot, bzL, bzR, gl);
  }

  // Nozzle holster & nozzle on +X side
  const holster = box(0.08, 0.24, 0.14, chromeMat, { bevel: 0.008 });
  holster.position.set(0.47, 1.10, 0);
  g.add(holster);

  const nozzleBody = box(0.06, 0.18, 0.08, chromeMat, { bevel: 0.008 });
  nozzleBody.position.set(0.51, 1.12, 0.02);
  nozzleBody.rotation.z = -0.25;
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.18, 8), chromeMat);
  spout.position.set(0.50, 1.25, 0.02);
  spout.rotation.z = 0.25;
  g.add(nozzleBody, spout);

  // Hanging rubber hose
  const hose = tube(
    [
      [0.47, 0.96, -0.10],
      [0.58, 0.62, -0.14],
      [0.56, 0.22, -0.02],
      [0.53, 0.56, 0.08],
      [0.51, 1.02, 0.02],
    ],
    0.019,
    mat.rubber(),
    { segments: 24, radialSegments: 8 }
  );
  g.add(hose);

  return g;
}

// ---------------------------------------------------------------------------
// 1970s Period Car
// ---------------------------------------------------------------------------

function makePlateTexture(seed) {
  const rand = rng(seed);
  const c = makeCanvas(256, 128);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#e8c44c';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#1e355e';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 240, 112);
  ctx.fillStyle = '#1e355e';
  ctx.font = 'bold 20px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('1974', 128, 34);
  const letters3 = 'ABCDEFGHJKLMNPRSTUVWXYZ';
  let code = '';
  for (let i = 0; i < 3; i++) code += letters3[Math.floor(rand() * letters3.length)];
  code += '-';
  for (let i = 0; i < 3; i++) code += Math.floor(rand() * 10);
  ctx.font = 'bold 46px "Courier New", monospace';
  ctx.fillText(code, 128, 92);
  const tex = makeTexture(c, { srgb: true, repeat: [1, 1] });
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export function car({ style = 'sedan', color = 0x3b5c7a, seed = 1, lightsOn = false } = {}) {
  const g = new THREE.Group();
  const bodyMat = mat.paint(color, { rough: 0.24, metal: 0.22 });
  const chromeMat = mat.metal(0xdce2e8, { rough: 0.14 });
  const darkMat = mat.metal(0x1f2226, { rough: 0.6 });
  const tyreMat = mat.rubber();
  const glassMat = mat.glass({ tint: 0x9ab8c8, opacity: 0.55 });
  const interiorMat = mat.paint(0x282420, { rough: 0.9 });

  const bodyW = 1.84;
  const wheelR = 0.34;
  const frontAxleZ = 1.48;
  const rearAxleZ = -1.42;

  // Lower body profile in (z, y) extruded along X then rotated so +Z is forward
  // In Shape: x -> Z, y -> Y; extrude along +Z becomes +X after rotateY(-PI/2)
  const lowerPts = [
    [-2.42, 0.32],
    [-2.42, 0.86],
    [-1.85, 0.92],
    [0.85, 0.94],
    [2.38, 0.84],
    [2.44, 0.58],
    [2.40, 0.32],
    // Front wheel arch cutout
    [frontAxleZ + 0.40, 0.32],
    [frontAxleZ + 0.28, 0.64],
    [frontAxleZ - 0.28, 0.64],
    [frontAxleZ - 0.40, 0.32],
    // Sill
    [rearAxleZ + 0.40, 0.32],
    // Rear wheel arch cutout
    [rearAxleZ + 0.28, 0.64],
    [rearAxleZ - 0.28, 0.64],
    [rearAxleZ - 0.40, 0.32],
  ];

  const lower = extrude(lowerPts, bodyW - 0.04, bodyMat, { bevel: 0.025 });
  // ExtrudeGeometry is in XY (X=z, Y=y) extruded along +Z (0..bodyW).
  // Rotate +90deg around Y: +X -> -Z, +Z -> +X. Let's use rotateY(-PI/2): +X -> +Z, +Z -> -X.
  lower.rotation.y = -Math.PI / 2;
  lower.position.set((bodyW - 0.04) / 2, 0, 0);
  g.add(lower);

  // Tapered greenhouse profile
  let ghPts;
  if (style === 'wagon') {
    ghPts = [
      [-2.25, 0.90],
      [-2.12, 1.44],
      [0.32, 1.46],
      [0.88, 0.92],
    ];
  } else if (style === 'pickup') {
    ghPts = [
      [-0.20, 0.92],
      [-0.12, 1.50],
      [0.45, 1.50],
      [0.95, 0.92],
    ];
  } else if (style === 'coupe') {
    ghPts = [
      [-1.55, 0.90],
      [-0.95, 1.38],
      [0.25, 1.40],
      [0.86, 0.92],
    ];
  } else {
    // sedan
    ghPts = [
      [-1.48, 0.90],
      [-1.08, 1.42],
      [0.28, 1.44],
      [0.88, 0.92],
    ];
  }

  const ghW = bodyW - 0.30;
  const gh = extrude(ghPts, ghW, bodyMat, { bevel: 0.02 });
  gh.rotation.y = -Math.PI / 2;
  gh.position.set(ghW / 2, 0, 0);
  g.add(gh);

  // Side glass + dark cabin core
  const glassW = ghW + 0.045;
  const winLen = style === 'wagon' ? 2.15 : style === 'pickup' ? 0.56 : style === 'coupe' ? 1.25 : 1.38;
  const winZ = style === 'wagon' ? -0.92 : style === 'pickup' ? 0.26 : -0.34;
  const sideGlass = box(glassW, 0.34, winLen, glassMat, { bevel: 0.008 });
  sideGlass.position.set(0, 1.18, winZ);
  g.add(sideGlass);

  // B-pillar & C-pillar trim on sides
  if (style !== 'pickup') {
    const bPillar = box(glassW + 0.008, 0.36, 0.07, bodyMat, { bevel: 0.003 });
    bPillar.position.set(0, 1.18, -0.22);
    g.add(bPillar);
  }

  // Angled front & rear windshields
  const fWind = box(ghW - 0.14, 0.54, 0.02, glassMat, { bevel: 0.004 });
  fWind.position.set(0, 1.17, 0.58);
  fWind.rotation.x = -0.82;
  g.add(fWind);

  const rearZ = style === 'wagon' ? -2.18 : style === 'pickup' ? -0.16 : -1.28;
  const rearTilt = style === 'wagon' ? 0.25 : style === 'pickup' ? 0.14 : 0.72;
  const rWind = box(ghW - 0.14, 0.50, 0.02, glassMat, { bevel: 0.004 });
  rWind.position.set(0, 1.17, rearZ);
  rWind.rotation.x = rearTilt;
  g.add(rWind);

  // Dark cabin core behind glass
  const cabin = box(ghW - 0.06, 0.32, winLen - 0.08, interiorMat, { bevel: 0.01 });
  cabin.position.set(0, 1.17, winZ);
  g.add(cabin);

  // Pickup bed recess
  if (style === 'pickup') {
    const bed = box(bodyW - 0.24, 0.12, 1.95, darkMat, { bevel: 0.01 });
    bed.position.set(0, 0.90, -1.32);
    g.add(bed);
  }

  // Wheels & hubcaps (touching y = 0)
  const wheelGeo = new THREE.CylinderGeometry(wheelR, wheelR, 0.22, 20);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.23, 16);
  rimGeo.rotateZ(Math.PI / 2);
  const capGeo = new THREE.CylinderGeometry(0.12, 0.13, 0.245, 16);
  capGeo.rotateZ(Math.PI / 2);

  for (const wz of [frontAxleZ, rearAxleZ]) {
    for (const sx of [-1, 1]) {
      const wx = sx * (bodyW / 2 - 0.12);
      const tyre = new THREE.Mesh(wheelGeo, tyreMat);
      tyre.position.set(wx, wheelR, wz);
      const rim = new THREE.Mesh(rimGeo, darkMat);
      rim.position.set(wx, wheelR, wz);
      const cap = new THREE.Mesh(capGeo, chromeMat);
      cap.position.set(wx, wheelR, wz);
      g.add(tyre, rim, cap);
    }
  }

  // Chrome bumpers
  const fBump = box(bodyW + 0.04, 0.13, 0.12, chromeMat, { bevel: 0.02 });
  fBump.position.set(0, 0.36, 2.45);
  const rBump = box(bodyW + 0.04, 0.13, 0.12, chromeMat, { bevel: 0.02 });
  rBump.position.set(0, 0.36, -2.45);
  g.add(fBump, rBump);

  // Grille
  const grille = box(1.10, 0.22, 0.05, darkMat, { bevel: 0.006 });
  grille.position.set(0, 0.64, 2.43);
  g.add(grille);
  for (let i = -1; i <= 1; i++) {
    const bar = box(1.06, 0.02, 0.06, chromeMat, { bevel: 0.003 });
    bar.position.set(0, 0.64 + i * 0.065, 2.435);
    g.add(bar);
  }

  // Headlamps & Tail lamps
  const headMat = lightsOn ? mat.emissive(0xfff1cc, 2.5) : mat.glass({ tint: 0xeef6f8, opacity: 0.7 });
  const tailMat = lightsOn ? mat.emissive(0xff2a1a, 2.0) : mat.paint(0x9e1812, { rough: 0.2 });
  const lampGeo = new THREE.CylinderGeometry(0.065, 0.065, 0.04, 12);
  lampGeo.rotateX(Math.PI / 2);

  for (const sx of [-1, 1]) {
    for (const dx of [0.68, 0.82]) {
      const hl = new THREE.Mesh(lampGeo, headMat);
      hl.position.set(sx * dx, 0.66, 2.43);
      g.add(hl);
    }
    const tl = box(0.24, 0.11, 0.04, tailMat, { bevel: 0.008 });
    tl.position.set(sx * 0.72, 0.68, -2.43);
    g.add(tl);
  }

  // Plates
  const plateTex = makePlateTexture(seed);
  const plateMat = new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.45 });
  const plateGeo = new THREE.PlaneGeometry(0.32, 0.16);
  const fPlate = new THREE.Mesh(plateGeo, plateMat);
  fPlate.position.set(0, 0.34, 2.515);
  const rPlate = new THREE.Mesh(plateGeo, plateMat);
  rPlate.position.set(0, 0.56, -2.455);
  rPlate.rotation.y = Math.PI;
  g.add(fPlate, rPlate);

  // Side mirrors & door seams
  for (const sx of [-1, 1]) {
    const mirror = box(0.14, 0.08, 0.07, chromeMat, { bevel: 0.01 });
    mirror.position.set(sx * (bodyW / 2 + 0.04), 1.02, 0.62);
    const seam = box(0.008, 0.48, 0.015, darkMat, { bevel: 0 });
    seam.position.set(sx * (bodyW / 2 - 0.018), 0.64, -0.18);
    const handle = box(0.025, 0.025, 0.12, chromeMat, { bevel: 0.005 });
    handle.position.set(sx * (bodyW / 2 - 0.01), 0.84, -0.05);
    g.add(mirror, seam, handle);
  }

  return g;
}

// ---------------------------------------------------------------------------
// Tree (trunk + branches + instanced leaf clumps)
// ---------------------------------------------------------------------------

export function tree({ height = 7, seed = 1 } = {}) {
  const g = new THREE.Group();
  const rand = rng(seed);
  const barkMat = mat.wood(0x4f3b2c);

  // Trunk
  const trunkH = height * 0.42;
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(height * 0.022, height * 0.042, trunkH, 8),
    barkMat
  );
  trunk.position.y = trunkH / 2;
  g.add(trunk);

  // Branches + leaf clump centres
  const branchCount = 5;
  const clumpPositions = [];
  for (let i = 0; i < branchCount; i++) {
    const ang = (i / branchCount) * Math.PI * 2 + rand() * 0.5;
    const startY = trunkH * (0.65 + rand() * 0.35);
    const bLen = height * (0.32 + rand() * 0.15);
    const endX = Math.cos(ang) * bLen * 0.75;
    const endZ = Math.sin(ang) * bLen * 0.75;
    const endY = startY + bLen * 0.65;
    const b = tube(
      [
        [0, startY, 0],
        [endX * 0.5, (startY + endY) * 0.55, endZ * 0.5],
        [endX, endY, endZ],
      ],
      height * 0.014,
      barkMat,
      { segments: 8, radialSegments: 6 }
    );
    g.add(b);
    clumpPositions.push([endX, endY, endZ]);
    // Sub-cluster
    clumpPositions.push([endX * 0.7, endY + height * 0.08, endZ * 0.7]);
  }
  clumpPositions.push([0, height * 0.85, 0]);

  // Instanced leaf cards/clumps
  const cardGeo = new THREE.DodecahedronGeometry(height * 0.11, 0);
  const leafMat = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.02 });
  const totalLeaves = clumpPositions.length * 6;
  const inst = new THREE.InstancedMesh(cardGeo, leafMat, totalLeaves);
  const dummy = new THREE.Object3D();
  const cObj = new THREE.Color();
  const greens = [0x2e4a28, 0x3b5c30, 0x263d22, 0x496b38];

  let idx = 0;
  for (const [cx, cy, cz] of clumpPositions) {
    for (let k = 0; k < 6; k++) {
      dummy.position.set(
        cx + (rand() - 0.5) * height * 0.18,
        cy + (rand() - 0.5) * height * 0.14,
        cz + (rand() - 0.5) * height * 0.18
      );
      dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
      const s = 0.7 + rand() * 0.65;
      dummy.scale.set(s * 1.2, s * 0.85, s);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
      inst.setColorAt(idx, cObj.setHex(greens[Math.floor(rand() * greens.length)]));
      idx++;
    }
  }
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  g.add(inst);

  return g;
}

// ---------------------------------------------------------------------------
// Utility & Street Props
// ---------------------------------------------------------------------------

export function pole({ height = 8.5, crossarms = 2, transformer = false } = {}) {
  const g = new THREE.Group();
  const woodMat = mat.wood(0x5a4636);
  const metalMat = mat.metal(0x6e757c, { rough: 0.45 });
  const insMat = mat.paint(0x8bb8c8, { rough: 0.15 });

  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, height, 10), woodMat);
  post.position.y = height / 2;
  g.add(post);

  for (let i = 0; i < crossarms; i++) {
    const y = height - 0.35 - i * 0.65;
    const arm = box(2.1, 0.11, 0.11, woodMat, { bevel: 0.008 });
    arm.position.set(0, y, 0.1);
    g.add(arm);
    for (const ix of [-0.9, 0, 0.9]) {
      const ins = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.12, 8), insMat);
      ins.position.set(ix, y + 0.11, 0.1);
      g.add(ins);
    }
  }

  if (transformer) {
    const tx = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.72, 12), metalMat);
    tx.position.set(0, height - 1.9, 0.32);
    g.add(tx);
  }
  return g;
}

export function cable(a, b, { sag = 0.6, radius = 0.015 } = {}) {
  const va = Array.isArray(a) ? new THREE.Vector3(a[0], a[1], a[2]) : a.clone();
  const vb = Array.isArray(b) ? new THREE.Vector3(b[0], b[1], b[2]) : b.clone();
  const mid = va.clone().add(vb).multiplyScalar(0.5);
  mid.y -= sag;
  return tube([va, mid, vb], radius, mat.rubber(), { segments: 18, radialSegments: 6 });
}

export function streetLamp({ height = 6.5, color = 0x2f363c, lit = true } = {}) {
  const g = new THREE.Group();
  const poleMat = mat.metal(color, { rough: 0.38 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.5, 10), poleMat);
  base.position.y = 0.25;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.10, height - 0.5, 10), poleMat);
  shaft.position.y = 0.5 + (height - 0.5) / 2;
  g.add(base, shaft);

  const arm = tube(
    [
      [0, height - 0.3, 0],
      [0, height + 0.15, 0.7],
      [0, height + 0.2, 1.45],
    ],
    0.04,
    poleMat,
    { segments: 12, radialSegments: 8 }
  );
  g.add(arm);

  const head = box(0.28, 0.12, 0.48, poleMat, { bevel: 0.02 });
  head.position.set(0, height + 0.18, 1.62);
  g.add(head);

  const lensMat = lit ? mat.emissive(0xffb86c, 3.2) : mat.glass({ tint: 0xdddddd, opacity: 0.6 });
  const lens = box(0.22, 0.04, 0.36, lensMat, { bevel: 0.008 });
  lens.position.set(0, height + 0.11, 1.62);
  lens.userData.noShadow = true;
  g.add(lens);

  if (lit) {
    const spot = new THREE.SpotLight(0xffb86c, 160, 24, Math.PI * 0.42, 0.55, 1.5);
    spot.position.set(0, height + 0.05, 1.62);
    spot.target.position.set(0, 0, 1.62);
    g.add(spot, spot.target);
  }
  return g;
}

export function trafficSignal({ height = 5.5, state = 'green' } = {}) {
  const g = new THREE.Group();
  const poleMat = mat.metal(0x2c3338, { rough: 0.4 });
  const bodyMat = mat.paint(0xd8a820, { rough: 0.35, metal: 0.2 });

  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, height, 10), poleMat);
  post.position.y = height / 2;
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 2.2, 8), poleMat);
  arm.rotation.x = Math.PI / 2;
  arm.position.set(0, height - 0.15, 1.1);
  g.add(post, arm);

  const housing = box(0.32, 0.92, 0.28, bodyMat, { bevel: 0.015 });
  housing.position.set(0, height - 0.65, 2.0);
  g.add(housing);

  const aspects = [
    { name: 'red', y: height - 0.37, col: 0xff2818 },
    { name: 'amber', y: height - 0.65, col: 0xffaa18 },
    { name: 'green', y: height - 0.93, col: 0x22e868 },
  ];
  const lensGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.04, 14);
  lensGeo.rotateX(Math.PI / 2);

  for (const a of aspects) {
    const on = state === a.name;
    const m = on ? mat.emissive(a.col, 3.0) : mat.paint(0x1f2224, { rough: 0.5 });
    const lens = new THREE.Mesh(lensGeo, m);
    lens.position.set(0, a.y, 2.14);
    g.add(lens);
  }
  return g;
}

export function kerb(length = 2.0, { h = 0.15, w = 0.22 } = {}) {
  const m = box(length, h, w, mat.concrete({ seed: 7 }), { bevel: 0.018 });
  m.position.y = h / 2;
  return m;
}

export function bin() {
  const g = new THREE.Group();
  const bodyMat = mat.paint(0x3a5242, { rough: 0.45, metal: 0.35, wear: 0.2 });
  const trimMat = mat.metal(0xb8c0c6, { rough: 0.3 });

  const body = box(0.52, 0.72, 0.52, bodyMat, { bevel: 0.015 });
  body.position.y = 0.36;
  const lid = box(0.54, 0.22, 0.54, bodyMat, { bevel: 0.04 });
  lid.position.y = 0.82;
  const flap = box(0.32, 0.14, 0.03, trimMat, { bevel: 0.005 });
  flap.position.set(0, 0.82, 0.265);
  g.add(body, lid, flap);
  return g;
}

export function tyreStack(n = 4) {
  const g = new THREE.Group();
  const tyreMat = mat.rubber();
  const rand = rng(n * 37 + 11);
  const profile = toVec2Array([
    [0.19, 0],
    [0.30, 0],
    [0.33, 0.05],
    [0.33, 0.16],
    [0.30, 0.21],
    [0.19, 0.21],
    [0.19, 0.16],
    [0.24, 0.15],
    [0.24, 0.06],
    [0.19, 0.05],
    [0.19, 0],
  ]);
  const geo = new THREE.LatheGeometry(profile, 20);
  for (let i = 0; i < n; i++) {
    const t = new THREE.Mesh(geo, tyreMat);
    t.position.set((rand() - 0.5) * 0.04, i * 0.205, (rand() - 0.5) * 0.04);
    t.rotation.y = rand() * Math.PI * 2;
    g.add(t);
  }
  return g;
}

export function oilCan(color = 0xd49b28) {
  const g = new THREE.Group();
  const canMat = mat.metal(color, { rough: 0.3 });
  const rimMat = mat.metal(0xc8cfd4, { rough: 0.22 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.15, 14), canMat);
  body.position.y = 0.075;
  const topRim = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.01, 14), rimMat);
  topRim.position.y = 0.15;
  const botRim = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.01, 14), rimMat);
  botRim.position.y = 0.005;
  g.add(body, topRim, botRim);
  return g;
}

export function payPhone() {
  const g = new THREE.Group();
  const frameMat = mat.metal(0xaeb6bc, { rough: 0.28 });
  const glassMat = mat.glass({ tint: 0xd4e8f0, opacity: 0.35 });
  const phoneMat = mat.paint(0x1f2226, { rough: 0.4, metal: 0.3 });

  const base = box(0.76, 0.05, 0.76, frameMat, { bevel: 0.008 });
  base.position.y = 0.025;
  g.add(base);

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const post = box(0.045, 2.0, 0.045, frameMat, { bevel: 0.005 });
      post.position.set(sx * 0.35, 1.05, sz * 0.35);
      g.add(post);
    }
  }
  const roof = box(0.80, 0.18, 0.80, frameMat, { bevel: 0.01 });
  roof.position.y = 2.12;
  g.add(roof);

  const header = sign('PHONE', { w: 0.68, h: 0.14, bg: '#153a6e', fg: '#ffffff', lit: 1.0, depth: 0.02 });
  header.position.set(0, 2.12, 0.405);
  g.add(header);

  const backGlass = panel(0.66, 1.85, glassMat);
  backGlass.position.set(0, 1.05, -0.35);
  const leftGlass = panel(0.66, 1.85, glassMat);
  leftGlass.rotation.y = Math.PI / 2;
  leftGlass.position.set(-0.35, 1.05, 0);
  const rightGlass = panel(0.66, 1.85, glassMat);
  rightGlass.rotation.y = -Math.PI / 2;
  rightGlass.position.set(0.35, 1.05, 0);
  g.add(backGlass, leftGlass, rightGlass);

  const unit = box(0.24, 0.38, 0.14, phoneMat, { bevel: 0.01 });
  unit.position.set(0, 1.35, -0.26);
  const handset = box(0.05, 0.20, 0.05, phoneMat, { bevel: 0.01 });
  handset.position.set(-0.12, 1.38, -0.22);
  g.add(unit, handset);

  return g;
}

export function awning(w = 3.2, depth = 1.2, { a = 0xb5332a, b = 0xf2ece1 } = {}) {
  const g = new THREE.Group();
  const fabMat = mat.fabricStripes(a, b);
  const frameMat = mat.metal(0x3a3e42, { rough: 0.4 });

  const slopeH = depth * 0.42;
  const hyp = Math.hypot(depth, slopeH);
  const angle = Math.atan2(slopeH, depth);

  const canopy = box(w, 0.02, hyp, fabMat, { bevel: 0.004 });
  canopy.rotation.x = angle;
  canopy.position.set(0, -slopeH / 2, depth / 2);
  g.add(canopy);

  const valance = box(w, 0.18, 0.018, fabMat, { bevel: 0.004 });
  valance.position.set(0, -slopeH - 0.09, depth);
  g.add(valance);

  for (const sx of [-1, 1]) {
    const arm = box(0.03, 0.03, depth, frameMat, { bevel: 0.003 });
    arm.position.set(sx * (w / 2 - 0.02), -slopeH, depth / 2);
    g.add(arm);
  }
  return g;
}

// ---------------------------------------------------------------------------
// Facade (2 or 3 storey shopfront building)
// ---------------------------------------------------------------------------

export function facade({
  w = 8.0,
  storeys = 2,
  style = 'brick',
  color = 0x8b4336,
  trim = 0xd6cfc2,
  shop = {},
  seed = 1,
} = {}) {
  const g = new THREE.Group();
  const rand = rng(seed);
  const depth = 9.0;
  const groundH = 3.6;
  const upperH = 3.2;
  const totalH = groundH + Math.max(1, storeys - 1) * upperH + 0.55;

  const wallMat = style === 'stucco' ? mat.stucco(color) : mat.brick({ color, seed });
  const trimMat = mat.stucco(trim);
  const roofMat = mat.asphalt({ seed: seed + 9, scale: 1.5 });

  // Side & back walls + roof (solid enclosure, z = 0 .. -9)
  const wallT = 0.28;
  const leftWall = box(wallT, totalH, depth, wallMat, { bevel: 0.005 });
  leftWall.position.set(-w / 2 + wallT / 2, totalH / 2, -depth / 2);
  const rightWall = box(wallT, totalH, depth, wallMat, { bevel: 0.005 });
  rightWall.position.set(w / 2 - wallT / 2, totalH / 2, -depth / 2);
  const backWall = box(w - wallT * 2, totalH, wallT, wallMat, { bevel: 0.005 });
  backWall.position.set(0, totalH / 2, -depth + wallT / 2);
  const roof = box(w - 0.1, 0.2, depth - 0.1, roofMat, { bevel: 0 });
  roof.position.set(0, totalH - 0.35, -depth / 2);
  g.add(leftWall, rightWall, backWall, roof);

  // Ground floor front (recessed shopfront at z = -0.35)
  const pilW = 0.55;
  for (const sx of [-1, 1]) {
    const pil = box(pilW, groundH, 0.45, trimMat, { bevel: 0.01 });
    pil.position.set(sx * (w / 2 - pilW / 2), groundH / 2, -0.22);
    g.add(pil);
  }
  const lintel = box(w, 0.65, 0.48, trimMat, { bevel: 0.01 });
  lintel.position.set(0, groundH - 0.325, -0.22);
  g.add(lintel);

  const shopLit = shop.lit ? 1.1 : 0;
  const d = door(1.05, 2.2, { frame: 0x302924, glass: true, handle: 'bar', sign: shop.lit ? 'OPEN' : null });
  d.position.set(-w * 0.22, 0, -0.35);
  g.add(d);

  const winW = Math.max(1.4, w * 0.42);
  const sw = window_(winW, 2.0, { cols: 2, rows: 1, frame: 0x302924, lit: shopLit, interior: true });
  sw.position.set(w * 0.16, 1.45, -0.35);
  g.add(sw);

  if (shop.name) {
    const s = sign(shop.name, {
      w: Math.min(w - 1.2, 4.8),
      h: 0.48,
      bg: '#1c2430',
      fg: '#f4ead5',
      border: '#d6b46c',
      lit: shop.lit ? 1.2 : 0,
    });
    s.position.set(0, groundH - 0.32, 0.04);
    g.add(s);
  }
  if (shop.awning) {
    const aw = awning(w - 1.0, 1.15, typeof shop.awning === 'object' ? shop.awning : {});
    aw.position.set(0, 2.85, 0.02);
    g.add(aw);
  }

  // Upper storeys front wall + windows
  const upperStartY = groundH;
  const upperSpanH = Math.max(1, storeys - 1) * upperH;
  const frontUpper = box(w, upperSpanH, wallT, wallMat, { bevel: 0.005 });
  frontUpper.position.set(0, upperStartY + upperSpanH / 2, -wallT / 2);
  g.add(frontUpper);

  const winCols = Math.max(2, Math.floor(w / 2.2));
  const spacingX = (w - 1.2) / winCols;
  for (let st = 0; st < Math.max(1, storeys - 1); st++) {
    const wy = upperStartY + st * upperH + upperH * 0.52;
    for (let c = 0; c < winCols; c++) {
      const wx = -((winCols - 1) * spacingX) / 2 + c * spacingX;
      const isLit = rand() > 0.45 ? 0.9 : 0;
      const uw = window_(1.05, 1.65, { cols: 2, rows: 2, frame: 0x3b352f, lit: isLit, interior: true });
      uw.position.set(wx, wy, 0.02);
      g.add(uw);
    }
  }

  // Cornice & parapet
  const corniceY = upperStartY + upperSpanH;
  const cornice = box(w + 0.24, 0.28, 0.55, trimMat, { bevel: 0.015 });
  cornice.position.set(0, corniceY + 0.14, -0.08);
  const parapet = box(w, 0.35, 0.28, wallMat, { bevel: 0.008 });
  parapet.position.set(0, corniceY + 0.42, -0.14);
  g.add(cornice, parapet);

  return g;
}

// ---------------------------------------------------------------------------
// Placement & Repetition Helpers
// ---------------------------------------------------------------------------

export function place(object, { x = 0, y = 0, z = 0, ry = 0, id } = {}) {
  object.position.set(x, y, z);
  object.rotation.y = ry;
  if (id !== undefined && id !== null && id !== '') {
    object.userData.id = id;
    object.name = String(id);
  }
  return object;
}

export function repeat(factory, count, step = [1, 0, 0]) {
  const g = new THREE.Group();
  const [sx, sy, sz] = step;
  for (let i = 0; i < count; i++) {
    const item = factory(i);
    if (item) {
      item.position.x += i * sx;
      item.position.y += i * sy;
      item.position.z += i * sz;
      g.add(item);
    }
  }
  return g;
}
