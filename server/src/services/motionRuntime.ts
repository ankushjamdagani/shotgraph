import { ideaAnswers } from '../domain/idea.js';
import { shotLayout } from '../domain/shotSet.js';
import { resolvePlan } from '../domain/shotPlan.js';
import { generationFailure } from './generationPolicy.js';
import { ATTR, currentTraceId, PAYLOAD_PREFIX, recordEvent, withSpan } from '../observability/trace.js';
import { log } from '../observability/logger.js';
import { motionIdentity } from './motionAssembly.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { randomUUID, createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { bundle } from '@remotion/bundler';
import { selectComposition, renderMedia, makeCancelSignal } from '@remotion/renderer';
import type { MotionComposition, MotionJob } from '../domain/motionComposition.js';
import type { FilmProject } from './projectService.js';
import { ProjectService } from './projectService.js';
import { motionNode, motionRoot, sourceSignature } from './motionSources.js';
import { containedPath } from './fileSafety.js';
import { emitJobChange } from './jobEvents.js';
import { recordFailedAttemptSafely, recordGenerationSafely } from './generationLedger.js';
import { registerLiveBuildRoots, schedulePruneProjectCaches } from './cachePruning.js';
import { effectiveTreatment } from './directorSequence.js';
import { probeMedia } from './mediaService.js';
const require = createRequire(import.meta.url);
interface Prepared { signature: string; server: http.Server; url: string; rendererEntry?: string; root: string; buildRoot: string; composition: MotionComposition; identity: string }
const prepared = new Map<string, Prepared>();
registerLiveBuildRoots(() => [...prepared.values()].map(value => value.buildRoot));
const jobs = new Map<string, MotionJob & { controller: AbortController }>();
const key = (projectId: string, nodeId: string) => projectId + ':' + nodeId;
const mime: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.woff': 'font/woff', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4' };
export const VENDORED_THREE_PREFIX = '/__vendor/three/';
let cachedThreeRoot: string | undefined;
async function vendoredThreeRoot() {
  if (!cachedThreeRoot) {
    const entry = require.resolve('three');
    cachedThreeRoot = await fs.realpath(path.resolve(path.dirname(entry), '..'));
  }
  return cachedThreeRoot;
}
const THREE_SOURCE_PATTERN =
  /\bfrom\s+['"](?:three(?:\/[^'"]*)?|\/__vendor\/three\/[^'"]+)['"]|['"]three['"]\s*:|\/__vendor\/three\/|\bTHREE\.WebGLRenderer\b/;
