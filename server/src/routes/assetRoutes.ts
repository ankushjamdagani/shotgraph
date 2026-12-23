import { applyCastChanges, castChangeSchema } from '../domain/castChanges.js';
import { normalizeShotSubjects } from '../domain/shotSubjects.js';
import { nameConflict, uniqueNames, type NamedAsset } from '../domain/assetMentions.js';
import { treatmentPhrases } from '../domain/treatmentPrompt.js';
import { computeStyleHash } from '../domain/styleTreatment.js';
import { isDeepStrictEqual } from 'node:util';
import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { ASSET_BINDABLE_STAGES, assetAngleSchema, assetBindingSchema, assetCategorySchema, assetVariantGenerationSchema, assetVoiceProfileSchema, assetVoiceVariantSchema, buildProjectAsset, defaultAssetFraming, projectAssetSchema, setAssetDefaultVariant, type AssetVariant } from '../domain/assets.js';
import { assetReferenceUses, blocksDeletion, countAssetUses, removeFromShots } from '../domain/assetReferences.js';
import { renameAsset } from '../domain/assetRename.js';
import { markScriptScenesChanged } from '../services/scriptSceneSync.js';
import { STYLE_REFERENCE_NOTE } from '../services/storyboardFramePrompt.js';
import { treatmentReferences, resolveHierarchyChain } from '../domain/treatment.js';
import { syncDownstreamAssetStaleness } from '../services/assetStaleness.js';
import { runModelJson } from '../runners/modelRunner.js';
import { containedPath, moveToTrash } from '../services/fileSafety.js';
import { isMediaLedgerEntry, normalizeProjectPath, readLedger, recordFailedAttemptSafely, recordGenerationSafely } from '../services/generationLedger.js';
import { collectMediaReferences, hardReferences } from '../services/mediaReferences.js';
import { ImagePipelineError, persistAssetImage } from '../services/imageMediaPipeline.js';
import { emitJobChange } from '../services/jobEvents.js';
import { currentTraceId } from '../observability/trace.js';
import { resolveModelForProvider, type ImageProviderRegistry } from '../services/imageProviders.js';
import { ProjectService, type FilmProject } from '../services/projectService.js';
import type { VoiceGenerationService } from '../services/voiceGenerationService.js';
import { SkillRegistry } from '../skills/index.js';

export interface AssetRoutesDeps {
  imageRegistry: ImageProviderRegistry;
  voiceService?: VoiceGenerationService;
  resolveProjectRoot: (
    projectId?: string,
  ) => Promise<{ projectRoot: string; project?: FilmProject | null }>;
}

interface AssetJobRecord {
  id: string;
  projectId: string;
  assetId: string;
  requestId: string;
  status: 'queued' | 'running' | 'complete' | 'failed' | 'cancelled';
  error?: string;
  createdVariantIds: string[];
  updatedVariantId?: string;
  createdAt: string;
  updatedAt?: string;
  traceId?: string;
  provider?: string;
}

const activeAssetJobs = new Map<string, AssetJobRecord>();
const requestIdToJobId = new Map<string, string>();
const jobControllers = new Map<string, AbortController>();

export function listAssetJobs(projectId: string): AssetJobRecord[] {
  const result: AssetJobRecord[] = [];
  for (const job of activeAssetJobs.values()) {
    if (job.projectId === projectId) result.push(job);
  }
  return result;
}

export function cancelAssetJob(projectId: string, jobId: string): AssetJobRecord | undefined {
  const job = activeAssetJobs.get(jobId);
  if (!job || job.projectId !== projectId) return undefined;
  if (job.status !== 'queued' && job.status !== 'running') return job;
  jobControllers.get(jobId)?.abort();
  job.status = 'cancelled';
  job.updatedAt = new Date().toISOString();
  emitJobChange(projectId);
  return job;
}

const createAssetBodySchema = z
  .object({
    revision: z.number().int().nonnegative().optional(),
    name: z.string().trim().min(1).max(80).default('New Asset'),
    category: assetCategorySchema.default('character'),
    folder: z.string().trim().max(120).optional(),
    angle: assetAngleSchema.optional(),
    coreDescription: z.string().max(4000).default(''),
    negativeGuards: z.string().max(2000).optional(),
    aliases: z.array(z.string().trim().min(1).max(80)).optional(),
    tags: z.array(z.string().trim().min(1).max(60)).optional(),
    storyId: z.string().min(1).nullable().optional(),
    modelEngine: z
      .enum(['antigravity-cli', 'codex-cli', 'claude-cli', 'ollama', 'external'])
      .default('antigravity-cli'),
    modelName: z.string().trim().max(200).optional(),
    generation: assetVariantGenerationSchema.partial().optional(),
    bindToNodeId: z.string().min(1).optional(),
  })
  .strict();

const patchAssetBodySchema = z
  .object({
    revision: z.number().int().nonnegative(),
    name: z.string().trim().min(1).max(80).optional(),
    /** With `name`: also change it in script and shot text. */
    updateText: z.boolean().default(false),
    category: assetCategorySchema.optional(),
    folder: z.string().trim().max(120).nullable().optional(),
    coreDescription: z.string().max(4000).optional(),
    negativeGuards: z.string().max(2000).optional(),
    aliases: z.array(z.string().trim().min(1).max(80)).optional(),
    tags: z.array(z.string().trim().min(1).max(60)).optional(),
    storyId: z.string().min(1).nullable().optional(),
    modelEngine: z
      .enum(['antigravity-cli', 'codex-cli', 'claude-cli', 'ollama', 'external'])
      .optional(),
    modelName: z.string().trim().max(200).optional(),
    defaultVariantId: z.string().min(1).optional(),
    voiceProfile: assetVoiceProfileSchema.nullable().optional(),
    voiceVariants: z.array(assetVoiceVariantSchema).optional(),
    defaultVoiceVariantId: z.string().min(1).nullable().optional(),
    variantPatch: z
      .object({
        id: z.string().min(1),
        label: z.string().trim().min(1).max(200).optional(),
        angle: assetAngleSchema.optional(),
        promptDelta: z.string().max(2000).optional(),
        generation: assetVariantGenerationSchema.partial().extend({
          providerId: z.string().min(1).nullable().optional(),
        }).optional(),
      })
      .optional(),
  })
  .strict();

