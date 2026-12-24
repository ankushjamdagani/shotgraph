import { panelPreview } from '../../../../server/src/domain/panelTiming';
import { layerPicture, type PictureLayer } from '../../../../server/src/domain/planPicture';
import { videoSourceDuration } from '../../../../server/src/domain/videoSources';
import type { FilmProject, WorkingCut } from '../../types';
import { framesToSeconds, secondsToFrames, timelineSchema, type TimelineDocument, type TimelineSource } from '../../../../server/src/domain/timeline';
import type { AssemblyItem, AssemblyShot } from './assemblyModel';
export interface AssemblyDocument {
    shots: AssemblyShot[];
    items: AssemblyItem[];
    lanes: string[];
    laneNames: Record<string, string>;
    laneKinds: Record<string, 'text' | 'audio' | 'overlay'>;
    laneVolumes: Record<string, number>;
    muted: string[];
}
export const emptyAssembly: AssemblyDocument = { shots: [], items: [], lanes: [], laneNames: {}, laneKinds: {}, laneVolumes: {}, muted: [] };
export const mediaUrl = (projectId: string, file: string) => `/api/projects/${encodeURIComponent(projectId)}/media/${file.split('/').map(encodeURIComponent).join('/')}`;
/**
 * Live additions can play before the next prepared source catalog arrives.
 * The preview runs in a sandboxed iframe on its own port, which carries no session cookie, so each URL
 * carries the project's read-only media key (`GET /api/projects/:id/media-key`).
 */
export function previewVideoSources(project: FilmProject, view: AssemblyDocument, origin: string, mediaKey: string): TimelineSource[] {
    const keyed = (file: string) => { const url = new URL(mediaUrl(project.id, file), origin); url.searchParams.set('key', mediaKey); return url.href; };
    const audio = [...new Set(view.items.filter((item) => item.kind === 'audio').map((item) => item.nodeId))].flatMap((id): TimelineSource[] => {
        const source = id && project.nodes[id];
        if (!source || !source.artifacts.audioUrl) return [];
        return [{ id: source.id, kind: 'audio', url: keyed(source.artifacts.audioUrl) }];
    });
    const picture = [...new Set(view.shots.flatMap(shot => shot.takeId ? [shot.takeId] : []))].flatMap((id): TimelineSource[] => {
        const node = project.nodes[id], file = node?.artifacts.mediaUrl;
        const preview = panelPreview(project, id);
        if (preview) return [{ id, kind: 'image', url: preview.file ? keyed(preview.file) : preview.url! }];
        if (!file) return node?.filmTimelineSource
            ? [{ id, kind: 'pending', text: `${node.title} · Picture missing` }]
            : [];
        return [{ id, kind: node.artifacts.metadata?.image ? 'image' : 'video', url: keyed(file),
            width: node.artifacts.metadata?.video?.width, height: node.artifacts.metadata?.video?.height }];
    });
    return [...picture, ...audio];
}
/**
 * Forces one picture layer on every placement for viewing (a timed storyboard, an animatic, keyframes or takes).
 * Placements without that layer show a card naming what is missing. The cut itself is unchanged.
 * `only` leaves every other placement as it is.
 */
