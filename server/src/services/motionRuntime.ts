import { motionSegments, motionIdentity } from './motionAssembly.js';
import { motionAssemblyHtml } from './motionAssemblyPreview.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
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
import { syncAssemblyUsage } from './assembly.js';
import { effectiveDirection } from './directorSequence.js';
import { probeMedia } from './mediaService.js';
const require = createRequire(import.meta.url);
interface Prepared { signature: string; server: http.Server; url: string; rendererEntry?: string; root: string; buildRoot: string; composition: MotionComposition; identity: string }
const prepared = new Map<string, Prepared>();
const jobs = new Map<string, MotionJob & { controller: AbortController }>();
const key = (projectId: string, nodeId: string) => projectId + ':' + nodeId;
const mime: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4' };
// The bridge exposes transport only. The iframe never receives a project token or filesystem API.
function webBridge(config: MotionComposition) {
  return `(()=>{window.__CAPTURE = true; window.__SIM_CONFIG = ${JSON.stringify({ ...config.parameters, duration: config.durationSec, fps: config.fps }).replace(/</g, '\\u003c')};
  let playing=false, time=0, previous=performance.now(), ready=false;
  const audio=${config.audioFile ? `new Audio(${JSON.stringify('/' + config.audioFile)})` : 'null'};
  const render = async t => { const fn=window.SIM?.render || window.renderFrame || window.render; if(typeof fn!=='function') return false; await fn(t); return true; };
  window.__SHOTGRAPH_RENDER = async t => { time=t; if(!await render(t)) throw new Error('Expose window.SIM.render(t), window.renderFrame(t), or window.render(t).'); await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))); };
  const send = (type,extra={}) => parent.postMessage({channel:'shotgraph-motion',type,...extra},'*');
  addEventListener('error',e=>send('error',{message:e.message}));
  addEventListener('message',async e=>{if(e.source!==parent||e.data?.channel!=='shotgraph-motion')return;
    if(e.data.type==='seek'){try{time=Math.max(0,Math.min(${config.durationSec},Number(e.data.time)||0));await window.__SHOTGRAPH_RENDER(time);if(audio)audio.currentTime=time;send('seeked',{requestId:e.data.requestId,time});}catch(error){send('error',{requestId:e.data.requestId,message:error.message});}}
    if(e.data.type==='play'){window.__SHOTGRAPH_PLAY?.();playing=true;previous=performance.now();if(audio){audio.currentTime=time;audio.play().catch(()=>{});}}
    if(e.data.type==='pause'){window.__SHOTGRAPH_PAUSE?.();playing=false;audio?.pause();}
  });
  let checking=false;const timer=setInterval(async()=>{if(checking)return;checking=true;try{if(await render(time)){clearInterval(timer);ready=true;send('ready');}}catch(error){clearInterval(timer);send('error',{message:error.message});}finally{checking=false;}},50);
  setTimeout(()=>{if(!ready){clearInterval(timer);send('error',{message:'This page does not expose a deterministic render(t) function.'});}},30000);
  const tick=async now=>{if(playing&&ready){time+=(now-previous)/1000;if(time>=${config.durationSec}){time=0;if(audio)audio.currentTime=0;}try{await render(time)}catch(error){send('error',{message:error.message})}send('time',{time});}previous=now;requestAnimationFrame(tick);};requestAnimationFrame(tick);})();`;
}
function command(cmd: string, args: string[], cwd: string, signal: AbortSignal, message: (line: string) => void): Promise<void> {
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
export function cancelMotionJob(projectId: string, nodeId: string) { const job = jobs.get(key(projectId, nodeId)); job?.controller.abort(); }
export function startMotionJob(project: FilmProject, nodeId: string, action: MotionJob['action'], operation: (job: MotionJob, signal: AbortSignal) => Promise<void>) {
  const id = key(project.id, nodeId), previous = jobs.get(id);
  if (previous?.status === 'running') throw Object.assign(new Error('A Motion operation is already running.'), { statusCode: 409 });
  const job = { id: randomUUID(), nodeId, action, status: 'running' as const, progress: 0, message: 'Starting…', controller: new AbortController() } as MotionJob & { controller: AbortController };
  jobs.set(id, job);
  void operation(job, job.controller.signal).then(() => { job.status = 'complete'; job.progress = 1; }).catch(error => { job.status = job.controller.signal.aborted ? 'cancelled' : 'failed'; job.error = error instanceof Error ? error.message : String(error); job.message = job.status === 'cancelled' ? 'Cancelled. Existing source and output were preserved.' : job.error; });
  return currentMotionJob(project.id, nodeId)!;
}
export async function prepareMotion(project: FilmProject, nodeId: string, job: MotionJob, signal: AbortSignal, install = false) {
  const node = motionNode(project, nodeId), config = node.artifacts.metadata!.motion as MotionComposition;
  if (node.type === 'editor.motion') return prepareMotionAssembly(project, nodeId, job, signal, install);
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
        function Preview(){const ref=useRef(null);React.useEffect(()=>{const handler=async e=>{if(e.source!==parent||e.data?.channel!=='shotgraph-motion')return;if(e.data.type==='seek'){ref.current?.seekTo(Math.round(e.data.time*${config.fps}));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));parent.postMessage({channel:'shotgraph-motion',type:'seeked',requestId:e.data.requestId},'*');}if(e.data.type==='play')ref.current?.play();if(e.data.type==='pause')ref.current?.pause();};addEventListener('message',handler);parent.postMessage({channel:'shotgraph-motion',type:'ready'},'*');const tick=()=>parent.postMessage({channel:'shotgraph-motion',type:'time',time:(ref.current?.getCurrentFrame()??0)/${config.fps}},'*');const timer=setInterval(tick,100);return()=>{removeEventListener('message',handler);clearInterval(timer);}},[]);return <Player ref={ref} component={Component} inputProps={${JSON.stringify(config.parameters)}} durationInFrames={${Math.ceil(config.durationSec * config.fps)}} compositionWidth={${config.width}} compositionHeight={${config.height}} fps={${config.fps}} style={{width:'100%',height:'100%'}} controls={false} loop/>;}
        addEventListener('error',e=>parent.postMessage({channel:'shotgraph-motion',type:'error',message:e.message},'*'));createRoot(document.getElementById('root')).render(<Preview/>);`);
      await build({ ...options, entryPoints: [playerEntry], outfile: path.join(buildRoot, 'player.js') });
      html = '<!doctype html><html><head><meta charset="utf-8"><style>html,body,#root{margin:0;width:100%;height:100%;overflow:hidden;background:#000}</style><link rel="stylesheet" href="/player.css"></head><body><div id="root"></div><script type="module" src="/player.js"></script></body></html>';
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
        await build({ ...options, ...input, outfile });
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
    prepared.set(cacheKey, value); old?.server.close(); job.previewUrl = value.url; job.message = 'Composition ready.'; return value;
  } catch (error) { await fs.rm(buildRoot, { recursive: true, force: true }); throw error; }
}
function planningSignature(project: FilmProject, nodeId: string) {
  const node = motionNode(project, nodeId);
  if (node.type === 'editor.motion') return motionIdentity(project, node);
  const shot = project.nodes[node.shotId!], ancestors: unknown[] = [];
  let current = shot;
  while (current) {
    ancestors.push({ id: current.id, prompt: current.prompt, text: current.artifacts.textContent, duration: current.plannedDurationSec, context: current.shotContextOverrides, panels: current.storyboardPanels });
    current = project.nodes[current.parentId ?? ''];
  }
  return JSON.stringify({ sceneId: shot.sceneId, prompt: node.prompt, ancestors, direction: effectiveDirection(project, shot),
    boards: Object.values(project.nodes).filter(item => item.stage === 'storyboard' && item.sceneId === shot.sceneId).map(item => [item.prompt, item.storyboardPanels]) });
}
export async function renderMotion(project: FilmProject, nodeId: string, job: MotionJob, signal: AbortSignal, attach = true) {
  const plan = planningSignature(project, nodeId);
  const ready = await prepareMotion(project, nodeId, job, signal), config = ready.composition;
  const folder = containedPath(project.projectRoot, 'assets/motion'); await fs.mkdir(folder, { recursive: true });
  const output = path.join(folder, randomUUID() + '.mp4');
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    job.message = 'Rendering composition…';
    if (project.nodes[nodeId].type === 'editor.motion') {
      await renderMotionAssembly(project, nodeId, config, output, job, signal);
    } else if (config.runtime === 'remotion') {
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
    node.artifacts = { ...node.artifacts, mediaUrl: path.relative(fresh.projectRoot, output).split(path.sep).join('/'), metadata: { ...node.artifacts.metadata, durationSec: media.duration, renderSourceSignature: ready.signature, renderSource: config, ...(node.type === 'editor.motion' ? { renderInputIdentity: motionIdentity(fresh, node), renderedMotionSegments: motionSegments(fresh, node) } : {}) } };
    node.isStale = false; delete node.staleReason; node.metadata.status = 'ready';
    syncAssemblyUsage(fresh); await ProjectService.saveProject(fresh, undefined, { historyLabel: 'Rendered Motion composition' }); job.message = 'Rendered output is ready on this node.'; return output;
  } catch (error) { await fs.rm(output, { force: true }); throw error; }
  finally { await browser?.close(); }
}
async function motionContentSignature(project: FilmProject, nodeId: string): Promise<string> {
  const node = motionNode(project, nodeId);
  if (node.type !== 'editor.motion') return sourceSignature(motionRoot(project, node), node.artifacts.metadata!.motion);
  return JSON.stringify([motionIdentity(project, node), await Promise.all(motionSegments(project, node).map(s => motionContentSignature(project, s.takeId)))]);
}
async function prepareMotionAssembly(project: FilmProject, nodeId: string, job: MotionJob, signal: AbortSignal, install: boolean): Promise<Prepared> {
  const node = motionNode(project, nodeId), segments = motionSegments(project, node), config = node.artifacts.metadata!.motion as MotionComposition;
  if (!segments.length) throw new Error('Add a Motion Take to this composition first.');
  const signature = await motionContentSignature(project, nodeId), cacheKey = key(project.id, nodeId), old = prepared.get(cacheKey);
  if (old?.signature === signature && !install) { job.previewUrl = old.url; return old; }
  const previews: Record<string, { url: string; width: number; height: number }> = {};
  for (const takeId of new Set(segments.map(s => s.takeId))) { signal.throwIfAborted(); const source = await prepareMotion(project, takeId, { ...job, nodeId: takeId }, signal, install); previews[takeId] = { url: source.url, width: source.composition.width, height: source.composition.height }; }
  const buildRoot = containedPath(project.projectRoot, '.studio/motion-runtime/' + randomUUID()); await fs.mkdir(buildRoot, { recursive: true });
  const html = motionAssemblyHtml(config, segments, previews), bridge = webBridge(config);
  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Cache-Control', 'no-store');
    if (!['GET', 'HEAD'].includes(req.method ?? '')) { res.writeHead(405).end(); return; }
    if (req.url?.split('?')[0] === '/__motion-bridge.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(bridge); }
    else { res.setHeader('Content-Type', 'text/html'); res.end(html); }
  });
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); }); server.unref();
  const value: Prepared = { signature, identity: motionIdentity(project, node), server, url: `http://127.0.0.1:${(server.address() as {port:number}).port}/`, root: buildRoot, buildRoot, composition: config };
  prepared.set(cacheKey, value); old?.server.close(); job.previewUrl = value.url; job.message = 'Whole Motion composition ready.'; return value;
}
async function renderMotionAssembly(project: FilmProject, nodeId: string, config: MotionComposition, output: string, job: MotionJob, signal: AbortSignal) {
  const segments = motionSegments(project, project.nodes[nodeId]), files = new Map<string, string>();
  const pieces: string[] = [];
  try {
    for (const takeId of new Set(segments.map(s => s.takeId))) {
      job.message = 'Rendering Motion Take: ' + project.nodes[takeId].title;
      files.set(takeId, (await renderMotion(project, takeId, { ...job, nodeId: takeId }, signal, false))!);
    }
    for (let i = 0; i < segments.length; i++) {
      const segment = segments[i], source = files.get(segment.takeId)!, media = await probeMedia(source), piece = output + '.' + i + '.mp4'; pieces.push(piece);
      const args = ['-v','error','-y','-ss',String(segment.trimStartSec),'-i',source];
      if (!media.hasAudio) args.push('-f','lavfi','-i','anullsrc=r=48000:cl=stereo');
      args.push('-t',String(segment.durationSec),'-map','0:v:0','-map',media.hasAudio ? '0:a:0' : '1:a:0','-vf',`scale=${config.width}:${config.height}:force_original_aspect_ratio=decrease,pad=${config.width}:${config.height}:(ow-iw)/2:(oh-ih)/2,fps=${config.fps},setsar=1`,'-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-ar','48000','-ac','2',piece);
      await command('ffmpeg', args, project.projectRoot, signal, line => { job.message = line; }); job.progress = (i + 1) / (segments.length + 1);
    }
    const list = output + '.txt'; pieces.push(list);
    await fs.writeFile(list, pieces.slice(0,-1).map((file, i) => `file '${path.basename(file)}'\nduration ${segments[i].durationSec}`).join('\n'));
    await command('ffmpeg',['-v','error','-y','-f','concat','-safe','0','-i',list,'-c:v','copy','-c:a','aac','-t',String(config.durationSec),'-movflags','+faststart',output],project.projectRoot,signal,line=>{job.message=line;});
  } finally { await Promise.all([...files.values(), ...pieces].map(file => fs.rm(file, { force: true }))); }
}
export function shutdownMotionRuntime() { for (const job of jobs.values()) job.controller.abort(); for (const runtime of prepared.values()) runtime.server.close(); prepared.clear(); }
