import { writingIdea } from '../domain/writing.js';
import { resolveAncestorIdea } from '../domain/idea.js';
import { refreshActiveStoryStyle } from './styleRefresh.js';
import { secondsToFrames } from '../domain/timeline.js';
import { isTakeForShot } from '../domain/videoSources.js';
import { activateCut, followActiveScript, pickTake, playTakeAt } from './filmTimeline.js';
import { switchScene } from './sceneEdits.js';
import type { FilmProject, VersionNode } from './projectService.js';
import { nanoid } from 'nanoid';
import { getDefaultPortsForType } from './graphEngine.js';
import { activePrevis, activeScenes, choiceScope, storyScript } from '../domain/activeChoices.js';
import { replacementVariant, variantFamily, variantRoot } from '../domain/variantFamilies.js';
import { captureShotTreatment, markTreatmentChanges } from './directorSequence.js';
function fail(message: string): never { throw Object.assign(new Error(message), { statusCode: 400 }); }
export function rememberVariantContext(project: FilmProject) {
    project.variantChoices ??= {};
    if (project.activeStoryId && project.activeScriptId) {
        project.variantChoices[project.activeStoryId] ??= {};
        project.variantChoices[project.activeStoryId].script = project.activeScriptId;
    }
}
/** Makes a Story and its Script active, and opens that Script's cut. */
function activateWriting(project: FilmProject, storyId: string | undefined, scriptId: string | undefined) {
    if (storyId && storyId !== project.activeStoryId) {
        project.activeStoryId = storyId;
        project.activeScriptId = storyScript(project, storyId)?.id;
        // A Story without a Script has no film yet; the last one belongs to another Story.
        if (!project.activeScriptId) project.activeWorkingCutId = project.activeSinkNodeId = undefined;
    }
    if (scriptId) project.activeScriptId = scriptId;
    rememberVariantContext(project);
    followActiveScript(project);
}

/** Connects a Story to the Look it uses, in place of the one it had. */
export function linkLook(project: FilmProject, look: VersionNode, story: VersionNode) {
    project.edges = Object.fromEntries(Object.entries(project.edges ?? {})
        .filter(([, edge]) => edge.type !== 'treatment' || edge.targetNodeId !== story.id));
    story.inputPorts = { ...getDefaultPortsForType('story').inputPorts, ...story.inputPorts };
    look.outputPorts = { ...getDefaultPortsForType('treatment').outputPorts, ...look.outputPorts };
    const id = 'edge_' + nanoid(12);
    project.edges[id] = { id, sourceNodeId: look.id, sourcePortId: 'out_treatment', targetNodeId: story.id, targetPortId: 'in_treatment', type: 'treatment' };
}

const choose = (project: FilmProject, node: VersionNode) => {
    ((project.variantChoices ??= {})[choiceScope(project)] ??= {})[variantRoot(project.nodes, node.id)] = node.id;
};

function activateScene(project: FilmProject, scene: VersionNode) {
    if (!scene.sceneId) fail('This scene has no identity.');
    const key = variantRoot(project.nodes, scene.id);
    const active = activeScenes(project, scene.parentId ?? '').find(other => variantRoot(project.nodes, other.id) === key);
    if (active?.id === scene.id) return;
    switchScene(project, active ?? scene, scene, () => choose(project, scene));
}

function activatePrevis(project: FilmProject, previs: VersionNode) {
    const scene = project.nodes[previs.parentId ?? ''];
    if (!scene || activePrevis(project, scene.id)?.id === previs.id) return;
    // Another version of the scene is playing, so the cut has nothing of this one to exchange.
    if (!activeScenes(project, scene.parentId ?? '').some(other => other.id === scene.id)) choose(project, previs);
    else switchScene(project, scene, scene, () => choose(project, previs));
}

/** The node's own branch, from its Story down to itself. */
function branchOf(project: FilmProject, node: VersionNode) {
    const branch: Partial<Record<VersionNode['stage'], VersionNode>> = {};
    const seen = new Set<string>();
    for (let current: VersionNode | undefined = node; current && !seen.has(current.id); current = project.nodes[current.parentId ?? '']) {
        seen.add(current.id);
        branch[current.stage] ??= current;
    }
    return branch;
}

/**
 * Makes a node the active one of its variants. The steps above it become active with it, and the steps below
 * follow to what was last chosen on its own branch. Nothing is generated, approved or deleted.
 */
