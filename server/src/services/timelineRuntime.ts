import { panelPreview } from '../domain/panelTiming.js';
import { evaluateVideoDelivery } from '../domain/timelineSummary.js';
import { timelineContentIdentity as contentIdentity, timelineSourceContentIdentity } from './timelineContentIdentity.js';
import { validateTimelineSource } from './renderedVideoSource.js';
import { assemblyWarnings } from './workingCutSequence.js';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { ProjectService, type FilmProject } from './projectService.js';
import { containedPath } from './fileSafety.js';
import { recordGenerationSafely } from './generationLedger.js';
import { registerLiveBuildRoots, schedulePruneProjectCaches } from './cachePruning.js';
import { probeMedia } from './mediaService.js';
import { prepareMotion, renderMotion, command } from './motionRuntime.js';
import { motionIdentity } from './motionAssembly.js';
import { motionRoot, importMotionSource } from './motionSources.js';
import { rationalFrameRate } from '../domain/timebase.js';
import { MediaRunner } from '../runners/mediaRunner.js';
import { timelineSchema, timelineFrames, framesToSeconds, clipStarts, timelineIssues, type TimelineDocument, type TimelineSource, type DeliveryProfile, type TimelineColorSpace } from '../domain/timeline.js';
import { recordExport } from './exportHistory.js';
import type { MotionJob } from '../domain/motionComposition.js';
import { recordOutput, setAttrs, withSpan } from '../observability/trace.js';
interface Prepared {
    url: string;
    server: http.Server;
    signature: string; contentSignature: string;
    root: string;
    document: TimelineDocument;
    sources: TimelineSource[];
}
const prepared = new Map<string, Prepared>();
registerLiveBuildRoots(() => [...prepared.values()].map(value => value.root));
const key = (projectId: string, nodeId: string) => projectId + ':' + nodeId;
export function timelinePreviewUrl(project: FilmProject, nodeId: string) { const value = prepared.get(key(project.id, nodeId)); return value?.signature === sourceIdentity(project, nodeId) ? value.url : undefined; }
function sourceIdentity(project: FilmProject, nodeId: string) { const doc = project.timelines[nodeId]; return JSON.stringify([...new Set([...doc.sequence.flatMap(c => c.sourceId ? [c.sourceId] : []), ...doc.layers.map(l => l.nodeId)])].sort().map(id => { const n = project.nodes[id]; return n?.type === 'source.motion' ? motionIdentity(project, n) : [id, n?.artifacts, panelPreview(project, id)]; })); }
export async function prepareTimeline(project: FilmProject, nodeId: string, job: MotionJob, signal: AbortSignal): Promise<Prepared> {
    const doc = timelineSchema.parse(project.timelines[nodeId]), signature = sourceIdentity(project, nodeId), cacheKey = key(project.id, nodeId), old = prepared.get(cacheKey);
    for (const sourceId of new Set([...doc.sequence.flatMap(c => c.sourceId ? [c.sourceId] : []), ...doc.layers.map(l => l.nodeId)])) { const source = project.nodes[sourceId]; if (source) await validateTimelineSource(project, source); }
    const contentSignature = await timelineSourceContentIdentity(project, nodeId);
    if (old?.signature === signature && old.contentSignature === contentSignature) {
        job.previewUrl = old.url;
        return old;
    }
    const root = containedPath(project.projectRoot, '.studio/timeline-runtime/' + randomUUID());
    await fs.mkdir(root, { recursive: true });
    const assets = new Map<string, string>(), sources: TimelineSource[] = [];
    const register = (file: string) => { const url = '/asset/' + assets.size; assets.set(url, containedPath(project.projectRoot, file)); return url; };
    const ids = [...new Set([...doc.sequence.flatMap(c => c.sourceId ? [c.sourceId] : []), ...doc.layers.map(l => l.nodeId)])];
    for (const id of ids) {
        signal.throwIfAborted();
        const node = project.nodes[id];
        if (!node)
            continue;
        await validateTimelineSource(project, node);
        job.message = 'Preparing ' + node.title + '…';
        if (node.type === 'source.motion') {
            const value = await prepareMotion(project, id, { ...job, nodeId: id }, signal);
            sources.push({ id, kind: 'motion', url: value.url, width: value.composition.width, height: value.composition.height });
        }
        else if (node.type === 'assembly.text') {
            sources.push({ id, kind: 'text', text: node.artifacts.textContent ?? '', ...node.artifacts.metadata?.textStyle });
        }
        else {
            const file = node.artifacts.alphaOverlayUrl ?? node.artifacts.mediaUrl ?? node.artifacts.audioUrl;
            const preview = !file && panelPreview(project, id);
            if (preview) {
                sources.push({ id, kind: 'image', url: preview.file ? register(preview.file) : preview.url! });
                continue;
            }
            if (!file){if(node.filmTimelineSource?.kind==='dialogue'||node.filmTimelineSource?.kind==='sound')continue;if(node.filmTimelineSource)sources.push({id,kind:'pending',text:node.title+' · Picture missing'});else if(node.stage==='footage')sources.push({id,kind:'pending',text:node.title+' — generate or import video to preview this Take.'});continue;}
            const image = node.artifacts.metadata?.image === true || /\.(png|jpe?g|webp|svg)$/i.test(file), audio = !node.artifacts.mediaUrl && !node.artifacts.alphaOverlayUrl;
            sources.push({ id, kind: image ? 'image' : audio ? 'audio' : 'video', url: register(file), audioUrl: !audio && node.artifacts.audioUrl ? register(node.artifacts.audioUrl) : undefined });
        }
    }
    let repository = path.dirname(fileURLToPath(import.meta.url));
    while (true) {
        try {
            await fs.access(path.join(repository, 'client/src/components/timeline/timelinePlayer.ts'));
            break;
        }
        catch {
            const parent = path.dirname(repository);
            if (parent === repository)
                throw new Error('Timeline player source could not be located.');
            repository = parent;
        }
    }
    const player = path.join(root, 'player.js');
    await build({ entryPoints: [path.join(repository, 'client/src/components/timeline/timelinePlayer.ts')], outfile: player, bundle: true, platform: 'browser', format: 'iife', logLevel: 'silent' });
    const safe = (value: unknown) => JSON.stringify(value).replace(/</g, '\u003c');
    const html = '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#000}</style></head><body><script>window.__TIMELINE_SETUP=' + safe({ document: doc, sources }) + '</script><script src="/player.js"></script></body></html>';
    const server = http.createServer(async (req, res) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        if (!['GET', 'HEAD'].includes(req.method ?? '')) {
            res.writeHead(405).end();
            return;
        }
        const url = (req.url ?? '/').split('?')[0];
        if (url === '/') {
            res.setHeader('Content-Type', 'text/html');
            res.end(html);
            return;
        }
        if (url === '/player.js') {
            res.setHeader('Content-Type', 'text/javascript');
            try {
                res.end(await fs.readFile(player));
            }
            catch {
                res.writeHead(404).end();
            }
            return;
        }
        const file = assets.get(url);
        if (!file) {
            res.writeHead(404).end();
            return;
        }
        try {
            const real = await fs.realpath(file);
            containedPath(await fs.realpath(project.projectRoot), real);
            const stat = await fs.stat(real);
            const ext = path.extname(file).toLowerCase(), mime = ({ '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.svg': 'image/svg+xml' } as Record<string, string>)[ext] ?? 'application/octet-stream';
            res.setHeader('Content-Type', mime);
            res.setHeader('Accept-Ranges', 'bytes');
            const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
            const start = range ? Number(range[1]) : 0, end = range && range[2] ? Math.min(stat.size - 1, Number(range[2])) : stat.size - 1;
            if (start > end || start >= stat.size) {
                res.writeHead(416).end();
                return;
            }
            if (range) {
                res.statusCode = 206;
                res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
            }
            res.setHeader('Content-Length', end - start + 1);
            createReadStream(real, { start, end }).on('error', () => res.destroy()).pipe(res);
        }
        catch {
            res.writeHead(404).end();
        }
    });
    await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    server.unref();
    const value = { url: `http://127.0.0.1:${(server.address() as {
            port: number;
        }).port}/`, server, root, signature, contentSignature, document: doc, sources };
    prepared.set(cacheKey, value);
    old?.server.close();
    schedulePruneProjectCaches(project.projectRoot);
    job.previewUrl = value.url;
    job.message = 'Timeline preview ready.';
    return value;
}
async function renderAudio(project: FilmProject, doc: TimelineDocument, output: string, job: MotionJob, signal: AbortSignal, container: 'mp4' | 'mov' = 'mp4') {
    const starts = clipStarts(doc), temporary: string[] = [], audioFiles = new Map<string, string | undefined>();
    const ids = [...new Set([...doc.sequence.flatMap(c => c.sourceId ? [c.sourceId] : []), ...doc.layers.filter(l => l.kind !== 'text').map(l => l.nodeId)])];
    try {
        for (const id of ids) {
            const node = project.nodes[id];
            if (!node)
                continue;
            let file: string | undefined;
            if (node.type === 'source.motion') {
                job.message = 'Rendering native audio: ' + node.title;
                const rendered = await renderMotion(project, id, { ...job, nodeId: id }, signal, false);
                temporary.push(rendered!);
                file = rendered;
            }
            else {
                const relative = node.artifacts.audioUrl ?? node.artifacts.mediaUrl ?? node.artifacts.alphaOverlayUrl;
                if (relative && !node.artifacts.metadata?.image)
                    file = containedPath(project.projectRoot, relative);
            }
            if (file && (await probeMedia(file)).hasAudio)
                audioFiles.set(id, file);
        }
        const entries: {
            id: string;
            isDialogue: boolean;
            start: number;
            duration: number;
            source: number;
            volume: number;
            fadeIn: number;
            fadeOut: number;
            loop?: boolean;
        }[] = [];
        doc.sequence.forEach((c, index) => {
            if (c.sourceId && audioFiles.has(c.sourceId)) {
                const node = project.nodes[c.sourceId];
                const isDialogue = node?.editorialAudio?.kind === 'dialogue' || node?.filmTimelineSource?.kind === 'dialogue' || node?.stage === 'footage';
                entries.push({ id: c.sourceId, isDialogue, start: framesToSeconds(starts[index], doc.fps), duration: framesToSeconds(c.frames, doc.fps), source: c.sourceStartSec, volume: c.volume, fadeIn: framesToSeconds(index > 0 ? doc.sequence[index - 1].transition?.frames ?? 0 : 0, doc.fps), fadeOut: framesToSeconds(c.transition?.frames ?? 0, doc.fps) });
            }
        });
        for (const l of doc.layers) {
            const lane = doc.lanes.find(t => t.id === l.laneId);
            if (!lane || lane.muted || !audioFiles.has(l.nodeId))
                continue;
            const index = l.attachmentId ? doc.sequence.findIndex(c => c.id === l.attachmentId) : -1, start = (index < 0 ? 0 : starts[index]) + l.startFrame, available = index < 0 ? timelineFrames(doc) - l.startFrame : doc.sequence[index].frames - l.startFrame;
            const frames = Math.max(0, Math.min(l.frames, available));
            if (frames) {
                const node = project.nodes[l.nodeId];
                const isDialogue = node?.editorialAudio?.kind === 'dialogue' || node?.filmTimelineSource?.kind === 'dialogue';
                entries.push({ id: l.nodeId, isDialogue, start: framesToSeconds(start, doc.fps), duration: framesToSeconds(frames, doc.fps), source: l.sourceStartSec, volume: l.volume * lane.volume, fadeIn: framesToSeconds(l.fadeInFrames, doc.fps), fadeOut: framesToSeconds(l.fadeOutFrames, doc.fps), loop: !!l.loop });
            }
        }
        if (!entries.length)
            return undefined;
        const totalSec = framesToSeconds(timelineFrames(doc), doc.fps);
        const audioRules = project.styleTokens?.audioRules;
        const targetLufs = typeof audioRules?.targetLufs === 'number' && Number.isFinite(audioRules.targetLufs)
            ? Math.max(-36, Math.min(-5, audioRules.targetLufs))
            : undefined;
        const duckDb = typeof audioRules?.musicDuckingDb === 'number' && Number.isFinite(audioRules.musicDuckingDb)
            ? Math.max(0, Math.min(30, audioRules.musicDuckingDb))
            : 0;
        const dialogueIndices = entries.flatMap((e, i) => e.isDialogue ? [i] : []);
        const bedIndices = entries.flatMap((e, i) => !e.isDialogue ? [i] : []);
        const applyDucking = duckDb > 0 && dialogueIndices.length > 0 && bedIndices.length > 0 && entries.some(e => e.volume > 0);
        const applyLoudnorm = targetLufs !== undefined && totalSec >= 0.5 && entries.some(e => e.volume > 0);

        const audio = output + '.wav', args = ['-v', 'error', '-y'];
        for (const e of entries)
            args.push(...(e.loop ? ['-stream_loop', '-1'] : []), '-i', audioFiles.get(e.id)!);
        const filters = entries.map((e, i) => {
            // In FFmpeg, d=0 falls back to a sample-count fade rather than disabling it.
            const fadeIn = e.fadeIn > 0 ? `,afade=t=in:st=0:d=${e.fadeIn}` : '';
            const fadeOut = e.fadeOut > 0 ? `,afade=t=out:st=${Math.max(0, e.duration - e.fadeOut)}:d=${e.fadeOut}` : '';
            return `[${i}:a]atrim=start=${e.source}:duration=${e.duration},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,volume=${e.volume}${fadeIn}${fadeOut},adelay=${Math.round(e.start * 1000)}|${Math.round(e.start * 1000)}[a${i}]`;
        });

        // amix can inherit a discontinuous timestamp from its first clip, even
        // at zero volume. The delays above already encode all placement times.
        const finishMix = `asetpts=N/SR/TB,apad,atrim=duration=${totalSec}[pre_norm]`;
        let finalLabel = 'mix';
        if (applyDucking) {
            const dlgIn = dialogueIndices.map(i => `[a${i}]`).join('');
            const bedIn = bedIndices.map(i => `[a${i}]`).join('');
            const dlgBus = dialogueIndices.length === 1 ? `${dlgIn}anull[dlg_bus]` : `${dlgIn}amix=inputs=${dialogueIndices.length}:normalize=0[dlg_bus]`;
            const bedBus = bedIndices.length === 1 ? `${bedIn}anull[bed_bus]` : `${bedIn}amix=inputs=${bedIndices.length}:normalize=0[bed_bus]`;
            const ratio = Math.min(20, Math.max(2, Math.round(duckDb / 2)));
            filters.push(dlgBus, bedBus, '[dlg_bus]asplit=2[dlg_mix][dlg_sc]', `[bed_bus][dlg_sc]sidechaincompress=threshold=0.02:ratio=${ratio}:attack=25:release=300[bed_ducked]`, `[dlg_mix][bed_ducked]amix=inputs=2:normalize=0,${finishMix}`);
            finalLabel = 'pre_norm';
        } else {
            filters.push(entries.map((_, i) => `[a${i}]`).join('') + `amix=inputs=${entries.length}:normalize=0,${finishMix}`);
            finalLabel = 'pre_norm';
        }
        if (applyLoudnorm) {
            filters.push(`[${finalLabel}]loudnorm=I=${targetLufs}:TP=-1.5:LRA=11[mix]`);
            finalLabel = 'mix';
        }
        args.push('-filter_complex', filters.join(';'), '-map', `[${finalLabel}]`, '-c:a', 'pcm_s16le', audio);
        temporary.push(audio);
        await command('ffmpeg', args, project.projectRoot, signal, line => { job.message = line; });
        const measured = await MediaRunner.measureAudioLoudness(audio).catch(() => undefined);
        const mux = `${output}.mux.${container}`;
        temporary.push(mux);
        const muxArgs = container === 'mov'
            ? ['-v', 'error', '-y', '-i', output, '-i', audio, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'pcm_s16le', '-t', String(totalSec), mux]
            : ['-v', 'error', '-y', '-i', output, '-i', audio, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-t', String(totalSec), '-movflags', '+faststart', mux];
        await command('ffmpeg', muxArgs, project.projectRoot, signal, line => { job.message = line; });
        await fs.rename(mux, output);
        return { targetLufs, duckDb: applyDucking ? duckDb : 0, measured };
    }
    finally {
        await Promise.all(temporary.map(file => fs.rm(file, { force: true })));
    }
}
export async function renderTimeline(project: FilmProject, nodeId: string, job: MotionJob, signal: AbortSignal,
    options: { profile?: DeliveryProfile; intent?: 'offline_edit' | 'master_conform'; colorSpace?: TimelineColorSpace } = {}) {
    const doc = timelineSchema.parse(project.timelines[nodeId]), issues = [...timelineIssues(doc), ...assemblyWarnings(project, doc).map(i => i.message)];
    if (issues.length)
        throw new Error(issues[0]);
    if (!timelineFrames(doc))
        throw new Error('Add content before exporting.');
    const deliveryProfile = options.profile ?? doc.deliveryProfile ?? 'h264_review';
    const delivery = doc.sequence.length > 0
        ? evaluateVideoDelivery(project, doc, options.intent ?? (deliveryProfile === 'prores_422_hq' ? 'master_conform' : 'offline_edit'))
        : undefined;
    if (delivery?.blocker) throw new Error(delivery.blocker.message);
    const signature = await contentIdentity(project, nodeId), ready = await prepareTimeline(project, nodeId, job, signal), folder = containedPath(project.projectRoot, 'assets/exports');
    await fs.mkdir(folder, { recursive: true });
    const colorSpace = options.colorSpace ?? doc.colorSpace ?? 'rec709';
    const isProResMaster = deliveryProfile === 'prores_422_hq';
    const container: 'mp4' | 'mov' = isProResMaster ? 'mov' : 'mp4';
    const output = path.join(folder, `${randomUUID()}.${container}`);
    const count = timelineFrames(doc);
    setAttrs({
        'studio.export.profile': deliveryProfile,
        'studio.export.fps': doc.fps,
        'studio.export.frames': count,
        'studio.export.color_space': colorSpace,
    });
    const browser = await chromium.launch({ headless: true });
    const stop = () => { void browser.close(); };
    signal.addEventListener('abort', stop, { once: true });
    try {
        const page = await browser.newPage({ viewport: { width: doc.width, height: doc.height }, deviceScaleFactor: 1 });
        await page.goto(ready.url);
        await page.waitForFunction(() => (window as any).__TIMELINE_READY === true, undefined, { timeout: 60000 });
        // The prepared source catalog may be reused while timing changes. Capture always installs this exact saved document.
        await page.evaluate(document => window.dispatchEvent(new MessageEvent('message', { source: window.parent, data: { channel: 'shotgraph-timeline', type: 'document', document } })), doc);
        const rate = rationalFrameRate(doc.fps);
        // PNG screenshots are RGB. Convert to the same matrix that the file
        // declares, or the encoder and HD players can choose different defaults.
        const rec709 = colorSpace === 'rec709';
        const pad = 'pad=ceil(iw/2)*2:ceil(ih/2)*2';
        const videoFilters = rec709
            ? [pad, 'scale=out_color_matrix=bt709:out_range=tv', 'format=yuv420p',
                'setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709'].join(',')
            : pad;
        const colorTags = rec709
            ? ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv']
            : [];
        const codecArgs = isProResMaster
            ? ['-c:v', 'prores_ks', '-profile:v', '3', '-pix_fmt', 'yuv422p10le', '-vendor', 'apl0', '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2']
            : ['-c:v', 'libx264', ...(options.intent === 'master_conform' ? ['-crf', '14'] : []),
                '-pix_fmt', 'yuv420p', '-vf', videoFilters, ...colorTags, '-movflags', '+faststart'];
        const ffmpegArgs = ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', rate.ffmpegRate, '-i', 'pipe:0', ...codecArgs, output];
        await withSpan('process.exec', 'process', { 'process.command': 'ffmpeg', 'process.command_args': ffmpegArgs, 'process.cwd': project.projectRoot }, async encodeSpan => {
            const ffmpeg = spawn('ffmpeg', ffmpegArgs, { signal, stdio: ['pipe', 'ignore', 'pipe'] });
            ffmpeg.stdin.on('error', () => { });
            let errors = '';
            let exitCode: number | null = null;
            ffmpeg.stderr.on('data', chunk => { errors = (errors + chunk).slice(-8000); });
            const completion = new Promise<void>((resolve, reject) => {
                ffmpeg.on('error', reject);
                ffmpeg.on('close', code => {
                    exitCode = code;
                    if (code === 0) resolve();
                    else reject(Object.assign(new Error(errors || 'Encoding failed.'), { stderr: errors, exitCode: code ?? 1 }));
                });
            });
            void completion.catch(() => { });
            try {
                for (let frame = 0; frame < count; frame++) {
                    signal.throwIfAborted();
                    await page.evaluate(async (f) => { await (window as any).__TIMELINE_RENDER(f); }, frame);
                    const png = await page.screenshot({ type: 'png' });
                    if (!ffmpeg.stdin.write(png))
                        await once(ffmpeg.stdin, 'drain');
                    job.progress = .8 * (frame + 1) / count;
                    job.message = `Exporting frame ${frame + 1} of ${count}…`;
                }
                ffmpeg.stdin.end();
                await completion;
            }
            catch (e) {
                ffmpeg.kill('SIGTERM');
                throw e;
            }
            finally {
                if (exitCode !== null) setAttrs({ 'process.exit_code': exitCode }, encodeSpan);
                if (errors) recordOutput({ stderr: errors }, encodeSpan);
            }
        });
        const audioSummary = await renderAudio(project, doc, output, job, signal, container);
        signal.throwIfAborted();
        const fresh = await ProjectService.loadProject(project.projectRoot);
        if (await contentIdentity(fresh, nodeId) !== signature)
            throw new Error('Timeline or source changed during export. Previous output was preserved; export again.');
        const node = fresh.nodes[nodeId];
        const measured = await probeMedia(output), mediaUrl = path.relative(fresh.projectRoot, output).split(path.sep).join('/');
        node.artifacts = { ...node.artifacts, mediaUrl, metadata: { ...node.artifacts.metadata, video: measured.video ? { ...measured.video, mediaUrl } : undefined, durationSec: measured.duration, renderContentIdentity: signature, renderInputIdentity: motionIdentity(fresh, node), output: { width: doc.width, height: doc.height, fps: doc.fps, rationalFps: rationalFrameRate(doc.fps).ffmpegRate, deliveryProfile, colorSpace }, ...(audioSummary ? { audioMastering: audioSummary } : {}) } };
        node.isStale = false;
        delete node.staleReason;
        await recordExport(fresh, { format: 'video', detail: isProResMaster ? 'ProRes 422 HQ' : 'MP4 H.264', cutId: nodeId, path: mediaUrl, warnings: delivery?.warnings ?? [] });
        await ProjectService.saveProject(fresh, undefined, { historyLabel: `Exported Video ${isProResMaster ? 'ProRes MOV' : 'MP4'}` });
        const { video, durationSec, renderContentIdentity, renderInputIdentity, output: outputSettings, audioMastering } = node.artifacts.metadata!;
        await recordGenerationSafely(fresh.projectRoot, { path: mediaUrl, kind: 'export', nodeId, provider: deliveryProfile, restore: { video, durationSec, renderContentIdentity, renderInputIdentity, output: outputSettings, audioMastering } });
        job.message = [`${isProResMaster ? 'ProRes 422 HQ MOV' : 'MP4'} export ready.`, ...(delivery?.warnings ?? [])].join(' ');
    }
    catch (e) {
        await fs.rm(output, { force: true });
        throw e;
    }
    finally {
        signal.removeEventListener('abort', stop);
        await browser.close();
    }
}
export async function exportTimelineSources(project: FilmProject, nodeId: string) {
    const doc = project.timelines[nodeId], destination = containedPath(project.projectRoot, 'exports/composition/' + randomUUID());
    await fs.mkdir(destination, { recursive: true });
    const sources: unknown[] = [];
    try {
        for (const id of new Set([...doc.sequence.flatMap(c => c.sourceId ? [c.sourceId] : []), ...doc.layers.map(l => l.nodeId)])) {
            const n = project.nodes[id];
            if (n.type === 'source.motion') {
                const relative = await importMotionSource(project, motionRoot(project, n), n.artifacts.metadata!.motion), folder = 'source-' + randomUUID();
                await fs.rename(containedPath(project.projectRoot, relative), path.join(destination, folder));
                sources.push({ id, title: n.title, kind: 'motion', folder, composition: n.artifacts.metadata!.motion, shotId: n.shotId, sceneId: n.sceneId });
            }
            else {
                const assets: Record<string, string> = {};
                for (const [kind, file] of Object.entries({ media: n.artifacts.mediaUrl, audio: n.artifacts.audioUrl, alpha: n.artifacts.alphaOverlayUrl, original: n.artifacts.metadata?.sourceFile as string|undefined })) {
                    if (!file)
                        continue;
                    const target = randomUUID() + path.extname(file);
                    await fs.copyFile(containedPath(project.projectRoot, file), path.join(destination, target));
                    assets[kind] = target;
                }
                sources.push({ id, title: n.title, artifacts: { textContent: n.artifacts.textContent, metadata: {...n.artifacts.metadata,sourceFile:assets.original}, ...assets }, shotId: n.shotId, sceneId: n.sceneId });
            }
        }
        await fs.writeFile(path.join(destination, 'timeline.json'), JSON.stringify({ document: doc, sources }, null, 2));
        await fs.writeFile(path.join(destination, 'README.md'), '# Editable composition\n\nThe manifest records frame-based timing, source trims, tracks, layers and transitions. Source folders retain complete editable web/Remotion projects; media and title sources are included separately. Install each source project’s declared dependencies to edit or run it independently.\n');
        return destination;
    }
    catch (e) {
        await fs.rm(destination, { recursive: true, force: true });
        throw e;
    }
}
export function shutdownTimelineRuntime() { for (const r of prepared.values())
    r.server.close(); prepared.clear(); }