export function usesThreeJs(files: Record<string, string>): boolean {
  return Object.values(files).some(content => THREE_SOURCE_PATTERN.test(content));
}
function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}
function decodePngPixels(png: Buffer): { width: number; height: number; bpp: number; pixels: Buffer } {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.length < 8 || signature.some((byte, index) => png[index] !== byte)) {
    throw new Error('Captured screenshot is not a valid PNG.');
  }
  let offset = 8, width = 0, height = 0, bitDepth = 0, colorType = 0, interlace = 0;
  const idat: Buffer[] = [];
  while (offset + 8 <= png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.subarray(offset + 4, offset + 8).toString('ascii');
    const data = png.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      bitDepth = data[8]; colorType = data[9]; interlace = data[12];
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }
  const channels: Record<number, number> = { 0: 1, 2: 3, 4: 2, 6: 4 };
  const bpp = channels[colorType];
  if (!width || !height || bitDepth !== 8 || interlace !== 0 || !bpp) {
    throw new Error(`Unsupported PNG format for pixel verification (bitDepth=${bitDepth}, colorType=${colorType}, interlace=${interlace}).`);
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  if (raw.length < height * (1 + stride)) {
    throw new Error('Truncated PNG image data.');
  }
  const pixels = Buffer.allocUnsafe(height * stride);
  for (let y = 0; y < height; y++) {
    const scanStart = y * (1 + stride);
    const filter = raw[scanStart];
    const rowStart = y * stride;
    const prevRowStart = (y - 1) * stride;
    for (let i = 0; i < stride; i++) {
      const val = raw[scanStart + 1 + i];
      const a = i >= bpp ? pixels[rowStart + i - bpp] : 0;
      const b = y > 0 ? pixels[prevRowStart + i] : 0;
      const c = y > 0 && i >= bpp ? pixels[prevRowStart + i - bpp] : 0;
      let decoded = val;
      if (filter === 1) decoded = (val + a) & 0xff;
      else if (filter === 2) decoded = (val + b) & 0xff;
      else if (filter === 3) decoded = (val + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) decoded = (val + paethPredictor(a, b, c)) & 0xff;
      else if (filter !== 0) throw new Error(`Unsupported PNG filter ${filter}.`);
      pixels[rowStart + i] = decoded;
    }
  }
  return { width, height, bpp, pixels };
}
function isUniformFrame(pixels: Buffer, bpp: number): boolean {
  if (pixels.length < bpp) return true;
  for (let i = bpp; i < pixels.length; i += bpp) {
    for (let c = 0; c < bpp; c++) {
      if (pixels[i + c] !== pixels[c]) return false;
    }
  }
  return true;
}
// The bridge exposes transport only. The iframe never receives a project token or filesystem API.
function webBridge(config: MotionComposition) {
  return `(()=>{window.__CAPTURE = true; window.__SIM_CONFIG = ${JSON.stringify({ ...config.parameters, duration: config.durationSec, fps: config.fps }).replace(/</g, '\u003c')};
  let playing=false, time=0, previous=performance.now(), ready=false;
  const audio=${config.audioFile ? `new Audio(${JSON.stringify('/' + config.audioFile)})` : 'null'};
  const render = async t => { const fn=window.SIM?.render || window.renderFrame || window.render; if(typeof fn!=='function') return false; await fn(t); return true; };
  window.__SHOTGRAPH_RENDER = async t => { time=t; if(!await render(t)) throw new Error('Expose window.SIM.render(t), window.renderFrame(t), or window.render(t).'); await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))); };
  const send = (type,extra={}) => parent.postMessage({channel:'shotgraph-motion',type,...extra},'*');
  addEventListener('error',e=>send('error',{message:e.message}));
  addEventListener('message',async e=>{if(e.source!==parent||e.data?.channel!=='shotgraph-motion')return;
    if(e.data.type==='seek'){try{time=Math.max(0,Math.min(${config.durationSec},Number(e.data.time)||0));await window.__SHOTGRAPH_RENDER(time);if(audio&&Math.abs(audio.currentTime-time)>.08)audio.currentTime=time;send('seeked',{requestId:e.data.requestId,time});}catch(error){send('error',{requestId:e.data.requestId,message:error.message});}}
    if(e.data.type==='play'){window.__SHOTGRAPH_PLAY?.();playing=true;previous=performance.now();if(audio){audio.currentTime=time;audio.play().catch(()=>{});}}
    if(e.data.type==='volume'){const gain=Math.max(0,Math.min(1,Number(e.data.volume)||0));if(audio)audio.volume=gain;document.querySelectorAll('audio,video').forEach(media=>{media.volume=gain;});}
    if(e.data.type==='pause'){window.__SHOTGRAPH_PAUSE?.();playing=false;audio?.pause();}
  });
  let checking=false;const timer=setInterval(async()=>{if(checking)return;checking=true;try{if(await render(time)){clearInterval(timer);ready=true;send('ready');}}catch(error){clearInterval(timer);send('error',{message:error.message});}finally{checking=false;}},50);
  setTimeout(()=>{if(!ready){clearInterval(timer);send('error',{message:'This page does not expose a deterministic render(t) function.'});}},30000);
  const tick=async now=>{if(playing&&ready){time+=(now-previous)/1000;if(time>=${config.durationSec}){time=0;if(audio)audio.currentTime=0;}try{await render(time)}catch(error){send('error',{message:error.message})}send('time',{time});}previous=now;requestAnimationFrame(tick);};requestAnimationFrame(tick);})();`;
}
export function command(cmd: string, args: string[], cwd: string, signal: AbortSignal, message: (line: string) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, signal, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CI: '1' } });
    let output = '';
    const read = (chunk: Buffer) => { output = (output + chunk.toString()).slice(-12000); message(output.slice(-500)); };
    child.stdout.on('data', read); child.stderr.on('data', read); child.on('error', reject);
    child.on('close', code => code === 0 ? resolve() : reject(new Error(output || `${cmd} failed (${code}).`)));
  });
}
export function currentMotionJob(projectId: string, nodeId: string): MotionJob | undefined {
  const job = jobs.get(key(projectId, nodeId)); if (!job) return; const { controller, ...publicJob } = job; return publicJob;
}
export function motionPreviewUrl(project: FilmProject, nodeId: string) {
  const ready = prepared.get(key(project.id, nodeId)), node = project.nodes[nodeId];
  if (!ready || !node) return;
  return ready.identity === motionIdentity(project, node) ? ready.url : undefined;
}
export function cancelMotionJob(projectId: string, nodeId: string) {
  const job = jobs.get(key(projectId, nodeId));
  if (!job) return;
  job.controller.abort();
  emitJobChange(projectId);
}
export function cancelMotionJobById(projectId: string, jobId: string): MotionJob | undefined {
  const prefix = `${projectId}:`;
  for (const [k, job] of jobs.entries()) {
    if (k.startsWith(prefix) && job.id === jobId) {
      job.controller.abort();
      emitJobChange(projectId);
      const { controller, ...publicJob } = job;
      return publicJob;
    }
  }
  return undefined;
}
export async function listMotionJobs(projectId: string, projectRoot?: string): Promise<MotionJob[]> {
  const byId = new Map<string, MotionJob>();
  const prefix = `${projectId}:`;
  for (const [k, job] of jobs.entries()) {
    if (!k.startsWith(prefix)) continue;
    const { controller, ...publicJob } = job;
    byId.set(publicJob.id, publicJob);
  }
  if (projectRoot) {
    try {
      const dir = containedPath(projectRoot, '.studio/motion-runtime/jobs');
      const files = await fs.readdir(dir).catch(() => [] as string[]);
      for (const file of files) {
        if (!file.endsWith('.json')) continue;
        const raw = await fs.readFile(path.join(dir, file), 'utf8').catch(() => '');
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw) as MotionJob;
          if (parsed?.id && !byId.has(parsed.id)) byId.set(parsed.id, parsed);
        } catch {
          // Ignore malformed job record
        }
      }
    } catch {
      // Ignore missing directory
    }
  }
  return [...byId.values()];
}
export function startMotionJob(project: FilmProject, nodeId: string, action: MotionJob['action'], operation: (job: MotionJob, signal: AbortSignal) => Promise<void>) {
  const id = key(project.id, nodeId), previous = jobs.get(id);
  if (previous?.status === 'running') throw Object.assign(new Error('A Motion operation is already running.'), { statusCode: 409 });
  const startedAt = Date.now();
  const job = { id: randomUUID(), nodeId, action, status: 'running' as const, progress: 0, message: 'Starting…', startedAt, controller: new AbortController() } as MotionJob & { controller: AbortController };
  jobs.set(id, job);
  job.traceId = currentTraceId();
  emitJobChange(project.id);
  // The job outlives its HTTP request; its span stays in the request's trace so the take links back to it.
  void withSpan(`motion.job ${action}`, 'job', { [ATTR.nodeId]: nodeId, 'studio.job.id': job.id, 'studio.job.action': action }, () => operation(job, job.controller.signal)).then(() => {
    job.status = 'complete'; job.progress = 1; job.finishedAt = new Date().toISOString();
    emitJobChange(project.id);
  }).catch(error => {
    job.elapsedMs = Date.now() - startedAt;
    job.finishedAt = new Date().toISOString();
    if (job.controller.signal.aborted) {
      job.status = 'cancelled'; job.errorCode = 'CANCELLED';
      job.message = 'Cancelled. Existing source and output were preserved.';
      emitJobChange(project.id);
      return;
    }
    job.status = 'failed';
    const failure = generationFailure(error, job.provider ?? 'Motion', job.elapsedMs);
    job.errorCode = failure.code;
    // A source-check failure names the concrete reason (page error, blank frame…); keep it visible.
    job.error = action === 'generate' && failure.code !== 'SOURCE_INVALID' ? failure.message : error instanceof Error ? error.message : 'Motion operation failed.';
    job.message = job.error;
    if (project.projectRoot) {
      void recordFailedAttemptSafely(project.projectRoot, {
        attemptId: job.id,
        kind: action === 'render' ? 'motionRender' : 'motionSource',
        nodeId,
        traceId: job.traceId,
        provider: job.provider ?? 'Motion',
        error: job.error,
        target: nodeId,
      });
    }
    emitJobChange(project.id);
  }).finally(() => persistMotionJob(project.projectRoot, job));
  return currentMotionJob(project.id, nodeId)!;
}
/** Keep finished job records on disk so a failure survives a server restart. */
async function persistMotionJob(projectRoot: string | undefined, job: MotionJob & { controller?: AbortController }) {
  if (!projectRoot) return;
  try {
    const { controller, ...record } = job;
    const file = containedPath(projectRoot, `.studio/motion-runtime/jobs/${job.id}.json`);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify({ ...record, finishedAt: new Date().toISOString() }, null, 2));
  } catch (error) {
    log.warn({ err: error, jobId: job.id }, 'Could not save motion job record');
  }
}
export async function prepareMotion(project: FilmProject, nodeId: string, job: MotionJob, signal: AbortSignal, install = false) {
  const node = motionNode(project, nodeId), config = node.artifacts.metadata!.motion as MotionComposition;
  const root = motionRoot(project, node), signature = await sourceSignature(root, config);
  const cacheKey = key(project.id, nodeId), old = prepared.get(cacheKey);
  if (old?.signature === signature && !install) { job.previewUrl = old.url; return old; }
  if (install) { job.message = 'Installing source project dependencies…'; await command(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund'], root, signal, message => { job.message = message; }); }
  signal.throwIfAborted(); job.message = 'Preparing the whole composition…';
  const buildRoot = containedPath(project.projectRoot, `.studio/motion-runtime/${randomUUID()}`); await fs.mkdir(buildRoot, { recursive: true });
  const entry = containedPath(root, config.entry);
  const aliases = Object.fromEntries(['react', 'react-dom', 'remotion', '@remotion/player'].map(name => [name, path.dirname(require.resolve(name + '/package.json'))]));
  const options = { bundle: true, platform: 'browser' as const, format: 'esm' as const, jsx: 'automatic' as const, alias: aliases, nodePaths: [path.dirname(path.dirname(path.dirname(require.resolve('esbuild'))))], loader: { '.woff2': 'file' as const, '.woff': 'file' as const, '.ttf': 'file' as const, '.png': 'file' as const, '.jpg': 'file' as const, '.svg': 'file' as const }, assetNames: 'assets/[name]-[hash]', publicPath: '/', logLevel: 'silent' as const };
  let html = '', pagePath = '/index.html', rendererEntry: string | undefined;
  try {
    if (config.runtime === 'remotion') {
      const playerEntry = path.join(buildRoot, 'preview.tsx');
      await fs.writeFile(playerEntry, `import React,{useRef,useState} from ${JSON.stringify(require.resolve('react'))};
        import {createRoot} from ${JSON.stringify(require.resolve('react-dom/client'))}; import {Player} from ${JSON.stringify(require.resolve('@remotion/player'))};
        import * as Entry from ${JSON.stringify(entry)}; const Component=Entry[${JSON.stringify(config.exportName)}];if(!Component)throw new Error('The selected component export does not exist. Choose the composition component module, not registerRoot().');
        function Preview(){const ref=useRef(null);React.useEffect(()=>{const handler=async e=>{if(e.source!==parent||e.data?.channel!=='shotgraph-motion')return;if(e.data.type==='seek'){ref.current?.seekTo(Math.round(e.data.time*${config.fps}));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));parent.postMessage({channel:'shotgraph-motion',type:'seeked',requestId:e.data.requestId},'*');}if(e.data.type==='play')ref.current?.play();if(e.data.type==='volume')ref.current?.setVolume(Math.max(0,Math.min(1,e.data.volume)));if(e.data.type==='pause')ref.current?.pause();};addEventListener('message',handler);parent.postMessage({channel:'shotgraph-motion',type:'ready'},'*');const tick=()=>parent.postMessage({channel:'shotgraph-motion',type:'time',time:(ref.current?.getCurrentFrame()??0)/${config.fps}},'*');const timer=setInterval(tick,100);return()=>{removeEventListener('message',handler);clearInterval(timer);}},[]);return <Player ref={ref} component={Component} inputProps={${JSON.stringify(config.parameters)}} durationInFrames={${Math.ceil(config.durationSec * config.fps)}} compositionWidth={${config.width}} compositionHeight={${config.height}} fps={${config.fps}} style={{width:'100%',height:'100%'}} controls={false} loop/>;}
        addEventListener('error',e=>parent.postMessage({channel:'shotgraph-motion',type:'error',message:e.message},'*'));createRoot(document.getElementById('root')).render(<Preview/>);`);
      await build({ ...options, entryPoints: [playerEntry], outfile: path.join(buildRoot, 'player.js') });
      html = '<!doctype html><html><head><meta charset="utf-8"><style>html,body,#root{margin:0;width:100%;height:100%;overflow:hidden;background:transparent}</style><link rel="stylesheet" href="/player.css"></head><body><div id="root"></div><script type="module" src="/player.js"></script></body></html>';
      rendererEntry = path.join(buildRoot, 'render.tsx');
      await fs.writeFile(rendererEntry, `import React from 'react';import {registerRoot,Composition} from 'remotion';import * as Entry from ${JSON.stringify(entry)};const Component=Entry[${JSON.stringify(config.exportName)}];registerRoot(()=> <Composition id=${JSON.stringify(config.compositionId)} component={Component} durationInFrames={${Math.ceil(config.durationSec * config.fps)}} width={${config.width}} height={${config.height}} fps={${config.fps}} defaultProps={${JSON.stringify(config.parameters)}}/>);`);
    } else {
      if (!config.entry.endsWith('.html')) throw new Error('Choose the HTML entry page for a web composition. It must expose render(t).');
      html = await fs.readFile(entry, 'utf8'); pagePath = '/' + config.entry;
      const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]; let index = 0;
      for (const script of scripts) {
        if (!/type\s*=\s*["']module["']/i.test(script[1])) continue;
        const src = script[1].match(/src\s*=\s*["']([^"']+)["']/i)?.[1];
        if (src && /^(https?:|\/\/)/.test(src)) continue;
        const outfile = path.join(buildRoot, `module-${index++}.js`);
        const input = src ? { entryPoints: [containedPath(root, path.relative(root, path.resolve(path.dirname(entry), src)))] } : { stdin: { contents: script[2], resolveDir: path.dirname(entry), sourcefile: 'inline.js', loader: 'js' as const } };
        await build({ ...options, external: ['three', 'three/*', '/__vendor/*'], ...input, outfile });
        html = html.replace(script[0], `<script type="module" src="/${path.basename(outfile)}"></script>`);
      }
      html = html.replace(/<head([^>]*)>/i, '<head$1><script src="/__motion-bridge.js"></script>');
      if (!html.includes('__motion-bridge.js')) html = '<script src="/__motion-bridge.js"></script>' + html;
      await fs.writeFile(path.join(buildRoot, '__motion-bridge.js'), webBridge(config));
    }
    signal.throwIfAborted();
    const sourceRoots = [buildRoot, path.join(root, 'public'), root];
    const server = http.createServer(async (request, response) => {
      response.setHeader('Access-Control-Allow-Origin', '*'); response.setHeader('X-Content-Type-Options', 'nosniff'); response.setHeader('Cache-Control', 'no-store');
      if (!['GET', 'HEAD'].includes(request.method ?? '')) { response.writeHead(405).end(); return; }
      try {
        const requested = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
        if (requested === pagePath || requested === '/') { response.setHeader('Content-Type', 'text/html'); response.end(html); return; }
        if (requested.startsWith(VENDORED_THREE_PREFIX)) {
          const vendorRelative = requested.slice(VENDORED_THREE_PREFIX.length);
          if ((!vendorRelative.startsWith('build/') && !vendorRelative.startsWith('examples/jsm/')) || vendorRelative.split('/').some(part => !part || part.startsWith('.'))) {
            response.writeHead(404).end(); return;
          }
          const threeRoot = await vendoredThreeRoot();
          const file = containedPath(threeRoot, vendorRelative), real = await fs.realpath(file);
          if (real !== file) { response.writeHead(404).end(); return; }
          const content = await fs.readFile(file);
          response.setHeader('Content-Type', mime[path.extname(file)] ?? 'application/octet-stream');
          response.end(content);
          return;
        }
        const relative = requested.replace(/^\//, '');
        if (relative.split('/').some(part => part.startsWith('.') || part === 'node_modules')) throw new Error('Not found');
        for (const directory of sourceRoots) {
          try { const file = containedPath(directory, relative), real = await fs.realpath(file); if (real !== file) continue; const content = await fs.readFile(file); response.setHeader('Content-Type', mime[path.extname(file)] ?? 'application/octet-stream'); response.end(content); return; } catch { /* Try the next read-only source root. */ }
        }
        response.writeHead(404).end();
      } catch { response.writeHead(404).end(); }
    });
    await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); }); server.unref();
    const port = (server.address() as { port: number }).port;
    const value: Prepared = { signature, server, url: `http://127.0.0.1:${port}${pagePath}?capture=1`, root, buildRoot, rendererEntry, composition: config, identity: motionIdentity(project, node) };
    prepared.set(cacheKey, value); old?.server.close(); schedulePruneProjectCaches(project.projectRoot); job.previewUrl = value.url; job.message = 'Composition ready.'; return value;
  } catch (error) { await fs.rm(buildRoot, { recursive: true, force: true }); throw error; }
}
// Check generated web code away from the real node before caching or attaching it.
// Samples catch runtime failures; a successful check is not a full render guarantee.
export async function validateGeneratedMotion(project: FilmProject, nodeId: string, composition: MotionComposition, files: Record<string, string>, job: MotionJob, signal: AbortSignal) {
  return withSpan('motion.validate', 'step', { [ATTR.nodeId]: nodeId, 'studio.motion.runtime': composition.runtime, 'studio.motion.files': Object.keys(files) }, () => validateGeneratedMotionUntraced(project, nodeId, composition, files, job, signal));
}
async function validateGeneratedMotionUntraced(project: FilmProject, nodeId: string, composition: MotionComposition, files: Record<string, string>, job: MotionJob, signal: AbortSignal) {
  const trial = structuredClone(project); trial.id = 'validation-' + randomUUID();
  const { writeMotionSource, updateMotionSource } = await import('./motionSources.js');
  const relative = await writeMotionSource(trial, files, composition);
  updateMotionSource(trial.nodes[nodeId], composition, relative);
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const stop = () => { void browser?.close(); };
  const deadline = setTimeout(stop, 30000); deadline.unref();
  signal.addEventListener('abort', stop, { once: true });
  try {
    signal.throwIfAborted(); job.message = 'Checking generated composition…';
    const ready = await prepareMotion(trial, nodeId, { ...job }, signal);
    if (composition.runtime === 'web') {
      const checkThreeJs = usesThreeJs(files);
      browser = await chromium.launch({ headless: true });
      const page = await browser.newPage({ viewport: { width: composition.width, height: composition.height }, deviceScaleFactor: 1 });
      page.setDefaultTimeout(10000);
      const pageErrors: string[] = [];
      page.on('pageerror', err => { pageErrors.push(err.message); recordEvent('motion.page_error', { [`${PAYLOAD_PREFIX}message`]: err.message, [`${PAYLOAD_PREFIX}stack`]: err.stack }); });
      page.on('console', message => { if (message.type() === 'error' || message.type() === 'warning') recordEvent('motion.console', { type: message.type(), [`${PAYLOAD_PREFIX}text`]: message.text().slice(0, 2000) }); });
      await page.goto(ready.url, { timeout: 15000 });
      if (pageErrors.length) throw new Error(`Page error while loading composition: ${pageErrors[0]}`);
      await page.waitForFunction(() => typeof (window as any).SIM?.render === 'function' || typeof (window as any).renderFrame === 'function' || typeof (window as any).render === 'function');
      const sampleTimes = [0, composition.durationSec / 2, Math.max(0, composition.durationSec - 1 / composition.fps)];
      const frameHashes: string[] = [];
      for (const time of sampleTimes) {
        signal.throwIfAborted();
        await page.evaluate(async t => { await (window as any).__SHOTGRAPH_RENDER(t); }, time);
        if (pageErrors.length) throw new Error(`Page error at t=${time.toFixed(2)}s: ${pageErrors[0]}`);
        await page.evaluate(() => {
          // Only the declared canvas is constrained. Animated children may leave the frame.
          const roots = document.querySelectorAll('[data-shotgraph-root]');
          const root = roots.length === 1 ? roots[0] : roots.length ? null : document.querySelector('#stage');
          if (!root) throw new Error('Declare exactly one data-shotgraph-root composition canvas.');
          const bounds = root.getBoundingClientRect();
          if (Math.abs(bounds.x) > 2 || Math.abs(bounds.y) > 2 || Math.abs(bounds.width - innerWidth) > 2 || Math.abs(bounds.height - innerHeight) > 2) {
            throw new Error('The composition canvas is clipped or does not fill the declared frame. Keep its root aligned at (0,0) and animate its children.');
          }
        });
        if (checkThreeJs) {
          const png = await page.screenshot({ type: 'png' });
          const { pixels, bpp } = decodePngPixels(png);
          if (isUniformFrame(pixels, bpp)) {
            throw new Error(`Three.js frame at t=${time.toFixed(2)}s rendered blank.`);
          }
          frameHashes.push(createHash('sha256').update(pixels).digest('hex'));
        }
      }
      if (checkThreeJs) {
        const recheckIndex = 1;
        const recheckTime = sampleTimes[recheckIndex];
        signal.throwIfAborted();
        await page.evaluate(async t => { await (window as any).__SHOTGRAPH_RENDER(t); }, recheckTime);
        if (pageErrors.length) throw new Error(`Page error at t=${recheckTime.toFixed(2)}s: ${pageErrors[0]}`);
        const png = await page.screenshot({ type: 'png' });
        const { pixels } = decodePngPixels(png);
        const recheckHash = createHash('sha256').update(pixels).digest('hex');
        if (recheckHash !== frameHashes[recheckIndex]) {
          throw new Error(`Three.js composition is non-deterministic: rendering t=${recheckTime.toFixed(2)}s twice produced different pixels.`);
        }
      }
    }
  } catch (error) {
    signal.throwIfAborted();
    const detail = error instanceof Error && error.message ? ` (${error.message.replace(/\.$/, '')})` : '';
    throw Object.assign(new Error(`Generated composition failed its source check${detail}. Retry generation or choose another engine. Existing work was preserved.`), { code: 'SOURCE_INVALID', cause: error });
  } finally {
    clearTimeout(deadline); signal.removeEventListener('abort', stop); await browser?.close();
    const ready = prepared.get(key(trial.id, nodeId)); prepared.delete(key(trial.id, nodeId));
    ready?.server.close();
    if (ready) await fs.rm(ready.buildRoot, { recursive: true, force: true });
    await fs.rm(containedPath(project.projectRoot, relative), { recursive: true, force: true });
  }
}

function planningSignature(project: FilmProject, nodeId: string) {
  const node = motionNode(project, nodeId);
  const shot = project.nodes[node.shotId!], ancestors: unknown[] = [];
  const linked = resolvePlan(project, shot.id);
  let current = shot;
  while (current) {
    ancestors.push({
      id: current.id,
      prompt: current.prompt,
      extraDirection: current.extraDirection,
      text: current.artifacts.textContent,
      ...(current.stage === 'ideation'
        ? {
            pitch: current.artifacts.pitch,
            logLine: current.artifacts.logLine,
            dramaticQuestion: current.artifacts.dramaticQuestion,
            answers: ideaAnswers(current.artifacts.ideaTurns),
            payoff: current.artifacts.payoff,
          }
        : {}),
      ...(current.stage === 'story'
        ? {
            angle: current.artifacts.angle,
            synopsis: current.artifacts.synopsis,
            payoff: current.artifacts.payoff,
            structure: current.artifacts.structure,
          }
        : {}),
      duration: current.plannedDurationSec,
      context: current.shotContextOverrides,
      shotList: current.shotList,
      blocking: current.sourceRehearsal?.blocking ?? (current === linked?.previs
        ? shotLayout(project, current, linked.planOwner.shotList, linked.plan.id) : current.previsBlocking),
    });
    current = project.nodes[current.parentId ?? ''];
  }
  return JSON.stringify({ sceneId: shot.sceneId, prompt: node.prompt, ancestors, direction: effectiveTreatment(project, shot) });
}
export async function renderMotion(project: FilmProject, nodeId: string, job: MotionJob, signal: AbortSignal, attach = true) {
  const plan = planningSignature(project, nodeId);
  const ready = await prepareMotion(project, nodeId, job, signal), config = ready.composition;
  const folder = containedPath(project.projectRoot, 'assets/motion'); await fs.mkdir(folder, { recursive: true });
  const output = path.join(folder, randomUUID() + '.mp4');
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    job.message = 'Rendering composition…';
    if (config.runtime === 'remotion') {
      await fs.mkdir(path.join(ready.root, 'public'), { recursive: true });
      const serveUrl = await bundle({ entryPoint: ready.rendererEntry!, publicDir: path.join(ready.root, 'public'), webpackOverride: webpack => ({ ...webpack, resolve: { ...webpack.resolve, alias: { ...webpack.resolve?.alias, react: path.dirname(require.resolve('react/package.json')), 'react-dom': path.dirname(require.resolve('react-dom/package.json')), remotion: path.dirname(require.resolve('remotion/package.json')) }, modules: ['node_modules', path.join(ready.root, 'node_modules'), path.dirname(path.dirname(path.dirname(require.resolve('esbuild'))))] } }) });
      signal.throwIfAborted();
      const { cancelSignal, cancel } = makeCancelSignal(); signal.addEventListener('abort', cancel, { once: true });
      try { const composition = await selectComposition({ serveUrl, id: config.compositionId, inputProps: config.parameters, browserExecutable: chromium.executablePath() }); await renderMedia({ serveUrl, composition, codec: 'h264', outputLocation: output, inputProps: config.parameters, browserExecutable: chromium.executablePath(), cancelSignal, onProgress: state => { job.progress = state.progress; } }); }
      finally { signal.removeEventListener('abort', cancel); }
    } else {
      browser = await chromium.launch({ headless: true });
      const page = await browser.newPage({ viewport: { width: config.width, height: config.height }, deviceScaleFactor: 1 });
      const stop = () => { void browser?.close(); }; signal.addEventListener('abort', stop, { once: true });
      try {
        await page.goto(ready.url); await page.waitForFunction(() => typeof (window as any).SIM?.render === 'function' || typeof (window as any).renderFrame === 'function' || typeof (window as any).render === 'function', undefined, { timeout: 30000 });
        const ffmpeg = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(config.fps), '-i', 'pipe:0', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2', '-movflags', '+faststart', output], { signal, stdio: ['pipe', 'ignore', 'pipe'] });
        ffmpeg.stdin.on('error', () => {});
        let errors = ''; ffmpeg.stderr.on('data', chunk => { errors = (errors + chunk).slice(-8000); });
        const completion = new Promise<void>((resolve, reject) => { ffmpeg.on('error', reject); ffmpeg.on('close', code => code === 0 ? resolve() : reject(new Error(errors || 'Frame encoding failed.'))); });
        void completion.catch(() => {});
        try {
          const count = Math.ceil(config.durationSec * config.fps);
          for (let frame = 0; frame < count; frame++) { signal.throwIfAborted(); await page.evaluate(async time => { await (window as any).__SHOTGRAPH_RENDER(time); }, frame / config.fps); const png = await page.screenshot({ type: 'png' }); if (!ffmpeg.stdin.write(png)) await once(ffmpeg.stdin, 'drain'); job.progress = (frame + 1) / count; }
          ffmpeg.stdin.end(); await completion;
        } catch (error) { ffmpeg.kill('SIGTERM'); throw error; }
      } finally { signal.removeEventListener('abort', stop); }
    }
    if (config.audioFile) {
      const combined = output + '.mux.mp4';
      await command('ffmpeg', ['-v', 'error', '-y', '-i', output, '-i', containedPath(ready.root, config.audioFile), '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-af', 'apad', '-t', String(config.durationSec), combined], project.projectRoot, signal, message => { job.message = message; });
      await fs.rename(combined, output);
    }
    signal.throwIfAborted();
    const media = await probeMedia(output);
    const fresh = await ProjectService.loadProject(project.projectRoot), node = motionNode(fresh, nodeId);
    const latestSignature = await motionContentSignature(fresh, nodeId);
    if (planningSignature(fresh, nodeId) !== plan) throw new Error('The Shot plan changed while rendering. Existing output was preserved; review the composition against the new plan.');
    if (latestSignature !== ready.signature) throw new Error('The Motion source changed while rendering. Existing output was preserved; render again.');
    if (!attach) return output;
    const mediaUrl = path.relative(fresh.projectRoot, output).split(path.sep).join('/');
    node.artifacts = { ...node.artifacts, mediaUrl, metadata: { ...node.artifacts.metadata, video: media.video ? { ...media.video, mediaUrl } : undefined, durationSec: media.duration, renderSourceSignature: ready.signature, renderSource: config } };
    node.isStale = false; delete node.staleReason; node.metadata.status = 'ready';
    await ProjectService.saveProject(fresh, undefined, { historyLabel: 'Rendered Motion composition' });
    const restore = { video: node.artifacts.metadata?.video, durationSec: media.duration, renderSourceSignature: ready.signature, renderSource: config };
    await recordGenerationSafely(fresh.projectRoot, { path: mediaUrl, kind: 'motionRender', nodeId, traceId: job.traceId, provider: config.runtime, restore });
    job.message = 'Rendered output is ready on this node.'; return output;
  } catch (error) { await fs.rm(output, { force: true }); throw error; }
  finally { await browser?.close(); }
}
async function motionContentSignature(project:FilmProject,nodeId:string){const node=motionNode(project,nodeId);return sourceSignature(motionRoot(project,node),node.artifacts.metadata!.motion);}
export function shutdownMotionRuntime() { for (const job of jobs.values()) job.controller.abort(); for (const runtime of prepared.values()) runtime.server.close(); prepared.clear(); }