export function activateNodeVariant(project: FilmProject, nodeId: string, options: {
    placementId?: string;
    consumerId?: string;
} = {}) {
    const node = project.nodes[nodeId];
    if (!node || node.stage === 'ideation')
        fail('The project has one Idea; edit it instead of selecting a variant.');
    rememberVariantContext(project);
    const previousStoryId = project.activeStoryId;
    const before = captureShotTreatment(project);
    if (project.timelines[nodeId]) {
        const scriptId = project.timelines[nodeId].filmScriptId;
        const script = project.nodes[scriptId ?? ''];
        if (script && scriptId !== project.activeScriptId) activateWriting(project, script.parentId ?? undefined, scriptId);
        activateCut(project, nodeId);
    }
    else if (node.stage === 'treatment') {
        const story = project.nodes[project.activeStoryId ?? ''];
        if (!story) fail('Add a story before choosing its look.');
        linkLook(project, node, story);
    }
    else if (['story', 'script', 'scene', 'previs', 'shot'].includes(node.stage) || node.stage === 'footage' && isTakeForShot(node, node.parentId ?? '')) {
        const { story, script, scene, previs, shot } = branchOf(project, node);
        activateWriting(project, story?.id, script?.id);
        if (scene) activateScene(project, scene);
        if (previs) activatePrevis(project, previs);
        if (shot && node.stage === 'footage') {
            pickTake(project, shot.id, node.id);
            if (options.placementId) playTakeAt(project, project.activeWorkingCutId!, options.placementId, node);
        }
    }
    else if (node.stage === 'footage' && project.nodes[node.parentId ?? '']?.stage === 'shot') fail('This take has no video yet.');
    else activateSource(project, node, options);
    if (project.activeStoryId !== previousStoryId) {
        const next = project.nodes[project.activeStoryId ?? ''];
        const idea = resolveAncestorIdea(project, next);
        if (idea && next?.artifacts.writingIdea) {
            // Every Story without an idea of its own was written from the one about to be replaced.
            for (const story of Object.values(project.nodes))
                if (story.stage === 'story' && !story.artifacts.writingIdea) story.artifacts.writingIdea = writingIdea(idea);
            Object.assign(idea.artifacts, next.artifacts.writingIdea);
            idea.prompt = idea.artifacts.pitch ?? '';
            delete next.artifacts.writingIdea;
        }
        refreshActiveStoryStyle(project);
    }
    rememberVariantContext(project);
    markTreatmentChanges(project, before);
}

/** Sounds, media and other sources: the placements or the node that use one of the family use this one. */
function activateSource(project: FilmProject, node: VersionNode, options: { placementId?: string; consumerId?: string }) {
    const ids = new Set(variantFamily(project.nodes, node.id).map(n => n.id));
    const timelineId = options.consumerId ?? project.activeWorkingCutId, doc = project.timelines[timelineId ?? ''];
    if (node.stage === 'footage' && doc) {
        const matches = doc.sequence.filter(c => ids.has(c.sourceId ?? '') && (!options.placementId || c.id === options.placementId));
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
    else if (doc) {
        for (const l of doc.layers)
            if (ids.has(l.nodeId) && (!options.placementId || l.id === options.placementId))
                l.nodeId = node.id;
    }
    else if (options.consumerId) {
        if (!project.nodes[options.consumerId])
            fail('Choose an existing consumer.');
        for (const edge of Object.values(project.edges ?? {}))
            if (ids.has(edge.sourceNodeId) && edge.targetNodeId === options.consumerId) {
                edge.sourceNodeId = node.id;
                project.nodes[options.consumerId].isStale = true;
                project.nodes[options.consumerId].staleReason = 'A selected source Variant changed. Review the planning.';
            }
    }
    ((project.variantChoices ??= {})[timelineId ?? choiceScope(project)] ??= {})[variantRoot(project.nodes, node.id)] = node.id;
}

/**
 * Before nodes are deleted: the Story or Script in use, and every Scene or Previs a cut plays, gives way to one that
 * stays, so that one's own later steps and edit come back.
 */
export function leaveDeletedVariants(project: FilmProject, removed: ReadonlySet<string>) {
    const writing = [project.activeStoryId, project.activeScriptId].find(id => id && removed.has(id));
    const next = writing && replacementVariant(project.nodes, writing, removed);
    if (next) activateNodeVariant(project, next.id);
    for (const edge of Object.values(project.edges ?? {})) {
        const story = edge.type === 'treatment' && removed.has(edge.sourceNodeId) && !removed.has(edge.targetNodeId) ? project.nodes[edge.targetNodeId] : undefined;
        const look = story && replacementVariant(project.nodes, edge.sourceNodeId, removed);
        if (look) linkLook(project, look, story);
    }
    const open = { cut: project.activeWorkingCutId, script: project.activeScriptId };
    const nodes = Object.values(project.nodes);
    const going = nodes.filter(node => removed.has(node.id) && (node.stage === 'scene' || node.stage === 'previs' && !removed.has(node.parentId ?? '')));
    // The Script's own choice goes last: a cut without one follows it, and would look as if it had already switched.
    for (const cutId of [...Object.keys(project.timelines), undefined]) {
        if (cutId && removed.has(cutId)) continue;
        project.activeWorkingCutId = cutId;
        for (const node of going) {
            const stays = replacementVariant(project.nodes, node.id, removed);
            const scriptId = node.stage === 'scene' ? node.parentId : project.nodes[node.parentId ?? '']?.parentId;
            if (!stays || !scriptId || removed.has(scriptId) || (cutId && project.timelines[cutId].filmScriptId !== scriptId)) continue;
            project.activeScriptId = scriptId;
            const active = node.stage === 'scene' ? activeScenes(project, scriptId).some(scene => scene.id === node.id)
                : activePrevis(project, node.parentId!)?.id === node.id;
            if (active && node.stage === 'scene') activateScene(project, stays);
            else if (active) activatePrevis(project, stays);
        }
    }
    project.activeWorkingCutId = open.cut;
    project.activeScriptId = open.script;
}
