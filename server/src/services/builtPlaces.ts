import { createHash } from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { nanoid } from 'nanoid';
import { chromium, type Browser } from 'playwright';
import {
  assertValidPlaceId,
  PLACE_BUDGET,
  placeFiles,
  zoneFile,
  type BuiltPlace,
  type BuiltPlaceCost,
  type BuiltPlaceVersion,
  type BuiltPlaceVersionKind,
} from '../domain/builtPlace.js';
import type { PlacePlanStoredData } from '../domain/placePlan.js';
import { currentTraceId } from '../observability/trace.js';
import { executeProcess } from '../runners/base.js';
import { atomicWrite, containedPath, serialized } from './fileSafety.js';
import { recordFailedAttemptSafely, recordGenerationSafely } from './generationLedger.js';
import { emitJobChange } from './jobEvents.js';
import { planBuiltPlace, type PlanBuiltPlaceOptions } from './placePlan/plan.js';
import { buildPlaceDetail, type BuildPlaceDetailOptions } from './placeBuild/buildDetail.js';
import { checkDrawnCameras } from './placeBuild/checkViews.js';
import { rebuildPlacePart, type RebuildPlacePartOptions } from './placeBuild/rebuildPart.js';
import { ProjectService, type FilmProject } from './projectService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MAX_SOURCE_BYTES = 16 * 1024 * 1024;
const DEFAULT_BAKE_TIMEOUT_MS = 120_000;
const ZONE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const RESERVED_IDS = new Set(['__proto__', 'constructor', 'prototype']);

export function resolveRuntimeDir(): string {
  for (const rel of ['../../places-runtime', '../../../places-runtime']) {
    const candidate = path.resolve(__dirname, rel);
    if (fsSync.existsSync(path.join(candidate, 'loadPlace.js'))) {
      return candidate;
    }
  }
  throw new Error('Could not locate server/places-runtime directory');
}

