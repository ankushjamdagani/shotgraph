import { motionSegments } from './motionAssembly.js';
import { motionNode } from './motionSources.js';
import { motionCompositionSchema } from '../domain/motionComposition.js';
import { workingCutSequenceSchema, validateWorkingCutSequence } from './workingCutSequence.js';
import { productionSceneSchema, validateDirectorSequence } from './directorSequence.js';
import { z } from 'zod';
import { wouldCreateCycle } from './graphEngine.js';
import type { FilmProject } from './projectService.js';
const record = z.record(z.any());
export const projectSchema = z.object({
    id: z.string().min(1), name: z.string().trim().min(1), projectRoot: z.string().min(1),
    fps: z.union([z.literal(24), z.literal(25), z.literal(29.97), z.literal(30), z.literal(60)]),
    targetDurationSec: z.number().positive(), aspectRatio: z.enum(['9:16', '16:9', '1:1', '2.39:1']),
    scenes: z.array(productionSceneSchema),
    activeScriptId: z.string().optional(),
    schemaVersion: z.literal(3), edges: record, workingCutSequence: workingCutSequenceSchema, nodes: z.record(z.object({ id: z.string(), title: z.string(), stage: z.enum(['ideation', 'taste', 'story', 'script', 'scene', 'storyboard', 'shot', 'previs', 'motion', 'motion_take', 'footage', 'assets', 'voice', 'vfx', 'assembly']), parentId: z.string().nullable().optional(), artifacts: record, metadata: z.object({ createdAt: z.string(), status: z.enum(['idle', 'generating', 'ready', 'error']) }).passthrough() }).passthrough()),
}).passthrough();
export function validateProject(project: FilmProject) {
    projectSchema.parse(project);
    validateDirectorSequence(project);
    for (const node of Object.values(project.nodes)) if (node.type === 'source.motion' || node.type === 'editor.motion') { motionNode(project, node.id); motionCompositionSchema.parse(node.artifacts.metadata?.motion); if (node.type === 'editor.motion') motionSegments(project, node); }
    const error = (message: string) => { throw Object.assign(new Error(message), { statusCode: 400 }); };
    const ideas = Object.values(project.nodes).filter(n => n.stage === 'ideation');
    if (ideas.length > 1) error('A project has one Idea. Edit the existing Idea.');
    {
        const issues = validateWorkingCutSequence(project, project.workingCutSequence);
        if (issues.length) throw Object.assign(new Error(issues[0].message), { statusCode: 422, issues });
        if (project.activeWorkingCutId && !project.workingCutSequence.cuts[project.activeWorkingCutId]) error('Select an existing Video.');
    }
    if (new Set(project.scenes.map(s => s.id)).size !== project.scenes.length)
        error('Scene IDs must be unique');
    for (const [id, node] of Object.entries(project.nodes)) {
        if (node.id !== id || (node.parentId && !project.nodes[node.parentId]))
            error('Node identity or parent is invalid');
        const seen = new Set<string>();
        let current: any = node;
        while (current) {
            if (seen.has(current.id))
                error('Graph cycles are not allowed');
            seen.add(current.id);
            current = project.nodes[current.parentId];
        }
    }
    const directorStages: Record<string, string[]> = {
        story: ['ideation'],
        scene: ['script'],
        storyboard: ['scene'],
        shot: ['scene', 'storyboard'],
    };
    const accepted: NonNullable<FilmProject['edges']> = {};
    for (const [id, edge] of Object.entries(project.edges || {})) {
        const source = project.nodes[edge.sourceNodeId];
        const target = project.nodes[edge.targetNodeId];
        if (edge.id !== id || !source || !target)
            error('Edge references an unknown node');
        if (wouldCreateCycle(edge.sourceNodeId, edge.targetNodeId, accepted))
            error('Graph cycles are not allowed');
        const output = source.outputPorts?.[edge.sourcePortId];
        const input = target.inputPorts?.[edge.targetPortId];
        if (!output || !input || output.type !== input.type)
            error('Edge ports are missing or incompatible');
        if (input?.type === 'story' && directorStages[target.stage]) {
            if (!directorStages[target.stage].includes(source.stage))
                error(`A ${target.stage} accepts context from ${directorStages[target.stage].join(' or ')}.`);
            if (target.sceneId && source.sceneId && target.sceneId !== source.sceneId)
                error('This connection crosses scene ownership. Use a shared asset or take reference instead.');
        }
        if (input) {
            const samePort = Object.values(project.edges ?? {}).filter(
                (other) => other.id !== id && other.targetNodeId === edge.targetNodeId && other.targetPortId === edge.targetPortId,
            );
            if (samePort.some((other) => other.sourceNodeId === edge.sourceNodeId && other.sourcePortId === edge.sourcePortId))
                error('These ports are already connected');
            if (!input.allowMultiple && samePort.length)
                error('This input allows one connection. Remove the existing connection first.');
        }
        accepted[id] = edge;
    }
}
