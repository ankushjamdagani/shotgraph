import { shotPlanSchema, shotKeyframesSchema } from '../domain/storyboard.js';
import { resolvePlan } from '../domain/shotPlan.js';
import { soundItemSchema } from '../domain/audio.js';
import { SUPPORTED_PROJECT_FPS } from '../domain/timebase.js';
import { continuityLedgerSchema, shotContinuitySnapshotSchema } from '../domain/continuity.js';
import { projectIntentSchema, screenplayScenesSchema } from '../domain/screenplay.js';
import { motionNode } from './motionSources.js';
import { motionCompositionSchema } from '../domain/motionComposition.js';
import { projectAssetSchema } from '../domain/assets.js';
import { AI_ACTION_IDS, type AiActionId } from '../domain/aiActions.js';
import { CURRENT_PROJECT_SCHEMA_VERSION } from './projectFormat.js';
import { workingCutSequenceSchema, validateWorkingCutSequence } from './workingCutSequence.js';
import { productionSceneSchema, validateDirectorSequence } from './directorSequence.js';
import path from 'node:path';
import { z } from 'zod';
import {
  MAX_APPROVED_STYLE_FRAMES,
  MAX_MOODBOARD_IMAGES,
  MAX_STYLE_FRAMES,
  moodboardImageSchema,
  styleFrameSchema,
} from '../domain/treatment.js';
import { wouldCreateCycle } from './graphEngine.js';
import { variantRoot } from '../domain/variantFamilies.js';
import type { FilmProject } from './projectService.js';
const record = z.record(z.any());
const aiActionModelsSchema = z.object(
    Object.fromEntries(AI_ACTION_IDS.map((id) => [id, z.string().min(1).optional()])) as Record<AiActionId, z.ZodOptional<z.ZodString>>,
).strict();
export const projectSchema = z.object({
    id: z.string().min(1), name: z.string().trim().min(1), projectRoot: z.string().min(1),
    fps: z.number().refine((v) => (SUPPORTED_PROJECT_FPS as readonly number[]).includes(v), {
        message: `FPS must be one of ${SUPPORTED_PROJECT_FPS.join(', ')}`,
    }),
    targetDurationSec: z.number().positive(), aspectRatio: z.enum(['9:16', '16:9', '1:1', '2.39:1', '4:3']),
    scenes: z.array(productionSceneSchema),
    activeScriptId: z.string().optional(),
    aiActionModels: aiActionModelsSchema.optional(),
    projectIntent: projectIntentSchema.optional(),
    continuityLedger: continuityLedgerSchema.optional(),
    schemaVersion: z.literal(CURRENT_PROJECT_SCHEMA_VERSION), edges: record, timelines: workingCutSequenceSchema,
    assets: z.record(projectAssetSchema).optional(),
    nodes: z.record(z.object({ id: z.string(), title: z.string(), stage: z.enum(['ideation', 'treatment', 'story', 'script', 'scene', 'shot', 'previs', 'motion', 'motion_take', 'footage', 'sound', 'vfx', 'assembly', 'export']), parentId: z.string().nullable().optional(), continuitySnapshot: shotContinuitySnapshotSchema.optional(), artifacts: record, metadata: z.object({ createdAt: z.string(), status: z.enum(['idle', 'generating', 'ready', 'error']) }).passthrough() }).passthrough()),
}).passthrough();
export function validateProject(project: FilmProject) {
    projectSchema.parse(project);
    validateDirectorSequence(project);
    for (const node of Object.values(project.nodes)) {
        if (node.soundItems) {
            if (node.stage !== 'sound') throw Object.assign(new Error('Sound items require a Sound node.'), { statusCode: 400 });
            const ids = new Set<string>();
            for (const item of node.soundItems) {
                soundItemSchema.parse(item);
                if (ids.has(item.id) || (item.spec.selectedTakeId && !item.spec.takes.some((take) => take.id === item.spec.selectedTakeId))) {
                    throw Object.assign(new Error('Sound item identity or selected take is invalid.'), { statusCode: 400 });
                }
                ids.add(item.id);
            }
        }
        if (node.type === 'source.motion') { motionNode(project, node.id); motionCompositionSchema.parse(node.artifacts.metadata?.motion); }
        if (node.stage === 'script') {
            if (node.artifacts?.audioUrl) {
                throw Object.assign(new Error('Script nodes cannot own generated audio directly. Use a Voice controller and Voice take.'), { statusCode: 400 });
            }
            if (node.outputPorts?.out_audio) {
                throw Object.assign(new Error('Script nodes cannot expose out_audio in canonical schema v5.'), { statusCode: 400 });
            }
            if (Array.isArray(node.artifacts?.scenes)) {
                const parsedScenes = screenplayScenesSchema.parse(node.artifacts.scenes);
                const assets = project.assets ?? {};
                for (const scene of parsedScenes) {
                    const sceneLabel = scene.slugline || scene.id;
                    const locationAsset = assets[scene.locationId];
                    if (!locationAsset || locationAsset.category !== 'environment') {
                        throw Object.assign(
                            new Error(`Scene "${sceneLabel}" references missing or non-environment location "${scene.locationId}".`),
                            { statusCode: 400 },
                        );
                    }
                    for (const beat of scene.elements) {
                        if (beat.kind !== 'dialogue') continue;
                        const speakerAsset = assets[beat.speakerId];
                        if (!speakerAsset || speakerAsset.category !== 'character') {
                            throw Object.assign(
                                new Error(`Scene "${sceneLabel}" dialogue beat "${beat.id}" references missing or non-character speaker "${beat.speakerId}".`),
                                { statusCode: 400 },
                            );
                        }
                    }
                }
            }
        }
        if (node.type === 'gen.voice' || node.type === 'source.voice') {
            throw Object.assign(new Error('Voice and Voice Take nodes have been removed. Voice takes live on Script dialogue lines.'), { statusCode: 400 });
        }
    }
    for (const doc of Object.values(project.timelines)) {
        for (const layer of doc.layers) {
            if (layer.kind !== 'sound') continue;
            const source = project.nodes[layer.nodeId];
            if (source && source.stage === 'script') {
                throw Object.assign(new Error('Timeline sound layers must reference immutable audio take or sound source nodes, not scripts.'), { statusCode: 422 });
            }
        }
    }
    const error = (message: string) => { throw Object.assign(new Error(message), { statusCode: 400 }); };
    {
        const issues = validateWorkingCutSequence(project, project.timelines);
        if (issues.length) throw Object.assign(new Error(issues[0].message), { statusCode: 422, issues });
        if (project.activeWorkingCutId && !project.timelines[project.activeWorkingCutId]) error('Select an existing Video.');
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
    const occupiedPlans = new Set<string>();
    const seenScriptSceneIds = new Map<string, Map<string, string>>();
    for (const node of Object.values(project.nodes)) {
        if (node.keyframes && (node.stage !== 'shot' || !shotKeyframesSchema.safeParse(node.keyframes).success))
            error('Keyframes must belong to a Shot and identify the end of each take.');
        if (node.moodboard !== undefined || node.styleFrames !== undefined) {
            if (node.stage !== 'treatment') error('Moodboard and style frames belong to a Treatment node.');
            const prefix = `assets/treatment/${node.id.replace(/[^a-zA-Z0-9_-]/g, '_')}/`;
            const isSafeTreatmentPath = (p: string) =>
                p.startsWith(prefix) && !p.includes('..') && !path.isAbsolute(p) && !p.includes('\\');
            if (node.moodboard !== undefined) {
                const parsed = z.array(moodboardImageSchema).max(MAX_MOODBOARD_IMAGES).safeParse(node.moodboard);
                if (!parsed.success || parsed.data.some((img) => !isSafeTreatmentPath(img.path))) {
                    error('Treatment moodboard is invalid.');
                }
            }
            if (node.styleFrames !== undefined) {
                const parsed = z.array(styleFrameSchema).max(MAX_STYLE_FRAMES).safeParse(node.styleFrames);
                if (!parsed.success || parsed.data.some((frame) => !isSafeTreatmentPath(frame.path))) {
                    error('Treatment style frames are invalid.');
                }
                if (parsed.success && parsed.data.filter((frame) => frame.approved).length > MAX_APPROVED_STYLE_FRAMES) {
                    error(`At most ${MAX_APPROVED_STYLE_FRAMES} style frames can be approved.`);
                }
            }
        }
        if (node.stage === 'scene' && node.parentId && project.nodes[node.parentId].stage !== 'script')
            error('A scene belongs to a script.');
        if (node.stage === 'scene' && !node.orphaned && node.parentId) {
            const parent = project.nodes[node.parentId];
            if (parent?.stage === 'script') {
                const scriptScenes = Array.isArray(parent.artifacts?.scenes) ? parent.artifacts.scenes : [];
                const scriptSceneId = node.artifacts?.scriptSceneId;
                if (typeof scriptSceneId !== 'string' || !scriptScenes.some((s: any) => s.id === scriptSceneId)) {
                    error('Every non-orphan Scene node under a Script must reference a scene in that Script.');
                } else {
                    // Variants of one Scene share its script scene; separate Scenes may not.
                    let seen = seenScriptSceneIds.get(parent.id);
                    if (!seen) {
                        seen = new Map<string, string>();
                        seenScriptSceneIds.set(parent.id, seen);
                    }
                    const family = variantRoot(project.nodes, node.id);
                    const owner = seen.get(scriptSceneId);
                    if (owner !== undefined && owner !== family) {
                        error('No two Scene nodes under a Script may share a scriptSceneId.');
                    }
                    seen.set(scriptSceneId, family);
                }
            }
        }
        if (node.stage === 'script' && Array.isArray(node.artifacts?.scenes)) {
            for (const scene of node.artifacts.scenes as { id: string }[]) {
                const owned = Object.values(project.nodes).some(other => other.stage === 'scene' && other.parentId === node.id
                    && !other.orphaned && other.artifacts?.scriptSceneId === scene.id);
                if (!owned) error('Every Script scene has a Scene node.');
            }
        }
        if (node.stage !== 'scene' && (node.shotList || node.sketchSelections)) error('Only scenes own plans.');
        if (node.stage === 'previs') {
            const resolved = resolvePlan(project.nodes, node.id);
            if (!resolved?.plan.linkedPrevisId || resolved.planOwner.id !== node.parentId ||
                (node.artifacts.metadata?.planId !== undefined && node.artifacts.metadata.planId !== resolved.plan.id) ||
                (node.sceneId && node.sceneId !== resolved.planOwner.sceneId))
                error('Previs must belong to a scene plan.');
        }
        if (node.stage === 'shot') {
            const resolved = resolvePlan(project.nodes, node.id);
            if (!resolved || (node.sceneId && node.sceneId !== resolved.planOwner.sceneId) || ![resolved.previs?.id, resolved.planOwner.id].includes(node.parentId ?? ''))
                return error('Every Shot must belong to one shot plan.');
            const key = JSON.stringify([resolved.planOwner.id, resolved.plan.id]);
            if (occupiedPlans.has(key)) error('A shot plan can own only one Shot.');
            if (resolved.plan.linkedShotId !== node.id) error('A shot plan can own only one Shot.');
            occupiedPlans.add(key);
        }
        if (node.stage !== 'scene') continue;
        z.array(shotPlanSchema).optional().parse(node.shotList);
        z.record(z.string().min(1)).optional().parse(node.sketchSelections);
        const ids = new Set<string>();
        for (const panel of node.shotList ?? []) {
            if (ids.has(panel.id)) error('Shot plan IDs must be unique within a scene.');
            ids.add(panel.id);
            for (const [stage, id] of [['shot', panel.linkedShotId], ['previs', panel.linkedPrevisId]] as const) {
                if (id === undefined) continue;
                const linked = project.nodes[id];
                const resolved = resolvePlan(project.nodes, id);
                if (linked?.stage !== stage || resolved?.planOwner !== node || resolved.plan !== panel ||
                    (linked.artifacts.metadata?.planId !== undefined && linked.artifacts.metadata.planId !== panel.id))
                    error(`The linked ${stage === 'shot' ? 'Shot' : 'Previs'} must belong to its shot plan.`);
            }
        }
    }
    const directorStages: Record<string, string[]> = {
        story: ['ideation'],
        scene: ['script'],
        previs: ['scene'],
        shot: ['previs', 'scene'],
    };
    const removedPorts: Record<string, Set<string>> = {
        previs: new Set(['out_media', 'out_spatial', 'out_code']),
        shot: new Set(['out_spatial']),
        footage: new Set(['in_spatial', 'in_animatic']),
    };
    for (const [id, edge] of Object.entries(project.edges || {})) {
        const source = project.nodes[edge.sourceNodeId];
        const target = project.nodes[edge.targetNodeId];
        if ((source && removedPorts[source.stage]?.has(edge.sourcePortId)) || (target && removedPorts[target.stage]?.has(edge.targetPortId)))
            delete project.edges![id];
    }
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
            if ((target.stage === 'shot' || target.stage === 'previs') && source.id !== target.parentId)
                error('This connection must match the owning scene or rehearsal.');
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
