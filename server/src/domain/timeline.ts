import { z } from 'zod';
import { rationalFrameRate } from './timebase.js';

export const blendModeSchema = z.enum(['normal', 'screen', 'multiply', 'additive']);
export type BlendMode = z.infer<typeof blendModeSchema>;
export const deliveryProfileSchema = z.enum(['h264_review', 'prores_422_hq']);
export type DeliveryProfile = z.infer<typeof deliveryProfileSchema>;
export const timelineColorSpaceSchema = z.enum(['rec709', 'srgb', 'rec2020']);
export type TimelineColorSpace = z.infer<typeof timelineColorSpaceSchema>;
export const transitionSchema = z.object({ kind: z.enum(['dissolve', 'fade-black']), frames: z.number().int().positive() }).strict();
export const timelineClipSchema = z.object({
    id: z.string().min(1), sourceId: z.string().min(1).optional(), shotId: z.string().min(1).optional(), sceneId: z.string().min(1).optional(),
    sourceStartSec: z.number().finite().nonnegative(), frames: z.number().int().positive(), volume: z.number().min(0).max(1).default(1), transition: transitionSchema.optional(),
    angle: z.string().min(1).optional(),
    panelOrigin: z.object({ ownerId: z.string().min(1), itemId: z.string().min(1) }).strict().optional(),
    sourceTimecode: z.string().optional(), reelName: z.string().optional(), colorSpace: z.string().optional(),
}).strict();
export const timelineLaneSchema = z.object({ id: z.string().min(1), name: z.string().trim().min(1).max(100), kind: z.enum(['sound', 'overlay', 'text']), muted: z.boolean().default(false), volume: z.number().min(0).max(1).default(1) }).strict();
export const timelineLayerSchema = z.object({
    id: z.string().min(1), nodeId: z.string().min(1), kind: z.enum(['sound', 'overlay', 'text']), laneId: z.string().min(1), attachmentId: z.string().min(1).optional(),
    startFrame: z.number().int().nonnegative(), frames: z.number().int().positive(), sourceStartSec: z.number().finite().nonnegative().default(0),
    x: z.number().finite().min(0).max(100).default(50), y: z.number().finite().min(0).max(100).default(50), scale: z.number().finite().min(.1).max(4).default(1), opacity: z.number().min(0).max(1).default(1), volume: z.number().min(0).max(1).default(1),
    fadeInFrames: z.number().int().nonnegative().default(0), fadeOutFrames: z.number().int().nonnegative().default(0),
    blendMode: blendModeSchema.optional(),
    /** Repeats the source to fill the layer (music beds). */
    loop: z.boolean().optional(),
}).strict();
export const timelineSchema = z.object({
    version: z.literal(1), fps: z.number().finite().min(1).max(120), width: z.number().int().min(16).max(4096), height: z.number().int().min(16).max(4096),
    deliveryProfile: deliveryProfileSchema.optional(),
    colorSpace: timelineColorSpaceSchema.optional(),
    filmScriptId: z.string().optional(),
    /** The take this cut plays for each Shot. */
    takes: z.record(z.string()).optional(),
    filmAlternatives: z.record(z.string()).optional(),
    filmSources: z.array(z.string()).optional(),
    filmEdited: z.array(z.string()).optional(),
    sequence: z.array(timelineClipSchema).max(1000), lanes: z.array(timelineLaneSchema), layers: z.array(timelineLayerSchema),
}).strict();
export type TimelineDocument = z.infer<typeof timelineSchema>;
export type TimelineClip = z.infer<typeof timelineClipSchema>;
export type TimelineLayer = z.infer<typeof timelineLayerSchema>;
export type TimelineTransition = z.infer<typeof transitionSchema>;
export const frameRate = (fps: number) => rationalFrameRate(fps).exactFps;
export const framesToSeconds = (frames: number, fps: number) => frames / frameRate(fps);
export const secondsToFrames = (seconds: number, fps: number) => Math.round(seconds * frameRate(fps));
export function emptyTimeline(fps = 30, width = 1280, height = 720): TimelineDocument { return { version: 1, fps, width, height, sequence: [], lanes: [], layers: [] }; }
export function clipStarts(doc: TimelineDocument) {
    let frame = 0;
    return doc.sequence.map((clip, index) => { const start = frame; frame += clip.frames - (index < doc.sequence.length - 1 ? clip.transition?.frames ?? 0 : 0); return start; });
}
export function timelineFrames(doc: TimelineDocument) { const starts = clipStarts(doc); const picture = (starts.at(-1) ?? 0) + (doc.sequence.at(-1)?.frames ?? 0); return Math.max(picture, ...doc.layers.filter(l => !l.attachmentId).map(l => l.startFrame + l.frames)); }
export function timelineIssues(doc: TimelineDocument) {
    const issues: string[] = [];
    const clipIds = new Set<string>(), layerIds = new Set<string>(), laneIds = new Set<string>();
    for (const lane of doc.lanes) {
        if (laneIds.has(lane.id))
            issues.push('Track IDs must be unique.');
        laneIds.add(lane.id);
    }
    doc.sequence.forEach((clip, index) => {
        if (clipIds.has(clip.id))
            issues.push('Placement IDs must be unique.');
        clipIds.add(clip.id);
        const next = doc.sequence[index + 1];
        if (clip.transition && (!next || clip.transition.frames >= Math.min(clip.frames, next.frames)))
            issues.push('A transition needs two adjacent placements with enough frames.');
        const incoming = index > 0 ? doc.sequence[index - 1].transition?.frames ?? 0 : 0;
        if (incoming + (clip.transition?.frames ?? 0) > clip.frames)
            issues.push('Transitions must fit inside their placement.');
    });
    for (const layer of doc.layers) {
        if (layerIds.has(layer.id))
            issues.push('Layer IDs must be unique.');
        layerIds.add(layer.id);
        const lane = doc.lanes.find(l => l.id === layer.laneId);
        if (!lane || lane.kind !== layer.kind)
            issues.push('Place content in a compatible track.');
        if (layer.attachmentId && !clipIds.has(layer.attachmentId))
            issues.push('A layer attachment must refer to a placement.');
        if (layer.fadeInFrames + layer.fadeOutFrames > layer.frames)
            issues.push('Audio fades must fit within their clip.');
    }
    return issues;
}
/** One evaluation contract for preview, capture, audio mixing and editing handoff. */
export function evaluateTimeline(doc: TimelineDocument, frame: number) {
    const starts = clipStarts(doc), f = Math.max(0, Math.min(Math.max(0, timelineFrames(doc) - 1), Math.floor(frame)));
    const clips = doc.sequence.flatMap((clip, index) => {
        const local = f - starts[index];
        if (local < 0 || local >= clip.frames)
            return [];
        let opacity = 1, gain = clip.volume;
        const outgoing = clip.transition, previous = doc.sequence[index - 1]?.transition;
        if (previous && local < previous.frames) {
            const p = local / previous.frames;
            opacity *= previous.kind === 'fade-black' ? Math.max(0, p * 2 - 1) : p;
            gain *= p;
        }
        if (outgoing && local >= clip.frames - outgoing.frames) {
            const p = (local - (clip.frames - outgoing.frames)) / outgoing.frames;
            opacity *= outgoing.kind === 'fade-black' ? Math.max(0, 1 - p * 2) : 1 - p;
            gain *= 1 - p;
        }
        return [{ ...clip, index, startFrame: starts[index], localFrame: local, time: clip.sourceStartSec + framesToSeconds(local, doc.fps), opacity, gain }];
    });
    const layers = doc.layers.flatMap(layer => {
        const lane = doc.lanes.find(l => l.id === layer.laneId);
        if (!lane || lane.muted)
            return [];
        const attached = layer.attachmentId ? doc.sequence.findIndex(c => c.id === layer.attachmentId) : -1;
        const start = (attached < 0 ? 0 : starts[attached]) + layer.startFrame, local = f - start;
        const available = attached < 0 ? timelineFrames(doc) : doc.sequence[attached].frames;
        if (local < 0 || local >= layer.frames || layer.startFrame + local >= available)
            return [];
        const fade = Math.min(1, layer.fadeInFrames ? local / layer.fadeInFrames : 1, layer.fadeOutFrames ? (layer.frames - local) / layer.fadeOutFrames : 1);
        return [{ ...layer, startFrame: start, localFrame: local, time: layer.sourceStartSec + framesToSeconds(local, doc.fps), gain: layer.volume * lane.volume * fade, opacity: layer.opacity * (layer.kind === 'sound' ? 1 : fade), z: doc.lanes.indexOf(lane) }];
    });
    return { frame: f, clips, layers };
}
/** Scene groups are a view, never the storage order. Repeated scene groups stay distinct. */
export function timelineScenes(doc: TimelineDocument) {
    const groups: {
        sceneId: string;
        shots: SceneShotView[];
    }[] = [];
    for (const clip of doc.sequence) {
        const sceneId = clip.sceneId ?? `media:${clip.id}`;
        let group = groups.at(-1);
        if (group?.sceneId !== sceneId) {
            group = { sceneId, shots: [] };
            groups.push(group);
        }
        if (clip.shotId || clip.sourceId)
            group!.shots.push({ placementId: clip.id, angle: clip.angle, panelOrigin: clip.panelOrigin, shotId: clip.shotId ?? clip.sourceId!, videoTakeId: clip.sourceId, durationSec: framesToSeconds(clip.frames, doc.fps), trimStartSec: clip.sourceStartSec, layers: doc.layers.filter(l => l.attachmentId === clip.id).map(l => layerSeconds(doc, l)), volume: clip.volume, transition: clip.transition });
    }
    return groups;
}
export interface SceneShotView {
    placementId?: string;
    angle?: string;
    panelOrigin?: TimelineClip['panelOrigin'];
    shotId: string;
    videoTakeId?: string;
    durationSec: number;
    trimStartSec: number;
    layers?: LayerSeconds[];
    volume?: number;
    transition?: TimelineTransition;
}
export interface LayerSeconds {
    id: string;
    nodeId: string;
    kind: 'sound' | 'overlay' | 'text';
    laneId?: string;
    offsetSec: number;
    durationSec: number;
    sourceStartSec?: number;
    x?: number;
    y?: number;
    scale?: number;
    opacity?: number;
    volume?: number;
    fadeInSec?: number;
    fadeOutSec?: number;
    blendMode?: BlendMode;
}
export function layerSeconds(doc: TimelineDocument, l: TimelineLayer): LayerSeconds { return { id: l.id, nodeId: l.nodeId, kind: l.kind, laneId: l.laneId, offsetSec: framesToSeconds(l.startFrame, doc.fps), durationSec: framesToSeconds(l.frames, doc.fps), sourceStartSec: l.sourceStartSec, x: l.x, y: l.y, scale: l.scale, opacity: l.opacity, volume: l.volume, fadeInSec: framesToSeconds(l.fadeInFrames, doc.fps), fadeOutSec: framesToSeconds(l.fadeOutFrames, doc.fps), blendMode: l.blendMode ?? 'normal' }; }
export function layerFrames(doc: TimelineDocument, l: LayerSeconds, attachmentId?: string): TimelineLayer { return timelineLayerSchema.parse({ id: l.id, nodeId: l.nodeId, kind: l.kind, attachmentId, laneId: l.laneId ?? l.kind, startFrame: secondsToFrames(l.offsetSec, doc.fps), frames: Math.max(1, secondsToFrames(l.durationSec, doc.fps)), sourceStartSec: l.sourceStartSec ?? 0, x: l.x, y: l.y, scale: l.scale, opacity: l.opacity, volume: l.volume, fadeInFrames: secondsToFrames(l.fadeInSec ?? 0, doc.fps), fadeOutFrames: secondsToFrames(l.fadeOutSec ?? 0, doc.fps), blendMode: l.blendMode ?? 'normal' }); }
export function replaceTimelineScenes(doc: TimelineDocument, groups: {
    sceneId: string;
    shots: SceneShotView[];
}[], plannedDuration: (id: string) => number = () => 5) {
    const global = doc.layers.filter(l => !l.attachmentId);
    const attached: TimelineLayer[] = [];
    doc.sequence = groups.flatMap((group, index) => group.shots.length ? group.shots.map(s => {
        const id = s.placementId ?? crypto.randomUUID();
        attached.push(...(s.layers ?? []).map(l => layerFrames(doc, l, id)));
        return timelineClipSchema.parse({ id, angle: s.angle, panelOrigin: s.panelOrigin, shotId: s.shotId, sceneId: group.sceneId, sourceId: s.videoTakeId, sourceStartSec: s.trimStartSec, frames: Math.max(1, secondsToFrames(s.durationSec, doc.fps)), volume: s.volume ?? 1, transition: s.transition });
    }) : [{ id: `empty:${group.sceneId}:${index}`, sceneId: group.sceneId, sourceStartSec: 0, frames: Math.max(1, secondsToFrames(plannedDuration(group.sceneId), doc.fps)), volume: 1 }]);
    for (const layer of attached)
        if (!doc.lanes.some(l => l.id === layer.laneId))
            doc.lanes.push({ id: layer.laneId, name: layer.kind === 'sound' ? 'Audio' : layer.kind === 'text' ? 'Text' : 'Overlays', kind: layer.kind, volume: 1, muted: false });
    doc.layers = [...global, ...attached];
    return doc;
}
export interface TimelineSource {
    id: string;
    kind: 'motion' | 'video' | 'image' | 'audio' | 'text' | 'pending';
    url?: string;
    audioUrl?: string;
    width?: number;
    height?: number;
    text?: string;
    font?: string;
    size?: number;
    color?: string;
    align?: string;
}

