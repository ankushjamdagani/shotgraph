import { evaluateTimeline, frameRate, timelineFrames, type TimelineDocument, type TimelineSource } from '../../../../server/src/domain/timeline';
type Setup = {
    document: TimelineDocument;
    sources: TimelineSource[];
};
declare global {
    interface Window {
        __TIMELINE_SETUP: Setup;
        __TIMELINE_RENDER: (frame: number) => Promise<void>;
        __TIMELINE_READY: boolean;
    }
}
const stage = document.createElement('div');
stage.style.cssText = 'position:absolute;transform-origin:top left;background:#000;overflow:hidden;isolation:isolate';
document.body.appendChild(stage);
let doc = window.__TIMELINE_SETUP.document;
const sources = new Map(window.__TIMELINE_SETUP.sources.map(s => [s.id, s]));
const send = (type: string, extra: object = {}) => parent.postMessage({ channel: 'shotgraph-timeline', type, ...extra }, '*');
const fit = () => { stage.style.width = doc.width + 'px'; stage.style.height = doc.height + 'px'; const scale = Math.min(innerWidth / doc.width, innerHeight / doc.height); stage.style.transform = `translate(${(innerWidth - doc.width * scale) / 2}px,${(innerHeight - doc.height * scale) / 2}px) scale(${scale})`; };
addEventListener('resize', fit);
fit();
type Resource = {
    source: TimelineSource;
    wrapper: HTMLDivElement;
    media?: HTMLMediaElement;
    audio?: HTMLAudioElement;
    iframe?: HTMLIFrameElement;
    ready: Promise<void>;
    resolve?: () => void;
    reject?: (e: Error) => void;
    requests: Map<number, {
        resolve: () => void;
        reject: (e: Error) => void;
        timer: ReturnType<typeof setTimeout>;
    }>;
};
const resources = new Map<string, Resource>();
let serial = 0;
const timeout = <T>(promise: Promise<T>, message: string) => new Promise<T>((resolve, reject) => { const timer = setTimeout(() => reject(new Error(message)), 30000); promise.then(v => { clearTimeout(timer); resolve(v); }, e => { clearTimeout(timer); reject(e); }); });
const imageLoaded = (img: HTMLImageElement) => img.complete && img.naturalWidth > 0
    ? Promise.resolve()
    : new Promise<void>((resolve, reject) => {
        img.addEventListener('load', () => resolve(), { once: true });
        img.addEventListener('error', () => reject(new Error('Image could not be decoded.')), { once: true });
    }).then(() => { void img.decode().catch(() => { }); });
