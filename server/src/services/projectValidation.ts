import { nameAnswerSchema } from '../domain/sceneNames.js';
import { shotPlanSchema, shotKeyframesSchema } from '../domain/storyboard.js';
import { resolvePlan } from '../domain/shotPlan.js';
import { soundItemSchema } from '../domain/audio.js';
import { SUPPORTED_PROJECT_FPS } from '../domain/timebase.js';
import { continuityLedgerSchema, shotContinuitySnapshotSchema } from '../domain/continuity.js';
import { screenplayScenesSchema } from '../domain/screenplay.js';
import { creativeBriefSchema } from '../domain/creativeBrief.js';
import { motionNode } from './motionSources.js';
import { motionCompositionSchema } from '../domain/motionComposition.js';
import { projectAssetSchema } from '../domain/assets.js';
import { builtPlaceSchema } from '../domain/builtPlace.js';
import { AI_ACTION_IDS, type AiActionId } from '../domain/aiActions.js';
import { CURRENT_PROJECT_SCHEMA_VERSION } from './projectFormat.js';
import { workingCutSequenceSchema, validateWorkingCutSequence } from './workingCutSequence.js';
import { productionSceneSchema, validateDirectorSequence } from './directorSequence.js';
import path from 'node:path';
import { z } from 'zod';
import {
  MAX_TREATMENT_IMAGES,
  treatmentImageSchema,
} from '../domain/treatment.js';
import { wouldCreateCycle } from './graphEngine.js';
import { variantRoot } from '../domain/variantFamilies.js';
import type { FilmProject } from './projectService.js';
import { exportRecordSchema } from '../domain/exportRecord.js';
const record = z.record(z.any());
const aiActionModelsSchema = z.object(
    Object.fromEntries(AI_ACTION_IDS.map((id) => [id, z.string().min(1).optional()])) as Record<AiActionId, z.ZodOptional<z.ZodString>>,
).strict();
export const projectSchema = z.object({
    id: z.string().min(1), name: z.string().trim().min(1), projectRoot: z.string().min(1),
    fps: z.number().refine((v) => (SUPPORTED_PROJECT_FPS as readonly number[]).includes(v), {
        message: `FPS must be one of ${SUPPORTED_PROJECT_FPS.join(', ')}`,
    }),
    aspectRatio: z.enum(['9:16', '16:9', '1:1', '2.39:1', '4:3']),
    scenes: z.array(productionSceneSchema),
    activeScriptId: z.string().optional(),
    aiActionModels: aiActionModelsSchema.optional(),
    continuityLedger: continuityLedgerSchema.optional(),
    schemaVersion: z.literal(CURRENT_PROJECT_SCHEMA_VERSION), edges: record, timelines: workingCutSequenceSchema,
    assets: z.record(projectAssetSchema).optional(),
    ignoredNames: z.array(z.string().trim().min(1).max(80)).optional(),
    builtPlaces: z.record(builtPlaceSchema).optional(),
    exportHistory: z.array(exportRecordSchema).optional(),
    nodes: z.record(z.object({ id: z.string(), title: z.string(), stage: z.enum(['ideation', 'treatment', 'story', 'script', 'scene', 'shot', 'previs', 'footage', 'sound', 'assembly']), parentId: z.string().nullable().optional(), creativeBrief: creativeBriefSchema.optional(), continuitySnapshot: shotContinuitySnapshotSchema.optional(), artifacts: record, nameAnswers: z.array(nameAnswerSchema).optional(), metadata: z.object({ createdAt: z.string(), status: z.enum(['idle', 'generating', 'ready', 'error']) }).passthrough() }).passthrough()),
}).passthrough();
export function validateProject(project: FilmProject) {
    projectSchema.parse(project);
    validateDirectorSequence(project);
    for (const [placeId, place] of Object.entries(project.builtPlaces ?? {})) {
        if (place.id !== placeId) {
            throw Object.assign(new Error(`Built place "${placeId}" identity is invalid.`), { statusCode: 400 });
        }
    }
    for (const asset of Object.values(project.assets ?? {})) {
        if (!asset.builtPlaceId) continue;
        if (asset.category !== 'environment') {
            throw Object.assign(new Error(`Asset "${asset.name}" cannot link to a 3D place unless its category is environment.`), { statusCode: 400 });
        }
        if (!project.builtPlaces?.[asset.builtPlaceId]) {
            throw Object.assign(new Error(`Asset "${asset.name}" references missing 3D place "${asset.builtPlaceId}".`), { statusCode: 400 });
        }
    }
    for (const node of Object.values(project.nodes)) {
        if (node.soundItems) {
            if (node.stage !== 'scene') throw Object.assign(new Error('Sound items belong to a Scene.'), { statusCode: 400 });
            const ids = new Set<string>();
            for (const item of node.soundItems) {
                soundItemSchema.parse(item);
                if (ids.has(item.id) || (item.spec.selectedTakeId && !item.spec.takes.some((take) => take.id === item.spec.selectedTakeId))) {
                    throw Object.assign(new Error('Sound item identity or selected take is invalid.'), { statusCode: 400 });
                }
                ids.add(item.id);
            }
        }
        for (const plan of node.shotList ?? []) {
            if (plan.locationId && project.assets?.[plan.locationId]?.category !== 'environment') {
                throw Object.assign(new Error(`Shot "${plan.label || plan.id}" happens at a place that is not in this project.`), { statusCode: 400 });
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
        if (node.images !== undefined) {
            if (node.stage !== 'treatment') error('Images belong to a Look node.');
            const prefix = `assets/treatment/${node.id.replace(/[^a-zA-Z0-9_-]/g, '_')}/`;
            const isSafeTreatmentPath = (p: string) =>
                p.startsWith(prefix) && !p.includes('..') && !path.isAbsolute(p) && !p.includes('\\');
            const parsed = z.array(treatmentImageSchema).max(MAX_TREATMENT_IMAGES).safeParse(node.images);
            if (!parsed.success || parsed.data.some((image) => !isSafeTreatmentPath(image.path))) {
                error('Look images are invalid.');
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
            const scene = project.nodes[node.parentId ?? ''];
            if (scene?.stage !== 'scene' || (node.sceneId && node.sceneId !== scene.sceneId)) error('Previs must belong to a Scene.');
            const plans = new Set(scene?.shotList?.map(plan => plan.id));
            if (Object.keys(node.previsShots ?? {}).some(planId => !plans.has(planId)))
                error('Previs shots must belong to the Scene\'s shot plans.');
            for (const { cameras, inUse, approved, lastNumber } of Object.values(node.previsShots ?? {})) {
                const ids = new Set(cameras.map(camera => camera.id));
                if (ids.size !== cameras.length || new Set(cameras.map(camera => camera.number)).size !== cameras.length)
                    error('Every camera of a shot needs its own id and number.');
                if (cameras.some(camera => camera.number > lastNumber)) error('A camera number is higher than the last one given out.');
                if ([inUse, approved].some(id => id && !ids.has(id))) error('The camera in use and the approved one must be cameras of the shot.');
            }
        }
        if (node.stage === 'shot') {
            const resolved = resolvePlan(project, node.id);
            if (!resolved || (node.sceneId && node.sceneId !== resolved.planOwner.sceneId) || resolved.previs?.id !== node.parentId)
                return error('Every Shot must belong to a Previs and one of its shot plans.');
            const key = JSON.stringify([node.parentId, resolved.plan.id]);
            if (occupiedPlans.has(key)) error('A shot plan can have only one Shot in each Previs.');
            occupiedPlans.add(key);
        }
        if (node.stage !== 'scene') continue;
        z.array(shotPlanSchema).optional().parse(node.shotList);
        z.record(z.string().min(1)).optional().parse(node.sketchSelections);
        const ids = new Set<string>();
        for (const panel of node.shotList ?? []) {
            if (ids.has(panel.id)) error('Shot plan IDs must be unique within a scene.');
            ids.add(panel.id);
        }
    }
    const directorStages: Record<string, string[]> = {
        story: ['ideation'],
        scene: ['script'],
        previs: ['scene'],
        shot: ['previs'],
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