function resolveThreeDirs(): { buildDir: string; addonsDir: string } {
  let dir = __dirname;
  for (let i = 0; i < 8; i += 1) {
    const buildDir = path.join(dir, 'node_modules/three/build');
    const addonsDir = path.join(dir, 'node_modules/three/examples/jsm');
    if (fsSync.existsSync(path.join(buildDir, 'three.module.js')) && fsSync.existsSync(addonsDir)) {
      return { buildDir, addonsDir };
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error('Could not locate node_modules/three');
}

function safeResolveInside(baseDir: string, relPath: string): string | null {
  const cleaned = relPath.replace(/^\/+/, '');
  const resolved = path.resolve(baseDir, cleaned);
  if (resolved !== baseDir && !resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

function mimeTypeFor(filePath: string): string {
  if (filePath.endsWith('.js') || filePath.endsWith('.mjs')) return 'application/javascript; charset=utf-8';
  if (filePath.endsWith('.json')) return 'application/json; charset=utf-8';
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.glb')) return 'model/gltf-binary';
  return 'application/octet-stream';
}

export function deterministicGzip(data: Buffer | string): Buffer {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8');
  const gz = gzipSync(buf, { level: 6 });
  gz[4] = 0;
  gz[5] = 0;
  gz[6] = 0;
  gz[7] = 0;
  gz[9] = 3;
  return gz;
}

export function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function badRequest(message: string): Error {
  return Object.assign(new Error(message), { statusCode: 400 });
}

function assertVec3(v: unknown, label: string): void {
  if (!Array.isArray(v) || v.length !== 3 || v.some((n) => typeof n !== 'number' || !Number.isFinite(n))) {
    throw badRequest(`${label}: must be [x, y, z] of finite numbers`);
  }
}

function assertCamSpec(spec: unknown, label: string): void {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    throw badRequest(`${label}: must be an object`);
  }
  const s = spec as Record<string, unknown>;
  assertVec3(s.position, `${label}.position`);
  assertVec3(s.target, `${label}.target`);
  if (typeof s.mm !== 'number' || !Number.isFinite(s.mm) || s.mm <= 0) {
    throw badRequest(`${label}.mm: must be a positive finite number`);
  }
}

export function validatePlaceSource(source: unknown): Record<string, unknown> {
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    throw badRequest('source must be a JSON object');
  }
  const serialized = JSON.stringify(source);
  const byteLength = Buffer.byteLength(serialized, 'utf8');
  if (byteLength > MAX_SOURCE_BYTES) {
    throw badRequest(`source exceeds 16 MB limit (${byteLength} bytes)`);
  }
  const doc = source as Record<string, unknown>;
  if (!Array.isArray(doc.nodes)) {
    throw badRequest('source.nodes must be an array');
  }
  const seenLower = new Set<string>();
  for (let i = 0; i < doc.nodes.length; i += 1) {
    const node = doc.nodes[i] as Record<string, unknown> | undefined;
    const id = node?.id;
    if (typeof id !== 'string' || !ZONE_ID_RE.test(id) || id.includes('..') || id.endsWith('.') || RESERVED_IDS.has(id.toLowerCase())) {
      throw badRequest(`Invalid zone id "${String(id)}" at nodes[${i}]`);
    }
    const lower = id.toLowerCase();
    if (seenLower.has(lower)) {
      throw badRequest(`Duplicate zone id "${id}"`);
    }
    seenLower.add(lower);
  }
  return doc;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validateStandInPose(item: unknown, label: string): void {
  if (!isPlainObject(item)) {
    throw badRequest(`${label}: must be an object`);
  }
  if (typeof item.name !== 'string' || !item.name.trim()) {
    throw badRequest(`${label}.name: must be a non-empty string`);
  }
  if (typeof item.height !== 'number' || !Number.isFinite(item.height) || item.height <= 0) {
    throw badRequest(`${label}.height: must be a positive finite number`);
  }
  assertVec3(item.position, `${label}.position`);
}

function validateViewsStandIns(standIns: unknown, scoutNames: string[]): void {
  if (!isPlainObject(standIns)) {
    throw badRequest('views.standIns must be an object');
  }
  if (!isPlainObject(standIns.scouts)) {
    throw badRequest('views.standIns.scouts must be an object');
  }
  for (const name of Object.keys(standIns.scouts)) {
    if (!scoutNames.includes(name)) {
      throw badRequest(`views.standIns.scouts: unknown view "${name}"`);
    }
    const list = standIns.scouts[name];
    if (!Array.isArray(list)) {
      throw badRequest(`views.standIns.scouts.${name} must be an array`);
    }
    for (let i = 0; i < list.length; i += 1) {
      validateStandInPose(list[i], `views.standIns.scouts.${name}[${i}]`);
    }
  }
  if (!Array.isArray(standIns.track)) {
    throw badRequest('views.standIns.track must be an array');
  }
  for (let i = 0; i < standIns.track.length; i += 1) {
    const entry = standIns.track[i];
    const p = `views.standIns.track[${i}]`;
    if (!isPlainObject(entry)) {
      throw badRequest(`${p}: must be an object`);
    }
    if (typeof entry.name !== 'string' || !entry.name.trim()) {
      throw badRequest(`${p}.name: must be a non-empty string`);
    }
    if (typeof entry.height !== 'number' || !Number.isFinite(entry.height) || entry.height <= 0) {
      throw badRequest(`${p}.height: must be a positive finite number`);
    }
    if (!Array.isArray(entry.keys) || entry.keys.length === 0) {
      throw badRequest(`${p}.keys: must be a non-empty array`);
    }
    let prevT = -Infinity;
    for (let j = 0; j < entry.keys.length; j += 1) {
      const k = entry.keys[j];
      if (!isPlainObject(k)) {
        throw badRequest(`${p}.keys[${j}]: must be an object`);
      }
      if (typeof k.t !== 'number' || !Number.isFinite(k.t)) {
        throw badRequest(`${p}.keys[${j}].t: must be a finite number`);
      }
      if (j > 0 && k.t <= prevT) {
        throw badRequest(`${p}.keys[${j}].t must be strictly greater than previous key`);
      }
      prevT = k.t;
      assertVec3(k.position, `${p}.keys[${j}].position`);
    }
  }
}

function validateViewsAbout(about: unknown, scoutNames: string[]): void {
  if (!isPlainObject(about)) {
    throw badRequest('views.about must be an object');
  }
  for (const name of Object.keys(about)) {
    if (!scoutNames.includes(name)) {
      throw badRequest(`views.about: unknown view "${name}"`);
    }
    const entry = about[name];
    if (!isPlainObject(entry)) {
      throw badRequest(`views.about.${name} must be an object`);
    }
    if (typeof entry.label !== 'string' || !entry.label.trim()) {
      throw badRequest(`views.about.${name}.label: must be a non-empty string`);
    }
    if (entry.why !== undefined && typeof entry.why !== 'string') {
      throw badRequest(`views.about.${name}.why: must be a string`);
    }
  }
}

export function validatePlaceViews(views: unknown): Record<string, unknown> {
  if (!views || typeof views !== 'object' || Array.isArray(views)) {
    throw badRequest('views must be an object');
  }
  const v = views as Record<string, unknown>;
  if (!Array.isArray(v.ids)) {
    throw badRequest('views.ids must be an array of strings');
  }
  for (let i = 0; i < v.ids.length; i += 1) {
    if (typeof v.ids[i] !== 'string' || !(v.ids[i] as string).trim()) {
      throw badRequest(`views.ids[${i}]: must be a non-empty string`);
    }
  }
  if (!v.scouts || typeof v.scouts !== 'object' || Array.isArray(v.scouts)) {
    throw badRequest('views.scouts must be an object');
  }
  const scouts = v.scouts as Record<string, unknown>;
  const scoutNames = Object.keys(scouts);
  if (scoutNames.length === 0) {
    throw badRequest('views.scouts must define at least one scout camera');
  }
  for (const name of scoutNames) {
    if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(name)) {
      throw badRequest(`views.scouts: "${name}" must be lower-case letters, digits and dashes`);
    }
    assertCamSpec(scouts[name], `views.scouts.${name}`);
  }
  if (!Array.isArray(v.track) || v.track.length === 0) {
    throw badRequest('views.track must be a non-empty array of camera keys');
  }
  let prevT = -Infinity;
  for (let i = 0; i < v.track.length; i += 1) {
    const k = v.track[i] as Record<string, unknown>;
    assertCamSpec(k, `views.track[${i}]`);
    if (typeof k.t !== 'number' || !Number.isFinite(k.t)) {
      throw badRequest(`views.track[${i}].t: must be a finite number`);
    }
    if (i > 0 && k.t <= prevT) {
      throw badRequest(`views.track[${i}].t must be strictly greater than previous key`);
    }
    prevT = k.t;
  }
  if (!Array.isArray(v.trackTimes) || v.trackTimes.length === 0) {
    throw badRequest('views.trackTimes must be a non-empty array of finite numbers');
  }
  const stillNames = new Set<string>();
  for (let i = 0; i < v.trackTimes.length; i += 1) {
    const t = v.trackTimes[i];
    if (typeof t !== 'number' || !Number.isFinite(t)) {
      throw badRequest(`views.trackTimes[${i}]: must be a finite number`);
    }
    const label = t.toFixed(2);
    if (stillNames.has(label)) {
      throw badRequest('views.trackTimes: two times give the same picture name');
    }
    stillNames.add(label);
  }
  if (v.standIns !== undefined) {
    validateViewsStandIns(v.standIns, scoutNames);
  }
  if (v.about !== undefined) {
    validateViewsAbout(v.about, scoutNames);
  }
  return v;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  if (signal.reason instanceof Error) throw signal.reason;
  const err = new Error('Place bake cancelled');
  err.name = 'AbortError';
  throw err;
}

let bakeQueueTail: Promise<void> = Promise.resolve();

async function enqueueBake<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  throwIfAborted(signal);
  const previous = bakeQueueTail;
  let release!: () => void;
  bakeQueueTail = new Promise<void>((resolve) => {
    release = resolve;
  });

  try {
    await new Promise<void>((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason instanceof Error ? signal.reason : Object.assign(new Error('Place bake cancelled'), { name: 'AbortError' }));
        return;
      }
      const onAbort = () => {
        reject(signal?.reason instanceof Error ? signal.reason : Object.assign(new Error('Place bake cancelled'), { name: 'AbortError' }));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      previous.then(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      });
    });

    throwIfAborted(signal);
    return await task();
  } finally {
    release();
  }
}

