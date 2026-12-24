import { writingIdea } from '../domain/writing.js';
import { resolveAncestorIdea } from '../domain/idea.js';
import { refreshActiveStoryStyle } from './styleRefresh.js';
import { timelineScenes, replaceTimelineScenes, secondsToFrames, framesToSeconds } from '../domain/timeline.js';
import { followPrevis } from './filmTimeline.js';
import type { FilmProject } from './projectService.js';
import { activePrevis, choiceScope } from '../domain/activeChoices.js';
import { variantFamily, variantRoot } from '../domain/variantFamilies.js';
import { captureShotTreatment, markTreatmentChanges } from './directorSequence.js';
function fail(message: string): never { throw Object.assign(new Error(message), { statusCode: 400 }); }
export function rememberVariantContext(project: FilmProject) {
    project.variantChoices ??= {};
    if (project.activeStoryId && project.activeScriptId) {
        project.variantChoices[project.activeStoryId] ??= {};
        project.variantChoices[project.activeStoryId].script = project.activeScriptId;
    }
}
export function activateNodeVariant(project: FilmProject, nodeId: string, options: {
    placementId?: string;
    consumerId?: string;
} = {}) {
    const node = project.nodes[nodeId];
    if (!node || node.stage === 'ideation')
        fail('The project has one Idea; edit it instead of selecting a variant.');
    rememberVariantContext(project);
    const previousStoryId = project.activeStoryId;
    const before = captureShotTreatment(project), family = variantFamily(project.nodes, nodeId), ids = new Set(family.map(n => n.id));
    const timelineId = options.consumerId ?? project.activeWorkingCutId, doc = project.timelines[timelineId ?? ''], scope = timelineId ?? choiceScope(project), root = variantRoot(project.nodes, nodeId);
    project.variantChoices ??= {};
    project.variantChoices[scope] ??= {};
    if (node.stage === 'previs') {
        const changed = activePrevis(project, node.parentId ?? '')?.id !== node.id;
        project.variantChoices[scope][root] = node.id;
        if (changed && doc) followPrevis(project, timelineId!, node.parentId!);
        return;
    }
    let switchedShotPlacement = false;
    if (node.stage === 'story') {
        project.activeStoryId = node.id;
        const scripts = Object.values(project.nodes).filter(n => n.stage === 'script' && n.parentId === node.id);
        project.activeScriptId = (scripts.find(n => n.id === project.variantChoices?.[node.id]?.script) ?? scripts[0])?.id;
    }
    else if (node.stage === 'script') {
        project.activeScriptId = node.id;
        if (node.parentId) {
            project.activeStoryId = node.parentId;
            project.variantChoices[node.parentId] ??= {};
            project.variantChoices[node.parentId].script = node.id;
        }
    }
    else if (project.timelines[nodeId]) {
        project.activeWorkingCutId = nodeId;
        project.activeSinkNodeId = nodeId;
    }
    else if (node.stage === 'scene' && doc) {
        if (!node.sceneId)
            fail('This scene has no identity.');
        const sceneIds = new Set(family.map(n => n.sceneId)), groups = timelineScenes(doc), index = groups.findIndex(s => sceneIds.has(s.sceneId));
        if (index >= 0) {
            project.variantSceneStates ??= {};
            const states = project.variantSceneStates[timelineId!] ??= {};
            states[groups[index].sceneId] = structuredClone(groups[index]);
            groups[index] = structuredClone(states[node.sceneId] ?? { sceneId: node.sceneId, shots: [] });
            replaceTimelineScenes(doc, groups, id => project.scenes.find(s => s.id === id)?.targetDurationSec ?? 5);
        }
    }
    else if (node.stage === 'shot' && doc) {
        const matches = doc.sequence.filter(c => ids.has(c.shotId ?? '') && (!options.placementId || c.id === options.placementId));
        if (matches.length > 1)
            fail('Choose a timeline placement to switch this Shot Variant.');
        const c = matches[0];
        if (c) {
            switchedShotPlacement = true;
            project.variantShotStates ??= {};
            const states = project.variantShotStates[scope] ??= {};
            states[c.id + ':' + c.shotId] = { placementId: c.id, shotId: c.shotId!, videoTakeId: c.sourceId, durationSec: framesToSeconds(c.frames, doc.fps), trimStartSec: c.sourceStartSec };
            const saved = states[c.id + ':' + node.id];
            c.shotId = node.id;
            c.sceneId = node.sceneId;
            c.sourceId = saved?.videoTakeId;
            c.sourceStartSec = saved?.trimStartSec ?? 0;
            if (saved)
                c.frames = Math.max(1, secondsToFrames(saved.durationSec, doc.fps));
        }
    }
    else if ((node.stage === 'footage' || node.type === 'source.motion') && doc) {
        const matches = doc.sequence.filter(c => (ids.has(c.sourceId ?? '') || c.shotId === node.shotId) && (!options.placementId || c.id === options.placementId));
        if (matches.length > 1)
            fail('Choose a timeline placement before selecting its Take Variant.');
        if (matches[0]) {
            const c = matches[0], duration = node.type === 'source.motion' ? node.artifacts.metadata?.motion?.durationSec : node.artifacts.metadata?.durationSec;
            c.sourceId = node.id;
            if (typeof duration === 'number') {
                c.sourceStartSec = Math.min(c.sourceStartSec, Math.max(0, duration - 1 / doc.fps));
                c.frames = Math.max(1, Math.min(c.frames, secondsToFrames(duration - c.sourceStartSec, doc.fps)));
            }
        }
    }
    else {
        if (doc)
            for (const l of doc.layers)
                if (ids.has(l.nodeId) && (!options.placementId || l.id === options.placementId))
                    l.nodeId = node.id;
        if (options.consumerId && !doc) {
            if (!project.nodes[options.consumerId])
                fail('Choose an existing consumer.');
            for (const edge of Object.values(project.edges ?? {}))
                if (ids.has(edge.sourceNodeId) && edge.targetNodeId === options.consumerId) {
                    edge.sourceNodeId = node.id;
                    project.nodes[options.consumerId].isStale = true;
                    project.nodes[options.consumerId].staleReason = 'A selected source Variant changed. Review the planning.';
                }
        }
    }
    if (!switchedShotPlacement) project.variantChoices[scope][root] = node.id;
    if (project.activeStoryId !== previousStoryId) {
        const next = project.nodes[project.activeStoryId ?? ''];
        const previous = project.nodes[previousStoryId ?? ''];
        const idea = resolveAncestorIdea(project, next);
        if (idea && next?.artifacts.writingIdea) {
            if (previous) previous.artifacts.writingIdea = writingIdea(idea);
            Object.assign(idea.artifacts, next.artifacts.writingIdea);
            idea.prompt = idea.artifacts.pitch ?? '';
            delete next.artifacts.writingIdea;
        }
        refreshActiveStoryStyle(project);
    }
    rememberVariantContext(project);
    markTreatmentChanges(project, before);
}
