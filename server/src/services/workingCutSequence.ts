import { supportsVideoSource, videoSourceDuration } from '../domain/videoSources.js';
import { z } from 'zod';
import { emptyTimeline, timelineSchema, timelineIssues, framesToSeconds, timelineFrames, type TimelineDocument } from '../domain/timeline.js';
import type { FilmProject } from './projectService.js';
export const workingCutSchema = timelineSchema;
export const workingCutSequenceSchema = z.record(timelineSchema);
export type WorkingCut = TimelineDocument;
export interface WorkingCutIssue {
    cutId?: string;
    sceneId?: string;
    shotId?: string;
    nodeId?: string;
    message: string;
}
export function validateWorkingCutSequence(project: FilmProject, timelines: Record<string, TimelineDocument>): WorkingCutIssue[] {
    const issues: WorkingCutIssue[] = [];
    for (const [cutId, doc] of Object.entries(timelines)) {
        const node = project.nodes[cutId];
        if (node?.type !== `editor.${doc.kind}` || node.parentId !== null)
            issues.push({ cutId, message: 'A timeline belongs to an independent Video or Motion editor.' });
        issues.push(...timelineIssues(doc).map(message => ({ cutId, message })));
        for (const clip of doc.sequence) {
            const source = project.nodes[clip.sourceId ?? ''], shot = project.nodes[clip.shotId ?? ''];
            if (clip.shotId && (shot?.stage !== 'shot' || shot.sceneId !== clip.sceneId))
                issues.push({ cutId, message: 'Placement planning must match its Shot and Scene.' });
            if (!clip.sourceId)
                continue;
            const compatible = doc.kind === 'motion' ? source?.type === 'source.motion' : !!source && supportsVideoSource(source);
            if (!source || !compatible || (source?.type === 'assembly.overlay' && !source.artifacts.mediaUrl))
                issues.push({ cutId, nodeId: clip.sourceId, message: `Choose a compatible ${doc.kind === 'motion' ? 'Motion Take' : 'video source'}.` });
            if (source?.shotId && (source.shotId !== clip.shotId || source.sceneId !== clip.sceneId))
                issues.push({ cutId, nodeId: source.id, message: 'Choose a Take owned by this Shot.' });
            const duration = doc.kind === 'motion' ? source?.artifacts.metadata?.motion?.durationSec : source ? videoSourceDuration(source) : undefined;
            if (typeof duration === 'number' && clip.sourceStartSec + framesToSeconds(clip.frames, doc.fps) > duration + 1 / doc.fps + .00001)
                issues.push({ cutId, nodeId: source?.id, message: 'Placement trim exceeds its source duration.' });
        }
        for (const layer of doc.layers) {
            const source = project.nodes[layer.nodeId];
            const supported = layer.kind === 'text' ? source?.type === 'assembly.text' : layer.kind === 'sound' ? !!source?.artifacts.audioUrl || (source?.filmTimelineSource?.kind === 'dialogue' || source?.filmTimelineSource?.kind === 'sound') && source.filmTimelineSource.placeholder : !!(source?.artifacts.alphaOverlayUrl ?? source?.artifacts.mediaUrl) || (doc.kind === 'motion' && source?.type === 'source.motion');
            if (doc.kind === 'video' ? !!source && !supportsVideoSource(source) && source.type !== 'assembly.text' && !source.artifacts.audioUrl && !source.filmTimelineSource : source?.type?.startsWith('editor.'))
                issues.push({ cutId, nodeId: layer.nodeId, message: 'Import exported output as ordinary media instead of connecting editors.' });
            if (!supported)
                issues.push({ cutId, nodeId: layer.nodeId, message: 'Layers require compatible source content.' });
            const duration = doc.kind === 'motion' && source?.type === 'source.motion' ? source.artifacts.metadata?.motion?.durationSec : source ? videoSourceDuration(source) : undefined;
            if (layer.kind !== 'text' && typeof duration === 'number' && layer.sourceStartSec + framesToSeconds(layer.frames, doc.fps) > duration + 1 / doc.fps + .00001)
                issues.push({ cutId, nodeId: layer.nodeId, message: 'Layer trim exceeds its source duration.' });
        }
    }
    return issues;
}
export function createWorkingCutVariant(source: WorkingCut, start: 'copy' | 'empty'): WorkingCut { return start === 'copy' ? structuredClone(source) : emptyTimeline(source.kind, source.fps, source.width, source.height); }
export function removeDeletedCutReferences(project: FilmProject, nodeId: string) {
    delete project.timelines[nodeId];
    for (const doc of Object.values(project.timelines)) {
        const removed = new Set(doc.sequence.filter(c => c.shotId === nodeId || c.sourceId === nodeId).map(c => c.id));
        doc.sequence = doc.sequence.filter(c => !removed.has(c.id));
        doc.layers = doc.layers.filter(l => l.nodeId !== nodeId && (!l.attachmentId || !removed.has(l.attachmentId)));
        if (doc.sequence.length)
            delete doc.sequence.at(-1)!.transition;
    }
    if (project.activeWorkingCutId === nodeId)
        project.activeWorkingCutId = Object.keys(project.timelines).find(id => project.timelines[id].kind === 'video');
}
export function assemblyWarnings(_project: FilmProject, doc: WorkingCut): WorkingCutIssue[] {
    return doc.layers.flatMap(layer => {
        const index = layer.attachmentId ? doc.sequence.findIndex(c => c.id === layer.attachmentId) : -1;
        const available = index < 0 ? timelineFrames(doc) : doc.sequence[index].frames;
        return layer.startFrame + layer.frames > available ? [{ nodeId: layer.nodeId, message: `Layer extends beyond its ${index < 0 ? 'timeline' : 'placement'}. Adjust timing before delivery.` }] : [];
    });
}