const BAKE_HTML = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<link rel="icon" href="data:,">
<script type="importmap">
{
  "imports": {
    "three": "/three/three.module.js",
    "three/addons/": "/addons/",
    "kit": "/places-runtime/kit.js"
  }
}
</script>
</head>
<body>
<script type="module" src="/places-runtime/bakePage.js"></script>
</body>
</html>`;

async function runBakePageTask<T>({
  signal,
  timeoutMs = DEFAULT_BAKE_TIMEOUT_MS,
  savedPlace,
  task,
}: {
  signal?: AbortSignal;
  timeoutMs?: number;
  savedPlace?: {
    manifestJson: string;
    zonePathsByFile: Map<string, string>;
  };
  task: (page: import('playwright').Page, errors: string[]) => Promise<T>;
}): Promise<T> {
  throwIfAborted(signal);
  const runtimeDir = resolveRuntimeDir();
  const { buildDir: threeBuildDir, addonsDir: threeAddonsDir } = resolveThreeDirs();
  const errors: string[] = [];
  let browser: Browser | null = null;
  let timeoutId: NodeJS.Timeout | null = null;
  let settled = false;

  const closeBrowser = async () => {
    const b = browser;
    browser = null;
    if (b) {
      await b.close().catch(() => {});
    }
  };

  let onAbort: (() => void) | null = null;
  const abortPromise = new Promise<never>((_, reject) => {
    onAbort = () => {
      if (settled) return;
      settled = true;
      void closeBrowser();
      reject(signal?.reason instanceof Error ? signal.reason : Object.assign(new Error('Place bake cancelled'), { name: 'AbortError' }));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });

  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      if (settled) return;
      settled = true;
      void closeBrowser();
      reject(new Error(`Place bake timed out after ${timeoutMs / 1000}s`));
    }, timeoutMs);
    timeoutId.unref?.();
  });

  const runPromise = (async () => {
    const launchArgs = process.platform === 'darwin'
      ? ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu']
      : [];

    const launched = await chromium.launch({
      headless: true,
      chromiumSandbox: true,
      args: launchArgs,
    });
    // Cancelled or timed out while it was starting: nobody else knows this browser.
    if (settled) {
      await launched.close().catch(() => {});
      throw new Error('Place bake ended before its browser was ready.');
    }
    browser = launched;

    const context = await browser.newContext({
      serviceWorkers: 'block',
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
    });

    await context.route('**/*', async (route) => {
      const urlStr = route.request().url();
      let parsed: URL;
      try {
        parsed = new URL(urlStr);
      } catch {
        errors.push(`Blocked invalid URL: ${urlStr}`);
        return route.abort();
      }

      if (parsed.origin !== 'http://place.test') {
        errors.push(`Blocked external request: ${urlStr}`);
        return route.abort();
      }

      const p = parsed.pathname;

      if (p === '/' || p === '/index.html') {
        return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: BAKE_HTML });
      }

      if (p.startsWith('/places-runtime/')) {
        const resolved = safeResolveInside(runtimeDir, p.slice('/places-runtime/'.length));
        if (resolved && fsSync.existsSync(resolved) && fsSync.statSync(resolved).isFile()) {
          return route.fulfill({
            status: 200,
            contentType: mimeTypeFor(resolved),
            body: fsSync.readFileSync(resolved),
          });
        }
      }

      if (p.startsWith('/three/')) {
        const resolved = safeResolveInside(threeBuildDir, p.slice('/three/'.length));
        if (resolved && fsSync.existsSync(resolved) && fsSync.statSync(resolved).isFile()) {
          return route.fulfill({
            status: 200,
            contentType: mimeTypeFor(resolved),
            body: fsSync.readFileSync(resolved),
          });
        }
      }

      if (p.startsWith('/addons/')) {
        const resolved = safeResolveInside(threeAddonsDir, p.slice('/addons/'.length));
        if (resolved && fsSync.existsSync(resolved) && fsSync.statSync(resolved).isFile()) {
          return route.fulfill({
            status: 200,
            contentType: mimeTypeFor(resolved),
            body: fsSync.readFileSync(resolved),
          });
        }
      }

      if (savedPlace && p === '/place/manifest.json') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json; charset=utf-8',
          body: savedPlace.manifestJson,
        });
      }

      if (savedPlace && p.startsWith('/place/')) {
        const rel = p.slice('/place/'.length);
        const absZonePath = savedPlace.zonePathsByFile.get(rel);
        if (absZonePath && fsSync.existsSync(absZonePath)) {
          const gz = fsSync.readFileSync(absZonePath);
          const glb = gunzipSync(gz);
          return route.fulfill({
            status: 200,
            contentType: 'model/gltf-binary',
            body: glb,
          });
        }
      }

      errors.push(`Blocked unmapped request: ${urlStr}`);
      return route.abort();
    });

    const page = await context.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(`console.error: ${msg.text()}`);
      }
    });
    page.on('pageerror', (err) => {
      errors.push(`pageerror: ${err.message}`);
    });

    await page.goto('http://place.test/index.html', { waitUntil: 'domcontentloaded' });
    const result = await task(page, errors);
    settled = true;
    return result;
  })();

  try {
    return await Promise.race([runPromise, timeoutPromise, abortPromise]);
  } finally {
    settled = true;
    if (timeoutId) clearTimeout(timeoutId);
    if (onAbort) signal?.removeEventListener('abort', onAbort);
    await closeBrowser();
  }
}

export interface BakedZoneResult {
  id: string;
  glbBytes: Buffer;
  gzBytes: Buffer;
  sha256: string;
  cost: BuiltPlaceCost;
}

export interface BakedPlaceManifestZone {
  id: string;
  file: string;
  sha256: string;
  bytes: number;
  rawBytes: number;
  draws: number;
  triangles: number;
  meshes: number;
  instances: number;
  cost: BuiltPlaceCost;
  bounds: { min: number[]; max: number[] };
  objects: unknown[];
}

export interface BakedPlaceManifest {
  version: number;
  seed: number;
  environment: unknown;
  cost: BuiltPlaceCost;
  zones: BakedPlaceManifestZone[];
  lights: Array<Record<string, unknown>>;
  materials: Record<string, Record<string, unknown>>;
  /** The cameras the place was made for. */
  views: Record<string, unknown>;
}

export interface BakedPlaceVersionResult {
  zones: BakedZoneResult[];
  manifest: BakedPlaceManifest;
  stillJpeg: Buffer;
  ids: string[];
  viewJpegs?: Record<string, Buffer>;
}

interface BrowserBakeZone {
  id: string;
  lights: Array<Record<string, unknown>>;
  materials: Record<string, Record<string, unknown>>;
  structure: {
    draws: number;
    triangles: number;
    meshes: number;
    instances: number;
    bounds: { min: number[]; max: number[] };
    objects: unknown[];
  };
  glbBase64: string;
}

interface BrowserBakeOutput {
  seed: number;
  environment: unknown;
  zones: BrowserBakeZone[];
  stillDataUrl: string;
  viewDataUrls?: Record<string, string>;
  ids?: string[];
}

interface BrowserCheckOutput {
  ok: boolean;
  structureOk: boolean;
  picturesOk: boolean;
  structureDiffs: string[];
  views: Array<{
    view: string;
    meanAbsDiff: number;
    shareOver16Pct: number;
    passed: boolean;
  }>;
}

export async function bakePlaceVersion({
  source,
  views,
  signal,
  renderViews = false,
}: {
  source: unknown;
  views: unknown;
  signal?: AbortSignal;
  renderViews?: boolean;
}): Promise<BakedPlaceVersionResult> {
  const validSource = validatePlaceSource(source);
  const validViews = validatePlaceViews(views);

  return enqueueBake(async () => {
    const raw = await runBakePageTask<BrowserBakeOutput>({
      signal,
      task: async (page, errors) => {
        await page.waitForFunction(() => typeof (window as any).bakePlace === 'function');
        const res = await page.evaluate(
          (cfg) => (window as any).bakePlace(cfg),
          { sourceJson: validSource, views: validViews, renderViews },
        );
        if (errors.length > 0) {
          throw new Error(`Browser error during bake: ${errors[0]}`);
        }
        return res as BrowserBakeOutput;
      },
    });

    const zones: BakedZoneResult[] = [];
    const manifestZones: BakedPlaceManifestZone[] = [];
    const lights: Array<Record<string, unknown>> = [];
    const materials: Record<string, Record<string, unknown>> = {};

    for (const bz of raw.zones) {
      const glbBytes = Buffer.from(bz.glbBase64, 'base64');
      const gzBytes = deterministicGzip(glbBytes);
      const sha256 = sha256Hex(glbBytes);
      const cost: BuiltPlaceCost = {
        draws: bz.structure.draws,
        triangles: bz.structure.triangles,
        bytes: gzBytes.length,
        lights: bz.lights.length,
      };
      zones.push({ id: bz.id, glbBytes, gzBytes, sha256, cost });
      manifestZones.push({
        id: bz.id,
        file: `zones/${sha256}.glb.gz`,
        sha256,
        bytes: gzBytes.length,
        rawBytes: glbBytes.length,
        draws: bz.structure.draws,
        triangles: bz.structure.triangles,
        meshes: bz.structure.meshes,
        instances: bz.structure.instances,
        cost,
        bounds: bz.structure.bounds,
        objects: bz.structure.objects,
      });
      lights.push(...bz.lights);
      materials[bz.id] = bz.materials;
    }

    const totalCost: BuiltPlaceCost = {
      draws: zones.reduce((sum, z) => sum + z.cost.draws, 0),
      triangles: zones.reduce((sum, z) => sum + z.cost.triangles, 0),
      bytes: zones.reduce((sum, z) => sum + z.cost.bytes, 0),
      lights: lights.length,
    };

    const commaIdx = raw.stillDataUrl.indexOf(',');
    const stillJpeg = Buffer.from(commaIdx >= 0 ? raw.stillDataUrl.slice(commaIdx + 1) : raw.stillDataUrl, 'base64');

    let viewJpegs: Record<string, Buffer> | undefined;
    if (raw.viewDataUrls) {
      viewJpegs = {};
      for (const [key, dataUrl] of Object.entries(raw.viewDataUrls)) {
        const idx = dataUrl.indexOf(',');
        viewJpegs[key] = Buffer.from(idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl, 'base64');
      }
    }

    return {
      zones,
      manifest: {
        version: 1,
        seed: raw.seed,
        environment: raw.environment,
        cost: totalCost,
        zones: manifestZones,
        lights,
        materials,
        views: validViews,
      },
      stillJpeg,
      ids: raw.ids ?? [],
      ...(viewJpegs ? { viewJpegs } : {}),
    };
  }, signal);
}

export async function buildContactSheet(
  imagePaths: readonly string[],
  outSheetPath: string,
  signal?: AbortSignal,
): Promise<void> {
  if (imagePaths.length === 0) {
    throw new Error('Cannot build contact sheet from 0 images');
  }
  const args = ['-y'];
  for (const p of imagePaths) {
    args.push('-i', p);
  }
  const n = imagePaths.length;
  const scaleFilters = imagePaths.map((_, i) => `[${i}:v]scale=640:-1[v${i}]`).join(';');
  const concatInputs = imagePaths.map((_, i) => `[v${i}]`).join('');
  const rows = Math.ceil(n / 3);
  const filterComplex = `${scaleFilters};${concatInputs}concat=n=${n}:v=1:a=0,tile=3x${rows}`;
  args.push('-filter_complex', filterComplex, '-frames:v', '1', '-q:v', '3', outSheetPath);

  const result = await executeProcess('ffmpeg', args, { signal, timeoutMs: 60_000 });
  if (result.exitCode !== 0) {
    throw new Error(`ffmpeg contact sheet failed (exit ${result.exitCode}): ${result.stderr.slice(-400)}`);
  }
}

export function checkPlaceBudget(cost: BuiltPlaceCost): { ok: boolean; violations: string[] } {
  const violations: string[] = [];
  for (const key of ['draws', 'triangles', 'bytes', 'lights'] as const) {
    if (cost[key] > PLACE_BUDGET[key]) {
      violations.push(`${key} ${cost[key]} of ${PLACE_BUDGET[key]}`);
    }
  }
  return { ok: violations.length === 0, violations };
}

export async function checkSavedPlaceFiles({
  projectRoot,
  placeId,
  versionId,
  source,
  views,
  manifest,
  signal,
  breakMode = null,
}: {
  projectRoot: string;
  placeId: string;
  versionId: string;
  source: Record<string, unknown>;
  views: Record<string, unknown>;
  manifest: BakedPlaceManifest;
  signal?: AbortSignal;
  breakMode?: 'light' | 'zone' | 'piece' | 'color' | null;
}): Promise<BrowserCheckOutput> {
  const files = placeFiles(placeId, versionId);
  const absManifestPath = containedPath(projectRoot, files.manifest);
  const manifestJson = await fs.readFile(absManifestPath, 'utf8');
  const zonePathsByFile = new Map<string, string>();
  for (const z of manifest.zones) {
    const absZonePath = containedPath(projectRoot, zoneFile(placeId, z.sha256));
    zonePathsByFile.set(z.file, absZonePath);
  }

  return enqueueBake(async () => {
    return runBakePageTask<BrowserCheckOutput>({
      signal,
      savedPlace: { manifestJson, zonePathsByFile },
      task: async (page, errors) => {
        await page.waitForFunction(() => typeof (window as any).checkSavedPlace === 'function');
        const res = await page.evaluate(
          (cfg) => (window as any).checkSavedPlace(cfg),
          { sourceJson: source, views, manifest, breakMode },
        ) as BrowserCheckOutput;
        if (errors.length > 0) {
          throw new Error(`Browser error during check: ${errors[0]}`);
        }
        return res;
      },
    });
  }, signal);
}

/** Lines to follow through the drawn shapes of a saved set, for one camera. */
export interface ViewQuestion {
  id: string;
  /** Where the camera is, moment by moment. */
  path: number[][];
  /** From the camera to the points of whom it films. */
  sights: Array<{ from: number[]; to: number[][] }>;
  /** People on their feet, moment by moment; null while they sit or lie. */
  walks: Array<Array<{ position: number[]; feet: number[] } | null>>;
}
/** The ids a shape belongs to, from the piece itself up to its part. */
export type ShapeIds = string[];
export interface ViewAnswer {
  id: string;
  /** What the camera is in, or went through since the moment before. */
  path: ShapeIds[][];
  /** What stands between the camera and each point. */
  sights: ShapeIds[][][];
  walks: Array<Array<{ through: ShapeIds[]; /** How far the feet are above what is under them. */ drop: number | null } | null>>;
}

/** Follows lines through a saved set as it is drawn. */
export async function lookAtSavedPlace({ projectRoot, placeId, versionId, cameras, signal }: {
  projectRoot: string; placeId: string; versionId: string; cameras: ViewQuestion[]; signal?: AbortSignal;
}): Promise<ViewAnswer[]> {
  const manifestJson = await fs.readFile(containedPath(projectRoot, placeFiles(placeId, versionId).manifest), 'utf8');
  const manifest = JSON.parse(manifestJson) as BakedPlaceManifest;
  const zonePathsByFile = new Map(manifest.zones.map((zone) => [zone.file, containedPath(projectRoot, zoneFile(placeId, zone.sha256))]));
  return enqueueBake(() => runBakePageTask<ViewAnswer[]>({
    signal,
    savedPlace: { manifestJson, zonePathsByFile },
    task: async (page, errors) => {
      await page.waitForFunction(() => typeof (window as any).lookAtCameras === 'function');
      const answers = await page.evaluate((question) => (window as any).lookAtCameras(question), { manifest, cameras }) as ViewAnswer[];
      if (errors.length > 0) throw new Error(`Browser error while checking cameras: ${errors[0]}`);
      return answers;
    },
  }), signal);
}

function formatCheckFailure(res: BrowserCheckOutput): string {
  const parts: string[] = [];
  if (res.structureDiffs.length > 0) {
    parts.push(`structure: ${res.structureDiffs.slice(0, 3).join('; ')}`);
  }
  const failedViews = res.views.filter((v) => !v.passed);
  if (failedViews.length > 0) {
    const first = failedViews[0];
    parts.push(
      `pictures: ${first.view} meanAbsDiff=${first.meanAbsDiff} (max 1.0), shareOver16Pct=${first.shareOver16Pct}% (max 0.5%)`,
    );
  }
  return parts.join(' | ') || 'verification failed';
}

export interface SaveBuiltPlaceOptions {
  name: string;
  source: unknown;
  views: unknown;
  placeId?: string;
  note?: string;
  kind?: BuiltPlaceVersionKind;
  planData?: PlacePlanStoredData;
  assetIds?: string[];
  signal?: AbortSignal;
  breakMode?: 'light' | 'zone' | 'piece' | 'color' | null;
  baked?: BakedPlaceVersionResult;
  onPhase?: (phase: string) => void;
  /** What the set and its locations were when the work began. Whatever changed since is left as it is now. */
  expected?: ExpectedSet;
}

export interface ExpectedSet { versionId?: string; assets: Record<string, string | undefined> }

export interface SaveBuiltPlaceResult {
  placeId: string;
  versionId: string;
  place: BuiltPlace;
  project: FilmProject;
  manifest: BakedPlaceManifest;
  /** False when the new version was kept but not put to use, because the location changed meanwhile. */
  used?: boolean;
}

/** Builds of one place run one after another: clean-up after a failed one must not remove parts the next relies on. */
export function saveBuiltPlace(project: FilmProject, options: SaveBuiltPlaceOptions): Promise<SaveBuiltPlaceResult> {
  if (options.placeId === undefined) return buildAndSave(project, options);
  return serialized(`built-place:${project.projectRoot}:${options.placeId}`, () => buildAndSave(project, options));
}

async function buildAndSave(project: FilmProject, options: SaveBuiltPlaceOptions): Promise<SaveBuiltPlaceResult> {
  throwIfAborted(options.signal);
  const validSource = validatePlaceSource(options.source);
  const validViews = validatePlaceViews(options.views);
  const trimmedName = options.name.trim();
  if (!trimmedName) {
    throw badRequest('Place name is required');
  }

  let placeId: string;
  if (options.placeId !== undefined) {
    placeId = assertValidPlaceId(options.placeId, 'placeId');
    if (!project.builtPlaces?.[placeId]) {
      throw Object.assign(new Error(`Built place "${placeId}" not found`), { statusCode: 404 });
    }
  } else {
    placeId = `place_${nanoid(8)}`;
  }

  const versionId = `ver_${nanoid(8)}`;

  options.onPhase?.('Building the 3D set');
  const baked = options.baked ?? await bakePlaceVersion({
    source: validSource,
    views: validViews,
    signal: options.signal,
  });
  throwIfAborted(options.signal);

  const budget = checkPlaceBudget(baked.manifest.cost);
  if (!budget.ok) {
    throw Object.assign(
      new Error(`Place exceeds budget: ${budget.violations.join('; ')}`),
      { statusCode: 422 },
    );
  }

  options.onPhase?.('Saving files');
  const files = placeFiles(placeId, versionId);
  const absVersionDir = path.dirname(containedPath(project.projectRoot, files.manifest));
  const versionsParentDir = path.dirname(absVersionDir);
  const tmpVersionDir = path.join(versionsParentDir, `.tmp-${versionId}-${nanoid(6)}`);
  const writtenZoneFiles: string[] = [];
  let versionDirCreated = false;

  const cleanupNewFiles = async () => {
    if (versionDirCreated) {
      await fs.rm(absVersionDir, { recursive: true, force: true }).catch(() => {});
    }
    await fs.rm(tmpVersionDir, { recursive: true, force: true }).catch(() => {});
    for (const f of writtenZoneFiles) {
      await fs.rm(f, { force: true }).catch(() => {});
    }
    const placeDir = path.dirname(versionsParentDir);
    const placesRootDir = path.dirname(placeDir);
    for (const dir of [versionsParentDir, path.join(placeDir, 'zones'), placeDir, placesRootDir]) {
      await fs.rmdir(dir).catch(() => {});
    }
  };

  try {
    for (const zone of baked.zones) {
      const absZonePath = containedPath(project.projectRoot, zoneFile(placeId, zone.sha256));
      const exists = await fs.access(absZonePath).then(() => true, () => false);
      if (!exists) {
        await fs.mkdir(path.dirname(absZonePath), { recursive: true });
        const tmpZone = `${absZonePath}.${nanoid(6)}.tmp`;
        try {
          await fs.writeFile(tmpZone, zone.gzBytes);
          await fs.rename(tmpZone, absZonePath);
          writtenZoneFiles.push(absZonePath);
        } catch (err) {
          await fs.rm(tmpZone, { force: true }).catch(() => {});
          throw err;
        }
      }
    }

    await fs.mkdir(tmpVersionDir, { recursive: true });
    await fs.writeFile(path.join(tmpVersionDir, 'manifest.json'), JSON.stringify(baked.manifest, null, 2) + '\n', 'utf8');
    await fs.writeFile(path.join(tmpVersionDir, 'source.json.gz'), deterministicGzip(JSON.stringify(validSource)));
    if (options.planData) {
      await fs.writeFile(path.join(tmpVersionDir, 'plan.json.gz'), deterministicGzip(JSON.stringify(options.planData)));
    }
    await fs.writeFile(path.join(tmpVersionDir, 'still.jpg'), baked.stillJpeg);
    await fs.rename(tmpVersionDir, absVersionDir);
    versionDirCreated = true;

    options.onPhase?.('Checking saved place');
    const checkResult = await checkSavedPlaceFiles({
      projectRoot: project.projectRoot,
      placeId,
      versionId,
      source: validSource,
      views: validViews,
      manifest: baked.manifest,
      signal: options.signal,
      breakMode: options.breakMode ?? null,
    });

    if (!checkResult.ok) {
      throw Object.assign(
        new Error(`Saved place check failed: ${formatCheckFailure(checkResult)}`),
        { statusCode: 422 },
      );
    }
    throwIfAborted(options.signal);
  } catch (err) {
    await cleanupNewFiles();
    throw err;
  }

  options.onPhase?.('Updating project');
  const now = new Date().toISOString();
  const versionEntry: BuiltPlaceVersion = {
    id: versionId,
    kind: options.kind ?? 'detail',
    createdAt: now,
    ...(options.note?.trim() ? { note: options.note.trim() } : {}),
    cost: baked.manifest.cost,
    ...(options.planData ? { planned: true } : {}),
  };

  const { expected } = options;
  let used = true;
  const updatedProject = await ProjectService.mutateProject(
    project.projectRoot,
    (fresh) => {
      used = true;
      fresh.builtPlaces = fresh.builtPlaces ?? {};
      const existing = fresh.builtPlaces[placeId];
      if (options.placeId !== undefined && !existing) {
        throw Object.assign(new Error('The 3D set was deleted while its new version was being made.'), { statusCode: 404 });
      }
      if (existing) {
        // Somebody chose another version meanwhile. Theirs stays, and this one waits among the earlier versions.
        if (expected && existing.versionId !== expected.versionId) used = false;
        else {
          // Unless this renames it, a name given while the version was being made stays.
          if (trimmedName !== project.builtPlaces?.[placeId]?.name) existing.name = trimmedName;
          existing.versionId = versionId;
        }
        existing.versions = [...existing.versions, versionEntry];
        existing.updatedAt = now;
      } else {
        fresh.builtPlaces[placeId] = {
          id: placeId,
          name: trimmedName,
          versionId,
          versions: [versionEntry],
          createdAt: now,
          updatedAt: now,
        };
      }

      if (!used) return;
      // A location that got another set meanwhile keeps that one. The others still get what was asked for.
      let linked = 0;
      const locations = (options.assetIds ?? []).filter((id) => fresh.assets?.[id]?.category === 'environment');
      for (const assetId of locations) {
        const asset = fresh.assets![assetId];
        if (asset.builtPlaceId !== placeId) {
          if (expected && asset.builtPlaceId !== expected.assets[assetId]) continue;
          asset.builtPlaceId = placeId;
          asset.updatedAt = now;
        }
        linked += 1;
      }
      if (expected && !existing && locations.length && !linked) used = false;
    },
    { historyLabel: options.placeId ? `Update 3D set: ${trimmedName}` : `Save 3D set: ${trimmedName}` },
  ).catch(async (err: unknown) => {
    await cleanupNewFiles();
    throw err;
  });

  await recordGenerationSafely(project.projectRoot, {
    path: `assets/places/${placeId}/versions/${versionId}`,
    kind: 'place',
    ref: { placeId, versionId },
  });

  return {
    placeId,
    versionId,
    place: updatedProject.builtPlaces![placeId],
    project: updatedProject,
    manifest: baked.manifest,
    used,
  };
}

export interface PlaceJobRecord {
  id: string;
  projectId: string;
  name: string;
  placeId?: string;
  versionId?: string;
  assetIds?: string[];
  status: 'queued' | 'running' | 'complete' | 'failed' | 'cancelled';
  phaseLabel: string;
  error?: string;
  createdAt: string;
  updatedAt?: string;
  traceId?: string;
}

const activePlaceJobs = new Map<string, PlaceJobRecord>();
const placeJobControllers = new Map<string, AbortController>();
const placeJobPromises = new Map<string, Promise<void>>();

const setJobsFile = (projectRoot: string) => path.join(projectRoot, '.studio', 'set-jobs.json');

/** Keeps the jobs that run now on disk, so that a restart can say which were stopped. `done` is about to end. */
function rememberPlaceJobs(project: FilmProject, done?: string): Promise<void> {
  const file = setJobsFile(project.projectRoot);
  return serialized(file, async () => {
    const running = listPlaceJobs(project.id).filter(({ id, status }) => id !== done && (status === 'queued' || status === 'running'));
    await atomicWrite(file, JSON.stringify(running, null, 2) + '\n');
  }).catch(() => {});
}

const recoveredProjects = new Map<string, Promise<void>>();
/** Takes up what ran when the server stopped, once per project. Those jobs are over: they are listed as failed. */
export function recoverPlaceJobs(project: FilmProject): Promise<void> {
  const key = `${project.id}:${project.projectRoot}`;
  const known = recoveredProjects.get(key);
  if (known) return known;
  const recovery = (async () => {
    const saved = await fs.readFile(setJobsFile(project.projectRoot), 'utf8').then((text) => JSON.parse(text) as unknown).catch(() => undefined);
    const stopped = Array.isArray(saved) ? (saved as PlaceJobRecord[]).filter((job) => job?.id && job.projectId === project.id && !activePlaceJobs.has(job.id)) : [];
    if (!stopped.length) return;
    for (const job of stopped) {
      activePlaceJobs.set(job.id, { ...job, status: 'failed', phaseLabel: 'Stopped', error: 'It stopped when the app was closed.', updatedAt: new Date().toISOString() });
    }
    await rememberPlaceJobs(project);
  })();
  recoveredProjects.set(key, recovery);
  return recovery;
}

/** Forgets every job, as a restart of the server does. */
export function clearPlaceJobs(): void {
  for (const map of [activePlaceJobs, placeJobControllers, placeJobPromises, recoveredProjects]) map.clear();
}

export async function waitForPlaceJob(jobId: string): Promise<void> {
  await placeJobPromises.get(jobId);
}

export function listPlaceJobs(projectId: string): PlaceJobRecord[] {
  const result: PlaceJobRecord[] = [];
  for (const job of activePlaceJobs.values()) {
    if (job.projectId === projectId) result.push(job);
  }
  return result;
}

export function getPlaceJob(projectId: string, jobId: string): PlaceJobRecord | undefined {
  const job = activePlaceJobs.get(jobId);
  if (!job || job.projectId !== projectId) return undefined;
  return job;
}

export function cancelPlaceJob(projectId: string, jobId: string): PlaceJobRecord | undefined {
  const job = activePlaceJobs.get(jobId);
  if (!job || job.projectId !== projectId) return undefined;
  if (job.status !== 'queued' && job.status !== 'running') return job;
  placeJobControllers.get(jobId)?.abort();
  job.status = 'cancelled';
  job.phaseLabel = 'Cancelled';
  job.updatedAt = new Date().toISOString();
  emitJobChange(projectId);
  return job;
}

function runPlaceJob(
  project: FilmProject,
  meta: { name: string; placeId?: string; assetIds?: string[]; initialPhase: string },
  execute: (hooks: { jobId: string; signal: AbortSignal; onPhase: (phase: string) => void }) => Promise<SaveBuiltPlaceResult>,
): PlaceJobRecord {
  const jobId = `pjob_${nanoid(8)}`;
  const controller = new AbortController();
  const now = new Date().toISOString();
  const job: PlaceJobRecord = {
    id: jobId,
    projectId: project.id,
    name: meta.name.trim() || '3D set',
    ...(meta.placeId ? { placeId: meta.placeId } : {}),
    ...(meta.assetIds?.length ? { assetIds: [...meta.assetIds] } : {}),
    status: 'running',
    phaseLabel: meta.initialPhase,
    createdAt: now,
    updatedAt: now,
    traceId: currentTraceId(),
  };
  activePlaceJobs.set(jobId, job);
  placeJobControllers.set(jobId, controller);
  emitJobChange(project.id);

  const run = (async () => {
    try {
      await recoverPlaceJobs(project);
      await rememberPlaceJobs(project);
      const result = await execute({
        jobId,
        signal: controller.signal,
        onPhase: (phase) => {
          if (controller.signal.aborted || job.status === 'cancelled') return;
          job.phaseLabel = phase;
          job.updatedAt = new Date().toISOString();
          emitJobChange(project.id);
        },
      });
      // Without an answer the cameras stay unchecked, and the list asks again.
      if (result.used !== false && result.place?.versions.find(({ id }) => id === result.versionId)?.kind === 'detail') {
        await checkDrawnCameras(result.project, result.placeId, {
          signal: controller.signal, onStart: () => { job.phaseLabel = 'Checking the cameras'; emitJobChange(project.id); },
        }).catch(() => {});
      }
      await rememberPlaceJobs(project, jobId);
      // The place is in the project by now, so a cancel that came too late is reported as done.
      job.placeId = result.placeId;
      job.versionId = result.versionId;
      job.name = result.place.name;
      job.status = 'complete';
      job.phaseLabel = result.used === false ? 'Kept, but not used: the location changed meanwhile' : 'Complete';
      job.updatedAt = new Date().toISOString();
      emitJobChange(project.id);
    } catch (err: any) {
      await rememberPlaceJobs(project, jobId);
      if (controller.signal.aborted || err?.name === 'AbortError' || job.status === 'cancelled') {
        job.status = 'cancelled';
        job.phaseLabel = 'Cancelled';
        job.updatedAt = new Date().toISOString();
        emitJobChange(project.id);
        return;
      }
      const message = err?.message || 'Failed to build 3D set';
      job.status = 'failed';
      job.phaseLabel = 'Failed';
      job.error = message;
      job.updatedAt = new Date().toISOString();
      emitJobChange(project.id);
      await recordFailedAttemptSafely(project.projectRoot, {
        attemptId: jobId,
        kind: 'place',
        ...(meta.placeId ? { ref: { placeId: meta.placeId } } : {}),
        error: message,
        target: job.name,
      });
    } finally {
      placeJobControllers.delete(jobId);
      placeJobPromises.delete(jobId);
    }
  })();
  placeJobPromises.set(jobId, run);

  return job;
}

export function startPlaceBuildJob(
  project: FilmProject,
  options: Omit<SaveBuiltPlaceOptions, 'signal' | 'onPhase'>,
  runner: (project: FilmProject, opts: SaveBuiltPlaceOptions) => Promise<SaveBuiltPlaceResult> = saveBuiltPlace,
): PlaceJobRecord {
  return runPlaceJob(
    project,
    {
      name: options.name,
      placeId: options.placeId,
      assetIds: options.assetIds,
      initialPhase: 'Queued',
    },
    ({ signal, onPhase }) => runner(project, { ...options, signal, onPhase }),
  );
}

export function startPlacePlanJob(
  project: FilmProject,
  options: Omit<PlanBuiltPlaceOptions, 'signal' | 'onPhase'>,
  runner: (project: FilmProject, opts: PlanBuiltPlaceOptions) => Promise<SaveBuiltPlaceResult> = planBuiltPlace,
): PlaceJobRecord {
  const existingName = options.placeId ? project.builtPlaces?.[options.placeId]?.name : undefined;
  const firstAssetName = options.assetIds
    .map((id) => project.assets?.[id]?.name)
    .find((n): n is string => Boolean(n));
  return runPlaceJob(
    project,
    {
      name: existingName || firstAssetName || '3D set',
      placeId: options.placeId,
      assetIds: options.assetIds,
      initialPhase: 'Planning',
    },
    ({ signal, onPhase }) => runner(project, { ...options, signal, onPhase }),
  );
}

export function startPlaceDetailJob(
  project: FilmProject,
  options: Omit<BuildPlaceDetailOptions, 'signal' | 'onPhase' | 'jobId'>,
  runner: (project: FilmProject, opts: BuildPlaceDetailOptions) => Promise<SaveBuiltPlaceResult> = buildPlaceDetail,
): PlaceJobRecord {
  const existingName = project.builtPlaces?.[options.placeId]?.name;
  const assetIds = Object.values(project.assets ?? {})
    .filter((a) => a.category === 'environment' && a.builtPlaceId === options.placeId)
    .map((a) => a.id);
  const rounds = options.rounds ?? 4;
  return runPlaceJob(
    project,
    {
      name: existingName || '3D set',
      placeId: options.placeId,
      assetIds,
      initialPhase: `Building, round 1 of ${rounds}`,
    },
    ({ jobId, signal, onPhase }) => runner(project, { ...options, jobId, signal, onPhase }),
  );
}

export function startPlacePartRebuildJob(
  project: FilmProject,
  options: Omit<RebuildPlacePartOptions, 'signal' | 'onPhase' | 'jobId'>,
  runner: (project: FilmProject, opts: RebuildPlacePartOptions) => Promise<SaveBuiltPlaceResult> = rebuildPlacePart,
): PlaceJobRecord {
  const existingName = project.builtPlaces?.[options.placeId]?.name;
  const assetIds = Object.values(project.assets ?? {})
    .filter((a) => a.category === 'environment' && a.builtPlaceId === options.placeId)
    .map((a) => a.id);
  return runPlaceJob(
    project,
    {
      name: existingName || '3D set',
      placeId: options.placeId,
      assetIds,
      initialPhase: `Rebuilding ${options.zoneId}`,
    },
    ({ jobId, signal, onPhase }) => runner(project, { ...options, jobId, signal, onPhase }),
  );
}