const createVariantBodySchema = z
  .object({
    revision: z.number().int().nonnegative().optional(),
    label: z.string().trim().min(1).max(200).optional(),
    angle: assetAngleSchema.optional(),
    promptDelta: z.string().max(2000).optional(),
    sourceVariantId: z.string().min(1).optional(),
    sceneNodeId: z.string().min(1).optional(),
    bindToScene: z.boolean().optional(),
  })
  .strict();

const startGenerationBodySchema = z
  .object({
    revision: z.number().int().nonnegative(),
    requestId: z.string().trim().min(1).max(200),
    variantId: z.string().min(1).optional(),
    providerId: z.string().min(1).optional(),
    modelId: z.string().min(1).nullable().optional(),
    comfyWorkflowId: z.string().trim().min(1).max(200).nullable().optional(),
    aspectRatio: z.string().min(1).optional(),
    mode: z.enum(['generate', 'refine']).default('generate'),
    outputTarget: z.enum(['variant', 'replace']).default('variant'),
    makeDefault: z.boolean().optional(),
    count: z.number().int().min(1).max(4).default(1),
    seed: z.number().int().optional(),
    additionalPrompt: z.string().max(2000).optional(),
    refinementInstruction: z.string().max(2000).optional(),
    referenceVariantId: z.string().min(1).nullable().optional(),
    variantDeltas: z
      .array(
        z.object({
          label: z.string().optional(),
          angle: assetAngleSchema.optional(),
          promptDelta: z.string(),
        }),
      )
      .optional(),
  })
  .strict();

const castBodySchema = z
  .object({ revision: z.number().int().nonnegative(), changes: z.array(castChangeSchema).min(1).max(500) })
  .strict();

const updateBindingsBodySchema = z
  .object({
    revision: z.number().int().nonnegative(),
    assetBindings: z.array(assetBindingSchema).optional(),
    excludedAssetIds: z.array(z.string().min(1)).optional(),
  })
  .strict();

/** Trash a replaced file nothing references. Ledger-recorded generations are kept until deleted from the gallery. */
async function trashIfUnshared(project: FilmProject, projectRoot: string, relPath?: string): Promise<void> {
  if (!relPath) return;
  const normalized = normalizeProjectPath(relPath);
  if (hardReferences(collectMediaReferences(project), normalized).length) return;
  if ((await readLedger(projectRoot)).some((entry) => isMediaLedgerEntry(entry) && entry.path === normalized)) return;
  await moveToTrash(containedPath(projectRoot, relPath)).catch(() => {});
}

export function resolveAssetStyleStoryNode(project: FilmProject, assetId: string) {
  const storyFromNode = (node: FilmProject['nodes'][string] | undefined) =>
    node ? resolveHierarchyChain(project, node).find((ancestor) => ancestor.stage === 'story') : undefined;

  for (const use of assetReferenceUses(project, assetId)) {
    const story = storyFromNode(use.nodeId ? project.nodes[use.nodeId] : undefined);
    if (story) return story;
  }

  for (const node of Object.values(project.nodes)) {
    const bound = node.assetBindings?.some((b) => b.assetId === assetId);
    const asScreenplayLocation = node.stage === 'script' && node.artifacts?.scenes?.some((s) => s.locationId === assetId);
    const asStoryChar = node.stage === 'story' && node.artifacts?.characters?.some((c) => c.assetId === assetId);
    if (bound || asScreenplayLocation || asStoryChar) {
      const story = storyFromNode(node);
      if (story) return story;
    }
  }

  const assetStoryId = project.assets?.[assetId]?.storyId;
  if (assetStoryId && project.nodes[assetStoryId]?.stage === 'story') {
    return project.nodes[assetStoryId];
  }

  return Object.values(project.nodes).find((n) => n.stage === 'story');
}

/** An alias must point to one asset of its kind. Answers what to tell the user, or nothing when all is well. */
function nameConflictMessage(project: FilmProject, candidate: NamedAsset): string | undefined {
  const conflict = nameConflict(project.assets ?? {}, candidate);
  return conflict && `"${conflict.alias}" already means ${conflict.name}.`;
}

