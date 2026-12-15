import { effectiveTreatment } from './directorSequence.js';
import { framesToSeconds, clipStarts } from '../domain/timeline.js';
import type { FilmProject, VersionNode } from './projectService.js';
export function motionSegments(project: FilmProject, node: VersionNode) {
    const doc = project.timelines[node.id];
    if (!doc || doc.kind !== 'motion')
        throw new Error('Motion timeline not found.');
    const starts = clipStarts(doc);
    return doc.sequence.map((c, index) => ({ id: c.id, takeId: c.sourceId!, shotId: c.shotId!, sceneId: c.sceneId!, trimStartSec: c.sourceStartSec, durationSec: framesToSeconds(c.frames, doc.fps), startSec: framesToSeconds(starts[index], doc.fps) }));
}
export function motionIdentity(project: FilmProject, node: VersionNode): string {
    const doc = project.timelines[node.id];
    if (doc)
        return JSON.stringify([doc, [...new Set([...doc.sequence.flatMap(c => c.sourceId ? [c.sourceId] : []), ...doc.layers.map(l => l.nodeId)])].map(id => { const source = project.nodes[id]; return source?.type === 'source.motion' ? motionIdentity(project, source) : [id, source?.artifacts, source?.prompt]; })]);
    const plan: unknown[] = [];
    let ancestor: VersionNode | undefined = project.nodes[node.shotId ?? ''];
    while (ancestor) {
        plan.push([
            ancestor.id,
            ancestor.prompt,
            ancestor.artifacts.textContent,
            ...(ancestor.stage === 'ideation'
                ? [{ pitch: ancestor.artifacts.pitch, logLine: ancestor.artifacts.logLine, dramaticQuestion: ancestor.artifacts.dramaticQuestion, payoff: ancestor.artifacts.payoff }]
                : ancestor.stage === 'story'
                    ? [{ angle: ancestor.artifacts.angle, synopsis: ancestor.artifacts.synopsis, payoff: ancestor.artifacts.payoff, structure: ancestor.artifacts.structure }]
                    : []),
            ancestor.plannedDurationSec,
            ancestor.shotContextOverrides,
            ancestor.shotList,
            ancestor.lookShift,
        ]);
        ancestor = project.nodes[ancestor.parentId ?? ''];
    }
    return JSON.stringify([node.artifacts.metadata?.motionSourceRoot, node.artifacts.metadata?.motion, node.prompt, plan, effectiveTreatment(project, project.nodes[node.shotId!])]);
}
export function syncMotionUsage(project: FilmProject) {
    for (const id of Object.keys(project.timelines)) {
        const node = project.nodes[id];
        if (node?.artifacts.mediaUrl && node.artifacts.metadata?.renderInputIdentity !== motionIdentity(project, node)) {
            node.isStale = true;
            node.staleReason = 'The timeline or a source changed. Export again to update its output.';
        }
    }
}