/** Output size of a timeline for a project aspect ratio (the same sizes code takes use). */
export function outputSize(aspectRatio: string): { width: number; height: number } {
  const [width, height] = aspectRatio === '9:16' ? [720, 1280] : aspectRatio === '1:1' ? [720, 720] : aspectRatio === '2.39:1' ? [1280, 536] : [1280, 720];
  return { width, height };
}

/**
 * Timelines render at the project's FPS and aspect ratio (Project settings own them). A changed FPS retimes every
 * frame count through seconds, so cuts keep their timing; source trims are already in seconds. Returns whether the
 * document changed.
 */
export function conformTimelineOutput(doc: TimelineDocument, fps: number, aspectRatio: string): boolean {
  const { width, height } = outputSize(aspectRatio);
  let changed = doc.width !== width || doc.height !== height;
  doc.width = width;
  doc.height = height;
  if (doc.fps !== fps) {
    const from = doc.fps, at = (frames: number) => secondsToFrames(framesToSeconds(frames, from), fps);
    for (const clip of doc.sequence) {
      clip.frames = Math.max(1, at(clip.frames));
      if (clip.transition) clip.transition.frames = Math.max(1, at(clip.transition.frames));
    }
    for (const layer of doc.layers) {
      layer.startFrame = at(layer.startFrame);
      layer.frames = Math.max(1, at(layer.frames));
      layer.fadeInFrames = at(layer.fadeInFrames);
      layer.fadeOutFrames = Math.min(at(layer.fadeOutFrames), layer.frames - layer.fadeInFrames);
      if (layer.fadeInFrames > layer.frames) { layer.fadeInFrames = layer.frames; layer.fadeOutFrames = 0; }
    }
    doc.fps = fps;
    changed = true;
  }
  return changed;
}