export function registerAssetRoutes(server: FastifyInstance, deps: AssetRoutesDeps): void {
  server.get('/api/assets/providers', async () => {
    const providers = await deps.imageRegistry.listDescriptors();
    const preferred = providers.find(provider => provider.id === 'gemini') ?? providers[0];
    return { success: true, providers, defaultProviderId: preferred?.id, defaultModelId: preferred?.defaultModelId };
  });

  server.post('/api/projects/:id/assets', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = createAssetBodySchema.parse(req.body ?? {});
    const { project } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
    if (body.revision !== undefined && body.revision !== (project.revision ?? 0)) {
      return reply.code(409).send({ success: false, error: 'Project revision conflict.' });
    }

    const asset = buildProjectAsset({
      name: body.name,
      category: body.category,
      folder: body.folder,
      coreDescription: body.coreDescription,
      negativeGuards: body.negativeGuards,
      aliases: body.aliases && uniqueNames(body.aliases),
      tags: body.tags && uniqueNames(body.tags),
      storyId: body.storyId,
      modelEngine: body.modelEngine,
      modelName: body.modelName,
      angle: body.angle,
      generation: body.generation,
    });
    const assetId = asset.id;
    const taken = nameConflictMessage(project, asset);
    if (taken) return reply.code(400).send({ success: false, error: taken });

    project.assets = project.assets ?? {};
    project.assets[assetId] = asset;

    if (body.bindToNodeId && project.nodes[body.bindToNodeId]) {
      const target = project.nodes[body.bindToNodeId];
      if (!ASSET_BINDABLE_STAGES.has(target.stage)) {
        return reply.code(400).send({ success: false, error: `Cannot bind assets to stage "${target.stage}".` });
      }
      const existing = target.assetBindings ?? [];
      if (!existing.some((b) => b.assetId === assetId)) {
        target.assetBindings = [...existing, { assetId }];
      }
    }
    // The script may already name it, or it may make a name ambiguous.
    syncDownstreamAssetStaleness(project);

    await ProjectService.saveProject(project);
    return { success: true, asset, project };
  });

  server.patch('/api/projects/:id/assets/:assetId', async (req, reply) => {
    const { id, assetId } = req.params as { id: string; assetId: string };
    const body = patchAssetBodySchema.parse(req.body ?? {});
    const { project } = await deps.resolveProjectRoot(id);
    const asset = project?.assets?.[assetId];
    if (!project || !asset) return reply.code(404).send({ success: false, error: 'Asset not found' });
    if (body.revision !== (project.revision ?? 0)) {
      return reply.code(409).send({ success: false, error: 'Project revision conflict.' });
    }

    const aliases = body.aliases && uniqueNames(body.aliases);
    if (body.name !== undefined || aliases || body.category !== undefined) {
      const taken = nameConflictMessage(project, {
        id: assetId,
        name: body.name ?? asset.name,
        category: body.category ?? asset.category,
        aliases: aliases ?? asset.aliases,
      });
      if (taken) return reply.code(400).send({ success: false, error: taken });
    }

    const nextVariants = [...asset.variants];
    if (body.variantPatch) {
      const idx = nextVariants.findIndex((v) => v.id === body.variantPatch!.id);
      if (idx < 0) return reply.code(404).send({ success: false, error: 'Variant not found' });
      const prev = nextVariants[idx];
      const patch = body.variantPatch.generation;
      const nextProviderId = patch?.providerId === null
        ? 'gemini'
        : patch?.providerId ?? prev.generation.providerId;
      const providerChanged = patch?.providerId === null || nextProviderId !== prev.generation.providerId;
      nextVariants[idx] = {
        ...prev,
        ...(body.variantPatch.label !== undefined ? { label: body.variantPatch.label } : {}),
        ...(body.variantPatch.angle !== undefined ? { angle: body.variantPatch.angle } : {}),
        ...(body.variantPatch.promptDelta !== undefined ? { promptDelta: body.variantPatch.promptDelta } : {}),
        ...(patch ? {
          generation: {
            ...prev.generation,
            ...(providerChanged ? { modelId: null, comfyWorkflowId: null } : {}),
            ...patch,
            providerId: nextProviderId,
            ...(nextProviderId !== 'comfyui' && (providerChanged || patch.comfyWorkflowId !== undefined)
              ? { comfyWorkflowId: null } : {}),
          },
        } : {}),
      };
    }

    if (body.defaultVariantId && !nextVariants.some((v) => v.id === body.defaultVariantId)) {
      return reply.code(400).send({ success: false, error: 'Default variant does not exist on this asset.' });
    }

    const nextFolder =
      body.folder === null || body.folder === ''
        ? undefined
        : body.folder !== undefined
          ? body.folder
          : asset.folder;
    if (aliases) asset.aliases = aliases;
    if (body.name !== undefined && body.name !== asset.name) {
      markScriptScenesChanged(project, renameAsset(project, assetId, body.name, { updateText: body.updateText }));
    }
    const baseAsset = { ...asset };
    if (nextFolder === undefined) delete baseAsset.folder;
    else baseAsset.folder = nextFolder;
    if (body.voiceVariants !== undefined) {
      baseAsset.voiceVariants = body.voiceVariants;
    }
    if (body.defaultVoiceVariantId === null) {
      delete baseAsset.defaultVoiceVariantId;
    } else if (body.defaultVoiceVariantId !== undefined) {
      baseAsset.defaultVoiceVariantId = body.defaultVoiceVariantId;
    }
    if (body.voiceProfile === null) delete baseAsset.voiceProfile;
    else if (body.voiceProfile !== undefined) baseAsset.voiceProfile = body.voiceProfile;
    else if (baseAsset.voiceVariants && baseAsset.voiceVariants.length > 0) {
      const defVoice =
        baseAsset.voiceVariants.find((v) => v.id === baseAsset.defaultVoiceVariantId) ??
        baseAsset.voiceVariants[0];
      baseAsset.defaultVoiceVariantId = defVoice.id;
      baseAsset.voiceProfile = {
        settings: defVoice.settings,
        sampleText: defVoice.sampleText,
        sampleAudioUrl: defVoice.sampleAudioUrl,
        updatedAt: defVoice.updatedAt,
      };
    }

    project.assets![assetId] = projectAssetSchema.parse({
      ...baseAsset,
      ...(body.category !== undefined ? { category: body.category } : {}),
      ...(body.coreDescription !== undefined ? { coreDescription: body.coreDescription } : {}),
      ...(body.negativeGuards !== undefined ? { negativeGuards: body.negativeGuards } : {}),
      ...(body.tags !== undefined ? { tags: uniqueNames(body.tags) } : {}),
      ...(body.storyId !== undefined ? { storyId: body.storyId } : {}),
      ...(body.modelEngine !== undefined ? { modelEngine: body.modelEngine } : {}),
      ...(body.modelName !== undefined ? { modelName: body.modelName } : {}),
      variants: nextVariants,
      updatedAt: new Date().toISOString(),
    });

    if (body.category === 'environment') {
      // A place is never a shot's subject: Where says where a shot happens.
      for (const node of Object.values(project.nodes)) {
        if (node.shotList) node.shotList = normalizeShotSubjects(project, node.shotList, { drop: true });
      }
    }

    if (body.defaultVariantId !== undefined) {
      setAssetDefaultVariant(project, assetId, body.defaultVariantId);
    }

    syncDownstreamAssetStaleness(project);
    for (const node of Object.values(project.nodes)) {
      if (node.stage === 'story' && Array.isArray(node.artifacts?.characters)) {
        node.artifacts.characters = node.artifacts.characters.map((c: any) =>
          c.assetId === assetId
            ? {
                ...c,
                ...(body.name !== undefined ? { name: project.assets![assetId].name } : {}),
              }
            : c,
        );
      }
    }
    await ProjectService.saveProject(project);
    return { success: true, asset: project.assets![assetId], project };
  });

  server.delete('/api/projects/:id/assets/:assetId', async (req, reply) => {
    const { id, assetId } = req.params as { id: string; assetId: string };
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    const asset = project?.assets?.[assetId];
    if (!project || !asset) return reply.code(404).send({ success: false, error: 'Asset not found' });

    const { removeFromShots: remove } = z
      .object({ removeFromShots: z.enum(['true', 'false']).optional() })
      .parse(req.query ?? {});
    const uses = assetReferenceUses(project, assetId);
    const blocking = uses.filter(blocksDeletion);
    if (blocking.length || (uses.length && remove !== 'true')) {
      const count = countAssetUses(blocking.length ? blocking : uses);
      return reply.code(409).send({
        success: false,
        error: blocking.length
          ? `Used by ${count} script lines, scenes or shots. Reassign them first.`
          : `Shown in ${count} ${count === 1 ? 'shot' : 'shots'}.`,
        // The client treats any other 409 as a save conflict and locks the project.
        needsDecision: uses,
        canRemoveFromShots: !blocking.length,
      });
    }
    removeFromShots(project, assetId);

    const mediaToCheck = asset.variants.map((v) => v.media?.mediaUrl).filter((u): u is string => Boolean(u));
    delete project.assets![assetId];

    for (const node of Object.values(project.nodes)) {
      if (node.assetBindings?.length) {
        node.assetBindings = node.assetBindings.filter((b) => b.assetId !== assetId);
      }
      if (node.places) delete node.places[assetId];
      if (node.excludedAssetIds?.length) {
        node.excludedAssetIds = node.excludedAssetIds.filter((aid) => aid !== assetId);
      }
      if (node.stage === 'story' && Array.isArray(node.artifacts?.characters)) {
        node.artifacts.characters = node.artifacts.characters.map((c: any) =>
          c.assetId === assetId ? { name: c.name, role: c.role } : c,
        );
      }
    }

    for (const url of new Set(mediaToCheck)) {
      await trashIfUnshared(project, projectRoot, url);
    }

    syncDownstreamAssetStaleness(project);
    await ProjectService.saveProject(project);
    return { success: true, project };
  });

  server.post('/api/projects/:id/assets/:assetId/duplicate', async (req, reply) => {
    const { id, assetId } = req.params as { id: string; assetId: string };
    const body = z
      .object({
        revision: z.number().int().nonnegative().optional(),
        name: z.string().trim().min(1).max(80).optional(),
        folder: z.string().trim().max(120).nullable().optional(),
      })
      .strict()
      .parse(req.body ?? {});

    const { project } = await deps.resolveProjectRoot(id);
    const source = project?.assets?.[assetId];
    if (!project || !source) return reply.code(404).send({ success: false, error: 'Asset not found' });
    if (body.revision !== undefined && body.revision !== (project.revision ?? 0)) {
      return reply.code(409).send({ success: false, error: 'Project revision conflict.' });
    }

    const now = new Date().toISOString();
    const newAssetId = `asset_${nanoid(6)}`;
    const variantIdMap = new Map<string, string>();
    const clonedVariants: AssetVariant[] = source.variants.map((v) => {
      const nextVarId = `var_${nanoid(6)}`;
      variantIdMap.set(v.id, nextVarId);
      return {
        ...structuredClone(v),
        id: nextVarId,
        createdAt: now,
      };
    });
    const nextDefaultVariantId =
      variantIdMap.get(source.defaultVariantId) ?? clonedVariants[0].id;
    const nextFolder =
      body.folder === null ? undefined : body.folder !== undefined ? body.folder : source.folder;

    const cloned = projectAssetSchema.parse({
      ...structuredClone(source),
      id: newAssetId,
      name: body.name ?? `${source.name} (Copy)`,
      ...(nextFolder ? { folder: nextFolder } : {}),
      defaultVariantId: nextDefaultVariantId,
      variants: clonedVariants,
      createdAt: now,
      updatedAt: now,
    });
    if (!nextFolder) delete cloned.folder;
    // Other names belong to the original; two assets answering to one would link neither.
    delete cloned.aliases;

    project.assets = project.assets ?? {};
    project.assets[newAssetId] = cloned;
    syncDownstreamAssetStaleness(project);
    await ProjectService.saveProject(project);
    return { success: true, asset: cloned, project };
  });

  server.post('/api/projects/:id/asset-folders/duplicate', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = z
      .object({
        revision: z.number().int().nonnegative().optional(),
        folderPath: z.string().trim().min(1).max(120),
      })
      .strict()
      .parse(req.body ?? {});

    const { project } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
    if (body.revision !== undefined && body.revision !== (project.revision ?? 0)) {
      return reply.code(409).send({ success: false, error: 'Project revision conflict.' });
    }

    const normSource = body.folderPath
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean)
      .join('/');
    if (!normSource) {
      return reply.code(400).send({ success: false, error: 'Invalid folder path.' });
    }

    const existingFolders = new Set(
      Object.values(project.assets ?? {})
        .map((a) =>
          (a.folder ?? '')
            .split('/')
            .map((s) => s.trim())
            .filter(Boolean)
            .join('/'),
        )
        .filter(Boolean),
    );
    let targetRoot = `${normSource} (Copy)`;
    let counter = 2;
    while (existingFolders.has(targetRoot)) {
      targetRoot = `${normSource} (Copy ${counter})`;
      counter += 1;
    }

    const now = new Date().toISOString();
    const prefix = `${normSource}/`;
    const matching = Object.values(project.assets ?? {}).filter((a) => {
      const norm = (a.folder ?? '')
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean)
        .join('/');
      return norm === normSource || norm.startsWith(prefix);
    });

    project.assets = project.assets ?? {};
    for (const source of matching) {
      const norm = (source.folder ?? '')
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean)
        .join('/');
      const suffix = norm === normSource ? '' : norm.slice(normSource.length);
      const newAssetId = `asset_${nanoid(6)}`;
      const variantIdMap = new Map<string, string>();
      const clonedVariants: AssetVariant[] = source.variants.map((v) => {
        const nextVarId = `var_${nanoid(6)}`;
        variantIdMap.set(v.id, nextVarId);
        return {
          ...structuredClone(v),
          id: nextVarId,
          createdAt: now,
        };
      });
      const cloned = projectAssetSchema.parse({
        ...structuredClone(source),
        id: newAssetId,
        folder: `${targetRoot}${suffix}`,
        defaultVariantId: variantIdMap.get(source.defaultVariantId) ?? clonedVariants[0].id,
        variants: clonedVariants,
        createdAt: now,
        updatedAt: now,
      });
      project.assets[newAssetId] = cloned;
    }

    await ProjectService.saveProject(project);
    return { success: true, targetFolder: targetRoot, createdCount: matching.length, project };
  });

  server.post('/api/projects/:id/assets/:assetId/variants', async (req, reply) => {
    const { id, assetId } = req.params as { id: string; assetId: string };
    const body = createVariantBodySchema.parse(req.body ?? {});
    const { project } = await deps.resolveProjectRoot(id);
    const asset = project?.assets?.[assetId];
    if (!project || !asset) return reply.code(404).send({ success: false, error: 'Asset not found' });
    if (body.revision !== undefined && body.revision !== (project.revision ?? 0)) {
      return reply.code(409).send({ success: false, error: 'Project revision conflict.' });
    }

    const baseVariant =
      asset.variants.find((v) => v.id === (body.sourceVariantId || asset.defaultVariantId)) ?? asset.variants[0];
    const sceneNode = body.sceneNodeId ? project.nodes[body.sceneNodeId] : undefined;
    const sceneDelta = treatmentPhrases(sceneNode?.lookShift ?? {})
      .filter(({ field }) => field !== 'pace' && field !== 'avoid')
      .map(({ text }) => text).join(', ');

    const variantId = `var_${nanoid(6)}`;
    const framing = defaultAssetFraming(asset.category);
    const newVariant: AssetVariant = {
      id: variantId,
      label: body.label || (sceneNode ? `${sceneNode.title} Look` : `Variant ${asset.variants.length + 1}`),
      angle: body.angle ?? baseVariant?.angle ?? framing.angle,
      promptDelta: body.promptDelta ?? (sceneDelta || baseVariant?.promptDelta),
      generation: {
        ...baseVariant?.generation,
        aspectRatio: baseVariant?.generation?.aspectRatio ?? framing.aspectRatio,
        referenceVariantId: baseVariant?.media ? baseVariant.id : baseVariant?.generation?.referenceVariantId ?? null,
      },
      createdAt: new Date().toISOString(),
    };

    asset.variants.push(newVariant);
    asset.updatedAt = new Date().toISOString();

    if (sceneNode && body.bindToScene !== false) {
      const existing = sceneNode.assetBindings ?? [];
      const idx = existing.findIndex((b) => b.assetId === assetId);
      if (idx >= 0) existing[idx] = { assetId, variantId };
      else existing.push({ assetId, variantId });
      sceneNode.assetBindings = existing;
      syncDownstreamAssetStaleness(project);
    }

    await ProjectService.saveProject(project);
    return { success: true, variant: newVariant, asset, project };
  });

  server.delete('/api/projects/:id/assets/:assetId/variants/:variantId', async (req, reply) => {
    const { id, assetId, variantId } = req.params as { id: string; assetId: string; variantId: string };
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    const asset = project?.assets?.[assetId];
    if (!project || !asset) return reply.code(404).send({ success: false, error: 'Asset not found' });
    if (asset.variants.length <= 1) {
      return reply.code(400).send({ success: false, error: 'An asset must keep at least one variant.' });
    }
    const target = asset.variants.find((v) => v.id === variantId);
    if (!target) return reply.code(404).send({ success: false, error: 'Variant not found' });

    asset.variants = asset.variants.filter((v) => v.id !== variantId);
    if (asset.defaultVariantId === variantId) {
      asset.defaultVariantId = asset.variants[0].id;
    }
    for (const node of Object.values(project.nodes)) {
      for (const binding of node.assetBindings ?? []) {
        if (binding.assetId === assetId && binding.variantId === variantId) {
          binding.variantId = asset.defaultVariantId;
        }
      }
    }
    asset.updatedAt = new Date().toISOString();

    await trashIfUnshared(project, projectRoot, target.media?.mediaUrl);
    syncDownstreamAssetStaleness(project);
    await ProjectService.saveProject(project);
    return { success: true, asset, project };
  });

  server.post('/api/projects/:id/assets/:assetId/draft-identity', async (req, reply) => {
    const { id, assetId } = req.params as { id: string; assetId: string };
    const body = z.object({ brief: z.string().min(1).max(2000) }).strict().parse(req.body ?? {});
    const { project } = await deps.resolveProjectRoot(id);
    const asset = project?.assets?.[assetId];
    if (!project || !asset) return reply.code(404).send({ success: false, error: 'Asset not found' });

    const prompt = [
      `Draft a concise, production-ready visual identity for a ${asset.category} asset named "${asset.name}".`,
      `Brief: ${body.brief}`,
      project.styleMarkdown ? `Project Style Guide:\n${project.styleMarkdown.slice(0, 1500)}` : '',
      'Return JSON: { "coreDescription": string, "negativeGuards": string }',
    ]
      .filter(Boolean)
      .join('\n\n');

    const drafted = await runModelJson<{ coreDescription: string; negativeGuards?: string }>(
      prompt,
      asset.modelEngine,
      { model: asset.modelName },
    );
    return { success: true, drafted };
  });

  server.post('/api/projects/:id/assets/:assetId/propose-variants', async (req, reply) => {
    const { id, assetId } = req.params as { id: string; assetId: string };
    const body = z
      .object({ count: z.number().int().min(2).max(4).default(3), goal: z.string().max(1000).optional() })
      .strict()
      .parse(req.body ?? {});
    const { project } = await deps.resolveProjectRoot(id);
    const asset = project?.assets?.[assetId];
    if (!project || !asset) return reply.code(404).send({ success: false, error: 'Asset not found' });

    const prompt = [
      `Propose ${body.count} distinct visual variants for the ${asset.category} asset "${asset.name}".`,
      `Base description: ${asset.coreDescription}`,
      body.goal ? `Goal: ${body.goal}` : '',
      'Return JSON: { "variants": Array<{ "label": string, "angle": "portrait" | "three_quarter" | "full_body" | "macro_detail" | "wide_plate" | "elevation" | "custom", "promptDelta": string }> }',
    ]
      .filter(Boolean)
      .join('\n\n');

    const proposed = await runModelJson<{ variants: Array<{ label: string; angle: string; promptDelta: string }> }>(
      prompt,
      asset.modelEngine,
      { model: asset.modelName },
    );
    return { success: true, variants: proposed.variants ?? [] };
  });

  server.post(
    '/api/projects/:id/assets/:assetId/variants/:variantId/import',
    { bodyLimit: 32 * 1024 * 1024 },
    async (req, reply) => {
      const { id, assetId, variantId } = req.params as { id: string; assetId: string; variantId: string };
      const { project, projectRoot } = await deps.resolveProjectRoot(id);
      const asset = project?.assets?.[assetId];
      const variant = asset?.variants.find((v) => v.id === variantId);
      if (!project || !asset || !variant) {
        return reply.code(404).send({ success: false, error: 'Asset or variant not found' });
      }

      let bytes: Buffer;
      if (Buffer.isBuffer(req.body)) {
        bytes = req.body;
      } else {
        const parsed = z.object({ base64: z.string().min(1) }).parse(req.body);
        bytes = Buffer.from(parsed.base64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, ''), 'base64');
      }

      const oldUrl = variant.media?.mediaUrl;
      const media = await persistAssetImage({
        projectRoot,
        assetId,
        variantId,
        bytes,
        source: 'imported',
      });
      variant.media = media;
      asset.updatedAt = new Date().toISOString();

      await trashIfUnshared(project, projectRoot, oldUrl !== media.mediaUrl ? oldUrl : undefined);
      syncDownstreamAssetStaleness(project);
      await ProjectService.saveProject(project);
      return { success: true, asset, variant, project };
    },
  );

  server.post('/api/projects/:id/assets/:assetId/generations', async (req, reply) => {
    const { id, assetId } = req.params as { id: string; assetId: string };
    const body = startGenerationBodySchema.parse(req.body ?? {});
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    const asset = project?.assets?.[assetId];
    if (!project || !asset) return reply.code(404).send({ success: false, error: 'Asset not found' });
    const variant = asset.variants.find((v) => v.id === (body.variantId ?? asset.defaultVariantId));
    if (!variant) return reply.code(404).send({ success: false, error: 'Asset variant not found' });
    const dedupKey = `${id}:${assetId}:${body.requestId}`;
    const existingJobId = requestIdToJobId.get(dedupKey);
    if (existingJobId && activeAssetJobs.has(existingJobId)) {
      return { success: true, job: activeAssetJobs.get(existingJobId) };
    }

    if (body.revision !== (project.revision ?? 0)) {
      return reply.code(409).send({ success: false, error: 'Project revision conflict.' });
    }

    const targetVariant = structuredClone(variant);
    const provider = deps.imageRegistry.get(body.providerId ?? targetVariant.generation.providerId);
    const effectiveModelId = body.modelId !== undefined
      ? resolveModelForProvider(provider, body.modelId, 'explicit')
      : resolveModelForProvider(provider, targetVariant.generation.modelId, 'inherited', targetVariant.generation.providerId);
    const sameProvider = provider.id === targetVariant.generation.providerId;
    const workflowId = provider.id !== 'comfyui' ? undefined : body.comfyWorkflowId !== undefined
      ? body.comfyWorkflowId ?? undefined
      : sameProvider ? targetVariant.generation.comfyWorkflowId ?? undefined : undefined;
    if (body.mode === 'refine' && !provider.capabilities.imageToImage) {
      return reply.code(422).send({ success: false, error: 'Choose an image provider that supports reference images to refine this asset.' });
    }
    const availability = await provider.availability();
    if (availability.status !== 'ready') {
      return reply.code(503).send({ success: false, error: availability.reason || 'Image provider unavailable.' });
    }

    const jobId = `ajob_${nanoid(8)}`;
    const controller = new AbortController();
    const job: AssetJobRecord = {
      id: jobId,
      projectId: id,
      assetId,
      requestId: body.requestId,
      status: 'running',
      createdVariantIds: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      traceId: currentTraceId(),
      provider: provider.id,
    };
    activeAssetJobs.set(jobId, job);
    jobControllers.set(jobId, controller);
    requestIdToJobId.set(dedupKey, jobId);
    emitJobChange(id);

    void (async () => {
      try {
        const refPaths: string[] = [];
        if (body.mode === 'refine' && targetVariant.media?.mediaUrl) {
          refPaths.push(targetVariant.media.mediaUrl);
        } else if (provider.capabilities.imageToImage && body.referenceVariantId) {
          const refMedia = asset.variants.find((v) => v.id === body.referenceVariantId)?.media?.mediaUrl;
          if (refMedia) refPaths.push(refMedia);
        } else if (provider.capabilities.imageToImage && targetVariant.generation.referenceVariantId) {
          const refMedia = asset.variants.find((v) => v.id === targetVariant.generation.referenceVariantId)?.media?.mediaUrl;
          if (refMedia) refPaths.push(refMedia);
        }

        const styleHash = computeStyleHash(project.styleTokens);
        const compiled: any = await SkillRegistry.execute(
          'skill-asset-generator',
          {
            assetName: asset.name,
            category: asset.category,
            coreDescription: [
              asset.coreDescription,
              targetVariant.promptDelta,
              body.additionalPrompt ?? targetVariant.generation.additionalPrompt,
              body.mode === 'refine' ? body.refinementInstruction ?? targetVariant.generation.refinementInstruction : undefined,
            ]
              .filter(Boolean)
              .join('. '),
            variantLabel: targetVariant.label,
            turnaroundAngle: targetVariant.angle === 'custom' ? 'portrait' : targetVariant.angle,
            targetPlatform: 'generic',
          },
          {
            projectRoot,
            styleGuideMd: project.styleMarkdown,
            styleTokensJson: project.styleTokens,
          },
        );

        const generationSelection = {
          providerId: provider.id,
          modelId: effectiveModelId === provider.defaultModelId && !body.modelId ? null : effectiveModelId,
          comfyWorkflowId: workflowId ?? null,
        };

        let promptText = compiled.synthesizedPrompt || asset.coreDescription;
        const usingStory = resolveAssetStyleStoryNode(project, assetId);
        if (usingStory && provider.capabilities.imageToImage) {
          const maxRefs = provider.capabilities.multiReference ? 4 : 1;
          const stylePaths = treatmentReferences(project, usingStory).images
            .map((image) => image.path)
            .filter((path) => !refPaths.includes(path))
            .slice(0, Math.max(0, maxRefs - refPaths.length));
          if (stylePaths.length) {
            refPaths.push(...stylePaths);
            promptText = `${promptText} ${STYLE_REFERENCE_NOTE}`.trim();
          }
        }

        const result = await provider.generate(
          {
            projectRoot,
            assetId,
            prompt: promptText,
            negativePrompt: [asset.negativeGuards, compiled.negativeGuards].filter(Boolean).join(', '),
            modelId: effectiveModelId,
            aspectRatio: body.aspectRatio || targetVariant.generation.aspectRatio || defaultAssetFraming(asset.category).aspectRatio,
            seed: body.seed,
            count: body.count,
            workflowId,
            referenceImagePaths: refPaths,
            referenceStrength: targetVariant.generation.referenceStrength,
          },
          controller.signal,
        );

        let oldUrlToTrash: string | undefined;
        let updatedVariantId: string | undefined;
        const createdVariantIds: string[] = [];
        const latest = await ProjectService.mutateProject(projectRoot, async (latest) => {
          const latestAsset = latest.assets?.[assetId];
          if (!latestAsset) throw new Error('Asset disappeared during generation.');
          const latestVar = latestAsset.variants.find((v) => v.id === targetVariant.id);
          if (!latestVar) {
            throw new Error('The variant was deleted during generation');
          }

          const mediaUnchanged = isDeepStrictEqual(latestVar.media, targetVariant.media);
          const settingsUnchanged = isDeepStrictEqual(latestVar.generation, targetVariant.generation);
          const replaceTarget = mediaUnchanged && (
            body.outputTarget === 'replace' ||
            (body.mode === 'generate' && !targetVariant.media?.mediaUrl)
          );
          const framing = defaultAssetFraming(latestAsset.category);

          for (let idx = 0; idx < result.images.length; idx += 1) {
            const img = result.images[idx];
            if (idx === 0 && replaceTarget) {
              const oldUrl = latestVar.media?.mediaUrl;
              const media = await persistAssetImage({
                projectRoot,
                assetId,
                variantId: latestVar.id,
                bytes: img.bytes,
                source: 'generated',
                styleHash,
                providerId: result.providerId,
                modelId: result.modelId,
                jobId,
                seed: img.seed,
              });
              latestVar.media = media;
              if (settingsUnchanged) {
                latestVar.generation = { ...latestVar.generation, ...generationSelection };
              }
              updatedVariantId = latestVar.id;
              if (oldUrl && oldUrl !== media.mediaUrl) {
                oldUrlToTrash = oldUrl;
              }
            } else {
              const newVarId = `var_${nanoid(6)}`;
              const delta = body.variantDeltas?.[idx];
              const media = await persistAssetImage({
                projectRoot,
                assetId,
                variantId: newVarId,
                bytes: img.bytes,
                source: 'generated',
                styleHash,
                providerId: result.providerId,
                modelId: result.modelId,
                jobId,
                seed: img.seed,
              });
              latestAsset.variants.push({
                id: newVarId,
                label: delta?.label || `Variant ${latestAsset.variants.length + 1}`,
                angle: delta?.angle ?? targetVariant.angle ?? framing.angle,
                promptDelta: delta?.promptDelta ?? targetVariant.promptDelta,
                generation: {
                  ...targetVariant.generation,
                  aspectRatio: body.aspectRatio || targetVariant.generation.aspectRatio || framing.aspectRatio,
                  ...generationSelection,
                  ...(body.refinementInstruction ? { refinementInstruction: body.refinementInstruction } : {}),
                  referenceVariantId: targetVariant.media ? targetVariant.id : targetVariant.generation.referenceVariantId ?? null,
                },
                media,
                createdAt: new Date().toISOString(),
              });
              createdVariantIds.push(newVarId);
            }
          }

          const primaryResultVariantId = updatedVariantId ?? createdVariantIds[0];
          const hasValidDefault = Boolean(
            latestAsset.defaultVariantId &&
              latestAsset.variants.some((v) => v.id === latestAsset.defaultVariantId),
          );
          if (primaryResultVariantId && (body.makeDefault || !hasValidDefault)) {
            setAssetDefaultVariant(latest, assetId, primaryResultVariantId);
          }

          latestAsset.updatedAt = new Date().toISOString();
          syncDownstreamAssetStaleness(latest);
        });
        job.updatedVariantId = updatedVariantId;
        job.createdVariantIds = createdVariantIds;
        await trashIfUnshared(latest, projectRoot, oldUrlToTrash);
        if (controller.signal.aborted) {
          job.status = 'cancelled';
        } else {
          job.status = 'complete';
        }
      } catch (err) {
        if (controller.signal.aborted) {
          job.status = 'cancelled';
        } else {
          job.status = 'failed';
          job.error = err instanceof ImagePipelineError ? err.message : (err as Error).message;
          await recordFailedAttemptSafely(projectRoot, {
            attemptId: jobId,
            kind: 'image',
            ref: { assetId, variantId: targetVariant.id },
            traceId: job.traceId,
            provider: provider.id,
            error: job.error || 'Asset generation failed.',
            target: asset.name,
          });
        }
      } finally {
        job.updatedAt = new Date().toISOString();
        jobControllers.delete(jobId);
        emitJobChange(id);
      }
    })();

    return { success: true, job };
  });

  server.get('/api/projects/:id/assets/:assetId/generations/:jobId', async (req, reply) => {
    const { id, assetId, jobId } = req.params as { id: string; assetId: string; jobId: string };
    const job = activeAssetJobs.get(jobId);
    if (!job || job.projectId !== id || job.assetId !== assetId) {
      return reply.code(404).send({ success: false, error: 'Asset generation job not found' });
    }
    if (job.status !== 'complete') return { success: true, job };
    const { project } = await deps.resolveProjectRoot(id);
    return { success: true, job, ...(job.status === 'complete' && project ? { project } : {}) };
  });

  server.post('/api/projects/:id/nodes/:nodeId/asset-bindings', async (req, reply) => {
    const { id, nodeId } = req.params as { id: string; nodeId: string };
    const body = updateBindingsBodySchema.parse(req.body ?? {});
    const { project } = await deps.resolveProjectRoot(id);
    const node = project?.nodes[nodeId];
    if (!project || !node) return reply.code(404).send({ success: false, error: 'Node not found' });
    if (body.revision !== (project.revision ?? 0)) {
      return reply.code(409).send({ success: false, error: 'Project revision conflict.' });
    }
    if (!ASSET_BINDABLE_STAGES.has(node.stage)) {
      return reply.code(400).send({ success: false, error: `Stage "${node.stage}" cannot bind assets.` });
    }

    if (body.assetBindings !== undefined) {
      node.assetBindings = body.assetBindings.filter((b) => Boolean(project.assets?.[b.assetId]));
    }
    if (body.excludedAssetIds !== undefined) {
      node.excludedAssetIds = body.excludedAssetIds.filter((aid) => Boolean(project.assets?.[aid]));
    }

    syncDownstreamAssetStaleness(project);
    await ProjectService.saveProject(project);
    return { success: true, node, project };
  });

  server.post('/api/projects/:id/cast', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = castBodySchema.parse(req.body ?? {});
    const { project } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
    if (body.revision !== (project.revision ?? 0)) {
      return reply.code(409).send({ success: false, error: 'Project revision conflict.' });
    }
    applyCastChanges(project, body.changes);
    syncDownstreamAssetStaleness(project);
    await ProjectService.saveProject(project);
    return { success: true, project };
  });

  server.post('/api/projects/:id/assets/:assetId/voice-sample', async (req, reply) => {
    const { id, assetId } = req.params as { id: string; assetId: string };
    const body = z
      .object({
        revision: z.number().int().nonnegative().optional(),
        voiceVariantId: z.string().min(1).optional(),
        label: z.string().trim().min(1).max(120).optional(),
        sampleText: z.string().trim().min(1).max(1000).optional(),
        settings: assetVoiceProfileSchema.shape.settings.optional(),
      })
      .strict()
      .parse(req.body ?? {});

    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    const asset = project?.assets?.[assetId];
    if (!project || !asset) {
      return reply.code(404).send({ success: false, error: 'Asset not found' });
    }
    if (!deps.voiceService) {
      return reply.code(503).send({ success: false, error: 'Voice service is not configured.' });
    }

    const existingVariants = asset.voiceVariants ?? [];
    const targetVariant = body.voiceVariantId
      ? existingVariants.find((v) => v.id === body.voiceVariantId)
      : existingVariants.find((v) => v.id === asset.defaultVoiceVariantId) ?? existingVariants[0];

    const settings = body.settings ?? targetVariant?.settings ?? asset.voiceProfile?.settings;
    if (!settings) {
      return reply.code(400).send({ success: false, error: 'Configure a voice profile before auditioning.' });
    }
    const sampleText =
      body.sampleText ??
      targetVariant?.sampleText ??
      asset.voiceProfile?.sampleText ??
      `Hello, I am ${asset.name}.`;

    const result = await deps.voiceService.synthesizeInlineTake({
      projectRoot,
      transcript: sampleText,
      settings,
      targetRelPath: `assets/voice/samples/${assetId}_${nanoid(6)}.wav`,
    });
    await recordGenerationSafely(projectRoot, {
      path: result.audioUrl,
      kind: 'voiceSample',
      ref: { assetId },
      traceId: result.traceId,
      provider: settings.providerId,
    });

    const previousSample = targetVariant?.sampleAudioUrl ?? asset.voiceProfile?.sampleAudioUrl;

    if (body.voiceVariantId || existingVariants.length > 0) {
      const variantId = body.voiceVariantId ?? targetVariant?.id ?? `voice_${nanoid(6)}`;
      const nextVariants = [...existingVariants];
      const idx = nextVariants.findIndex((v) => v.id === variantId);
      const updatedVariant = {
        id: variantId,
        label: body.label ?? targetVariant?.label ?? 'Default Voice',
        settings,
        sampleText,
        sampleAudioUrl: result.audioUrl,
        createdAt: targetVariant?.createdAt ?? result.createdAt,
        updatedAt: result.createdAt,
      };
      if (idx >= 0) nextVariants[idx] = updatedVariant;
      else nextVariants.push(updatedVariant);
      asset.voiceVariants = nextVariants;
      if (!asset.defaultVoiceVariantId) asset.defaultVoiceVariantId = variantId;
    }

    const isDefaultOrSingle =
      !asset.defaultVoiceVariantId ||
      !body.voiceVariantId ||
      asset.defaultVoiceVariantId === body.voiceVariantId;
    if (isDefaultOrSingle) {
      asset.voiceProfile = {
        settings,
        sampleText,
        sampleAudioUrl: result.audioUrl,
        updatedAt: result.createdAt,
      };
    }
    asset.updatedAt = result.createdAt;
    const stillReferenced = (asset.voiceVariants ?? []).some(
      (v) => v.sampleAudioUrl === previousSample,
    );
    if (previousSample && previousSample !== result.audioUrl && !stillReferenced) {
      await trashIfUnshared(project, projectRoot, previousSample);
    }

    await ProjectService.saveProject(project, undefined, {
      historyLabel: 'Auditioned character voice',
      historyDetail: asset.name,
    });
    return { success: true, asset, audioUrl: result.audioUrl, project };
  });
}