const loaded = (media: HTMLMediaElement) => media.readyState >= 2 ? Promise.resolve() : timeout(new Promise<void>((resolve, reject) => { media.addEventListener('loadeddata', () => resolve(), { once: true }); media.addEventListener('error', () => reject(new Error('Media could not be decoded.')), { once: true }); }), 'Media did not become ready.');
function resource(key: string, sourceId: string) {
    const source = sources.get(sourceId);
    if (!source)
        throw new Error('Choose an available source for each placement.');
    let value = resources.get(key);
    if (value && value.source.id === sourceId && value.source.url === source.url) {
        value.source = source;
        return value;
    }
    value?.wrapper.remove();
    const wrapper = document.createElement('div');
    wrapper.style.cssText = 'position:absolute;inset:0;display:none;overflow:hidden';
    stage.appendChild(wrapper);
    const result: Resource = { source, wrapper, ready: Promise.resolve(), requests: new Map() };
    resources.set(key, result);
    if (source.kind === 'motion') {
        const iframe = document.createElement('iframe');
        iframe.title = source.id;
        // Local runtime pages load their own assets from 127.0.0.1; an opaque (sandboxed, no same-origin) frame is refused every loopback subresource by Chromium's local-network-access rules. allow-same-origin gives the frame its runtime's own origin (127.0.0.1:<port>), never the app's; the session cookie is HttpOnly and writes need the header.
        iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin');
        iframe.allow = 'autoplay';
        iframe.style.cssText = 'position:absolute;border:0;transform-origin:top left';
        iframe.width = String(source.width);
        iframe.height = String(source.height);
        result.iframe = iframe;
        result.ready = timeout(new Promise<void>((resolve, reject) => { result.resolve = resolve; result.reject = reject; }), 'Motion source did not become ready.');
        iframe.src = source.url!;
        wrapper.appendChild(iframe);
    }
    else if (source.kind === 'video' || source.kind === 'audio') {
        const media = document.createElement(source.kind === 'video' ? 'video' : 'audio');
        media.preload = 'auto';
        media.setAttribute('playsinline', '');
        media.style.cssText = 'width:100%;height:100%;object-fit:contain';
        media.src = source.url!;
        result.media = media;
        wrapper.appendChild(media);
        result.ready = loaded(media);
    }
    else if (source.kind === 'image') {
        const img = document.createElement('img');
        img.style.cssText = 'width:100%;height:100%;object-fit:contain';
        img.src = source.url!;
        wrapper.appendChild(img);
        // Readiness is the load event, not img.decode(): decode() can stay pending while the page is
        // not producing frames (hidden or background tab), which stalled the first frame for 30s.
        result.ready = timeout(imageLoaded(img), 'Image did not become ready.');
    }
    if (source.audioUrl) {
        const audio = document.createElement('audio');
        audio.preload = 'auto';
        audio.src = source.audioUrl;
        result.audio = audio;
        wrapper.appendChild(audio);
        result.ready = Promise.all([result.ready, loaded(audio)]).then(() => { });
    }
    result.ready.catch(() => { });
    return result;
}
addEventListener('message', event => {
    const item = [...resources.values()].find(r => r.iframe?.contentWindow === event.source);
    if (event.data?.channel === 'shotgraph-motion' && item) {
        if (event.data.type === 'ready')
            item.resolve?.();
        if (event.data.type === 'seeked') {
            const r = item.requests.get(event.data.requestId);
            if (r) {
                clearTimeout(r.timer);
                item.requests.delete(event.data.requestId);
                r.resolve();
            }
        }
        if (event.data.type === 'error') {
            const error = new Error(event.data.message);
            item.reject?.(error);
            for (const r of item.requests.values()) {
                clearTimeout(r.timer);
                r.reject(error);
            }
            item.requests.clear();
            send('error', { message: error.message });
        }
    }
});
function nativeSend(r: Resource, type: string, extra: object = {}) { r.iframe?.contentWindow?.postMessage({ channel: 'shotgraph-motion', type, ...extra }, '*'); }
async function seekMedia(media: HTMLMediaElement, time: number, playing: boolean, gain: number, capture: boolean, loop = false) {
    media.volume = Math.max(0, Math.min(1, gain));
    media.loop = loop;
    // A looping layer repeats its source: the wanted position wraps around the media length.
    if (loop && Number.isFinite(media.duration) && media.duration > 0) time %= media.duration;
    // Imported WebM video rounds PTS to milliseconds. At 24 fps the frame at
    // 41.667 ms starts at 42 ms. Account for half a millisecond of rounding and
    // one microsecond of seek truncation, without moving audio or animation time.
    const exactVideo = (capture || !playing) && media instanceof HTMLVideoElement;
    const sample = exactVideo && time > 0 ? time + .000501 : time;
    // A WebM without an index can report its last presentation timestamp
    // as the duration. Clamping below that timestamp loses its last frame.
    const end = exactVideo ? media.duration : media.duration - .00001;
    const target = Math.max(0, Math.min(sample, Number.isFinite(end) ? end : sample));
    if (Math.abs(media.currentTime - target) > (capture || exactVideo ? .00001 : .08))
        await timeout(new Promise<void>((resolve, reject) => { const done = () => { media.removeEventListener('seeked', done); resolve(); }; media.addEventListener('seeked', done, { once: true }); try {
            media.currentTime = target;
        }
        catch (e) {
            media.removeEventListener('seeked', done);
            reject(e);
        } }), 'Media seek timed out.');
    if (playing)
        await media.play().catch(e => { if (e.name !== 'AbortError')
            throw e; });
    else
        media.pause();
}
async function draw(r: Resource, time: number, playing: boolean, gain: number, capture: boolean, loop = false) {
    await r.ready;
    if (r.iframe) {
        nativeSend(r, 'volume', { volume: gain });
        const requestId = ++serial;
        await new Promise<void>((resolve, reject) => { const timer = setTimeout(() => { r.requests.delete(requestId); reject(new Error('Motion frame timed out.')); }, 30000); r.requests.set(requestId, { resolve, reject, timer }); nativeSend(r, 'seek', { time, requestId }); });
        nativeSend(r, playing ? 'play' : 'pause');
    }
    if (r.media)
        await seekMedia(r.media, time, playing, r.audio ? 0 : gain, capture, loop);
    if (r.audio)
        await seekMedia(r.audio, time, playing, gain, capture, loop);
}
function position(r: Resource, x: number, y: number, scale: number, opacity: number, z: number, text: boolean) {
    const w = r.wrapper;
    r.wrapper.style.display = 'block';
    w.style.zIndex = String(z);
    w.style.opacity = String(opacity);
    if (text) {
        w.style.inset = 'auto';
        w.style.left = x + '%';
        w.style.top = y + '%';
        w.style.width = '90%';
        w.style.height = 'auto';
        w.style.transform = 'translate(-50%,-50%)';
        w.style.whiteSpace = 'pre-wrap';
        w.style.fontFamily = r.source.font ?? 'sans-serif';
        w.style.fontSize = (r.source.size ?? 32) * scale + 'px';
        w.style.color = r.source.color ?? '#fff';
        w.style.textAlign = r.source.align ?? 'center';
        w.textContent = r.source.text ?? '';
    }
    else {
        w.style.inset = 'auto';
        w.style.left = x + '%';
        w.style.top = y + '%';
        w.style.width = doc.width * scale + 'px';
        w.style.height = doc.height * scale + 'px';
        w.style.transform = 'translate(-50%,-50%)';
        if (r.iframe) {
            const iw = r.source.width!, ih = r.source.height!, factor = Math.min(doc.width * scale / iw, doc.height * scale / ih);
            r.iframe.style.transform = `translate(${(doc.width * scale - iw * factor) / 2}px,${(doc.height * scale - ih * factor) / 2}px) scale(${factor})`;
        }
    }
}
const cssBlendMode = (mode?: string) => mode === 'additive' ? 'plus-lighter' : mode === 'screen' || mode === 'multiply' ? mode : 'normal';
async function render(frame: number, playing = false, capture = false) {
    const state = evaluateTimeline(doc, frame), used = new Set<string>(), work: Promise<void>[] = [];
    for (const clip of state.clips) {
        if (!clip.sourceId)
            continue;
        const key = 'clip:' + clip.id, r = resource(key, clip.sourceId);
        used.add(key);
        position(r, 50, 50, 1, clip.opacity, clip.index, r.source.kind==='pending');
        r.wrapper.style.mixBlendMode = 'plus-lighter';
        work.push(draw(r, clip.time, playing, clip.gain, capture));
    }
    for (const layer of state.layers) {
        if (!sources.has(layer.nodeId)) continue;
        const key = 'layer:' + layer.id, r = resource(key, layer.nodeId);
        used.add(key);
        position(r, layer.x, layer.y, layer.scale, layer.opacity, 1000 + layer.z, r.source.kind === 'text');
        r.wrapper.style.mixBlendMode = cssBlendMode((layer as { blendMode?: string }).blendMode);
        work.push(draw(r, layer.time, playing, layer.gain, capture, !!(layer as { loop?: boolean }).loop));
    }
    for (const [key, r] of resources)
        if (!used.has(key)) {
            r.wrapper.style.display = 'none';
            r.media?.pause();
            r.audio?.pause();
            nativeSend(r, 'pause');
        }
    await Promise.all(work);
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}
let pending: {
    frame: number;
    playing: boolean;
} | undefined, draining = false;
const reported = new Set<string>();
async function request(frame: number, playing: boolean) { pending = { frame, playing }; if (draining)
    return; draining = true; try {
    while (pending) {
        const next = pending;
        pending = undefined;
        await render(next.frame, next.playing);
    }
}
catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (!reported.has(message)) {
        reported.add(message);
        send('error', { message });
    }
}
finally {
    draining = false;
} }
addEventListener('message', event => {
    if (event.source !== parent || event.data?.channel !== 'shotgraph-timeline')
        return;
    if (event.data.type === 'document') {
        doc = event.data.document;
        for (const source of event.data.sources ?? [])
            sources.set(source.id, source);
        fit();
        reported.clear();
    }
    if (event.data.type === 'seek')
        void request(Number(event.data.frame) || 0, event.data.playing === true);
    if (event.data.type === 'pause')
        for (const r of resources.values()) {
            r.media?.pause();
            r.audio?.pause();
            nativeSend(r, 'pause');
        }
});
window.__TIMELINE_RENDER = frame => render(frame, false, true);
void render(0).then(() => { window.__TIMELINE_READY = true; send('ready', { frames: timelineFrames(doc), fps: frameRate(doc.fps) }); }).catch(e => { window.__TIMELINE_READY = true; send('ready'); send('error', { message: e.message }); });