export function forcePictureLayer(project: FilmProject, doc: TimelineDocument, layer: PictureLayer, keyed: (file: string) => string, only?: string) {
    const sources: TimelineSource[] = [];
    const sequence = doc.sequence.map((clip) => {
        if (only && clip.id !== only) return clip;
        const owner = project.nodes[clip.panelOrigin?.ownerId ?? ''];
        const plan = owner?.shotList?.find((entry) => entry.id === (clip.angle ?? clip.panelOrigin?.itemId));
        const picture = owner && plan ? layerPicture(project.nodes, owner, plan, layer) : undefined;
        const id = `layer:${layer}:${clip.id}`;
        const title = project.nodes[clip.shotId ?? '']?.title ?? plan?.label ?? project.nodes[clip.sourceId ?? '']?.title ?? 'Shot';
        const video = !!picture?.video && !/\.(png|jpe?g|webp)$/i.test(picture.file);
        sources.push(picture ? { id, kind: video ? 'video' : 'image', url: keyed(picture.file) } : { id, kind: 'pending', text: `${title} · No ${layer} yet` });
        const sameMedia = video && project.nodes[clip.sourceId ?? '']?.artifacts.mediaUrl === picture?.file;
        return { ...clip, sourceId: id, sourceStartSec: sameMedia ? clip.sourceStartSec : 0 };
    });
    return { document: { ...doc, sequence }, sources };
}
export function readAssembly(project: FilmProject, doc: WorkingCut): AssemblyDocument {
    const view = structuredClone(emptyAssembly), seconds = (f: number) => framesToSeconds(f, doc.fps);
    for (const lane of doc.lanes) {
        view.lanes.push(lane.id);
        view.laneNames[lane.id] = lane.name;
        view.laneKinds[lane.id] = lane.kind === 'sound' ? 'audio' : lane.kind;
        view.laneVolumes[lane.id] = lane.volume * 100;
        if (lane.muted)
            view.muted.push(lane.id);
    }
    view.shots = doc.sequence.map(c => {
        const source = project.nodes[c.sourceId ?? ''], origin = source?.filmTimelineSource, shot = project.nodes[c.shotId ?? ''], scene = project.scenes.find(s => s.id === c.sceneId), duration = source ? videoSourceDuration(source) : undefined;
        const preview = c.sourceId ? panelPreview(project, c.sourceId) : undefined;
        const thumbnail = preview?.file ? mediaUrl(project.id, preview.file) : preview?.url;
        return { angle: c.angle, panelOrigin: c.panelOrigin, thumbnail, id: c.id, nodeId: c.shotId ?? (origin ? source.id : undefined), sceneId: c.sceneId, takeId: c.sourceId, scene: scene?.name ?? origin?.sceneTitle ?? 'Imported media', name: shot?.title ?? source?.title ?? scene?.name ?? 'Empty scene', duration: seconds(c.frames), take: thumbnail ? (preview?.file ? 'Previs' : 'Schematic') : origin?.reference ? 'Reference' : origin?.placeholder ? 'Picture missing' : source?.title ?? 'Choose take', trimStart: c.sourceStartSec, placeholder: !c.shotId && !c.sourceId, sourceDuration: duration, videoSourceDuration: duration, plannedSceneDuration: scene?.targetDurationSec, volume: c.volume * 100, transition: c.transition ? { kind: c.transition.kind, duration: seconds(c.transition.frames) } : undefined };
    });
    view.items = doc.layers.map(l => {
        const source = project.nodes[l.nodeId], style = source?.artifacts.metadata?.textStyle ?? {};
        const file = l.kind === 'sound' ? source?.artifacts.audioUrl : source?.artifacts.alphaOverlayUrl ?? source?.artifacts.mediaUrl;
        return { id: l.id, nodeId: l.nodeId, lane: l.laneId, shotId: l.attachmentId, kind: l.kind === 'sound' ? 'audio' : l.kind, name: source?.title ?? 'Missing source', placeholder: source?.filmTimelineSource?.placeholder, text: l.kind === 'text' ? source?.artifacts.textContent : undefined, font: style.font ?? 'sans-serif', size: style.size ?? 32, color: style.color ?? '#ffffff', align: style.align ?? 'center', start: seconds(l.startFrame), duration: seconds(l.frames), sourceStart: l.sourceStartSec, x: l.x, y: l.y, scale: l.scale * 100, opacity: l.opacity * 100, volume: l.volume * 100, fade: 0, fadeIn: seconds(l.fadeInFrames), fadeOut: seconds(l.fadeOutFrames), blendMode: l.blendMode ?? 'normal', source: file ? mediaUrl(project.id, file) : undefined, mediaType: l.kind === 'sound' ? 'audio/*' : source?.type === 'source.motion' ? 'motion' : source?.artifacts.metadata?.image ? 'image/*' : 'video/*', sourceDuration: source && !l.loop ? videoSourceDuration(source) : undefined, ...(l.loop ? { loop: true } : {}) };
    });
    return view;
}
export function writeAssembly(_project: FilmProject, base: WorkingCut, view: AssemblyDocument): {
    cut: TimelineDocument;
    sources: {
        id: string;
        text: string;
        font: string;
        size: number;
        color: string;
        align: 'left' | 'center' | 'right';
    }[];
} {
    const frames = (seconds: number) => secondsToFrames(seconds, base.fps);
    const cut = timelineSchema.parse({ ...base,
        sequence: view.shots.map((s, index) => ({ id: s.id, angle: s.angle, panelOrigin: s.panelOrigin, sourceId: s.takeId, shotId: s.nodeId && !_project.nodes[s.nodeId]?.filmTimelineSource ? s.nodeId : undefined, sceneId: s.sceneId, frames: Math.max(1, frames(s.duration)), sourceStartSec: s.trimStart ?? 0, volume: (s.volume ?? 100) / 100, transition: index < view.shots.length - 1 && s.transition ? { kind: s.transition.kind, frames: Math.max(1, frames(s.transition.duration)) } : undefined })),
        lanes: view.lanes.map(id => ({ id, name: view.laneNames[id] ?? id, kind: view.laneKinds[id] === 'audio' ? 'sound' : view.laneKinds[id] ?? 'overlay', volume: (view.laneVolumes[id] ?? 100) / 100, muted: view.muted.includes(id) })),
        layers: view.items.map(i => ({ id: i.id, nodeId: i.nodeId ?? i.id, kind: i.kind === 'audio' ? 'sound' : i.kind ?? 'overlay', laneId: i.lane, attachmentId: i.shotId, startFrame: Math.max(0, frames(i.start)), frames: Math.max(1, frames(i.duration)), sourceStartSec: i.sourceStart ?? 0, x: i.x, y: i.y, scale: i.scale / 100, opacity: i.opacity / 100, volume: i.volume / 100, fadeInFrames: Math.max(0, frames(i.fadeIn ?? i.fade)), fadeOutFrames: Math.max(0, frames(i.fadeOut ?? i.fade)), ...(i.kind === 'overlay' || i.kind === 'text' ? { blendMode: i.blendMode ?? 'normal' } : {}), ...(i.loop ? { loop: true } : {}) })) });
    const sources = [...new Map(view.items.filter(i => i.kind === 'text').map(i => [i.nodeId ?? i.id, { id: i.nodeId ?? i.id, text: i.text ?? '', font: i.font, size: i.size, color: i.color, align: i.align ?? 'center' as const }])).values()];
    return { cut, sources };
}
export function splitAssembly(doc: AssemblyDocument, id: string, local: number, fps: number): AssemblyDocument {
    const shot = doc.shots.find((s) => s.id === id);
    if (!shot || shot.placeholder)
        return doc;
    const at = Math.round(local * fps) / fps;
    const previous=doc.shots[doc.shots.findIndex(s=>s.id===id)-1];
    if(at <= (previous?.transition?.duration??0) || shot.duration-at <= (shot.transition?.duration??0))return doc;
    if (at < 1 / fps || shot.duration - at < 1 / fps)
        return doc;
    const rightId = crypto.randomUUID();
    const shots = doc.shots.flatMap((s) => s.id === id
        ? [
            { ...s, duration: at, transition: undefined },
            {
                ...s,
                id: rightId,
                trimStart: (s.trimStart ?? 0) + at,
                duration: s.duration - at,
            },
        ]
        : [s]);
    const items = doc.items.flatMap((item) => {
        if (item.shotId !== id)
            return [item];
        if (item.start >= at)
            return [{ ...item, shotId: rightId, start: item.start - at }];
        if (item.start + item.duration <= at)
            return [item];
        const firstDuration = at - item.start;
        return [
            {
                ...item,
                duration: firstDuration,
                fadeOut: 0,
                fadeIn: Math.min(item.fadeIn ?? item.fade, firstDuration),
            },
            {
                ...item,
                id: crypto.randomUUID(),
                shotId: rightId,
                start: 0,
                sourceStart: (item.sourceStart ?? 0) + firstDuration,
                duration: item.duration - firstDuration,
                fadeIn: 0,
                fadeOut: Math.min(item.fadeOut ?? item.fade, item.duration - firstDuration),
            },
        ];
    });
    return { ...doc, shots, items };
}
/** Keep an empty scene visible, matching the persisted cut's planned scene duration. */
export function removeAssemblyShot(doc: AssemblyDocument, id: string): AssemblyDocument {
    const shot = doc.shots.find((s) => s.id === id);
    if (!shot)
        return doc;
    const previous=doc.shots[doc.shots.findIndex(s=>s.id===id)-1];
    const others = doc.shots.filter((s) => s.id !== id).map(s=>s.id===previous?.id?{...s,transition:undefined}:s);
    if (shot.sceneId && !others.some((s) => s.sceneId === shot.sceneId)) {
        const placeholder: AssemblyShot = {
            id: `empty:${shot.sceneId}`,
            sceneId: shot.sceneId,
            scene: shot.scene,
            name: shot.scene,
            duration: shot.plannedSceneDuration ?? 5,
            plannedSceneDuration: shot.plannedSceneDuration ?? 5,
            take: 'Add a shot',
            placeholder: true,
        };
        others.splice(doc.shots.indexOf(shot), 0, placeholder);
    }
    return {
        ...doc,
        shots: others,
        items: doc.items.filter((item) => item.shotId !== id),
    };
}
