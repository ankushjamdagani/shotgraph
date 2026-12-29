import { effectivePlan, reframe } from './domain/reframe.js';
import { inheritedLayout, previsAt, shotChanges, shotLayout, withPlace } from './domain/shotSet.js';
import { moveShotPlaces, normalizeShotPlaces } from './services/shotPlace.js';
import { normalizeShotSubjects } from './domain/shotSubjects.js';
import { adoptRehearsal, createShot } from './services/shotCreation.js';
import { AI_ACTIONS, aiActionIdSchema } from './domain/aiActions.js';
import { createDefaultAiModelCatalogSources, getAiModelCatalog } from './services/aiModelCatalog.js';
import { generatedAgainst } from './domain/shotBundleReadiness.js';
import { shotApprovalState } from './services/frameFreshness.js';
import { registerShotKeyframeRoutes } from './routes/shotKeyframeRoutes.js';
import { plansWithShots, shotInPrevis } from './domain/activeChoices.js';
import { planById, resolvePlan } from './domain/shotPlan.js';
import { cameraBodySchema } from './domain/cameraPackage.js';
import { stableStringify } from './domain/shotBundle.js';
import { initTracing, langfuseTarget } from './observability/otel.js';
import { reconcilePending, stopEvalSyncTimer } from './observability/evalDataset.js';
import { scheduleObservabilityMaintenance, stopObservabilityMaintenance } from './observability/storeMaintenance.js';
import { registerTracing } from './observability/fastifyTracing.js';
import { loggerOptions } from './observability/logger.js';
import { ATTR, bindProject, cancelledError, currentTraceId, recordError, recordEvent, recordInput, recordPrompt, setAttrs, withSpan } from './observability/trace.js';
import { TRACE_ID_PATTERN } from './domain/traceId.js';
import { appliedDraftsSchema, applyNodeSaveAttribution, resolveAppliedDraftEntries, stampTrace } from './observability/lineage.js';
import { generateDraftWithLineage } from './observability/draftLineage.js';
import { listTraces, loadTrace } from './observability/traceStore.js';
import { shotVideoProvider, type ShotVideoProvider } from './services/shotVideoProviders.js';
import { shotGenerationBrief } from './services/shotGenerationBrief.js';
import { SUPPORTED_PROJECT_FPS, rationalFrameRate } from './domain/timebase.js';
import {
  actionAlignmentSchema, actionMarkSchema, alignedSourceStart, invalidActionMarks, resolveGeneratedActionMarks, sortActionMarks,
} from './domain/generationTiming.js';
import {
  compileScriptAction,
  compileScriptDialogue,
  DIALOGUE_CHANNELS,
  ensureUniqueScreenplayElementIds,
  projectIntentSchema,
  sceneSettingSchema,
  scriptActionBeatSchema,
  scriptCueBeatSchema,
  scriptSilenceBeatSchema,
} from './domain/screenplay.js';
import {
  applyStoryCastChoices,
  bindScreenplayAssets,
  formatAmbiguousAssetError,
  formatSlugline,
  resolveStoryCastProposals,
} from './domain/assetReferences.js';
import { ideaAnswers, ideaFieldsSchema, ideaInputSchema } from './domain/idea.js';
import { storyStructureSchema, storyText } from './domain/story.js';
import { currentStorySchema, storyDirectionsPrompt } from './domain/storySuggestions.js';
import { shotContinuitySnapshotSchema } from './domain/continuity.js';
import { evaluateProjectReadiness } from './domain/readiness.js';
import { SHOT_TYPES } from './domain/creativePlan.js';
import { evaluateVideoDelivery } from './domain/timelineSummary.js';
import { availableVideoSource, classifyTimelineSource, hasVideoMedia, videoSourceDuration } from './domain/videoSources.js';
import { validateTimelineSource } from './services/renderedVideoSource.js';
import { promptReferences } from './services/promptReferences.js';
import { resolveNodeAssets, shotPlaceId } from './domain/assets.js';
import { placeFiles } from './domain/builtPlace.js';
import type { PlacePlanStoredData } from './domain/placePlan.js';
import { stageShotInPlace, shotsInCut } from './domain/placeStaging.js';
import { syncDownstreamAssetStaleness } from './services/assetStaleness.js';
import { createRuntimeImageRegistry } from './services/imageProviders.js';
import { registerAssetRoutes } from './routes/assetRoutes.js';
import { registerBuiltPlaceRoutes } from './routes/builtPlaceRoutes.js';
import { resolveActiveSoundTake } from './domain/audio.js';
import { registerSoundRoutes } from './routes/soundRoutes.js';
import { registerTimelineTimingRoutes } from './routes/timelineTimingRoutes.js';
import { registerTimelineMusicRoutes } from './routes/timelineMusicRoutes.js';
import { registerExportRoutes } from './routes/exportRoutes.js';
import { registerWritingPartnerRoutes } from './routes/writingPartnerRoutes.js';
import { recordExport } from './services/exportHistory.js';
import { deliveryProfileSchema, timelineColorSpaceSchema } from './domain/timeline.js';
import { registerTimelineAngleRoutes } from './routes/timelineAngleRoutes.js';
import { registerStoryboardRoutes } from './routes/storyboardRoutes.js';
import { generationBudget, generationFailure, skillGenerationTask } from './services/generationPolicy.js';
import { effectiveShotAspectRatio } from './domain/aspectRatio.js';
import { attachSkillResult } from './services/skillAttachment.js';
import {prepareTimeline,renderTimeline,timelinePreviewUrl,exportTimelineSources,shutdownTimelineRuntime} from './services/timelineRuntime.js';
import {timelineScenes,timelineFrames,replaceTimelineScenes,secondsToFrames,framesToSeconds,layerFrames} from './domain/timeline.js';
import { motionIdentity } from './services/motionAssembly.js';
import { defaultMotionComposition, motionCompositionSchema } from './domain/motionComposition.js';
import { motionNode, motionRoot, motionDescription, importMotionSource, updateMotionSource, writeMotionSource } from './services/motionSources.js';
import { recordGenerationSafely } from './services/generationLedger.js';
import { schedulePruneProjectCaches } from './services/cachePruning.js';
import { invalidateProjectStorage } from './services/projectStorage.js';
import { registerGenerationRoutes } from './routes/generationRoutes.js';
import { registerMonitoringRoutes } from './routes/monitoringRoutes.js';
import { createMonitoringServices } from './observability/monitoringServices.js';
import { validateGeneratedMotion, currentMotionJob, motionPreviewUrl, cancelMotionJob, startMotionJob, prepareMotion, renderMotion, shutdownMotionRuntime } from './services/motionRuntime.js';
import { resolveShotPrevisSeed } from './services/motionPrevisSeed.js';
import { buildMotionGenerationPrompt } from './skills/motion/threejsKnowledge.js';
import { initializeVariantIdentity } from './domain/variantFamilies.js';
import { activateNodeVariant, rememberVariantContext } from './services/nodeVariants.js';
import { materializeAssemblyLayer, materializeSlate } from './services/assemblyDelivery.js';
import { createCutVersion, deleteCutVersion, openFilmTimeline, pickTake, playTakeAt } from './services/filmTimeline.js';
import { applyAssemblySources, createAssemblyNode, textSourceSchema } from './services/assembly.js';
import { assemblyWarnings } from './services/workingCutSequence.js';
import { previewProjectHistory, restoreProjectHistory } from './services/projectHistoryActions.js';
import { listProjectHistory, currentHistoryEntryId } from './services/projectHistory.js';
import { saveProjectPoint } from './services/projectSavePoints.js';
import { planShotTypeForCamera, REHEARSAL_MOVES, rehearsalPanelAspectRatio, seedPrevisShot } from './domain/rehearsalIntent.js';
import { currentGenerationRehearsal, rehearsalAction, rehearsalCameraWords, resolveRehearsalContext } from './services/rehearsalContext.js';
import { DEFAULT_PREVIS_DETAIL, PREVIS_DETAIL_LEVELS } from './domain/previsDetail.js';
import { previsLayoutSchema, sceneStageSchema, validatePrevisAgainstSpec } from './services/previsLayout.js';
import { effectiveOptics, planPrevisCamera, plannedDirections, previsHoldsScreenDirection } from './domain/previs/camera.js';
import { shotSpecFromPanel } from './domain/shotSpec.js';
import { registerShotRoutes } from './routes/shotRoutes.js';
import { recordTakeFirstFrameCheck } from './services/firstFrameCheck.js';
import { buildAndStoreShotBundle } from './services/shotBundleBuilder.js';
import {
  applyPrevisBlocking,
  ensurePrevisShot,
  ensureScenePrevis,
  generatePrevisLayout,
  getActivePrevisBatchJob,
  getPrevisBatchJob,
  startPrevisBatchJob,
} from './services/previsBatch.js';
import { sceneFactsForPlanner, startShotPlanBatch } from './services/shotPlanBatch.js';
import { shotsForTakes, startTakeBatch, usualTakeSec } from './services/takeBatch.js';
import { applyGraphDeletion, previewGraphDeletion, trashGraphDeletionMedia } from './services/graphDeletion.js';
import { workingCutSchema } from './services/workingCutSequence.js';
import { managedComfyStatus, runManagedComfy, shutdownManagedComfy, stopManagedComfy } from './services/managedComfy.js';
import { connectComfyProvider, getAIProviders } from './services/aiProviders.js';
import { getProviderPreferences, patchProviderPreferences, providerPreferencePatch, requireProviderAccess } from './services/providerPreferences.js';
import { getMediaJob, mediaGenerationPlan, resolveNodeCreativePlan, inspectMediaJob, listMediaJobs, requestJobCancellation, latestMediaJob, listWorkflows, saveWorkflow, startMediaJob, workflowSchema } from './services/comfyWorkflows.js';
import { onJobChange } from './services/jobEvents.js';
import { cancelProjectJob, listProjectJobs } from './services/projectJobs.js';
import { describeCutEdit, describeNodeEdit, describeScriptEdit } from './domain/editLabels.js';
import { asStep } from './services/projectUndo.js';
import { UNDO_ROUTE, registerUndoRoutes } from './routes/undoRoutes.js';
import { creativeBriefSchema, effectiveBrief, targetRuntimeSec } from './domain/creativeBrief.js';
import { HAZE_LEVELS, lookFieldsSchema, treatmentFieldsSchema } from './domain/treatment.js';
import { keepCamera, sceneChangeReach, rehearsalCameraDefaults, rehearsalDuration } from './domain/shotRehearsal.js';
import { mergeAndNormalizePlans, shotPlanSchema, shotViewpointSubject } from './domain/storyboard.js';
import { lightRigSchema, sceneNodeArtifactsSchema } from './domain/scene.js';
import { activeCutLayers, captureShotTreatment, markTreatmentChanges, effectiveTreatment, placeDirectorChild, resolveVideoSequence, sceneShotSchema } from './services/directorSequence.js';
import { applyNodePositions, nodePositionsBodySchema, projectPatchBodySchema } from './services/projectPatch.js';
import { getDefaultPortsForType } from './services/graphEngine.js';
import { ComfyClient } from './services/comfyClient.js';
import { homedir } from 'node:os';
import { GenerationCache } from './services/generationCache.js';
import { defaultLanguageEngine, runModelJson } from './runners/modelRunner.js';
import { listOllamaModels, resolveOllamaModel } from './runners/ollamaRunner.js';
import { buildDebugBundle } from './observability/debugBundle.js';
import { lineageQuerySchema, lineageWithGeneration } from './observability/lineageAtGeneration.js';
import { readRatingsSnapshot, ratingInputSchema, ratingValueSchema } from './observability/ratingLog.js';
import { recordRating } from './observability/ratings.js';
import { langfuseTraceUrlTemplate } from './observability/traceLinks.js';
import { testModelConnection } from './services/modelConnection.js';
import { importMedia, probeMedia } from './services/mediaService.js';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { containedPath } from './services/fileSafety.js';
import { resolveProjectMedia } from './services/mediaServe.js';
import { acquireServerLock } from './services/serverLock.js';
import Fastify, { LogController, type FastifyReply, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import * as path from 'path';
import * as fs from 'fs/promises';
import chokidar, { FSWatcher } from 'chokidar';
import { nanoid } from 'nanoid';
import {
  initializeSkills,
  SkillRegistry,
  CREATIVE_SKILLS_CATALOG,
  enrichPromptWithCreativeSkills,
  spotEarshotAudioPlan,
} from './skills/index.js';
import { pathFrames } from './domain/previs/camera.js';
import { ProjectService, moodOf, projectEvents, FilmProject, type PrevisShot } from './services/projectService.js';
import { ProjectRegistry, GlobalStylePreset } from './services/projectRegistry.js';
import {
  preferredDialogueTake,
  resolvePlaceableAudioNode,
} from './domain/voice.js';
import { assertTreatmentPatchStage, registerTreatmentRoutes } from './routes/treatmentRoutes.js';
import { registerVoiceRoutes } from './routes/voiceRoutes.js';
import { VoiceGenerationService } from './services/voiceGenerationService.js';
import { createRuntimeVoiceRegistry } from './services/voiceProviders.js';
import { ElevenLabsVoiceProvider } from './services/elevenLabsVoiceProvider.js';
import { refreshActiveStoryStyle } from './services/styleRefresh.js';
import { computeStyleHash, deriveTreatment, presetForTreatment } from './domain/styleTreatment.js';
import { BlenderBridge } from './bridges/blenderBridge.js';
import { AGUIServerMessage } from './protocol/aguiEvents.js';
import { DEFAULT_HOST, registerStudioAccess, remoteAccessEnabled, sessionCookieName } from './security/studioAccess.js';

const PORT = Number(process.env.PORT || 3030);
const HOST = process.env.HOST || DEFAULT_HOST;
const DEFAULT_WORKSPACE_ROOT = process.cwd();

// Initialize all atomic skills & central project registry
initializeSkills();
await ProjectRegistry.initialize();

const tracing = initTracing();
// Request lines come from the tracing hooks (with trace ids), so Fastify's own request logs stay off.
const server = Fastify({ logger: loggerOptions, logController: new LogController({ disableRequestLogging: true }) });
registerTracing(server, {
  resolveProjectRoot: async id => (await ProjectRegistry.getProjectEntry(id))?.path,
  resolveProjectDraft: root => ProjectService.readProjectDraftId(root),
});

const sessionToken = randomBytes(32).toString('hex');

function planningAncestorIds(project: FilmProject, node: { parentId?: string | null }) {
  const ids: string[] = [];
  for (let current = project.nodes[node.parentId ?? '']; current && ids.length < 50; current = project.nodes[current.parentId ?? '']) ids.push(current.id);
  return ids;
}
const allowedOrigins = new Set((process.env.STUDIO_ORIGINS || 'http://localhost:3000,http://127.0.0.1:3000,http://localhost:3030,http://127.0.0.1:3030').split(','));
if (process.env.VERCEL_URL) {
  allowedOrigins.add(`https://${process.env.VERCEL_URL}`);
  allowedOrigins.add(`http://${process.env.VERCEL_URL}`);
}
if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
  allowedOrigins.add(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
}

// Exact origins only: a wildcard such as any *.vercel.app page would let other sites read the session token.
function isOriginAllowed(origin?: string): boolean {
  return !origin || allowedOrigins.has(origin);
}

await server.register(cors, { origin: (origin, callback) => callback(null, isOriginAllowed(origin)), exposedHeaders: ['x-trace-id'] });
const remoteAccess = remoteAccessEnabled(process.env);
registerStudioAccess(server, { token: sessionToken, cookieName: sessionCookieName(PORT), remoteAccess, isOriginAllowed });
server.addHook('preHandler', async (req, reply) => {
 const expected=req.headers['x-project-revision'];
 if(expected===undefined || !['POST','PATCH','DELETE','PUT'].includes(req.method))return;
 // Routes that check their own target for concurrent edits instead of the whole-project revision.
 // previs-layout and frame starts only read the project (a frame job carries its own panel snapshot for staleness),
 // so a stale revision cannot clobber anything; background frame jobs bump the revision constantly.
 // Generation deletes re-check references inside the project lock.
 // Removing a project takes the whole folder, whatever its revision, and must work when project.json is missing or unreadable.
 if(['/api/projects/:id/nodes/:nodeId/previs-blocking','/api/projects/:id/nodes/:nodeId/previs-layout','/api/projects/:id/nodes/:nodeId/plans/:planId/frames','/api/projects/:id/nodes/:previsId/shots/:planId/move-clips/frames','/api/projects/:id/nodes/:previsId/shots/:planId/move-clips/encode','/api/projects/:id/ratings','/api/projects/:id/generations','/api/projects/:id/remove',UNDO_ROUTE].includes(req.routeOptions.url??''))return;
 const id=(req.params as any)?.id || (req.body as any)?.projectId;
 if(!id)return;
 const entry=await ProjectRegistry.getProjectEntry(id);if(!entry)return;
 const project=await ProjectService.loadProject(entry.path);
 if(Number(expected)!==(project.revision||0))return reply.code(409).send({success:false,error:'Project changed in another session. Reload before trying again.'});
});
server.setErrorHandler((error: any, request, reply) => {
  const status = error instanceof z.ZodError ? 400 : error.statusCode || 500;
  const traceId = currentTraceId();
  recordError(error, request.studioSpan);
  if (status >= 500) request.log.error({ err: error, route: request.routeOptions?.url }, 'request failed');
  else request.log.warn({ status, route: request.routeOptions?.url, message: error.message }, 'request rejected');
  reply.code(status).send({ success: false, error: error instanceof z.ZodError ? error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ') : error.message, ...(traceId ? { traceId } : {}) });
});
await server.register(websocket);

// Dynamic static media serving for projects
await server.register(fastifyStatic, {
  root: DEFAULT_WORKSPACE_ROOT,
  prefix: '/media/',
  serve: false,
  decorateReply: true,
});

// Map of projectId -> Set of WebSocket client connections
const projectRooms = new Map<string, Set<any>>();
const globalClients = new Set<any>();

function addClientToRoom(projectId: string, client: any) {
  if (!projectRooms.has(projectId)) {
    projectRooms.set(projectId, new Set());
  }
  projectRooms.get(projectId)!.add(client);
}

function removeClientFromRoom(projectId: string, client: any) {
  const room = projectRooms.get(projectId);
  if (room) {
    room.delete(client);
    if (room.size === 0) {
      projectRooms.delete(projectId);
    }
  }
  globalClients.delete(client);
}

function broadcastAGUI(msg: AGUIServerMessage, targetProjectId?: string) {
  const payload = JSON.stringify(msg);

  // Broadcast to global listeners
  for (const client of globalClients) {
    if (client.readyState === 1) {
      client.send(payload);
    }
  }

  // Broadcast to project-specific room
  if (targetProjectId && projectRooms.has(targetProjectId)) {
    for (const client of projectRooms.get(targetProjectId)!) {
      if (client.readyState === 1 && !globalClients.has(client)) {
        client.send(payload);
      }
    }
  }
}

projectEvents.on('saved', (project: FilmProject) => broadcastAGUI({event:'project:updated',data:project} as any,project.id));

// Active project file watchers: projectRoot -> FSWatcher
const activeWatchers = new Map<string, FSWatcher>();

function ensureProjectWatcher(projectRoot: string, projectId: string) {
  if (activeWatchers.has(projectRoot)) return;

  const watcher = chokidar.watch(
    [
      path.join(projectRoot, 'raw_footage'),
      path.join(projectRoot, 'references'),
      path.join(projectRoot, 'assets'),
      path.join(projectRoot, 'exports'),
    ],
    { ignoreInitial: true }
  );

  watcher.on('all', (event, filePath) => {
    invalidateProjectStorage(projectRoot);
    const relative = path.relative(projectRoot, filePath);
    broadcastAGUI(
      {
        event: 'project:file_changed',
        data: {
          path: relative,
          changeType: event === 'add' ? 'add' : event === 'unlink' ? 'unlink' : 'change',
          timestamp: Date.now(),
        },
      },
      projectId
    );
  });

  activeWatchers.set(projectRoot, watcher);
}

/**
 * Resolves the absolute project root from request params / query / body
 */
async function resolveProjectRoot(identifier?: string): Promise<{ projectRoot: string; project?: FilmProject }> {
  if (!identifier) throw Object.assign(new Error('An explicit project ID is required'), { statusCode: 400 });
  const entry = await ProjectRegistry.getProjectEntry(identifier);
  if (!entry) throw Object.assign(new Error('Project not found'), { statusCode: 404 });
  const project = await ProjectService.loadProject(entry.path);
  return { projectRoot: entry.path, project };
}

// ==========================================
// 1. Health & Meta
// ==========================================
server.get('/api/health', async () => {
  return {
    status: 'ok',
    version: '0.2.0',
    skillsCount: SkillRegistry.list().length,
  };
});

// ==========================================
// 2. Project Manager & Multi-Project Hub
// ==========================================

const defaultProjectsRoot = path.resolve(process.env.HOME || process.env.USERPROFILE || '.', 'Movies', 'VS_Projects');
server.get('/api/projects/default-location', async () => ({ path: defaultProjectsRoot, separator: path.sep }));

// List recent projects
server.get('/api/projects', async () => {
  return await ProjectRegistry.listRecentProjects();
});

// Trigger native macOS Finder folder picker
server.post('/api/projects/pick-directory', async () => {
  const chosenPath = await ProjectRegistry.pickDirectoryNative();
  return { path: chosenPath };
});

// Open existing directory as project
server.post('/api/projects/open', async (req, reply) => {
  const { path: dirPath } = (req.body as any) || {};
  if (!dirPath) {
    reply.status(400);
    return { success: false, error: 'Directory path is required' };
  }

  try {
    const resolvedPath = path.resolve(dirPath);
    const project = await ProjectService.loadProject(resolvedPath);
    ensureProjectWatcher(resolvedPath, project.id);

    return { success: true, project };
  } catch (err: any) {
    reply.status(err.statusCode || 500);
    return { success: false, error: err.message };
  }
});

const genesisConfigSchema = z.object({
  lighting: z.string().max(500).optional(),
  paletteAccent: z.string().optional(),
  monochrome: z.boolean().optional(),
  negativeGuards: z.array(z.string().max(300)).max(30).optional(),
  look: z.string().optional(),
  moodOptions: z.array(z.object({ title: z.string().max(500), description: z.string().max(4000) })).max(40).optional(),
  lookOptions: z.array(z.object({ title: z.string().max(500), description: z.string().max(4000) })).max(40).optional(),
  modelEngine: z.enum(['antigravity-cli', 'codex-cli', 'claude-cli', 'ollama', 'external']).optional(),
  mood: z.string().optional(),
  customMood: z.string().optional(),
  tone: z.string().optional(),
  pacing: z.string().optional(),
  directorDirective: z.string().optional(),
  referenceUrls: z.array(z.string()).optional(),
  customSpecs: z.string().optional(),
  branches: z.array(z.object({
    id: z.number(),
    title: z.string(),
    aesthetic: z.string(),
    customLook: z.string().optional(),
    summary: z.string().optional(),
    story: z.string().optional(),
    subject: z.string().optional(),
    tension: z.string().optional(),
    payoff: z.string().optional(),
    pitch: z.string().optional(),
    angle: z.string().optional(),
    distinction: z.string().optional(),
    structure: storyStructureSchema.optional(),
    characters: z.array(z.object({ name: z.string().min(1), role: z.string().default(''), description: z.string().optional() })).optional(),
  })).optional(),
});

// Create new project with format presets & Genesis flow
server.post('/api/projects/create', async (req, reply) => {
  const {
    name,
    path: dirPath,
    preset = 'reel_9_16',
    aspectRatio,
    fps,
    targetDurationSec,
    basePresetId,
    projectIntent,
    ideaPrompt,
    ideaArtifacts,
    emptyDAG = true,
    genesisConfig,
  } = z.object({
    name:z.string().trim().max(200).optional(),
    path:z.string().max(4096).optional(),
    preset:z.enum(['reel_9_16','youtube_16_9','ad_1_1']).optional(),
    aspectRatio:z.enum(['9:16','16:9','1:1','2.39:1','4:3']).optional(),
    fps:z.number().refine((v) => (SUPPORTED_PROJECT_FPS as readonly number[]).includes(v), { message: `FPS must be one of ${SUPPORTED_PROJECT_FPS.join(', ')}` }).optional(),
    targetDurationSec:z.number().positive().max(86400).optional(),
    basePresetId:z.string().min(1),
    projectIntent:projectIntentSchema.optional(),
    ideaPrompt:z.string().optional(),
    ideaArtifacts:ideaFieldsSchema.optional(),
    emptyDAG:z.boolean().optional(),
    genesisConfig:genesisConfigSchema.optional(),
  }).strict().parse(req.body);

  const projectName = (name && name.trim()) || 'Untitled Video Project';
  const sanitized = projectName.toLowerCase().replace(/[^a-z0-9_-]/g, '_') || 'untitled_project';
  const defaultDir = path.join(defaultProjectsRoot, sanitized);
  const targetDir = dirPath && dirPath.trim() ? dirPath.trim() : defaultDir;

  try {
    await ProjectRegistry.requireStylePreset(basePresetId);
    const resolvedPath = path.resolve(targetDir);
    await fs.mkdir(resolvedPath, { recursive: true });

    const project = await ProjectService.initProject(resolvedPath, projectName, {
      preset,
      aspectRatio,
      fps,
      targetDurationSec,
      basePresetId,
      projectIntent,
      ideaPrompt,
      ideaArtifacts,
      draftId: req.studioTraceScope?.draftId,
      emptyDAG: Boolean(emptyDAG),
      genesisConfig,
      initGit: true,
    });

    ensureProjectWatcher(resolvedPath, project.id);
    bindProject(project.id, resolvedPath, project.draftId);
    return { success: true, project };
  } catch (err: any) {
    recordError(err);
    reply.status(err.statusCode || 500);
    return { success: false, error: err.message, traceId: currentTraceId() };
  }
});

// Add a new Idea -> Treatment -> Story branch to an open project
server.post('/api/projects/:id/ideas', async (req, reply) => {
  const { id } = req.params as { id: string };
  const body = z.object({
    revision: z.number().int().nonnegative(),
    ideaPrompt: z.string().optional(),
    ideaArtifacts: ideaFieldsSchema.optional(),
    genesisConfig: genesisConfigSchema,
    projectIntent: projectIntentSchema.optional(),
    targetDurationSec: z.number().positive().max(86400).optional(),
  }).strict().parse(req.body);

  const { project } = await resolveProjectRoot(id);
  if (!project) {
    return reply.code(404).send({ success: false, error: 'Project not found' });
  }

  try {
    const result = await ProjectService.addIdeaBranch(project.projectRoot, {
      revision: body.revision,
      ideaPrompt: body.ideaPrompt,
      ideaArtifacts: body.ideaArtifacts,
      creativeBrief: creativeBriefSchema.parse({
        ...(body.projectIntent?.kind ? { kind: body.projectIntent.kind } : {}),
        ...(body.projectIntent?.style ? { style: body.projectIntent.style } : {}),
        ...moodOf(body.genesisConfig),
        ...(body.targetDurationSec ? { durationSec: body.targetDurationSec } : {}),
        ...(body.projectIntent?.genre ? { genre: body.projectIntent.genre } : {}),
        ...(body.projectIntent?.language ? { language: body.projectIntent.language } : {}),
      }),
      genesisConfig: body.genesisConfig,
    });
    return { success: true, ...result };
  } catch (err: any) {
    recordError(err);
    return reply.code(err.statusCode || 500).send({ success: false, error: err.message, traceId: currentTraceId() });
  }
});

const generationCache = new GenerationCache(
  path.join(process.env.STUDIO_HOME || path.join(homedir(), '.studio'), 'generation-cache'),
);
const languageEngine = z.enum(['antigravity-cli', 'codex-cli', 'claude-cli', 'ollama']);
const draftScope = z.string().uuid().optional();

server.addHook('onClose', async () => { shutdownManagedComfy(); shutdownMotionRuntime();shutdownTimelineRuntime(); stopEvalSyncTimer(); stopObservabilityMaintenance(); await tracing.flush().catch(() => undefined); });

server.get('/api/ai/providers/comfyui/runtime', async () => ({ success: true, ...await managedComfyStatus() }));
server.post('/api/ai/providers/comfyui/runtime', async (req, reply) => {
  const peers = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
  const origin = req.headers.origin;
  const originHost = origin ? URL.canParse(origin) && new URL(origin).hostname : undefined;
  if (!peers.includes(req.raw.socket.remoteAddress ?? '') ||
      (origin && !['localhost', '127.0.0.1', '[::1]'].includes(originHost || ''))) {
    return reply.code(403).send({ success: false, error: 'Managed setup is only available locally.' });
  }
  const { action } = z.object({ action: z.enum(['install', 'start', 'stop']) }).strict().parse(req.body);
  try {
    if (action === 'stop') stopManagedComfy();
    else runManagedComfy(action);
    return { success: true, ...await managedComfyStatus() };
  } catch (error) {
    return reply.code(409).send({ success: false, error: error instanceof Error ? error.message : 'ComfyUI setup failed.' });
  }
});

server.get('/api/ai/providers', async () => ({ success: true, ...await getAIProviders() }));
server.post('/api/ai/providers/elevenlabs/test', async () => {
  const voices = await new ElevenLabsVoiceProvider().listVoices();
  return { success: true, voiceCount: voices.length };
});
server.get('/api/ai/providers/ollama', async (_req, reply) => {
  try { return { success: true, ...await listOllamaModels() }; }
  catch { return reply.code(502).send({ success: false, error: 'Could not reach local Ollama on port 11434.' }); }
});
server.get('/api/ai/providers/preferences', async () => ({ success: true, ...await getProviderPreferences() }));
server.patch('/api/ai/providers/preferences', async req => ({
  success: true, ...await patchProviderPreferences(providerPreferencePatch.parse(req.body)),
}));


server.post('/api/ai/providers/comfyui/connect', async (req, reply) => {
  const { endpoint } = z.object({ endpoint: z.string().url() }).strict().parse(req.body);
  try {
    return { success: true, ...await connectComfyProvider(endpoint, AbortSignal.timeout(5000)) };
  } catch (error) {
    return reply.code(502).send({
      success: false,
      error: (error as Error).message === 'fetch failed'
        ? 'Could not reach ComfyUI. Check that the local server is running.'
        : error instanceof Error ? error.message : 'ComfyUI connection failed.',
    });
  }
});

server.post('/api/ai/comfyui/inspect', async (req, reply) => {
  const { endpoint } = z.object({ endpoint: z.string().url().optional() }).strict().parse(req.body);
  try {
    const nodes = await new ComfyClient(endpoint).inspect();
    return { success: true, nodes };
  } catch (error) {
    return reply.code(502).send({
      success: false,
      error: error instanceof Error ? error.message : 'ComfyUI connection failed.',
    });
  }
});

server.post('/api/ai/test-connection', async (req, reply) => {
  const {modelEngine}=z.object({modelEngine:z.enum(['antigravity-cli','codex-cli','claude-cli','ollama','chatgpt'])}).strict().parse(req.body);
  const controller=new AbortController();
  const cancel=()=>{if(!reply.raw.writableEnded)controller.abort();};
  reply.raw.on('close',cancel);
  try {return {success:true,...await testModelConnection(modelEngine,controller.signal)};}
  catch(error:any) {return reply.code(502).send({success:false,error:error.message || 'Connection test failed. Check engine installation and sign-in.'});}
  finally {reply.raw.off('close',cancel);}
});

server.post('/api/ai/suggest-moods', async (req, reply) => {
  const { prompt, modelEngine: requestedEngine, draftId } = z.object({
    prompt: z.string().trim().min(1),
    modelEngine: languageEngine.optional(),
    draftId: draftScope,
  }).parse(req.body);

  const modelEngine = requestedEngine ?? await defaultLanguageEngine();
  await requireProviderAccess('engine:' + modelEngine, 'Text');
  const model = modelEngine === 'ollama' ? await resolveOllamaModel() : undefined;

  const aiPrompt = `You are an award-winning cinematic director and film composer.
Analyze this video film premise:
"${prompt.trim()}"

Extract and generate 4 distinct, highly tailored mood directions.
For each mood direction, provide:
- key: short lowercase identifier (e.g. "adrenaline", "contemplative", "kinetic", "noir")
- title: expressive title with an emoji (e.g. "⚡ Adrenaline & Speed")
- desc: 1-2 sentence description detailing the cut cadence, audio sound design/tempo, and camera lighting.
- isRecommended: boolean (true for the single best fit)

Return valid JSON with the exact structure:
{
  "moods": [
    {
      "key": "short_snake_case_key",
      "title": "Title with emoji",
      "desc": "1-2 sentence description of cut cadence, sound design, and lighting.",
      "isRecommended": boolean
    }
  ],
  "reasoning": "1 sentence explanation of the mood analysis"
}`;

  try {
    const result = await generationCache.run(draftId, 'mood-v1', [modelEngine, model, aiPrompt], async () => {
      const raw = await runModelJson<unknown>(aiPrompt, modelEngine, { model, timeoutMs: 45000 });
      return z.object({
        moods: z.array(z.object({
          key: z.string().min(1),
          title: z.string().min(1),
          desc: z.string(),
          isRecommended: z.boolean(),
        })).min(1).max(4),
        reasoning: z.string().optional().default(''),
      }).parse(raw);
    });
    return { success: true, ...result.value, cached: result.cached, shared: result.shared };
  } catch (err: any) {
    reply.status(502);
    return {
      success: false,
      error: `AI Mood Generation failed: ${err.message || 'Runner offline or timed out'}`,
    };
  }
});

function wantsSse(req: { headers: Record<string, unknown> }): boolean {
  const accept = req.headers.accept;
  return typeof accept === 'string' && accept.includes('text/event-stream');
}

function openSseStream(req: any, reply: any) {
  reply.hijack();
  const origin = req.headers.origin;
  const headers: Record<string, string> = {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  };
  const traceId = currentTraceId();
  if (traceId) {
    headers['x-trace-id'] = traceId;
    headers['Access-Control-Expose-Headers'] = 'x-trace-id';
  }
  if (typeof origin === 'string' && origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Vary'] = 'Origin';
  }
  reply.raw.writeHead(200, headers);
  reply.raw.flushHeaders?.();
  let closed = false;
  req.raw.on('close', () => {
    closed = true;
  });
  return {
    get closed() {
      return closed || reply.raw.writableEnded;
    },
    send(event: string, data: unknown) {
      if (closed || reply.raw.writableEnded) return;
      reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    },
    close() {
      if (!reply.raw.writableEnded) reply.raw.end();
    },
  };
}

server.post('/api/ai/sharpen-idea', async (req, reply) => {
  const { draftId, modelEngine, modelName, ...input } = z.object({
    mode: z.enum(['next_question', 'synthesize']),
    rawIdea: z.string().trim().min(1),
    genre: z.string().trim().optional(),
    targetDurationSec: z.number().positive().optional(),
    existingIdea: ideaFieldsSchema.optional(),
    answers: z.array(z.object({
      question: z.string(),
      topic: z.string().optional(),
      answer: z.string().trim().min(1),
      skipped: z.boolean().optional(),
    })).optional(),
    maxQuestions: z.number().int().min(1).max(6).optional(),
    modelEngine: languageEngine,
    modelName: z.string().optional(),
    draftId: draftScope,
  }).parse(req.body);

  const startedAt = Date.now(), requestId = currentTraceId() ?? nanoid(12);
  const sse = wantsSse(req) ? openSseStream(req, reply) : null;
  const controller = new AbortController();
  if (sse) req.raw.on('close', () => controller.abort());

  try {
    sse?.send('status', { phase: 'starting', message: `Starting ${modelEngine}…` });
    let sawChunk = false;
    const effectiveModel = modelEngine === 'ollama' ? await resolveOllamaModel(modelName) : modelName;
    const result = await generationCache.run(draftId, 'idea-sharpen-v1', [modelEngine, effectiveModel, input], async () => {
      return await SkillRegistry.execute('skill-idea-sharpen', input, {
        signal: sse ? controller.signal : undefined,
        timeoutMs: generationBudget('story', modelEngine),
        projectRoot: process.cwd(),
        modelEngine,
        modelName: effectiveModel,
        styleGuideMd: '',
        styleTokensJson: {},
        onStdoutChunk: (chunk) => {
          if (!sse) return;
          if (!sawChunk) {
            sawChunk = true;
            sse.send('status', { phase: 'generating', message: 'Receiving response…' });
          }
          sse.send('chunk', { text: chunk });
        },
        onThinking: (thought) => {
          if (!sse) return;
          if (!sawChunk) {
            sawChunk = true;
            sse.send('status', { phase: 'generating', message: 'Receiving response…' });
          }
          sse.send('chunk', { text: thought });
        },
      });
    });
    sse?.send('status', { phase: 'parsing', message: 'Formatting result…' });
    const payload = { success: true, result: result.value, cached: result.cached, shared: result.shared };
    if (sse) {
      sse.send('done', payload);
      sse.close();
      return;
    }
    return payload;
  } catch (error: any) {
    const diagnostics = { ...generationFailure(error, modelEngine, Date.now() - startedAt), requestId };
    req.log.warn({ diagnostics }, 'Idea sharpen failed');
    if (sse) {
      sse.send('error', { success: false, error: diagnostics.message, diagnostics });
      sse.close();
      return;
    }
    return reply.code(502).send({ success: false, error: diagnostics.message, diagnostics });
  }
});

server.post('/api/ai/story-directions', async (req, reply) => {
  const { draftId, ...input } = z.object({
    prompt: z.string().trim().min(1),
    duration: z.number().positive(),
    modelEngine: languageEngine,
    draftId: draftScope,
    mood: z.string().optional(),
    genre: z.string().optional(),
    tone: z.string().optional(),
    pacing: z.string().optional(),
    directive: z.string().optional(),
    idea: ideaInputSchema.optional(),
    current: currentStorySchema.optional(),
    /** Titles already offered, so asking again gives other stories. */
    avoid: z.array(z.string().max(200)).max(30).optional(),
  }).parse(req.body);

  const prompt = storyDirectionsPrompt(input);

  const startedAt = Date.now(), requestId = currentTraceId() ?? nanoid(12);
  const sse = wantsSse(req) ? openSseStream(req, reply) : null;
  const controller = new AbortController();
  if (sse) req.raw.on('close', () => controller.abort());

  try {
    sse?.send('status', { phase: 'starting', message: `Starting ${input.modelEngine}…` });
    let sawChunk = false;
    const model = input.modelEngine === 'ollama' ? await resolveOllamaModel() : undefined;
    const result = await generationCache.run(draftId, 'story-v1', [input.modelEngine, model, prompt], async () => {
      const raw = await runModelJson<unknown>(prompt, input.modelEngine, {
        model,
        signal: sse ? controller.signal : undefined,
        timeoutMs: generationBudget('story', input.modelEngine),
        onStdoutChunk: (chunk) => {
          if (!sse) return;
          if (!sawChunk) {
            sawChunk = true;
            sse.send('status', { phase: 'generating', message: 'Receiving story directions…' });
          }
          sse.send('chunk', { text: chunk });
        },
        onThinking: (thought) => {
          if (!sse) return;
          if (!sawChunk) {
            sawChunk = true;
            sse.send('status', { phase: 'generating', message: 'Receiving story directions…' });
          }
          sse.send('chunk', { text: thought });
        },
      });
      const parsed = z.object({
        directions: z.array(z.object({
          title: z.string().min(1),
          summary: z.string().optional().default(''),
          story: z.string().min(1),
          subject: z.string().optional(),
          tension: z.string().optional(),
          payoff: z.string().optional(),
          pitch: z.string().optional(),
          angle: z.string().optional(),
          distinction: z.string().optional(),
          characters: z.array(z.object({ name: z.string().min(1), role: z.string().default('') })).optional(),

        })).min(1).max(5),
      }).parse(raw);

      return parsed.directions.map((d) => ({
        ...d,
        title: d.title,
        summary: d.summary || d.story.slice(0, 120),
        story: d.story,
        ...(d.angle || d.distinction ? { angle: d.angle || d.distinction } : {}),
      }));

    });
    sse?.send('status', { phase: 'parsing', message: 'Formatting story directions…' });
    const payload = { success: true, directions: result.value, cached: result.cached, shared: result.shared };
    if (sse) {
      sse.send('done', payload);
      sse.close();
      return;
    }
    return payload;
  } catch (error: any) {
    const diagnostics = { ...generationFailure(error, input.modelEngine, Date.now() - startedAt), requestId };
    req.log.warn({ diagnostics }, 'Story generation failed');
    if (sse) {
      sse.send('error', { success: false, error: diagnostics.message, diagnostics });
      sse.close();
      return;
    }
    return reply.code(502).send({ success: false, error: diagnostics.message, diagnostics });
  }
});

// Get specific project by ID or path
server.get('/api/projects/:id', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { project } = await resolveProjectRoot(id);
  if (!project) {
    reply.status(404);
    return { success: false, error: 'Project not found' };
  }
  ensureProjectWatcher(project.projectRoot, project.id);
  return project;
});

server.get('/api/projects/:id/readiness', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
  return { success: true, readiness: evaluateProjectReadiness(project, shot => shotApprovalState(project, shot).status) };
});

server.post('/api/projects/:id/save', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { revision } = z.object({ revision: z.number().int().nonnegative() }).strict().parse(req.body);
  const entry = await ProjectRegistry.getProjectEntry(id);
  if (!entry) return reply.code(404).send({ success: false, error: 'Project not found' });
  return { success: true, ...await saveProjectPoint(entry.path, revision) };
});

// Observability: local traces, ratings and lineage (see docs/observability.md).
server.get('/api/projects/:id/traces', async (req, reply) => {
  const { id } = req.params as { id: string };
  const query = z.object({ nodeId: z.string().optional(), planId: z.string().optional(), limit: z.coerce.number().int().min(1).max(500).optional(), status: z.literal('error').optional(), includeCancelled: z.coerce.boolean().optional(), rating: ratingValueSchema.optional() }).parse(req.query);
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
  return { success: true, traces: await listTraces(project.projectRoot, query) };
});
server.get('/api/projects/:id/ratings', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
  return { success: true, ...(await readRatingsSnapshot(project.projectRoot)) };
});
server.post('/api/projects/:id/ratings', async (req, reply) => {
  const { id } = req.params as { id: string };
  const input = ratingInputSchema.parse(req.body);
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
  const { rating, version } = await recordRating(project, input);
  return { success: true, rating, version };
});
server.get('/api/projects/:id/traces/:traceId', async (req, reply) => {
  const { id, traceId } = req.params as { id: string; traceId: string };
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
  const trace = await loadTrace(project.projectRoot, traceId);
  if (!trace) return reply.code(404).send({ success: false, error: 'Trace not found. It may be older than the retention window.' });
  return { success: true, ...trace };
});
// "Open trace" links: Langfuse when configured and reachable, else the local trace JSON (project runs, then draft runs).
server.get('/api/traces/:traceId/open', async (req, reply) => {
  const { traceId } = z.object({ traceId: z.string().regex(TRACE_ID_PATTERN) }).parse(req.params);
  const { projectId } = z.object({ projectId: z.string().optional() }).parse(req.query);
  const template = await langfuseTraceUrlTemplate();
  if (template) return reply.redirect(template.replace('{traceId}', traceId));
  const projectRoot = projectId ? (await resolveProjectRoot(projectId)).project?.projectRoot : undefined;
  const trace = (projectRoot && await loadTrace(projectRoot, traceId)) || await loadTrace(undefined, traceId);
  if (!trace) return reply.code(404).send({ success: false, error: 'Trace not found. It may be older than the retention window.' });
  return { success: true, ...trace };
});
server.get('/api/projects/:id/lineage/:nodeId', async (req, reply) => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const query = lineageQuerySchema.parse(req.query);
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
  const result = await lineageWithGeneration(project, nodeId, query);
  if (!result) return reply.code(404).send({ success: false, error: 'Node not found' });
  return { success: true, ...result };
});
server.get('/api/projects/:id/debug-bundle', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { output, traceId } = z.object({ output: z.string().min(3).max(240), traceId: z.string().regex(TRACE_ID_PATTERN).optional() }).parse(req.query);
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
  const { bundle, filename } = await buildDebugBundle(project, output, { traceId });
  reply.header('Content-Disposition', `attachment; filename="${filename}"`);
  return bundle;
});

server.get('/api/projects/:id/history', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
  const entries = await listProjectHistory(project);
  return { entries, currentEntryId: currentHistoryEntryId(entries, project.revision ?? 0) };
});

server.get('/api/projects/:id/history/:historyId', async (req, reply) => {
  const { id, historyId } = req.params as { id: string; historyId: string };
  const entry = await ProjectRegistry.getProjectEntry(id);
  if (!entry) return reply.code(404).send({ success: false, error: 'Project not found' });
  return previewProjectHistory(entry.path, historyId);
});
server.post('/api/projects/:id/history/:historyId/restore', async (req, reply) => {
  const { id, historyId } = req.params as { id: string; historyId: string };
  const { revision } = z.object({ revision: z.number().int().nonnegative() }).strict().parse(req.body);
  const entry = await ProjectRegistry.getProjectEntry(id);
  if (!entry) return reply.code(404).send({ success: false, error: 'Project not found' });
  return { success: true, project: await restoreProjectHistory(entry.path, historyId, revision) };
});
server.post('/api/projects/:id/history/:historyId/copy', async (req, reply) => {
  const { id, historyId } = req.params as { id: string; historyId: string };
  const { revision } = z.object({ revision: z.number().int().nonnegative() }).strict().parse(req.body);
  const entry = await ProjectRegistry.getProjectEntry(id);
  if (!entry) return reply.code(404).send({ success: false, error: 'Project not found' });
  const project = await ProjectService.duplicateProject(entry.path, { historyId, revision });
  return { success: true, project };
});

server.post('/api/projects/:id/save-as', async (req, reply) => {
  const { id } = req.params as { id: string };
  const input = z.object({ name: z.string().trim().min(1).max(200), path: z.string().trim().min(1).max(4096), revision: z.number().int().nonnegative() }).strict().parse(req.body);
  const entry = await ProjectRegistry.getProjectEntry(id);
  if (!entry) return reply.code(404).send({ success: false, error: 'Project not found' });
  const project = await ProjectService.duplicateProject(entry.path, { name: input.name, destination: input.path, revision: input.revision });
  return { success: true, project };
});

server.post('/api/projects/:id/duplicate', async (req, reply) => {
  const { id } = req.params as { id: string };
  const entry = await ProjectRegistry.getProjectEntry(id);
  if (!entry) return reply.code(404).send({ success: false, error: 'Project not found' });
  const project = await ProjectService.duplicateProject(entry.path);
  return { success: true, project };
});

// Dynamic project media asset serving
server.get('/api/projects/:id/media/*', async (req, reply) => {
  const { id } = req.params as { id: string };
  const entry = await ProjectRegistry.getProjectEntry(id);
  if (!entry) {
    reply.status(404);
    return { error: 'Project not found' };
  }
  const relPath = (req.params as any)['*'];
  const fullPath = await resolveProjectMedia(entry.path, relPath);
  return reply.sendFile(path.basename(fullPath), path.dirname(fullPath));
});

// Update project settings, scenes, sticky notes, or metadata
server.patch('/api/projects/:id', async (req, reply) => {
  const { id } = req.params as { id: string };
  const updates = projectPatchBodySchema.parse(req.body);
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
  if (updates.revision !== undefined && updates.revision !== (project.revision || 0)) return reply.code(409).send({success:false,error:'Project changed. Reload before saving.'});
  rememberVariantContext(project);
  const { activeStoryId: selectedStory, activeScriptId: selectedScript, ...remainingUpdates } = updates;
  Object.assign(project, remainingUpdates);
  if (selectedStory) {
    if (project.nodes[selectedStory]?.stage !== 'story') return reply.code(400).send({ success: false, error: 'Select an existing Story.' });
    activateNodeVariant(project, selectedStory);
  }
  if (selectedScript) {
    if (project.nodes[selectedScript]?.stage !== 'script') return reply.code(400).send({ success: false, error: 'Select an existing Script.' });
    activateNodeVariant(project, selectedScript);
  }
  if(new Set(project.scenes.map(scene=>scene.id)).size!==project.scenes.length) throw Object.assign(new Error('Scene IDs must be unique'),{statusCode:400});
  for (const [id,node] of Object.entries(project.nodes)) {
    if(node.id!==id || (node.parentId && !project.nodes[node.parentId])) throw Object.assign(new Error('Invalid node identity or parent'),{statusCode:400});
    const visited=new Set<string>();let current:any=node;
    while(current){if(visited.has(current.id))throw Object.assign(new Error('The graph cannot contain cycles'),{statusCode:400});visited.add(current.id);current=project.nodes[current.parentId];}
  }
  if (updates.basePresetId || updates.styleOverrides || updates.additionalConstraints) {
    const effectivePresetId = updates.basePresetId ?? project.basePresetId;
    if (!effectivePresetId) {
      throw Object.assign(new Error('Project is missing basePresetId.'), { statusCode: 400 });
    }
    const base = await ProjectRegistry.requireStylePreset(effectivePresetId);
    const resolved = ProjectRegistry.resolveCompositeStyle(base, project.styleOverrides || {}, project.additionalConstraints || []);
    project.styleTokens = resolved.tokens;
    project.styleMarkdown = updates.styleMarkdown || resolved.markdown;
    syncDownstreamAssetStaleness(project);
  }

  await ProjectService.saveProject(project);
  return { success: true, project };
});

// Merge moved node positions without replacing the project nodes map
server.patch('/api/projects/:id/node-positions', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { positions, revision, automatic } = nodePositionsBodySchema.parse(req.body);
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
  if (revision !== (project.revision || 0)) return reply.code(409).send({ success: false, error: 'Project changed. Reload before saving.' });
  applyNodePositions(project, positions);
  const moved = Object.keys(positions).filter((nodeId) => project.nodes[nodeId]);
  await ProjectService.saveProject(project, undefined, automatic ? undefined : asStep(req.headers, {
    label: moved.length === 1 ? `Moved ${project.nodes[moved[0]].title} on the canvas` : `Arranged ${moved.length} steps on the canvas`, owns: ['layout'],
  }));
  return { success: true, project };
});

// Add a new node directly to project DAG
server.post('/api/projects/:id/nodes', async (req, reply) => {
  const { id } = req.params as { id: string };
  const nodeData = (req.body as any) || {};
  const { project } = await resolveProjectRoot(id);

  if (!project) {
    reply.status(404);
    return { success: false, error: 'Project not found' };
  }

  if (nodeData.stage === 'ideation' && Object.values(project.nodes).some(n => n.stage === 'ideation')) return reply.code(400).send({ success: false, error: 'A project has one Idea. Edit the existing Idea.' });
  const requestedPosition = z.object({ x: z.number().finite(), y: z.number().finite() }).optional().safeParse(nodeData.position);
  if (!requestedPosition.success) return reply.code(400).send({ success: false, error: 'Invalid node position.' });
  const nodeId = nodeData.id || `node_${nodeData.stage || 'node'}_${nanoid(6)}`;
  const stage = nodeData.stage || 'script';
  // The timeline is a workspace, not a node: it is opened with the project (POST /film-timeline).
  if (!['ideation','treatment','story','script','scene','previs','shot','footage'].includes(stage))
    return reply.code(400).send({ error: 'Unknown production stage.' });
  if (stage === 'scene') {
    return reply.code(400).send({ success: false, error: 'Scene nodes are created automatically from Script scenes.' });
  }
  if (stage === 'script' && Array.isArray(nodeData.artifacts?.scenes) && nodeData.artifacts.scenes.length > 0) {
    return reply.code(400).send({ success: false, error: 'Create the Script, then write its scenes.' });
  }
  const owner = project.nodes[nodeData.parentId];
  const sceneId = owner?.sceneId ?? nodeData.sceneId;
  const scene = project.scenes.find((item) => item.id === sceneId);
  if ((stage === 'shot' || stage === 'previs') && !scene) {
    return reply.code(400).send({ success: false, error: 'Add a scene before planning a shot.' });
  }
  const expectedParents: Record<string, string[]> = {
    story: ['ideation'], previs: ['scene'], shot: ['previs', 'scene'], footage: ['shot'], script: ['story'],
  };
  const validParents = expectedParents[stage];
  if (validParents && (!owner || !validParents.includes(owner.stage))) {
    return reply.code(400).send({ success: false, error: `Add a ${stage} from ${validParents.join(' or ')}.` });
  }
  // A take is AI video or imported by default; `source: 'code'` makes it a code composition (Remotion, Three.js).
  const codeTake = stage === 'footage' && nodeData.source === 'code';
  if (stage === 'previs') {
    // One Previs per Scene: asking for it returns the Scene's Previs, adding the named shot plan to it.
    const plan = typeof nodeData.planId === 'string' ? owner.shotList?.find(entry => entry.id === nodeData.planId) : undefined;
    if (nodeData.planId !== undefined && !plan) return reply.code(422).send({ error: 'Save the shot plan before adding it to Previs.' });
    const { node } = ensureScenePrevis(project, owner, {
      position: requestedPosition.data,
      modelEngine: typeof nodeData.modelEngine === 'string' ? nodeData.modelEngine : undefined,
      modelName: typeof nodeData.modelName === 'string' ? nodeData.modelName : undefined,
    });
    if (plan) {
      ensurePrevisShot(project, node, owner, plan);
      if (typeof nodeData.plannedDurationSec === 'number' && nodeData.plannedDurationSec > 0 && plan.duration === undefined) {
        node.previsShots![plan.id].plannedDurationSec = nodeData.plannedDurationSec;
      }
    }
    await ProjectService.saveProject(project, undefined, asStep(req.headers, { label: `Added ${node.title}`, owns: ['cut', 'title'] }));
    return { success: true, node, project };
  }
  const directShot = stage === 'shot' && owner.stage === 'scene';
  const resolved = stage === 'shot' && typeof nodeData.planId === 'string' ? planById(project, owner.id, nodeData.planId) : undefined;
  const sourcePanel = resolved?.plan;
  const rehearsal = stage === 'shot' && !directShot ? currentGenerationRehearsal(project, owner, sourcePanel?.id) : undefined;
  if (stage === 'shot') {
    if (!sourcePanel) return reply.code(422).send({ error: 'Choose the shot plan this Shot realises.' });
    const existing = resolved!.shot;
    if (existing) return { success: true, node: existing, project };
    if (!directShot && !rehearsal) return reply.code(422).send({ error: 'Approve the rehearsal before creating a Shot.' });
  }
  if (project.nodes[nodeId]) return reply.code(409).send({ success: false, error: 'Node already exists.' });
  if (stage === 'shot' && resolved) {
    const node = createShot(project, resolved.planOwner, resolved.plan, { ...nodeData, id: nodeId, position: requestedPosition.data, owner });
    await ProjectService.saveProject(project, undefined, asStep(req.headers, { label: `Added ${node.title}`, owns: ['cut', 'title'] }));
    return { success: true, node, project };
  }
  const newNode = {
    id: nodeId,
    parentId: stage === 'treatment' ? null : nodeData.parentId || null,
    sceneId: ['ideation', 'treatment', 'story', 'assets'].includes(stage) || (stage === 'script' && owner?.stage === 'story') ? undefined : sceneId || owner?.sceneId,
    shotId: stage === 'treatment' ? undefined : owner?.stage === 'shot' ? owner.id : owner?.shotId,
    stage,
    ...(stage === 'story' ? {
      creativeBrief: creativeBriefSchema.parse(nodeData.creativeBrief ?? {}),
    } : {}),
    ...(stage === 'treatment' ? { treatment: nodeData.treatment && typeof nodeData.treatment === 'object' ? lookFieldsSchema.parse(nodeData.treatment) : {} } : {}),
    plannedDurationSec: typeof nodeData.plannedDurationSec === 'number' && nodeData.plannedDurationSec > 0
      ? nodeData.plannedDurationSec
      : owner?.plannedDurationSec,
    ...(stage === 'footage' && owner ? { generatedAgainst: generatedAgainst(owner), sourceRehearsal: structuredClone(owner.sourceRehearsal), shotContextOverrides: structuredClone(owner.shotContextOverrides) } : nodeData.shotContextOverrides && typeof nodeData.shotContextOverrides === 'object' ? { shotContextOverrides: nodeData.shotContextOverrides } : {}),
    ...(stage === 'treatment' ? { type: 'treatment' } : codeTake ? { type: 'source.motion' } : {}),
    ...getDefaultPortsForType(codeTake ? 'source.motion' : stage),
    versionLabel: nodeData.versionLabel || 'v1.0',
    title: nodeData.title || `New ${stage.charAt(0).toUpperCase() + stage.slice(1)}`,
    modelEngine: nodeData.modelEngine || 'antigravity-cli',
    modelName: typeof nodeData.modelName === 'string' ? nodeData.modelName : undefined,
    prompt: (stage === 'footage' ? owner.prompt : nodeData.prompt) || '',
    position: requestedPosition.data ?? placeDirectorChild(project, stage, owner),
    artifacts: codeTake ? { metadata: { motion: defaultMotionComposition(owner?.plannedDurationSec ?? 5, project.fps, project.aspectRatio) } } : nodeData.artifacts || {},
    metadata: {
      createdAt: new Date().toISOString(),
      status: codeTake ? 'ready' : 'idle',
      ...nodeData.metadata,
    },
  };

  project.nodes[nodeId] = newNode as any;
  initializeVariantIdentity(project.nodes, nodeId);
  const previousStoryId = project.activeStoryId;
  if (stage === 'story' && !project.activeStoryId) project.activeStoryId = nodeId;
  if (nodeData.activate === true || (stage === 'script' && owner?.stage === 'story')) activateNodeVariant(project, nodeId);
  if (project.activeStoryId !== previousStoryId) refreshActiveStoryStyle(project);
  await ProjectService.saveProject(project, undefined, asStep(req.headers, { label: `Added ${newNode.title}`, owns: ['cut', 'title'] }));
  return { success: true, node: newNode, project };
});

server.post('/api/projects/:id/graph-deletion', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { nodeIds, revision, action } = z.object({
    nodeIds: z.array(z.string().min(1)).min(1).max(500), revision: z.number().int().nonnegative(),
    action: z.enum(['preview', 'remove', 'trash']),
  }).strict().parse(req.body);
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
  if (revision !== (project.revision ?? 0)) return reply.code(409).send({ success: false, error: 'Project changed. Review deletion again.' });
  const impact = previewGraphDeletion(project, nodeIds);
  if (action === 'preview') return { success: true, impact };
  if (impact.blocker) return reply.code(409).send({ success: false, error: impact.blocker, impact });
  if (!impact.nodes.length) return reply.code(409).send({ success: false, error: 'Select nodes to delete.' });
  const beforeTreatment = captureShotTreatment(project);
  const before = { nodes: { ...project.nodes } };
  applyGraphDeletion(project, impact);
  markTreatmentChanges(project, beforeTreatment);
  let failed: string[] = [];
  await ProjectService.saveProject(project, action === 'trash' ? async () => {
    try { failed = await trashGraphDeletionMedia(project.projectRoot, impact.eligible); }
    catch { failed = impact.eligible; }
  } : undefined, action === 'remove' ? asStep(req.headers, {
    label: `Deleted ${impact.nodes.length === 1 ? nameOfVariant(before.nodes[impact.nodes[0].id]) : `${impact.nodes.length} steps`}`, owns: ['cut', 'title'],
  }) : undefined);
  return { success: true, project, failed };
});

server.post('/api/projects/:id/film-timeline', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ error: 'Project not found.' });
  return { project: await ProjectService.mutateProject(project.projectRoot, openFilmTimeline, { historyLabel: 'Opened film timeline' }) };
});



// Cut versions: a different edit of the active Script, picked from the timeline's dropdown.
server.post('/api/projects/:id/timelines', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { revision, title, start, from } = z.object({
    from: z.string().min(1).optional(),
    revision: z.number().int().nonnegative(), title: z.string().trim().min(1).max(80), start: z.enum(['copy', 'assembly']),
  }).strict().parse(req.body);
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
  if (revision !== (project.revision ?? 0)) return reply.code(409).send({ success: false, error: 'Project changed. Reload before adding a cut version.' });
  const cutId = createCutVersion(project, title, start, from);
  await ProjectService.saveProject(project, undefined, asStep(req.headers, { label: `Added cut version ${title}`, owns: ['cut'] }));
  return { success: true, cutId, project };
});

server.delete('/api/projects/:id/timelines/:cutId', async (req, reply) => {
  const { id, cutId } = req.params as { id: string; cutId: string };
  const { revision } = z.object({ revision: z.coerce.number().int().nonnegative() }).parse(req.query);
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
  if (revision !== (project.revision ?? 0)) return reply.code(409).send({ success: false, error: 'Project changed. Reload before deleting the cut version.' });
  const title = project.nodes[cutId]?.title ?? 'cut version';
  deleteCutVersion(project, cutId);
  await ProjectService.saveProject(project, undefined, asStep(req.headers, { label: `Deleted cut version ${title}`, owns: ['cut'] }));
  return { success: true, project };
});

server.patch('/api/projects/:id/timelines/:cutId', async (req, reply) => {
  const { id, cutId } = req.params as { id: string; cutId: string };
  const { revision, document, activate, sources, title } = z.object({
    revision: z.number().int().nonnegative(), sources: z.array(textSourceSchema).optional(), document: workingCutSchema.optional(), activate: z.literal(true).optional(),
    title: z.string().trim().min(1).max(80).optional(),
  }).strict().parse(req.body);
  const { project } = await resolveProjectRoot(id);
  const current = project?.timelines[cutId];
  if (!project || !current) return reply.code(404).send({ success: false, error: 'Video not found.' });
  if (revision !== (project.revision ?? 0)) return reply.code(409).send({ success: false, error: 'Project changed. Reload before editing the cut.' });
  const before = structuredClone(current);
  if(document){
    {
      const prior = new Set([...current.sequence.map(c=>`${c.id}:${c.sourceId}`), ...current.layers.map(l=>`${l.id}:${l.nodeId}`)]);
      for(const [placementId, sourceId] of [...document.sequence.map(c=>[c.id,c.sourceId]), ...document.layers.map(l=>[l.id,l.nodeId])]) {
        if(sourceId && !prior.has(`${placementId}:${sourceId}`) && project.nodes[sourceId]) await validateTimelineSource(project,project.nodes[sourceId]);
      }
    }
    applyAssemblySources(project,cutId,document,sources??[]);
  }
  if (title) project.nodes[cutId].title = title;
  if (activate) activateNodeVariant(project, cutId);
  await ProjectService.saveProject(project, undefined, asStep(req.headers, {
    label: document ? describeCutEdit(before, project.timelines[cutId]) : title ? `Renamed the cut to ${title}` : `Switched to the cut ${project.nodes[cutId].title}`,
    ...(activate ? {} : { cutId }), owns: ['cut', 'title'],
  }));
  return { success: true, project };
});

server.get('/api/projects/:id/timelines/:cutId/status',async(req,reply)=>{
 const {id,cutId}=req.params as {id:string;cutId:string};const {project}=await resolveProjectRoot(id);if(!project?.timelines[cutId])return reply.code(404).send({error:'Timeline not found.'});const job=currentMotionJob(id,cutId);return{job,previewUrl:timelinePreviewUrl(project,cutId)};
});
server.post('/api/projects/:id/timelines/:cutId/:action',async(req,reply)=>{
 const {id,cutId,action}=req.params as {id:string;cutId:string;action:string};if(!['prepare','export','source-export'].includes(action))return reply.code(404).send({error:'Unknown timeline operation.'});
 const {revision,profile,intent,colorSpace}=z.object({revision:z.number().int(),profile:deliveryProfileSchema.optional(),intent:z.enum(['offline_edit','master_conform']).optional(),colorSpace:timelineColorSpaceSchema.optional()}).strict().parse(req.body);const {project}=await resolveProjectRoot(id);if(!project?.timelines[cutId])return reply.code(404).send({error:'Timeline not found.'});if(action !== 'prepare' && project.revision!==revision)return reply.code(409).send({error:'Project changed. Reload before continuing.'});
 if(action==='source-export'){const folder=await exportTimelineSources(project,cutId);await recordExport(project,{format:'source',detail:'Source package',cutId,path:folder,warnings:[]});await ProjectService.saveProject(project,undefined,{historyLabel:'Exported source package'});return{folder};}
 const job=startMotionJob(project,cutId,action==='prepare'?'prepare':'render',async(job,signal)=>{if(action==='prepare')await prepareTimeline(project,cutId,job,signal);else await renderTimeline(project,cutId,job,signal,{profile,intent,colorSpace});});return{job};
});
server.delete('/api/projects/:id/timelines/:cutId/job',async req=>{const {id,cutId}=req.params as {id:string;cutId:string};cancelMotionJob(id,cutId);return{success:true};});
server.post('/api/projects/:id/timelines/:cutId/place-source',async(req,reply)=>{
 const {id,cutId}=req.params as {id:string;cutId:string};const input=z.object({revision:z.number().int(),sourceId:z.string(),kind:z.enum(['main','layer']),attachmentId:z.string().optional(),itemId:z.string().optional(),takeId:z.string().optional()}).strict().parse(req.body);const {project}=await resolveProjectRoot(id);const doc=project?.timelines[cutId],rawSource=project?.nodes[input.sourceId];if(!project||!doc||!rawSource)return reply.code(404).send({error:'Timeline or source not found.'});if(input.revision!==project.revision)return reply.code(409).send({error:'Project changed. Reload before placing content.'});
 if (rawSource.videoTakeArchived) return reply.code(422).send({ error: 'Restore this take before placing it.' });
 let source=rawSource;
 let editorialKind: 'dialogue' | 'sound' | undefined;
 if (input.itemId) {
   if (input.kind !== 'layer') return reply.code(400).send({ error: 'Audio belongs in a sound lane.' });
   const dialogueBeat = rawSource.stage === 'script'
     ? (rawSource.artifacts?.scenes ?? [])
         .flatMap((s) => s.elements ?? [])
         .find((el) => el.id === input.itemId && el.kind === 'dialogue')
     : undefined;
   const cue = rawSource.soundItems?.find((entry) => entry.id === input.itemId);
   const preferredVoice = dialogueBeat?.kind === 'dialogue' ? preferredDialogueTake(dialogueBeat) : undefined;
   const take = preferredVoice ?? resolveActiveSoundTake(cue?.spec);
   if (!take || take.id !== input.takeId) return reply.code(422).send({ error: 'Select a current take before placing this item.' });
   editorialKind = dialogueBeat ? 'dialogue' : 'sound';
   const reference = { ownerId: rawSource.id, itemId: input.itemId, takeId: take.id, kind: editorialKind };
   const existing = Object.values(project.nodes).find((node) => node.editorialAudio?.ownerId === reference.ownerId
     && node.editorialAudio.itemId === reference.itemId && node.editorialAudio.takeId === reference.takeId);
   source = existing ?? {
     id: `node_${nanoid(12)}`, type: 'source.audio', stage: 'sound', parentId: null,
     sceneId: rawSource.sceneId, versionLabel: 'v1', modelEngine: 'external', prompt: '',
     title: dialogueBeat?.kind === 'dialogue'
       ? `${dialogueBeat.speaker} · ${dialogueBeat.line.slice(0, 80) || take.label}`
       : `${cue?.title ?? rawSource.title} · ${take.label}`,
     editorialAudio: reference,
     artifacts: { audioUrl: take.audioUrl, metadata: { durationSec: take.durationSec } },
     metadata: { createdAt: new Date().toISOString(), status: 'ready' },
   };
 }
 await validateTimelineSource(project,source);
 const duration=videoSourceDuration(source)??5;
 if(input.kind==='main'){
  if(!availableVideoSource(source))return reply.code(400).send({error:'Choose a source compatible with this editor.'});
  doc.sequence=doc.sequence.filter(c=>c.shotId||c.sourceId||c.sceneId!==source.sceneId);
  const frames = Math.max(1,secondsToFrames(duration,doc.fps));
  const aligned = alignedSourceStart(source, frames, doc.fps, duration);
  doc.sequence.push({id:nanoid(12),sourceId:source.id,shotId:source.shotId,sceneId:source.sceneId,sourceStartSec:aligned.sourceStartSec,frames,volume:1});
 }else{
  const kind=source.type==='assembly.text'?'text':source.artifacts.audioUrl&&!source.artifacts.mediaUrl?'sound':'overlay';
  const laneId = editorialKind && `editorial-${editorialKind}`;
  const laneName = editorialKind === 'dialogue' ? 'Dialogue' : editorialKind ? 'Sound'
    : kind === 'sound' ? 'Audio' : kind === 'text' ? 'Text' : 'Overlays';
  const lane = doc.lanes.find((entry) => entry.kind === kind && (laneId ? entry.id === laneId : !entry.id.startsWith('editorial-')))
    ?? { id: laneId || nanoid(12), name: laneName, kind, volume: 1, muted: false };
  if (!doc.lanes.some((entry) => entry.id === lane.id)) doc.lanes.push(lane);
  const attached=input.attachmentId?doc.sequence.find(c=>c.id===input.attachmentId):undefined;if(input.attachmentId&&!attached)return reply.code(400).send({error:'Choose an existing placement attachment.'});
  doc.layers.push(layerFrames(doc,{id:nanoid(12),nodeId:source.id,kind,laneId:lane.id,offsetSec:0,durationSec:Math.min(duration,attached?framesToSeconds(attached.frames,doc.fps):doc.sequence.length?framesToSeconds(timelineFrames(doc),doc.fps):duration)},attached?.id));
 }
 if (source.editorialAudio) project.nodes[source.id] = source;
 await ProjectService.saveProject(project,undefined,asStep(req.headers,{label:`Added ${source.title} to the cut`,cutId,owns:['cut']}));return{project};
});

server.post('/api/projects/:id/timelines/:cutId/replace-audio', async (req, reply) => {
  const { id, cutId } = req.params as { id: string; cutId: string };
  const input = z.object({
    revision: z.number().int().nonnegative(),
    layerId: z.string().min(1),
    replacementNodeId: z.string().min(1),
  }).strict().parse(req.body ?? {});
  const { project } = await resolveProjectRoot(id);
  const doc = project?.timelines[cutId];
  if (!project || !doc) return reply.code(404).send({ success: false, error: 'Timeline not found.' });
  if (input.revision !== (project.revision ?? 0)) return reply.code(409).send({ success: false, error: 'Project changed. Reload before replacing audio.' });
  const layer = doc.layers.find((item) => item.id === input.layerId && item.kind === 'sound');
  if (!layer) return reply.code(404).send({ success: false, error: 'Placed audio layer not found.' });
  const replacement = resolvePlaceableAudioNode(project.nodes, input.replacementNodeId);
  if (!replacement || !replacement.artifacts.audioUrl) {
    return reply.code(422).send({ success: false, error: 'Choose an audio source or selected voice take with playable audio.' });
  }
  let durationSec = videoSourceDuration(replacement);
  if (typeof durationSec !== 'number') {
    const probed = await probeMedia(containedPath(project.projectRoot, replacement.artifacts.audioUrl));
    durationSec = probed.duration;
  }
  const neededEndSec = layer.sourceStartSec + framesToSeconds(layer.frames, doc.fps);
  if (neededEndSec > durationSec + 1 / doc.fps + 0.00001) {
    return reply.code(422).send({
      success: false,
      error: `Replacement audio (${durationSec.toFixed(2)}s) is shorter than the placed trim (${neededEndSec.toFixed(2)}s). Adjust the layer trim first instead of retiming the timeline.`,
    });
  }
  layer.nodeId = replacement.id;
  await ProjectService.saveProject(project, undefined, asStep(req.headers, {
    label: 'Replaced a sound in the cut', detail: replacement.title, cutId, owns: ['cut'],
  }));
  return { success: true, project };
});

server.post('/api/projects/:id/nodes/:nodeId/pull-rehearsal', async (req, reply) => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const { rehearsalId } = z.object({ rehearsalId: z.string() }).parse(req.body);
  const { project } = await resolveProjectRoot(id);
  const shot = project?.nodes[nodeId];
  const source = project && shot?.stage === 'shot' ? resolvePlan(project, shot.id) : undefined;
  const approved = project && currentGenerationRehearsal(project, source?.previs, source?.plan.id);
  if (!project || !shot || approved?.id !== rehearsalId || !adoptRehearsal(project, shot)) {
    return reply.code(409).send({ error: 'Approve this Shot’s camera in its Previs first.' });
  }
  await ProjectService.saveProject(project, undefined, { historyLabel: 'Updated Shot from rehearsal' });
  return { project };
});

server.post('/api/projects/:id/nodes/:takeId/keep-video-take', async (req, reply) => {
  const { id, takeId } = req.params as { id: string; takeId: string };
  const { project } = await resolveProjectRoot(id);
  const take = project?.nodes[takeId];
  const shot = project?.nodes[take?.shotId ?? take?.parentId ?? ''];
  if (!project || take?.stage !== 'footage' || shot?.stage !== 'shot') {
    return reply.code(404).send({ error: 'Video take not found.' });
  }
  const against = generatedAgainst(shot);
  if (!against) {
    return reply.code(409).send({ error: 'Approve a frame first.' });
  }
  take.keptAgainst = against;
  if (take.movedPlace) {
    delete take.movedPlace;
    delete take.isStale;
    delete take.staleReason;
  }
  await ProjectService.saveProject(project, undefined, { historyLabel: 'Kept video take' });
  return { project, node: take };
});

server.post('/api/projects/:id/nodes/:nodeId/archive-video-take', async (req, reply) => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const { archived } = z.object({ archived: z.boolean() }).parse(req.body);
  const { project } = await resolveProjectRoot(id);
  const take = project?.nodes[nodeId];
  const shot = project?.nodes[take?.parentId ?? ''];
  if (!project || take?.stage !== 'footage' || shot?.stage !== 'shot') return reply.code(404).send({ error: 'Video take not found.' });
  take.videoTakeArchived = archived;
  if (archived) for (const { takes } of Object.values(project.timelines)) if (takes?.[shot.id] === nodeId) delete takes[shot.id];
  await ProjectService.saveProject(project, undefined, asStep(req.headers, { label: `${archived ? 'Archived' : 'Restored'} a take of ${shot.title}`, detail: take.title, owns: ['cut'] }));
  return { project };
});

server.post('/api/projects/:id/nodes/:nodeId/prefer-video-take', async (req, reply) => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const { takeId, placement } = z.object({
    takeId: z.string(),
    /** A clip that plays this take even if it was edited, which otherwise is only offered it. */
    placement: z.object({ timelineId: z.string(), clipId: z.string() }).strict().optional(),
  }).parse(req.body);
  const { project } = await resolveProjectRoot(id);
  const shot = project?.nodes[nodeId];
  const take = project?.nodes[takeId];
  if (!project || shot?.stage !== 'shot' || take?.stage !== 'footage' || take.parentId !== shot.id || take.videoTakeArchived || !take.artifacts.mediaUrl) {
    return reply.code(422).send({ error: 'Choose a rendered take from this Shot.' });
  }
  pickTake(project, shot.id, takeId, placement?.timelineId);
  if (placement) playTakeAt(project, placement.timelineId, placement.clipId, take);
  await ProjectService.saveProject(project, undefined, asStep(req.headers, {
    label: `Picked another take of ${shot.title}`, detail: take.title, cutId: placement?.timelineId ?? project.activeWorkingCutId, owns: ['cut'],
  }));
  return { project };
});

server.post('/api/projects/:id/nodes/:takeId/reuse-take', async (req, reply) => {
  const { id, takeId } = req.params as { id: string; takeId: string };
  const { shotId, revision } = z.object({ shotId: z.string(), revision: z.number().int().nonnegative() }).strict().parse(req.body);
  const { project } = await resolveProjectRoot(id);
  const source = project?.nodes[takeId], shot = project?.nodes[shotId];
  if (!project || !source || source.videoTakeArchived || (source.stage !== 'footage') ||
      (!source.artifacts.mediaUrl && source.type !== 'source.motion') || shot?.stage !== 'shot' || !shot.sceneId)
    return reply.code(400).send({ success: false, error: 'Choose an existing media Take and destination Shot.' });
  if (revision !== (project.revision ?? 0)) return reply.code(409).send({ success: false, error: 'Project changed. Reload before reusing this take.' });
  const clone = structuredClone(source);
  clone.id = 'node_' + nanoid(12);
  clone.parentId = shotId;
  clone.sceneId = shot.sceneId;
  clone.shotId = shotId;
  clone.versionOfId = undefined;
  clone.generatedAgainst = generatedAgainst(shot);
  clone.position = placeDirectorChild(project, clone.stage, shot);
  clone.metadata = { ...clone.metadata, createdAt: new Date().toISOString() };
  clone.artifacts.metadata = { ...clone.artifacts.metadata, reusedFromTakeId: takeId };
  project.nodes[clone.id] = clone;
  await ProjectService.saveProject(project);
  return { success: true, project, node: clone };
});

server.patch('/api/projects/:id/scenes/:sceneId/shots', async (req, reply) => {
  const { id, sceneId } = req.params as { id: string; sceneId: string };
  const { shots, revision, cutId } = z.object({
    shots: z.array(sceneShotSchema),
    cutId: z.string().optional(),
    revision: z.number().int().nonnegative(),
  }).strict().parse(req.body);
  const { project } = await resolveProjectRoot(id);
  const scene = project?.scenes.find((candidate) => candidate.id === sceneId);
  if (!project || !scene) return reply.code(404).send({ success: false, error: 'Scene not found.' });
  if (revision !== (project.revision ?? 0)) {
    return reply.code(409).send({ success: false, error: 'Project changed. Reload before editing the scene.' });
  }
  {
    const cut = project.timelines[cutId ?? project.activeWorkingCutId ?? ''];
    const groups=cut?timelineScenes(cut):[];const placement=groups.find(item=>item.sceneId===sceneId);
    if (!placement) return reply.code(409).send({ success: false, error: 'Add this Scene to the Video before editing its placements.' });
    // The client does not send panel bindings; keep them on the placements it kept.
    placement.shots=shots.map(shot=>{const existing=shot.placementId?placement.shots.find(entry=>entry.placementId===shot.placementId):undefined;return {...shot,angle:existing?.angle,panelOrigin:existing?.panelOrigin};});replaceTimelineScenes(cut!,groups,id=>project.scenes.find(s=>s.id===id)?.targetDurationSec??5);
  }
  await ProjectService.saveProject(project, undefined, asStep(req.headers, { label: `Edited the shots of ${scene.name} in the cut`, cutId: cutId ?? project.activeWorkingCutId, owns: ['cut'] }));
  return { success: true, project };
});

server.post('/api/projects/:id/nodes/:previsId/set/suggest', async (req, reply) => {
  const { id, previsId } = req.params as { id: string; previsId: string };
  const { project, projectRoot } = await resolveProjectRoot(id);
  if (project?.nodes[previsId]?.stage !== 'previs') return reply.code(404).send({ error: 'Previs not found.' });
  try {
    const { locationId } = z.object({ locationId: z.string().min(1).optional() }).parse(req.body ?? {});
    if (locationId && project.assets?.[locationId]?.category !== 'environment') return reply.code(400).send({ error: 'Choose a place in this project.' });
    return await generatePrevisLayout({ project, projectRoot, nodeId: previsId, locationId, generationCache });
  } catch (error: any) {
    return reply.code(error?.statusCode || 502).send({ error: error?.message || 'Could not suggest a set.' });
  }
});

// A shot's camera, duration and action marks in the Previs. Changing them makes its approval stale.
const pathPoint = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);
const cameraPathSchema = z.object({
  easing: z.enum(['linear', 'smooth']),
  keys: z.array(z.object({
    at: z.number().min(0).max(1),
    position: pathPoint,
    target: pathPoint,
    fov: z.number().positive().lt(180),
    roll: z.number().finite().optional(),
    near: z.number().positive().optional(),
  })).min(1).max(4096).refine(keys => keys.every((key, i) => !i || key.at > keys[i - 1].at), 'Camera keys must be in increasing time order'),
});

server.patch('/api/projects/:id/nodes/:previsId/shots/:planId', async (req, reply) => {
  const { id, previsId, planId } = req.params as { id: string; previsId: string; planId: string };
  const input = z.object({
    revision: z.number().int().nonnegative(),
    camera: z.object({ path: cameraPathSchema.optional(), cameraBody: cameraBodySchema.nullish().transform(value => value ?? undefined) }).passthrough().optional(),
    plannedDurationSec: z.number().finite().positive().max(300).optional(),
    actionMarks: z.array(actionMarkSchema).max(40).optional(),
    stagedIn: z.null().optional(),
  }).strict().parse(req.body);
  const { project } = await resolveProjectRoot(id);
  const previs = project?.nodes[previsId];
  const scene = project?.nodes[previs?.parentId ?? ''];
  const plan = scene?.shotList?.find(entry => entry.id === planId);
  if (!project || previs?.stage !== 'previs' || !scene || !plan) return reply.code(404).send({ error: 'Shot plan not found in this Previs.' });
  if (input.revision !== (project.revision ?? 0)) return reply.code(409).send({ error: 'The project changed. Reopen the Previs before saving.' });
  const shot = ensurePrevisShot(project, previs, scene, plan);
  const duration = input.plannedDurationSec ?? shot.plannedDurationSec;
  if (input.actionMarks && typeof duration === 'number' && invalidActionMarks(input.actionMarks, duration).length > 0) {
    return reply.code(422).send({ error: `Action marks must fall within the ${duration.toFixed(2)}s shot.` });
  }
  if (input.camera) {
    const { cameraBody, ...camera } = input.camera;
    const before = shot.camera ?? seedPrevisShot(plan, scene.artifacts.metadata?.aspectRatio, project.aspectRatio).camera;
    shot.camera = { ...camera, ...(cameraBody ? { cameraBody } : {}) } as NonNullable<PrevisShot['camera']>;
    const layout = shotLayout(previs, scene.shotList, planId);
    if (layout?.camera) {
      const framing = reframe(layout, plan, before, shot.camera);
      if (framing !== layout.camera) {
        shot.changes = shotChanges(inheritedLayout(previs, scene.shotList, planId), { ...layout, camera: framing });
      }
    }
    if (typeof camera.shotType === 'string') {
      const shotType = planShotTypeForCamera(plan, camera.shotType);
      if (shotType) plan.shotType = shotType;
    }
  }
  if (input.plannedDurationSec !== undefined) {
    shot.plannedDurationSec = input.plannedDurationSec;
    plan.duration = input.plannedDurationSec;
  }
  if (input.actionMarks) shot.actionMarks = sortActionMarks(input.actionMarks);
  if (input.stagedIn === null) {
    delete shot.stagedIn;
    if (shot.camera) delete shot.camera.path;
    delete shot.changes;
  }
  await ProjectService.saveProject(project, undefined, asStep(req.headers, { label: `Changed the camera of ${plan.label || 'a shot'}`, detail: scene.title }));
  return { success: true, project };
});

server.post('/api/projects/:id/nodes/:previsId/stage-in-place', async (req, reply) => {
  const { id, previsId } = req.params as { id: string; previsId: string };
  const input = z.object({
    planIds: z.array(z.string().min(1)).optional(),
    replace: z.boolean().optional(),
    revision: z.number().int().nonnegative().optional(),
  }).strict().parse(req.body ?? {});
  const { project } = await resolveProjectRoot(id);
  const previs = project?.nodes[previsId];
  const scene = project?.nodes[previs?.parentId ?? ''];
  if (!project || previs?.stage !== 'previs' || !scene) {
    return reply.code(404).send({ error: 'Previs not found.' });
  }
  if (input.revision !== undefined && input.revision !== (project.revision ?? 0)) {
    return reply.code(409).send({ error: 'The project changed. Reopen the Previs before saving.' });
  }

  const staged: string[] = [];
  const skipped: Array<{ planId: string; reason: string }> = [];
  const targetPlans: Array<{ id: string; plan?: import('./domain/storyboard.js').ShotPlan }> = input.planIds
    ? input.planIds.map((planId) => ({ id: planId, plan: (scene.shotList ?? []).find((p) => p.id === planId) }))
    : shotsInCut(scene).map((plan) => ({ id: plan.id, plan }));

  const loadedPlans = new Map<string, PlacePlanStoredData | null>();
  for (const entry of targetPlans) {
    if (!entry.plan) {
      skipped.push({ planId: entry.id, reason: 'Shot plan not found in this scene.' });
      continue;
    }
    const plan = entry.plan;
    const locationId = shotPlaceId(project, scene, plan);
    const asset = locationId ? project.assets?.[locationId] : undefined;
    const placeId = asset?.builtPlaceId;
    const place = placeId ? project.builtPlaces?.[placeId] : undefined;
    if (!placeId || !place) {
      skipped.push({ planId: plan.id, reason: 'Location has no 3D place.' });
      continue;
    }
    const cacheKey = `${placeId}:${place.versionId}`;
    let planData = loadedPlans.get(cacheKey);
    if (planData === undefined) {
      try {
        const planAbs = containedPath(project.projectRoot, placeFiles(placeId, place.versionId).plan);
        const gz = await fs.readFile(planAbs);
        const parsed = JSON.parse(gunzipSync(gz).toString('utf8')) as PlacePlanStoredData;
        planData = parsed?.plan ? parsed : null;
      } catch {
        planData = null;
      }
      loadedPlans.set(cacheKey, planData);
    }
    if (!planData) {
      skipped.push({ planId: plan.id, reason: 'This 3D place has no plan.' });
      continue;
    }
    const result = stageShotInPlace({
      project,
      scene,
      previs,
      plan,
      placeId,
      placePlan: planData.plan,
      replace: input.replace,
    });
    if (result.status === 'skipped') {
      skipped.push({ planId: plan.id, reason: result.reason });
      continue;
    }
    const shot = ensurePrevisShot(project, previs, scene, plan);
    shot.stagedIn = result.stagedIn;
    shot.changes = result.changes;
    shot.camera = { ...shot.camera, path: result.path };
    if (input.replace) delete shot.approvedRehearsal;
    staged.push(plan.id);
  }

  if (staged.length > 0) {
    await ProjectService.saveProject(project, undefined, asStep(req.headers, { label: `Staged ${staged.length === 1 ? 'a shot' : `${staged.length} shots`} in a 3D place`, detail: scene.title }));
  }
  return { success: true, project, staged, skipped };
});

server.put('/api/projects/:id/nodes/:nodeId/previs-blocking', async (req, reply) => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const { project } = await resolveProjectRoot(id);
  const node = project?.nodes[nodeId];
  if (!project || node?.stage !== 'previs') return reply.code(404).send({ error: 'Previs not found.' });
  const input = z.object({
    blocking: previsLayoutSchema,
    /** A shot's own blocking; without it the edit is the Previs set. */
    planId: z.string().min(1).optional(),
    /** The place whose set is edited, when not the scene's own. */
    locationId: z.string().min(1).optional(),
    revision: z.number().int().nonnegative(),
    base: previsLayoutSchema.nullable().optional(),
    appliedDrafts: appliedDraftsSchema.optional(),
  }).parse(req.body);
  // Unrelated writes (storyboard frame renders, other nodes) bump the project revision. Only refuse when this
  // node's stored blocking moved away from the layout the edit started from.
  const scene = project.nodes[node.parentId ?? ''];
  const plan = input.planId ? scene?.shotList?.find(entry => entry.id === input.planId) : undefined;
  if (input.planId && (!scene || !plan)) return reply.code(404).send({ error: 'Shot plan not found in this Previs.' });
  const stored = plan ? shotLayout(node, scene.shotList, plan.id) : previsAt(node, input.locationId).previsBlocking;
  if (input.locationId && project.assets?.[input.locationId]?.category !== 'environment') return reply.code(400).send({ error: 'Choose a place in this project.' });
  const untouched = input.base !== undefined && stableStringify(stored ?? null) === stableStringify(input.base);
  if (input.revision !== (project.revision ?? 0) && !untouched) return reply.code(409).send({ error: 'The project changed. Reopen blocking before saving.' });
  if (!plan && !sceneStageSchema.safeParse(input.blocking).success) {
    return reply.code(422).send({ error: 'Set moving stand-ins in shot blocking.' });
  }
  if (plan && scene) ensurePrevisShot(project, node, scene, plan);
  const resolvedDrafts = input.appliedDrafts?.length
    ? await resolveAppliedDraftEntries(project.projectRoot, input.appliedDrafts, 'previs-layout')
    : undefined;
  const before = { ...node };
  applyPrevisBlocking(project, nodeId, {
    blocking: input.blocking,
    planId: plan?.id,
    locationId: input.locationId,
    appliedDrafts: resolvedDrafts,
    requestTraceId: currentTraceId(),
  });
  await ProjectService.saveProject(project, undefined, asStep(req.headers, { label: plan ? `Moved people or things in ${plan.label || 'a shot'}` : 'Changed the set', detail: scene?.title }));
  return { success: true, project, affectedPlanIds: plan ? undefined : sceneChangeReach(project, before, node) };
});

server.post('/api/projects/:id/nodes/:nodeId/shots/:planId/set-visibility', async (req, reply) => {
  const { id, nodeId, planId } = req.params as { id: string; nodeId: string; planId: string };
  const { project } = await resolveProjectRoot(id);
  const node = project?.nodes[nodeId];
  if (!project || node?.stage !== 'previs') return reply.code(404).send({ error: 'Previs not found.' });
  const match = planById(project, nodeId, planId);
  if (!match) return reply.code(404).send({ error: 'Shot plan not found.' });
  const { hideSet } = z.object({ hideSet: z.boolean() }).parse(req.body);
  const shot = ensurePrevisShot(project, node, match.planOwner, match.plan);
  const changes = { ...shot.changes };
  if (hideSet) changes.hideSet = true;
  else delete changes.hideSet;
  shot.changes = Object.keys(changes).length ? changes : undefined;
  await ProjectService.saveProject(project, undefined, asStep(req.headers, { label: `${hideSet ? 'Hid' : 'Showed'} the set in ${match.plan.label || 'a shot'}` }));
  return { success: true, project };
});

server.post('/api/projects/:id/nodes/:nodeId/shots/:planId/keep-camera', async (req, reply) => {
  const { id, nodeId, planId } = req.params as { id: string; nodeId: string; planId: string };
  const { project } = await resolveProjectRoot(id);
  const node = project?.nodes[nodeId];
  if (!project || node?.stage !== 'previs') return reply.code(404).send({ error: 'Previs not found.' });
  if (!keepCamera(project, node, planId)) return reply.code(409).send({ error: 'Approve the camera again.' });
  await ProjectService.saveProject(project, undefined, { historyLabel: 'Kept approved camera' });
  return { success: true, project };
});

// Approving a shot locks its camera and timing; the first approval creates its Shot node.
server.post('/api/projects/:id/nodes/:nodeId/shots/:planId/approve', async (req, reply) => {
  const { id, nodeId, planId } = req.params as { id: string; nodeId: string; planId: string };
  const { project } = await resolveProjectRoot(id);
  const node = project?.nodes[nodeId];
  if (!project || node?.stage !== 'previs') return reply.code(404).send({ error: 'Previs not found.' });
  const { planOwner: board, plan: panel } = planById(project, node.id, planId) ?? {};
  const shotRecord = board && panel ? ensurePrevisShot(project, node, board, panel) : undefined;
  const durationSec = rehearsalDuration(panel, shotRecord);
  if (!board || !panel || !durationSec || durationSec <= 0 || durationSec > 300 || !Number.isFinite(durationSec)) {
    return reply.code(422).send({ error: 'A saved shot plan and positive rehearsal duration are required.' });
  }
  const offset = z.tuple([z.number().finite().min(-10).max(10), z.number().finite().min(-10).max(10), z.number().finite().min(-10).max(10)]);
  const shotCamera = shotRecord!.camera;
  const effective = effectivePlan(panel, shotCamera);
  const spec = shotSpecFromPanel(effective, { aperture: shotCamera?.aperture,
    viewpointSubject: shotViewpointSubject(project.assets, effective) });
  const cameraDefaults = rehearsalCameraDefaults(panel, shotCamera);
  const camera = z.object({
    cameraBody: cameraBodySchema.optional(),
    cameraMovement: z.enum(REHEARSAL_MOVES),
    path: cameraPathSchema.optional(),
    cameraOffset: offset.optional(),
    targetOffset: offset.optional(),
    lensFocalLength: z.string().optional(),
    aperture: z.string().optional(),
  }).passthrough().safeParse({ cameraMovement: 'static', lensFocalLength: cameraDefaults.lens ?? '35mm Prime', aperture: cameraDefaults.aperture, ...shotCamera });
  if (!camera.success) return reply.code(422).send({ error: 'Choose a supported camera move and valid framing offsets.' });
  const aspectRatio = rehearsalPanelAspectRatio(panel, camera.data.aspectRatio ?? board.artifacts.metadata?.aspectRatio, project.aspectRatio);
  // Judge the camera that will actually be rendered, not only the layout's side: cutaways can move it across the line.
  const layout = shotLayout(node, board.shotList, panel.id);
  const [ratioWidth, ratioHeight] = aspectRatio.split(':').map(Number);
  const aspect = ratioWidth && ratioHeight ? ratioWidth / ratioHeight : 16 / 9;
  const plannedFrames = camera.data.path ? pathFrames(camera.data.path, durationSec) : layout && planPrevisCamera(layout, camera.data.cameraMovement, durationSec, camera.data.lensFocalLength, aspect,
    shotCamera?.shotType, camera.data.cameraOffset, camera.data.targetOffset,
    effectiveOptics(project.camera, camera.data.cameraBody, aspect, camera.data.lensFocalLength));
  const specIssues = validatePrevisAgainstSpec(layout, spec, {
    lensFocalLength: shotCamera?.lensFocalLength, aperture: shotCamera?.aperture,
  }, layout && {
    holdsDirection: previsHoldsScreenDirection(layout, camera.data.cameraMovement, shotCamera?.shotType),
    ...plannedDirections(layout, plannedFrames),
  });
  const blockers = specIssues.filter(issue => issue.severity === 'block');
  const warnings = specIssues.filter(issue => issue.severity === 'warn');
  if (blockers.length) {
    return reply.code(422).send({ error: 'The previs does not match the shot plan spec.', reasons: blockers.map(issue => issue.message), issues: blockers });
  }
  const outOfBoundsMarks = invalidActionMarks(shotRecord!.actionMarks, durationSec);
  if (outOfBoundsMarks.length) {
    return reply.code(422).send({
      error: `Action marks must fall within the ${durationSec.toFixed(2)}s rehearsal duration.`,
      reasons: outOfBoundsMarks.map(mark => `"${mark.label}" at ${mark.atSec.toFixed(2)}s exceeds ${durationSec.toFixed(2)}s.`),
    });
  }
  const context = resolveRehearsalContext(project, board, panel, aspectRatio, node);
  const record = shotRecord!;
  record.plannedDurationSec = durationSec;
  record.approvedRehearsal = {
    id: nanoid(12),
    durationSec,
    aspectRatio,
    fps: project.fps,
    camera: camera.data,
    context,
    action: rehearsalAction(context.panel),
    referenceUrl: context.panel.referenceUrl,
    detailLevel: node.previsDetailLevel ?? DEFAULT_PREVIS_DETAIL,
    blocking: structuredClone(layout),
    ownChanges: structuredClone(record.changes),
    ownCamera: structuredClone(record.camera ?? {}),
    ...(record.actionMarks?.length ? { actionMarks: structuredClone(sortActionMarks(record.actionMarks)) } : {}),
  };
  const firstApproval = !shotInPrevis(project, node.id, panel.id);
  const shot = createShot(project, board, panel, { owner: node });
  await ProjectService.saveProject(project, undefined, { historyLabel: firstApproval ? 'Approved shot and created its Shot' : 'Approved shot' });
  return { success: true, project, warnings, shotId: shot.id };
});

server.post('/api/projects/:id/nodes/:nodeId/previs-layout', async (req, reply) => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const { project, projectRoot } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ error: 'Previs node not found.' });
  const { detailLevel, planId } = z.object({
    detailLevel: z.enum(PREVIS_DETAIL_LEVELS).optional(),
    planId: z.string().min(1).optional(),
  }).strict().parse(req.body ?? {});
  try {
    const { layout, traceId } = await generatePrevisLayout({
      project,
      projectRoot,
      nodeId,
      planId,
      detailLevel,
      generationCache,
    });
    return { layout, ...(traceId ? { traceId, draftId: traceId } : {}) };
  } catch (error: any) {
    return reply.code(error?.statusCode || 502).send({
      error: error instanceof Error ? error.message : 'Could not generate a 3D layout.',
      ...(error?.traceId ? { traceId: error.traceId } : {}),
    });
  }
});

/** Drafts the shots of every given scene that has none, in the background. */
server.post('/api/projects/:id/shot-plan-batch', async (req, reply) => {
  const { id } = req.params as { id: string };
  const input = z.object({
    nodeIds: z.array(z.string().min(1)).min(1).max(200),
    modelEngine: languageEngine.optional(),
    modelName: z.string().trim().min(1).max(200).optional(),
  }).strict().parse(req.body ?? {});
  const { project, projectRoot } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ error: 'Project not found.' });
  const modelEngine = input.modelEngine ?? await defaultLanguageEngine();
  const modelName = modelEngine === 'ollama' ? await resolveOllamaModel(input.modelName) : input.modelName;
  const job = startShotPlanBatch({
    project,
    projectRoot,
    nodeIds: input.nodeIds,
    plan: async ({ project: fresh, scene, input: scenePlan, signal }) => {
      const drafted = await generateDraftWithLineage(generationCache, {
        scope: undefined,
        task: 'skill-v1',
        inputs: ['shotListPlanner', scenePlan, modelEngine, modelName],
        projectRoot, project: fresh, nodeId: scene.id,
        generate: () => SkillRegistry.execute<unknown, { panels: import('./domain/storyboard.js').ShotPlan[] }>('shotListPlanner', scenePlan, {
          signal, timeoutMs: generationBudget(skillGenerationTask('shotListPlanner'), modelEngine), projectRoot, modelEngine, modelName,
          styleGuideMd: fresh.styleMarkdown, styleTokensJson: fresh.styleTokens,
        }),
      });
      return { panels: drafted.value.panels, lineage: drafted.lineage };
    },
  });
  return { success: true, job };
});

server.post('/api/projects/:id/nodes/:nodeId/previs-batch', async (req, reply) => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const input = z.object({
    revision: z.number().int().nonnegative(),
    planIds: z.array(z.string().min(1)).optional(),
    overwrite: z.boolean().optional(),
    detailLevel: z.enum(PREVIS_DETAIL_LEVELS).optional(),
    aspectRatio: z.string().trim().min(1).max(40).optional(),
  }).strict().parse(req.body ?? {});
  const { project, projectRoot } = await resolveProjectRoot(id);
  const board = project?.nodes[nodeId];
  if (!project || !board || board.stage !== 'scene') {
    return reply.code(404).send({ error: 'Scene not found.' });
  }
  if (input.revision !== (project.revision ?? 0)) {
    return reply.code(409).send({ error: 'Project changed. Reload before starting Previs batch.' });
  }
  const job = startPrevisBatchJob({
    project,
    projectRoot,
    nodeId,
    planIds: input.planIds,
    overwrite: input.overwrite,
    detailLevel: input.detailLevel,
    aspectRatio: input.aspectRatio,
    generateLayout: (opts) => generatePrevisLayout({ ...opts, generationCache }),
  });
  return { success: true, job };
});

server.get('/api/projects/:id/previs-batch/:jobId', async (req, reply) => {
  const { id, jobId } = req.params as { id: string; jobId: string };
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ error: 'Project not found.' });
  const job = getPrevisBatchJob(jobId);
  if (!job || job.projectId !== project.id) {
    return reply.code(404).send({ error: 'Previs batch job not found.' });
  }
  return { success: true, job };
});

server.get('/api/projects/:id/previs-batch', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { nodeId } = z.object({ nodeId: z.string().min(1) }).parse(req.query);
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ error: 'Project not found.' });
  return { success: true, job: getActivePrevisBatchJob(project.id, nodeId) ?? null };
});



server.get('/api/projects/:id/nodes/:nodeId/motion', async req => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const { project } = await resolveProjectRoot(id);
  if (!project) throw Object.assign(new Error('Project not found.'), { statusCode: 404 });
  const node = motionNode(project, nodeId);
  const job = currentMotionJob(id, nodeId);
  return { ...await motionDescription(project, node), job: job ? { ...job, previewUrl: motionPreviewUrl(project, nodeId) } : undefined };
});
server.get('/api/projects/:id/nodes/:nodeId/motion/file', async req => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const { file } = z.object({ file: z.string().min(1) }).parse(req.query);
  const { project } = await resolveProjectRoot(id);
  if (!project) throw Object.assign(new Error('Project not found.'), { statusCode: 404 });
  const node = motionNode(project, nodeId), description = await motionDescription(project, node);
  const selected = description.files.find(item => item.path === file);
  if (!selected) throw Object.assign(new Error('The source file is unavailable. Restore it and retry loading.'), { statusCode: 404 });
  if (selected.size > 1024 * 1024) throw Object.assign(new Error('Choose a source file smaller than 1 MB.'), { statusCode: 400 });
  return { content: await fs.readFile(containedPath(motionRoot(project, node), file), 'utf8') };
});
server.put('/api/projects/:id/nodes/:nodeId/motion/file', async (req, reply) => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const input = z.object({ revision: z.number().int(), file: z.string(), content: z.string().max(1024 * 1024) }).strict().parse(req.body);
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ error: 'Project not found.' });
  if (project.revision !== input.revision) return reply.code(409).send({ error: 'Project changed. Reload before editing source.' });
  const node = motionNode(project, nodeId), description = await motionDescription(project, node);
  if (!description.files.some(file => file.path === input.file)) return reply.code(400).send({ error: 'Choose an existing source file.' });
  const root = await importMotionSource(project, motionRoot(project, node), description.composition);
  await fs.writeFile(containedPath(project.projectRoot, root + '/' + input.file), input.content);
  updateMotionSource(node, description.composition, root);
  await ProjectService.saveProject(project, undefined, { historyLabel: 'Edited Motion source' });
  return { project };
});
server.post('/api/projects/:id/nodes/:nodeId/motion/export', async req => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const { project } = await resolveProjectRoot(id);
  if (!project) throw Object.assign(new Error('Project not found.'), { statusCode: 404 });
  const node = motionNode(project, nodeId), composition = motionCompositionSchema.parse(node.artifacts.metadata!.motion);
  const relative = await importMotionSource(project, motionRoot(project, node), composition);
  const destination = containedPath(project.projectRoot, 'exports/motion/' + nanoid(10));
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.rename(containedPath(project.projectRoot, relative), destination);
  await fs.writeFile(path.join(destination, 'shotgraph-motion.json'), JSON.stringify(composition, null, 2));
  return { folder: destination };
});
server.patch('/api/projects/:id/nodes/:nodeId/motion', async (req, reply) => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const input = z.object({ revision: z.number().int(), composition: motionCompositionSchema }).strict().parse(req.body);
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ error: 'Project not found.' });
  if (input.revision !== project.revision) return reply.code(409).send({ error: 'Project changed. Reload before saving.' });
  const node = motionNode(project, nodeId);
  updateMotionSource(node, input.composition);
  await ProjectService.saveProject(project, undefined, { historyLabel: 'Edited Motion composition settings' });
  return { project };
});
server.post('/api/projects/:id/nodes/:nodeId/motion/import', async (req, reply) => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const input = z.object({ revision: z.number().int(), sourcePath: z.string().min(1), composition: motionCompositionSchema }).strict().parse(req.body);
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ error: 'Project not found.' });
  if (input.revision !== project.revision) return reply.code(409).send({ error: 'Project changed. Reload before importing.' });
  const node = motionNode(project, nodeId);
  if (node.type !== 'source.motion') return reply.code(400).send({ error: 'Import source on a Motion Take.' });
  const root = await importMotionSource(project, input.sourcePath, input.composition);
  updateMotionSource(node, input.composition, root);
  await ProjectService.saveProject(project, undefined, { historyLabel: 'Imported Motion source project' });
  return { project };
});
server.post('/api/projects/:id/nodes/:nodeId/motion/:action', async (req, reply) => {
  const { id, nodeId, action } = req.params as { id: string; nodeId: string; action: string };
  if (!['prepare', 'render', 'generate'].includes(action)) return reply.code(404).send({ error: 'Unknown Motion action.' });
  const input = z.object({ revision: z.number().int(), install: z.boolean().optional(), fresh: z.boolean().optional() }).strict().parse(req.body);
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ error: 'Project not found.' });
  if (input.revision !== project.revision) return reply.code(409).send({ error: 'Project changed. Reload before continuing.' });
  const node = motionNode(project, nodeId);
  if (action === 'generate' && node.type !== 'source.motion') return reply.code(400).send({ error: 'Generate Motion Takes from a Shot. Add them to Motion to compose the result.' });
  if (action === 'generate' && !languageEngine.safeParse(node.modelEngine).success) return reply.code(400).send({ error: 'Choose a language model for this Motion node.' });
  const inputIdentity = motionIdentity(project, node);
  const job = startMotionJob(project, nodeId, action as 'prepare' | 'render' | 'generate', async (job, signal) => {
    if (action === 'prepare') { await prepareMotion(project, nodeId, job, signal, input.install); return; }
    if (action === 'render') { await renderMotion(project, nodeId, job, signal); return; }
    const shot = project.nodes[node.shotId!], scene = project.scenes.find(item => item.id === shot.sceneId);
    const resolvedShotAssets = resolveNodeAssets(project, shot.id).map(({ asset, variant }) => ({
      title: asset.name,
      category: asset.category,
      variant: variant.label,
      description: [asset.coreDescription, variant.promptDelta].filter(Boolean).join('. '),
    }));
    const previsSeed = resolveShotPrevisSeed(project, shot, node.artifacts.metadata?.motion?.durationSec);
    const brief = shotGenerationBrief(project, shot.id);
    const shotAction = [brief?.action || shot.prompt, shot.extraDirection?.trim()].filter(Boolean).join('\n');
    const planning = { shot: { title: shot.title, prompt: shotAction, ...(shot.extraDirection?.trim() ? { extraDirection: shot.extraDirection.trim() } : {}), plannedDurationSec: shot.plannedDurationSec, shotContextOverrides: shot.shotContextOverrides, direction: effectiveTreatment(project, shot), assets: resolvedShotAssets }, scene: scene && { name: scene.name, targetDurationSec: scene.targetDurationSec }, shotList: resolvePlan(project, shot.id)?.scene.shotList, ancestors: [] as unknown[], direction: effectiveTreatment(project, shot), output: node.artifacts.metadata?.motion, ...(previsSeed ? { previs: previsSeed } : {}) };
    let ancestor = project.nodes[shot.parentId ?? ''];
    while (ancestor) { planning.ancestors.push({ stage: ancestor.stage, title: ancestor.title, prompt: ancestor.prompt, text: (ancestor.stage === 'story' ? storyText(ancestor.artifacts) : ancestor.artifacts.synopsis) || ancestor.artifacts.logLine || ancestor.artifacts.pitch || ancestor.artifacts.textContent, ...(ancestor.stage === 'ideation' ? { pitch: ancestor.artifacts.pitch, logLine: ancestor.artifacts.logLine, dramaticQuestion: ancestor.artifacts.dramaticQuestion, payoff: ancestor.artifacts.payoff, answers: ideaAnswers(ancestor.artifacts.ideaTurns), formatNotes: ancestor.artifacts.formatNotes, tags: ancestor.artifacts.tags } : {}), ...(ancestor.stage === 'story' ? { angle: ancestor.artifacts.angle, synopsis: ancestor.artifacts.synopsis, payoff: ancestor.artifacts.payoff, structure: ancestor.artifacts.structure, characters: ancestor.artifacts.characters } : {}), ...(ancestor.stage === 'script' ? { spokenDialogue: compileScriptDialogue(ancestor.artifacts.scenes) || ancestor.prompt, visualAction: compileScriptAction(ancestor.artifacts.scenes) || ancestor.artifacts.textContent, scenes: ancestor.artifacts.scenes } : {}), shotList: ancestor.shotList, ...(ancestor.lookShift ? { lookShift: ancestor.lookShift } : {}) }); ancestor = project.nodes[ancestor.parentId ?? '']; }
    await withSpan('context.resolve motion-planning', 'context', { 'studio.shot.id': shot.id, 'studio.scene.id': scene?.id }, span => recordInput({ planning, ancestorIds: planningAncestorIds(project, shot), previsSeed: Boolean(previsSeed) }, span));
    job.provider = node.modelEngine; job.timeoutMs = generationBudget('motion', node.modelEngine);
    job.message = 'Generating a complete composition from the Shot plan…';
    const model = node.modelEngine === 'ollama' ? await resolveOllamaModel(node.modelName) : node.modelName;
    const { prompt: generationPrompt, cacheKey, sections: motionSections } = buildMotionGenerationPrompt({ planning, motionDirection: node.prompt, hasPrevisBlocking: Boolean(previsSeed), owners: { motionNodeId: node.id, shotId: shot.id } });
    await withSpan('prompt.assemble motion-source', 'prompt', { [ATTR.nodeId]: node.id, 'studio.motion.cache_key': cacheKey }, span => recordPrompt({ prompt: generationPrompt, sections: motionSections }, span));
    const generated = await generationCache.run(project.id, cacheKey, [node.modelEngine, model, node.prompt, planning], async () => { const candidate = z.object({ composition: motionCompositionSchema, files: z.record(z.string()) }).strict().parse(await runModelJson(
      generationPrompt,
      node.modelEngine, { cwd: project.projectRoot, model: model || undefined, signal, timeoutMs: job.timeoutMs }));
      await validateGeneratedMotion(project, nodeId, candidate.composition, candidate.files, job, signal);
      return candidate;
    }, { fresh: input.fresh });
    const result = generated.value;
    signal.throwIfAborted();
    const fresh = await ProjectService.loadProject(project.projectRoot);
    if (motionIdentity(fresh, motionNode(fresh, nodeId)) !== inputIdentity) throw new Error('The plan or source changed during generation. Generate again with the latest plan.');
    const target = motionNode(fresh, nodeId), root = await writeMotionSource(fresh, result.files, result.composition);
    updateMotionSource(target, result.composition, root);
    if (!generated.cached) stampTrace(target, job.traceId, { action: 'motion.generate' });
    await ProjectService.saveProject(fresh, undefined, { historyLabel: 'Generated Motion composition from Shot' });
    await recordGenerationSafely(fresh.projectRoot, { path: root, kind: 'motionSource', nodeId, traceId: job.traceId, provider: node.modelEngine });
    job.message = 'Source composition generated. Prepare preview to inspect it.';
  });
  return { job };
});
server.delete('/api/projects/:id/nodes/:nodeId/motion/job', async req => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  cancelMotionJob(id, nodeId); return { success: true };
});
server.post('/api/projects/:id/nodes/:nodeId/use-in-video', async (req, reply) => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const { videoId, revision } = z.object({ videoId: z.string(), revision: z.number().int() }).strict().parse(req.body);
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ error: 'Project not found.' });
  if (revision !== project.revision) return reply.code(409).send({ error: 'Project changed. Reload before connecting.' });
  const source = project.nodes[nodeId], doc = project.timelines[videoId];
  const candidateShot = project.nodes[source?.shotId ?? source?.parentId ?? ''];
  const shot = candidateShot?.stage === 'shot' ? candidateShot : undefined;
  const kind = classifyTimelineSource(source);
  const standaloneVideo = source && !shot && hasVideoMedia(source);
  if (!doc || !source || source.videoTakeArchived || !availableVideoSource(source) ||
      (kind !== 'real_take' && kind !== 'motion' && kind !== 'still' && !standaloneVideo)) {
    return reply.code(422).send({ error: 'Choose a video take or a code take with its source.' });
  }
  await validateTimelineSource(project,source);
  // A Shot's placements play its ★ take, so placing a take makes it the ★.
  const pickedBefore = doc.takes?.[shot?.id ?? ''];
  if (shot && kind !== 'still') pickTake(project, shot.id, source.id, videoId);
  const duration = videoSourceDuration(source) ?? shot?.plannedDurationSec ?? 5;
  const frames = Math.max(1, secondsToFrames(duration, doc.fps));
  const slot = shot && doc.sequence.find(clip => clip.shotId === shot.id && clip.id.startsWith('film_'));
  if (slot) {
    const aligned = alignedSourceStart(source, Math.min(slot.frames, frames), doc.fps, duration);
    const nextStart = source.actionAlignment ? aligned.sourceStartSec : slot.sourceStartSec;
    if (slot.sourceId === source.id && slot.sourceStartSec === nextStart && pickedBefore === doc.takes?.[shot.id]) return { project };
    slot.sourceId = source.id;
    slot.sourceStartSec = nextStart;
    slot.frames = Math.min(slot.frames, frames);
  } else {
    const aligned = alignedSourceStart(source, frames, doc.fps, duration);
    if (shot) doc.sequence = doc.sequence.filter(clip => clip.shotId || clip.sourceId || clip.sceneId !== shot.sceneId);
    doc.sequence.push({ id: nanoid(12), sourceId: source.id, shotId: shot?.id,
      sceneId: shot?.sceneId ?? source.sceneId, sourceStartSec: aligned.sourceStartSec, frames, volume: 1 });
  }
  await ProjectService.saveProject(project, undefined, asStep(req.headers, { label: `Used ${source.title} in the cut`, cutId: videoId, owns: ['cut'] }));
  return { project };
});



server.get('/api/projects/:id/comfy/workflows', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
  const includeDisabled = (req.query as { includeDisabled?: string }).includeDisabled === 'true';
  const preferences = await getProviderPreferences();
  const { models } = preferences;
  const workflows = (await listWorkflows(project)).filter(workflow => {
    if (!workflow) return false;
    const access = models['workflow:' + workflow.id];
    return includeDisabled || !access || (access.enabled && access.allowed.includes(workflow.kind === 'image' ? 'Image' : 'Video'));
  });
  const { defaults } = preferences;
  const defaultWorkflowIds = {
    image: defaults.Image?.slice('workflow:'.length),
    video: defaults.Video?.slice('workflow:'.length),
  };
  if (!includeDisabled) {
    const preferred = (workflow: typeof workflows[number]) => workflow?.id === defaultWorkflowIds[workflow?.kind ?? 'image'];
    workflows.sort((left, right) => Number(preferred(right)) - Number(preferred(left)));
  }
  return { success: true, defaultWorkflowIds, workflows: workflows.map((workflow) =>
    workflow && {
      id: workflow.id,
      name: workflow.name,
      kind: workflow.kind,
      seed: Boolean(workflow.seed),
      reference: Boolean(workflow.reference),
      bindings: {
        negativePrompt: Boolean(workflow.negativePrompt),
        endReference: Boolean(workflow.endReference),
        motionReference: Boolean(workflow.motionReference),
        cleanMotionReference: Boolean(workflow.cleanMotionReference),
        width: Boolean(workflow.width),
        height: Boolean(workflow.height),
        frames: Boolean(workflow.frames),
        fps: Boolean(workflow.fps),
        durationSec: Boolean(workflow.durationSec),
      },
    }) };
});

server.post('/api/projects/:id/comfy/workflows', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
  const workflow = workflowSchema.parse(req.body);
  return { success: true, workflow: await saveWorkflow(project, workflow) };
});

const comfyJobInput = z.object({
  nodeId: z.string().min(1), workflowId: z.string().min(1), prompt: z.string().trim().min(1).max(20000),
  reference: z.string().optional(), seed: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
  fresh: z.boolean().optional(),
}).strict();

const shotVideoInput = comfyJobInput.omit({ workflowId: true, prompt: true }).extend({
  modelId: z.string().min(1),
  reviewId: z.string().optional(),
  note: z.string().trim().max(1000).optional(),
}).strict();

server.post('/api/projects/:id/shot-video/:providerId/:action', async (req, reply) => {
  const { id, providerId, action } = z.object({
    id: z.string(), providerId: z.string(), action: z.enum(['review', 'generate']),
  }).parse(req.params);
  const { project } = await resolveProjectRoot(id);
  const input = shotVideoInput.parse(req.body);
  const provider = shotVideoProvider(providerId);
  if (!project || project.nodes[input.nodeId]?.stage !== 'shot' || !provider)
    return reply.code(404).send({ error: 'Shot or video provider not found.' });
  if (action === 'review') return { provider: provider.id, review: await provider.review(project, input) };
  if (!input.reviewId) return reply.code(422).send({ error: 'Review the Shot inputs before generating.' });
  return { provider: provider.id, job: await provider.start(project, input) };
});

server.get('/api/projects/:id/shot-video/:providerId/nodes/:nodeId/latest', async (req, reply) => {
  const { id, providerId, nodeId } = req.params as { id: string; providerId: string; nodeId: string };
  const { project } = await resolveProjectRoot(id);
  const provider = shotVideoProvider(providerId);
  if (!project || project.nodes[nodeId]?.stage !== 'shot' || !provider)
    return reply.code(404).send({ error: 'Shot or video provider not found.' });
  const job = await provider.latest(project, nodeId);
  return { success: true, job: job && !project.nodes[provider.takeId(job.id)] ? job : undefined };
});

server.get('/api/projects/:id/shot-video/:providerId/jobs/:jobId', async (req, reply) => {
  const { id, providerId, jobId } = req.params as { id: string; providerId: string; jobId: string };
  const { project } = await resolveProjectRoot(id);
  const provider = shotVideoProvider(providerId);
  if (!project || !provider) return reply.code(404).send({ error: 'Project or video provider not found.' });
  const job = await provider.get(project, jobId);
  if (project.nodes[job.nodeId]?.stage !== 'shot') return reply.code(404).send({ error: 'Video job not found.' });
  return { success: true, job };
});

server.post('/api/projects/:id/shot-video/:providerId/jobs/:jobId/cancel', async (req, reply) => {
  const { id, providerId, jobId } = req.params as { id: string; providerId: string; jobId: string };
  const { project } = await resolveProjectRoot(id);
  const provider = shotVideoProvider(providerId);
  if (!project || !provider) return reply.code(404).send({ error: 'Project or video provider not found.' });
  const job = await provider.cancel(project, jobId);
  if (!job) return reply.code(404).send({ error: 'Video job not found.' });
  return { success: true, job };
});

server.post('/api/projects/:id/comfy/jobs/review', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
  return { success: true, review: await inspectMediaJob(project, comfyJobInput.parse(req.body)) };
});

const takeBatchInput = z.object({
  providerId: z.string().default('comfyui'),
  modelId: z.string().min(1),
  planIds: z.array(z.string().min(1)).max(200).optional(),
  /** One more take of a single shot, whether or not it has some. */
  another: z.object({ note: z.string().trim().max(1000).optional() }).strict().optional(),
}).strict().refine((input) => !input.another || input.planIds?.length === 1, 'Ask for another take of one shot at a time.');

/** What making the Scene's takes would involve. Nothing runs. */
server.get('/api/projects/:id/nodes/:nodeId/take-batch', async (req, reply) => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const { modelId } = z.object({ modelId: z.string().optional() }).parse(req.query);
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ error: 'Project not found.' });
  return {
    planIds: shotsForTakes(project, nodeId).map((shot) => shot.planId),
    ...(modelId ? { secondsEach: await usualTakeSec(project, modelId) } : {}),
  };
});

/** Makes and saves a take for each of the Scene's shots whose frames are approved, in the background. */
server.post('/api/projects/:id/nodes/:nodeId/take-batch', async (req, reply) => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const { providerId, modelId, planIds, another } = takeBatchInput.parse(req.body ?? {});
  const { project, projectRoot } = await resolveProjectRoot(id);
  const provider = shotVideoProvider(providerId);
  if (!project || !provider) return reply.code(404).send({ error: 'Project or video provider not found.' });
  const job = startTakeBatch({
    project, projectRoot, sceneId: nodeId, provider, modelId, planIds, another,
    save: async (jobId) => saveGeneratedMedia(await ProjectService.loadProject(projectRoot, { trackOpened: false }), provider, jobId, true),
  });
  return reply.code(202).send({ success: true, job });
});

server.get('/api/projects/:id/jobs', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
  return { success: true, jobs: await listProjectJobs(project) };
});

server.post('/api/projects/:id/jobs/:jobId/cancel', async (req, reply) => {
  const { id, jobId } = req.params as { id: string; jobId: string };
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
  const job = await cancelProjectJob(project, jobId);
  if (!job) return reply.code(404).send({ success: false, error: 'Job not found.' });
  return { success: true, job };
});

server.get('/api/projects/:id/jobs/events', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
  reply.hijack();
  reply.raw.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  reply.raw.write(`event: studio:jobs\ndata: ${JSON.stringify({ projectId: id, timestamp: Date.now() })}\n\n`);
  const unsubscribe = onJobChange(id, (payload) => {
    if (!reply.raw.writableEnded) {
      reply.raw.write(`event: studio:jobs\ndata: ${JSON.stringify(payload)}\n\n`);
    }
  });
  const keepAlive = setInterval(() => {
    if (!reply.raw.writableEnded) reply.raw.write(': keepalive\n\n');
  }, 25_000);
  keepAlive.unref?.();
  req.raw.on('close', () => {
    clearInterval(keepAlive);
    unsubscribe();
  });
});

server.get('/api/projects/:id/comfy/jobs', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
  const recorded = (await listMediaJobs(project)).slice(0, 30);
  const active = new Set(recorded.filter(job => job.status === 'waiting').slice(0, 6).map(job => job.id));
  const jobs = await Promise.all(recorded.map(job => active.has(job.id)
    ? getMediaJob(project, job.id).catch(() => job) : job));
  return { success: true, jobs: jobs.filter(Boolean) };
});

server.post('/api/projects/:id/comfy/jobs/:jobId/cancel', async (req, reply) => {
  const { id, jobId } = req.params as { id: string; jobId: string };
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
  const job = await requestJobCancellation(project, jobId);
  if (!job) return reply.code(404).send({ success: false, error: 'Job not found.' });
  return { success: true, job };
});

server.post('/api/projects/:id/comfy/jobs', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
  const input = comfyJobInput.parse(req.body);
  if (project.nodes[input.nodeId]?.stage === 'shot') {
    return reply.code(422).send({ success: false, error: 'Review and generate video through the Shot provider.' });
  }
  return { success: true, job: await startMediaJob(project, input) };
});

server.get('/api/projects/:id/comfy/nodes/:nodeId/latest', async (req, reply) => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const { project } = await resolveProjectRoot(id);
  if (!project?.nodes[nodeId]) return reply.code(404).send({ success: false, error: 'Node not found.' });
  const job = await latestMediaJob(project, nodeId);
  return { success: true, job: job && !project.nodes['node_comfy_' + job.id] ? job : undefined };
});

server.get('/api/projects/:id/comfy/jobs/:jobId', async (req, reply) => {
  const { id, jobId } = req.params as { id: string; jobId: string };
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
  return { success: true, job: await getMediaJob(project, jobId) };
});

const refuse = (statusCode: number, message: string): never => {
  throw Object.assign(new Error(message), { statusCode });
};

/** Saves finished media beside the node that asked for it: a video becomes a take of its Shot. */
async function saveGeneratedMedia(project: FilmProject, provider: ShotVideoProvider, jobId: string, requireShot: boolean) {
  const { projectRoot } = project;
  const job = await provider.get(project, jobId);
  if (requireShot && project.nodes[job.nodeId]?.stage !== 'shot') refuse(404, 'Video job not found.');
  if (job.status !== 'complete' || !job.media) return refuse(409, 'Wait for the generated media before saving.');
  const nodeId = provider.takeId(job.id);
  const source = project.nodes[job.nodeId];
  if (!source) return refuse(409, 'The initiating node was removed.');
  if (project.nodes[nodeId]) return { project, node: project.nodes[nodeId] };
  const isVideo = source.stage === 'shot';
  const mediaPath = containedPath(projectRoot, job.media);
  containedPath(await fs.realpath(projectRoot), await fs.realpath(mediaPath));
  const media = await probeMedia(mediaPath);
  if (isVideo && !media.hasVideo) refuse(422, provider.label + ' did not return video.');
  const fresh = await ProjectService.loadProject(projectRoot);
  if (!fresh.nodes[source.id]) refuse(409, 'The initiating node was removed.');
  if (!fresh.nodes[nodeId]) {
    fresh.nodes[nodeId] = {
      id: nodeId,
      parentId: source.id,
      sceneId: source.sceneId,
      shotId: isVideo ? source.id : undefined,
      stage: 'footage',
      title: `Take ${Object.values(fresh.nodes).filter((node) => node.stage === 'footage' && node.parentId === source.id).length + 1}`,
      modelEngine: 'external',
      versionLabel: 'v1',
      prompt: job.prompt,
      generatedAgainst: job.generatedAgainst,
      sourceRehearsal: job.rehearsal,
      // This path generates the cut length with no head handle, so marks sit at their cut-relative time.
      ...(isVideo && job.rehearsal?.actionMarks?.length ? { actionMarks: resolveGeneratedActionMarks(job.rehearsal.actionMarks, 0) } : {}),
      ...(job.styleHash ? { inputStyleHash: job.styleHash } : {}),
      // An empty list is kept: a take made with nobody goes stale when someone is added.
      ...(job.assetSnapshots ? { inputAssetSnapshots: job.assetSnapshots } : {}),
      position: placeDirectorChild(fresh, 'footage', fresh.nodes[source.id]),
      artifacts: {
        mediaUrl: job.media,
        metadata: { durationSec: media.duration, workflowId: job.workflowId, seed: job.seed, reference: job.reference, comfyPromptId: job.promptId, generationProvider: provider.id, shotBrief: job.brief, referenceHash: job.referenceHash, generatedFromPlan: job.shotPlan, negativePrompt: job.negativePrompt, appliedParameters: job.appliedParameters, ...(job.traceId ? { attachedTraceId: currentTraceId() } : {}) },
      },
      metadata: { createdAt: new Date().toISOString(), status: 'ready' },
    };
    stampTrace(fresh.nodes[nodeId], job.traceId, { action: 'shot.generate' });
    if (isVideo) {
      // Post-checks and provenance; best effort, never blocks attaching the Take.
      await recordTakeFirstFrameCheck(fresh, fresh.nodes[nodeId], source.id, job.media);
      const against = generatedAgainst(fresh.nodes[source.id]);
      const sameFrames = against?.startFrameId === job.generatedAgainst?.startFrameId && against?.endFrameId === job.generatedAgainst?.endFrameId
        && against?.rehearsalId === job.generatedAgainst?.rehearsalId;
      const built = sameFrames ? await buildAndStoreShotBundle(fresh, source.id).catch(() => undefined) : undefined;
      if (built?.bundle) fresh.nodes[nodeId].artifacts.metadata = { ...fresh.nodes[nodeId].artifacts.metadata, bundleHash: built.bundle.hash };
    }
    initializeVariantIdentity(fresh.nodes, nodeId);
    if ((job.shotPlan && job.shotPlan !== mediaGenerationPlan(fresh, job.nodeId)) ||
        (job.styleHash && job.styleHash !== computeStyleHash(fresh.styleTokens))) {
      fresh.nodes[nodeId].isStale = true;
      fresh.nodes[nodeId].staleReason = 'The generation inputs changed while this Take was running.';
    }
    await ProjectService.saveProject(fresh);
  }
  return { project: fresh, node: fresh.nodes[nodeId] };
}

async function attachGeneratedMedia(req: FastifyRequest, reply: FastifyReply) {
  const { id, jobId, providerId } = req.params as { id: string; jobId: string; providerId?: string };
  const provider = shotVideoProvider(providerId ?? 'comfyui');
  if (!provider) return reply.code(404).send({ error: 'Video provider not found.' });
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
  return { success: true, ...await saveGeneratedMedia(project, provider, jobId, Boolean(providerId)) };
}
server.post('/api/projects/:id/comfy/jobs/:jobId/attach', attachGeneratedMedia);
server.post('/api/projects/:id/shot-video/:providerId/jobs/:jobId/attach', attachGeneratedMedia);

// Remove project from recent list (and optionally move to trash)
const removeProjectSchema = z.object({ moveToTrash: z.boolean().default(false) });
server.post('/api/projects/:id/remove', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { moveToTrash } = removeProjectSchema.parse(req.body ?? {});
  const entry = await ProjectRegistry.getProjectEntry(id);
  if (!entry) return reply.code(404).send({ success: false, error: 'This project is no longer in the list.' });
  await ProjectRegistry.removeProject(id, moveToTrash);
  await activeWatchers.get(entry.path)?.close();
  activeWatchers.delete(entry.path);
  // 4004 tells other windows on this project to leave it instead of reconnecting.
  for (const client of projectRooms.get(entry.id) || []) client.close(4004, 'Project removed');
  projectRooms.delete(entry.id);
  return { success: true };
});


// ==========================================
// 3. Style Presets & Cascading Overrides
// ==========================================

// List all global style presets
server.get('/api/styles/presets', async () => {
  return await ProjectRegistry.listStylePresets();
});

server.get('/api/style-presets', async () => {
  const presets = await ProjectRegistry.listStylePresets();
  return presets.map(({ id, name, description, archetype }) => ({
    id,
    name,
    description,
    archetype,
  }));
});

server.post('/api/style/derive', async (req) => {
  const { text, style } = z.object({
    text: z.string(),
    style: z.string().optional(),
  }).strict().parse(req.body ?? {});
  const { renderStyle } = deriveTreatment(text, { style });
  const presetId = presetForTreatment(renderStyle, text);
  return { renderStyle, presetId };
});

// Save or create a global style preset
server.post('/api/styles/presets', async (req, reply) => {
  const preset = req.body as GlobalStylePreset;
  if (!preset || !preset.id || !preset.name) {
    reply.status(400);
    return { success: false, error: 'Valid style preset payload is required' };
  }
  const saved = await ProjectRegistry.saveStylePreset(preset);
  return { success: true, preset: saved };
});

// Resolve & apply cascading styles (Base Preset + Local Overrides + Extra Constraints)
server.post('/api/projects/:id/style/resolve', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { basePresetId, styleOverrides, additionalConstraints, applyToProject = true } =
    (req.body as any) || {};

  const { project } = await resolveProjectRoot(id);
  if (!project) {
    reply.status(404);
    return { success: false, error: 'Project not found' };
  }

  const requestedPresetId = typeof basePresetId === 'string' && basePresetId.trim() ? basePresetId.trim() : undefined;
  const effectivePresetId = requestedPresetId ?? project.basePresetId;
  if (!effectivePresetId) {
    throw Object.assign(new Error('Project is missing basePresetId.'), { statusCode: 400 });
  }
  const basePreset = await ProjectRegistry.requireStylePreset(effectivePresetId);

  const resolved = ProjectRegistry.resolveCompositeStyle(
    basePreset,
    styleOverrides ?? project.styleOverrides ?? {},
    additionalConstraints ?? project.additionalConstraints ?? []
  );

  if (applyToProject) {
    project.basePresetId = effectivePresetId;
    project.styleOverrides = styleOverrides ?? project.styleOverrides ?? {};
    project.additionalConstraints = additionalConstraints ?? project.additionalConstraints ?? [];
    project.styleMarkdown = resolved.markdown;
    project.styleTokens = resolved.tokens;
    syncDownstreamAssetStaleness(project);
    await ProjectService.saveProject(project);
  }

  return { success: true, resolved, project };
});

// ==========================================
// 4. Skills Execution (Project-Scoped)
// ==========================================
server.get('/api/skills', async () => {
  return SkillRegistry.list().map((s) => ({
    id: s.id,
    name: s.name,
    description: s.description,
    version: s.version,
  }));
});

server.get('/api/skills/generation-budget', async (req) => {
  const input = z.object({ task: z.enum(['story', 'script']), provider: languageEngine }).parse(req.query);
  return { timeoutMs: generationBudget(input.task, input.provider) };
});

server.post('/api/skills/execute', async (req, reply) => {
  const request = z.object({
    skillId: z.string().min(1),
    input: z.unknown(),
    targetNodeId: z.string().min(1).optional(),
    autoAttach: z.boolean().optional(),
    modelEngine: languageEngine.optional(),
    modelName: z.string().trim().min(1).max(200).optional(),
    projectId: z.string().optional(),
    fresh: z.boolean().optional(),
    /** Where the client took each input field from: `{ "sceneObjective": { nodeId, path } }`. Trace-only. */
    contextSources: z.record(z.object({ nodeId: z.string().optional(), stage: z.string().optional(), path: z.string() }).passthrough()).optional(),
  }).parse(req.body);
  const { skillId, targetNodeId, projectId } = request;
  let input = request.input;
  setAttrs({ 'studio.skill.id': skillId, [ATTR.nodeId]: targetNodeId, [ATTR.contextSources]: request.contextSources, 'studio.skill.auto_attach': request.autoAttach !== false });

  const { projectRoot, project } = await resolveProjectRoot(projectId);
  if (!project) {
    reply.status(404);
    return { success: false, error: 'Project not found' };
  }

  const target = targetNodeId ? project.nodes[targetNodeId] : undefined;
  if (targetNodeId && !target) {
    return reply.code(404).send({ success: false, error: 'Node not found' });
  }
  if (skillId === 'shotListPlanner' && target?.stage !== 'scene') return reply.code(400).send({ error: 'Choose a scene to plan shots.' });
  if (skillId === 'shotListPlanner' && target && input && typeof input === 'object') {
    // The Setting is read from the project, not the client: location and time from the Script, the rest from the Scene.
    const sceneInput = (input as { scene?: Record<string, unknown> }).scene ?? {};
    input = { ...input, scene: { ...sceneInput, ...sceneFactsForPlanner(project, target) } };
  }
  const nodeEngine = languageEngine.safeParse(target?.modelEngine);
  const modelEngine = request.modelEngine ?? (nodeEngine.success ? nodeEngine.data : await defaultLanguageEngine());
  const explicitModel = request.modelEngine
    ? (request.modelName || undefined)
    : (request.modelName ?? (modelEngine === target?.modelEngine ? target.modelName || undefined : undefined));
  const modelName = modelEngine === 'ollama' ? await resolveOllamaModel(explicitModel) : explicitModel;

  const startedAt = Date.now(), requestId = currentTraceId() ?? nanoid(12), timeoutMs = generationBudget(skillGenerationTask(skillId), modelEngine);
  const controller=new AbortController();const cancel=()=>{if(!reply.raw.writableEnded)controller.abort();};reply.raw.on('close',cancel);

  try {
    const cacheable = ['skill-story-arc', 'skill-beat-scriptwriter', 'skill-idea-sharpen'].includes(skillId);
    const execution = () => SkillRegistry.execute(skillId, input, {
      signal: cacheable && !request.fresh ? undefined : controller.signal,
      timeoutMs,
      projectRoot,
      modelEngine,
      modelName,
      styleGuideMd: project.styleMarkdown,
      styleTokensJson: project.styleTokens,
    });

    // Uncached skills run directly (no scope). Either way the generation records the graph context it ran against
    // under this trace before the draftId is returned.
    const generated = await generateDraftWithLineage(generationCache, {
      scope: cacheable && !request.fresh ? project.id : undefined,
      task: 'skill-v1',
      inputs: [skillId, SkillRegistry.get(skillId)?.version, input, modelEngine, modelName, project.styleMarkdown, project.styleTokens],
      projectRoot, project, nodeId: targetNodeId, generate: execution,
    });
    const result = generated.value;

    if(controller.signal.aborted) throw cancelledError();
    reply.raw.off('close',cancel);
    if (generated.cached) recordEvent('skill.cached_result', { skillId });
    const draftId = currentTraceId();
    let unboundProject: FilmProject | undefined;
    let castMatches: ReturnType<typeof resolveStoryCastProposals>['castMatches'] = [];
    let resolvedStoryId: string | undefined;
    if (
      target?.stage === 'script' &&
      Array.isArray((result as any)?.scenes)
    ) {
      let storyNode = project.nodes[target.parentId ?? ''];
      const visited = new Set<string>([target.id]);
      while (storyNode && storyNode.stage !== 'story' && !visited.has(storyNode.id)) {
        visited.add(storyNode.id);
        storyNode = project.nodes[storyNode.parentId ?? ''];
      }
      if (storyNode?.stage === 'story') {
        resolvedStoryId = storyNode.id;
        const castRes = resolveStoryCastProposals(project, storyNode);
        castMatches = castRes.castMatches;
        if (castRes.createdCount > 0) {
          await ProjectService.saveProject(project);
          unboundProject = project;
        }
      }
      if (castMatches.length === 0 && request.autoAttach === false) {
        const beforeAssetCount = Object.keys(project.assets ?? {}).length;
        const bound = bindScreenplayAssets(project, target, (result as any).scenes);
        if (bound.ambiguous.length > 0) {
          throw Object.assign(new Error(formatAmbiguousAssetError(bound.ambiguous)), { statusCode: 409 });
        }
        (result as any).scenes = bound.scenes;
        if (Object.keys(project.assets ?? {}).length > beforeAssetCount) {
          await ProjectService.saveProject(project);
          unboundProject = project;
        }
      }
    }
    const attachment = targetNodeId && request.autoAttach !== false && castMatches.length === 0
      ? await attachSkillResult(project, targetNodeId, result, { skillId, lineage: generated.lineage })
      : undefined;

    // The Hook HUD reviews unattached results itself; every other HUD gets a 409
    // so it cannot apply stale generated fields locally.
    if (attachment?.status === 'conflict' && skillId !== 'skill-idea-sharpen') {
      return reply.code(409).send({ success: false, error: attachment.message, result, cached: generated.cached, attachment });
    }
    return {
      success: true, result, cached: generated.cached, ...(draftId ? { draftId } : {}), diagnostics: { requestId, provider: modelEngine, timeoutMs, elapsedMs: Date.now() - startedAt },
      ...(castMatches.length > 0 ? { castMatches, storyId: resolvedStoryId } : {}),
      attachment: attachment && {
        status: attachment.status,
        message: attachment.status === 'conflict' || attachment.status === 'unsupported' ? attachment.message : undefined,
      },
      project: attachment?.status === 'attached' ? attachment.project : unboundProject,
    };
  } catch (err: any) {
    reply.raw.off('close',cancel);
    const failure = generationFailure(err, modelEngine, Date.now() - startedAt);

    reply.status(err.statusCode || 500);
    return { success: false, error: failure.message, diagnostics: { ...failure, requestId, timeoutMs } };
  }
});

server.post('/api/projects/:id/stories/:storyId/cast/resolve', async (req, reply) => {
  const { id, storyId } = req.params as { id: string; storyId: string };
  const body = z
    .object({
      revision: z.number().int().nonnegative(),
      choices: z
        .array(
          z
            .object({
              proposalName: z.string().trim().min(1),
              assetId: z.string().trim().min(1),
            })
            .strict(),
        )
        .min(1),
      scriptId: z.string().min(1).optional(),
      scenes: z.array(z.any()).optional(),
    })
    .strict()
    .parse(req.body ?? {});

  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
  const storyNode = project.nodes[storyId];
  if (!storyNode || storyNode.stage !== 'story') {
    return reply.code(404).send({ success: false, error: 'Story node not found.' });
  }
  if (body.revision !== (project.revision ?? 0)) {
    return reply.code(409).send({
      success: false,
      error: 'Project changed. Reload before resolving cast.',
    });
  }

  try {
    applyStoryCastChoices(project, storyNode, body.choices);
    let boundScenes: unknown;
    if (body.scriptId && Array.isArray(body.scenes)) {
      const scriptNode = project.nodes[body.scriptId];
      if (!scriptNode || scriptNode.stage !== 'script') {
        return reply.code(404).send({ success: false, error: 'Script node not found.' });
      }
      const bound = bindScreenplayAssets(project, scriptNode, body.scenes);
      if (bound.ambiguous.length > 0) {
        return reply.code(409).send({ success: false, error: formatAmbiguousAssetError(bound.ambiguous) });
      }
      boundScenes = bound.scenes;
    }

    await ProjectService.saveProject(project, undefined, asStep(req.headers, { label: 'Resolved story cast', detail: storyNode.title }));

    return {
      success: true,
      project,
      story: project.nodes[storyId],
      ...(boundScenes ? { boundScenes } : {}),
    };
  } catch (error: any) {
    const statusCode = typeof error?.statusCode === 'number' ? error.statusCode : 500;
    return reply.code(statusCode).send({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to resolve story cast.',
    });
  }
});

// Creative Suite Skills (Huashu Motion, Rossark Motion, Take-One, Reanimate, Argo, Explainroo, Video Director, Earshot, Cook)
server.get('/api/skills/creative-suite', async () => {
  return {
    success: true,
    skills: Object.values(CREATIVE_SKILLS_CATALOG),
  };
});

server.post('/api/skills/enrich-prompt', async (req) => {
  const { prompt, stage, activeSkillIds, constraints } = req.body as {
    prompt: string;
    stage: string;
    activeSkillIds?: string[];
    constraints?: Record<string, any>;
  };
  const enriched = enrichPromptWithCreativeSkills(prompt || '', stage || 'shot', activeSkillIds, constraints);
  return {
    success: true,
    ...enriched,
  };
});

server.post('/api/skills/earshot/audio-cues', async (req) => {
  const body = (req.body as {
    script?: string;
    sceneDescription?: string;
    dialogueText?: string;
    durationSec?: number;
    genre?: string;
    silence?: boolean;
  }) || {};
  const audioPlan = spotEarshotAudioPlan({
    scriptOrConcept: body.script,
    sceneDescription: body.sceneDescription,
    dialogueText: body.dialogueText,
    durationSec: body.durationSec,
    genre: body.genre,
    silence: body.silence,
  });
  return {
    success: true,
    cues: audioPlan.cues,
    audioPlan,
  };
});

// ==========================================
// 5. DAG Version Tree Branching & Active Cut
// ==========================================
const nameOfVariant = (node: { title: string; variantLabel?: string; versionOfId?: string }) =>
  (node.versionOfId && node.variantLabel && node.title !== node.variantLabel ? `${node.title}, ${node.variantLabel}` : node.title);

server.post('/api/projects/:id/nodes/:nodeId/activate-variant', async (req, reply) => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const input = z.object({ revision: z.number().int().nonnegative(), placementId: z.string().optional(), consumerId: z.string().optional() }).strict().parse(req.body);
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found' });
  if (input.revision !== (project.revision ?? 0)) return reply.code(409).send({ success: false, error: 'This project changed. Reload before switching variants.' });
  activateNodeVariant(project, nodeId, input);
  await ProjectService.saveProject(project, undefined, asStep(req.headers, { label: `Switched to ${nameOfVariant(project.nodes[nodeId])}`, owns: ['cut'] }));
  return { success: true, project };
});

server.post('/api/tree/branch', async (req, reply) => {
  const { parentNodeId, versionLabel, prompt, modelEngine, projectId, duplicate, activate } = req.body as {
    parentNodeId: string;
    versionLabel: string;
    prompt: string;
    modelEngine?: any;
    projectId?: string;
    duplicate?: boolean;
    /** Switches to the new variant at once. */
    activate?: boolean;
  };

  const { project } = await resolveProjectRoot(projectId);
  if (!project) {
    reply.status(404);
    return { success: false, error: 'Project not found' };
  }

  if (duplicate) return reply.code(400).send({ success: false, error: 'Node duplication is not supported. Add a new item or create a variant.' });
  const newNode = await ProjectService.branchVersionNode(
    project,
    parentNodeId,
    versionLabel,
    prompt,
    modelEngine,
    activate,
    asStep(req.headers, { label: `Added a version of ${project.nodes[parentNodeId]?.title ?? 'this'}`, owns: ['cut', 'title'] }),
  );

  return { success: true, node: newNode, project };
});


// Delete node from project DAG with child edge re-linking (and optional filesystem cleanup)
server.delete('/api/projects/:id/nodes/:nodeId', async (req, reply) => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const query = (req.query as any) || {};
  const body = (req.body as any) || {};
  const deleteFiles = Boolean(
    query.deleteFiles === 'true' || query.deleteFiles === true ||
    body.deleteFiles === 'true' || body.deleteFiles === true
  );

  const { project } = await resolveProjectRoot(id);
  if (!project) {
    reply.status(404);
    return { success: false, error: 'Project not found' };
  }
  const updated = await ProjectService.deleteVersionNode(project, nodeId, deleteFiles);
  return { success: true, project: updated };
});

// Update node attributes (position, colorTag, title, overrides, continuity)
server.patch('/api/projects/:id/nodes/:nodeId', async (req, reply) => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const patch = z.object({ title:z.string().optional(), prompt:z.string().optional(), versionLabel:z.string().optional(), modelEngine:z.enum(['antigravity-cli','codex-cli','claude-cli','ollama','hyperframes','external']).optional(), modelName:z.string().trim().max(200).optional(), comfyWorkflowId:z.string().trim().min(1).max(200).optional(), shotList:z.array(shotPlanSchema).optional(), sketchSelections:z.record(z.string().min(1)).optional(), plannedDurationSec:z.number().positive().optional(), previsDetailLevel:z.enum(PREVIS_DETAIL_LEVELS).optional(), lightRig:lightRigSchema.nullable().transform(value => value ?? undefined).optional(), locationId:z.string().min(1).optional(), actionMarks:z.array(actionMarkSchema).optional(), actionAlignment:actionAlignmentSchema.optional(), creativeBrief:creativeBriefSchema.optional(), treatment:lookFieldsSchema.optional(), lookShift:treatmentFieldsSchema.optional(), assetBindings:z.array(z.object({assetId:z.string(),variantId:z.string().optional()})).optional(), excludedAssetIds:z.array(z.string()).optional(), isStale:z.boolean().optional(), staleReason:z.string().nullable().optional(), artifacts:z.record(z.any()).optional(), metadata:z.record(z.any()).optional(), colorTag:z.string().optional(), width:z.number().positive().optional(), position:z.object({x:z.number(),y:z.number()}).optional(), shotContextOverrides:z.object({cameraBody:cameraBodySchema.nullish().transform(value => value ?? undefined)}).passthrough().optional(), continuitySnapshot:shotContinuitySnapshotSchema.optional(), vfxMetadata:z.record(z.any()).optional(), appliedDrafts:appliedDraftsSchema.optional(), removedScenes:z.record(z.enum(['delete', 'keep'])).optional() }).strict().parse(req.body);
  const { project } = await resolveProjectRoot(id);
  if (!project) {
    reply.status(404);
    return { success: false, error: 'Project not found' };
  }
  const { appliedDrafts, removedScenes, staleReason: rawStaleReason, locationId, ...restPatch } = patch;
  const nodePatch: typeof restPatch & Pick<import('./services/projectService.js').VersionNode, 'places'> = {
    ...restPatch,
    ...(rawStaleReason !== undefined ? { staleReason: rawStaleReason ?? undefined } : {}),
  };
  if (patch.creativeBrief && !['ideation', 'story'].includes(project.nodes[nodeId]?.stage)) {
    return reply.code(400).send({ error: 'Only ideas and stories have a creative brief.' });
  }
  const { sketchSelections } = patch;
  const existing = project.nodes[nodeId];
  if (
    existing?.stage === 'scene' &&
    nodePatch.artifacts?.scriptSceneId !== undefined &&
    nodePatch.artifacts.scriptSceneId !== existing.artifacts?.scriptSceneId
  ) {
    return reply.code(400).send({
      success: false,
      error: 'Scene binding to a script scene is managed automatically.',
    });
  }
  if (existing?.stage === 'scene' && nodePatch.artifacts) {
    const { environment, continuity, sceneNotes, blocking } = nodePatch.artifacts;
    const parsed = sceneNodeArtifactsSchema.safeParse(Object.fromEntries(
      Object.entries({ environment, continuity, sceneNotes, blocking }).filter(([, value]) => value !== undefined),
    ));
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return reply.code(400).send({ error: `Scene ${issue?.path.join('.') || 'artifacts'}: ${issue?.message ?? 'invalid'}` });
    }
    nodePatch.artifacts = { ...nodePatch.artifacts, ...parsed.data };
  }
  const stageError = assertTreatmentPatchStage(existing, nodePatch);
  if (stageError) {
    return reply.code(stageError.statusCode).send({ error: stageError.error });
  }
  if (nodePatch.previsDetailLevel !== undefined && existing?.stage !== 'previs') {
    return reply.code(422).send({ error: 'Detail level belongs to a Previs node.' });
  }
  if (nodePatch.actionMarks !== undefined) {
    return reply.code(422).send({ error: 'Action marks belong to a shot in the Previs.' });
  }
  if (nodePatch.lightRig !== undefined && existing?.stage !== 'previs') {
    return reply.code(422).send({ error: 'The light rig belongs to the Previs.' });
  }
  if (locationId) {
    if (existing?.stage !== 'previs' || !('lightRig' in nodePatch)) return reply.code(422).send({ error: 'Only a light rig is saved by place.' });
    if (project.assets?.[locationId]?.category !== 'environment') return reply.code(400).send({ error: 'Choose a place in this project.' });
    nodePatch.places = withPlace(existing, locationId, { lightRig: nodePatch.lightRig }).places;
    delete nodePatch.lightRig;
  }
  if (nodePatch.actionAlignment !== undefined) {
    if (existing?.stage !== 'footage') {
      return reply.code(422).send({ error: 'Action alignment belongs to a video take.' });
    }
    if (existing.actionMarks?.length && !existing.actionMarks.some(mark => mark.id === nodePatch.actionAlignment!.markId)) {
      return reply.code(422).send({ error: 'Choose an action mark from this take.' });
    }
    const takeDuration = Number(existing.artifacts?.metadata?.durationSec);
    if (Number.isFinite(takeDuration) && nodePatch.actionAlignment.takeSec > takeDuration + 1e-6) {
      return reply.code(422).send({ error: 'Aligned time exceeds the take duration.' });
    }
  }
  if (existing?.stage === 'footage' && existing.shotId && existing.artifacts.mediaUrl && nodePatch.artifacts) {
    return reply.code(409).send({ error: 'The media and generation details of a saved take are immutable.' });
  }
  if (nodePatch.shotList || sketchSelections) {
    if (existing?.stage !== 'scene') return reply.code(400).send({ error: 'Only scenes own shot lists.' });
    const savedPanels = existing?.shotList ?? [];
    nodePatch.shotList = mergeAndNormalizePlans(savedPanels, nodePatch.shotList ?? savedPanels, { frameSelections: sketchSelections, withShots: plansWithShots(project, nodeId) });
    nodePatch.shotList = normalizeShotSubjects(project, normalizeShotPlaces(project, existing, nodePatch.shotList));
    moveShotPlaces(project, existing, nodePatch.shotList);
    nodePatch.sketchSelections = Object.fromEntries(nodePatch.shotList.flatMap(p => p.frame ? [[p.id, p.frame.id]] : []));
    // A removed shot plan takes its Previs camera with it.
    const kept = new Set(nodePatch.shotList.map(plan => plan.id));
    for (const previs of Object.values(project.nodes).filter(node => node.stage === 'previs' && node.parentId === nodeId)) {
      for (const planId of Object.keys(previs.previsShots ?? {})) if (!kept.has(planId)) delete previs.previsShots![planId];
    }
  }
  const changesContent = nodePatch.prompt !== undefined || nodePatch.artifacts !== undefined || nodePatch.shotList !== undefined || nodePatch.treatment !== undefined || nodePatch.lookShift !== undefined || nodePatch.plannedDurationSec !== undefined || nodePatch.previsDetailLevel !== undefined || nodePatch.actionMarks !== undefined || nodePatch.shotContextOverrides !== undefined;
  if (existing && (appliedDrafts?.length || changesContent)) {
    const resolvedDrafts = appliedDrafts?.length
      ? await resolveAppliedDraftEntries(project.projectRoot, appliedDrafts)
      : undefined;
    const existingMeta = existing.artifacts?.metadata;
    const incomingMeta = nodePatch.artifacts?.metadata;
    const nextArtifacts = {
      ...(existing.stage === 'ideation' && nodePatch.artifacts ? existing.artifacts : {}),
      ...(nodePatch.artifacts ?? existing.artifacts),
      metadata: {
        ...(existingMeta ?? {}),
        ...(incomingMeta ?? {}),
        ...(Array.isArray(existingMeta?.traceHistory) ? { traceHistory: existingMeta.traceHistory } : {}),
      },
    };
    applyNodeSaveAttribution(
      { artifacts: nextArtifacts },
      {
        appliedDrafts: resolvedDrafts,
        changesContent,
        requestTraceId: currentTraceId(),
      },
    );
    nodePatch.artifacts = nextArtifacts;
  }
  if (existing?.stage === 'script' && nodePatch.artifacts?.scenes !== undefined) {
    const clientDialogueBeatSchema = z.object({
      id: z.string().min(1),
      kind: z.literal('dialogue'),
      speakerId: z.string().min(1),
      speaker: z.string().optional(),
      line: z.string().trim().min(1).max(4000),
      delivery: z.string().trim().max(300).optional(),
      channel: z.enum(DIALOGUE_CHANNELS).optional().default('on_screen'),
      voice: z.unknown().optional(),
    }).strict();
    const clientSceneSchema = z.object({
      id: z.string().min(1),
      setting: sceneSettingSchema,
      locationId: z.string().min(1),
      timeOfDay: z.string().trim().max(40).default(''),
      slugline: z.string().optional(),
      objective: z.string().trim().max(1000).default(''),
      elements: z.array(z.discriminatedUnion('kind', [
        scriptActionBeatSchema,
        clientDialogueBeatSchema,
        scriptSilenceBeatSchema,
        scriptCueBeatSchema,
      ])).min(1),
    }).strict();
    const parsedClientScenes = z.array(clientSceneSchema).safeParse(nodePatch.artifacts.scenes);
    if (!parsedClientScenes.success) {
      return reply.code(400).send({
        success: false,
        error: parsedClientScenes.error.issues[0]?.message || 'Invalid screenplay scenes payload.',
      });
    }
    const assets = project.assets ?? {};
    const normalizedScenes = [];
    for (const scene of parsedClientScenes.data) {
      const locationAsset = assets[scene.locationId];
      if (!locationAsset || locationAsset.category !== 'environment') {
        return reply.code(400).send({
          success: false,
          error: `Unknown or invalid location asset "${scene.locationId}" in scene "${scene.id}".`,
        });
      }
      const elements = [];
      const existingBeatsById = new Map<string, { kind: string; voice?: unknown }>();
      for (const existingScene of (existing.artifacts?.scenes as Array<{ elements?: Array<{ id: string; kind: string; voice?: unknown }> }> | undefined) ?? []) {
        for (const existingBeat of existingScene.elements ?? []) {
          existingBeatsById.set(existingBeat.id, existingBeat);
        }
      }
      for (const beat of scene.elements) {
        if (beat.kind !== 'dialogue') {
          elements.push(beat);
          continue;
        }
        const speakerAsset = assets[beat.speakerId];
        if (!speakerAsset || speakerAsset.category !== 'character') {
          return reply.code(400).send({
            success: false,
            error: `Unknown or invalid speaker asset "${beat.speakerId}" in scene "${scene.id}".`,
          });
        }
        const existingBeat = existingBeatsById.get(beat.id);
        const persistedVoice = existingBeat?.kind === 'dialogue' ? existingBeat.voice : undefined;
        const { voice: _ignoredClientVoice, ...beatWithoutVoice } = beat;
        elements.push({
          ...beatWithoutVoice,
          speaker: speakerAsset.name,
          ...(persistedVoice ? { voice: persistedVoice } : {}),
        });
      }
      normalizedScenes.push({
        ...scene,
        slugline: formatSlugline(scene, assets),
        elements,
      });
    }
    nodePatch.artifacts = { ...nodePatch.artifacts, scenes: ensureUniqueScreenplayElementIds(normalizedScenes) };
  }
  try {
    const scenes = existing?.stage === 'script' ? nodePatch.artifacts?.scenes : undefined;
    const edit = existing && describeNodeEdit(existing, { ...existing, ...nodePatch, artifacts: { ...existing.artifacts, ...nodePatch.artifacts } });
    const save = scenes ? asStep(req.headers, {
      label: describeScriptEdit(existing.artifacts.scenes ?? [], scenes), detail: existing.title, scriptId: nodeId,
    }) : edit && asStep(req.headers, { ...edit, owns: ['title'] });
    const updatedNode = await ProjectService.updateNode(project, nodeId, nodePatch as any, { removedScenes, save });
    return { success: true, node: updatedNode, project };
  } catch (err: any) {
    if (err?.statusCode === 409 && Array.isArray(err?.needsDecision)) {
      return reply.code(409).send({
        success: false,
        error: err.message,
        needsDecision: err.needsDecision,
      });
    }
    throw err;
  }
});

// ==========================================
// 6. DaVinci Resolve Multi-Track Export
// ==========================================
server.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: 512 * 1024 * 1024 }, (_req, body, done) => done(null, body));
server.post('/api/projects/:id/timelines/:cutId/import', { bodyLimit: 512 * 1024 * 1024 }, async (req, reply) => {
  const { id, cutId } = req.params as { id: string; cutId: string };
  const query = z.object({ filename: z.string().min(1), duration: z.coerce.number().positive(), as:z.enum(['clip','layer']).default('layer'), placementId: z.string().optional(), laneId: z.string().optional() }).parse(req.query);
  const { project, projectRoot } = await resolveProjectRoot(id);
  const cut = project?.timelines[cutId];
  if (!project || !cut) return reply.code(404).send({ success: false, error: 'Video not found.' });
  if (!Buffer.isBuffer(req.body) || !req.body.length) return reply.code(400).send({ success: false, error: 'A media file is required.' });
  const placement = query.placementId ? cut.sequence.find(p=>p.id===query.placementId) : undefined;
  if (query.placementId && !placement) return reply.code(400).send({ success: false, error: 'Shot placement not found.' });
  const media = await importMedia(projectRoot, req.body, query.filename, 0, query.duration, { preserveAlpha: true });
  // saveProject checks the original revision again after the potentially slow import.
  const nodeId = 'node_' + nanoid(12);
  const kind: 'overlay' | 'sound' = media.hasVideo || media.image ? 'overlay' : 'sound';
  const node = createAssemblyNode(project, cutId, nodeId, kind, query.filename, placement?.shotId);
  node.artifacts = { [kind === 'sound' ? 'audioUrl' : 'mediaUrl']: media.relative, ...(kind === 'overlay' && !media.image ? { alphaOverlayUrl: media.relative } : {}), metadata: { video: media.video, durationSec: media.duration, image: media.image, waveform: media.waveform, sourceFile: media.source } };
  cut.lanes ??= [];
  const lane = cut.lanes.find(l => l.id === query.laneId && l.kind === kind) ?? { id: 'lane_' + nanoid(10), name: kind === 'sound' ? 'Audio' : 'Overlays', kind, volume: 1, muted: false };
  if (!cut.lanes.some(l => l.id === lane.id)) cut.lanes.push(lane);
  const layer = { id: 'layer_' + nanoid(10), nodeId, kind, laneId: lane.id, offsetSec: 0, durationSec: Math.min(media.duration,placement?framesToSeconds(placement.frames,cut.fps):media.duration) };
  if(query.as==='clip'){
    if(kind==='sound')return reply.code(400).send({error:'Only Video accepts imported main media clips.'});
    if(placement){placement.sourceId=nodeId;placement.sourceStartSec=0;if (!media.image) placement.frames=Math.max(1,Math.min(placement.frames,secondsToFrames(media.duration,cut.fps)));}
    else cut.sequence.push({id:nanoid(12),sourceId:nodeId,sourceStartSec:0,frames:Math.max(1,secondsToFrames(media.duration,cut.fps)),volume:1});
  }else cut.layers.push(layerFrames(cut,layer,placement?.id));
  await ProjectService.saveProject(project, undefined, asStep(req.headers, { label: `Added ${query.filename} to the cut`, cutId, owns: ['cut'] }));
  return { success: true, project, node };
});

server.post('/api/projects/:id/nodes/:nodeId/media', { bodyLimit: 512 * 1024 * 1024 }, async (req, reply) => {
  const {id,nodeId} = req.params as {id:string;nodeId:string};
  const query = z.object({filename:z.string().min(1),start:z.coerce.number().nonnegative(),duration:z.coerce.number().positive()}).parse(req.query);
  const {project,projectRoot} = await resolveProjectRoot(id);
  if (!project?.nodes[nodeId]) return reply.code(404).send({success:false,error:'Node not found'});
  if (project.nodes[nodeId].type === 'source.motion') return reply.code(400).send({ error: 'Import source or render the composition in the Motion inspector.' });
  if (project.nodes[nodeId].stage === 'footage' && project.nodes[nodeId].shotId && project.nodes[nodeId].artifacts.mediaUrl) {
    return reply.code(409).send({ error: 'Add a new take to import a different video.' });
  }
  if (!Buffer.isBuffer(req.body) || !req.body.length) return reply.code(400).send({success:false,error:'A media file is required'});
  const media = await importMedia(projectRoot,req.body,query.filename,query.start,query.duration);
  const fresh = await ProjectService.loadProject(projectRoot);
  const node = fresh.nodes[nodeId];
  if (!node) return reply.code(409).send({success:false,error:'Node was deleted during import. Original media was retained.'});
  if (node.stage === 'footage' && node.shotId && node.artifacts.mediaUrl) {
    return reply.code(409).send({ error: 'This take already has video. Add another take to import a different file.' });
  }
  if (node.stage === 'footage' && node.shotId && (!media.hasVideo || media.image)) {
    return reply.code(422).send({ error: 'A video file is required for a Shot take.' });
  }
  node.artifacts = {...node.artifacts, [media.hasVideo || media.image ? 'mediaUrl':'audioUrl']:media.relative, metadata:{...node.artifacts.metadata,...(media.hasVideo || media.image ? { video: media.video } : {}),sourceFile:media.source,durationSec:media.duration,waveform:media.waveform}};
  node.metadata.status = 'ready';
  if (node.stage === 'footage' && node.shotId && media.hasVideo) {
    node.generatedAgainst = generatedAgainst(fresh.nodes[node.shotId]);
    await recordTakeFirstFrameCheck(fresh, node, node.shotId, media.relative);
  }
  await ProjectService.saveProject(fresh);
  return {success:true,project:fresh,node};
});

server.post('/api/export/davinci', async (req, reply) => {
  const { projectId, cutId: requestedCutId, fps: requestedFps, revision, allowStale, bundleIntent: requestedBundleIntent, colorSpace: requestedColorSpace } = z.object({
    projectId: z.string().min(1),
    cutId: z.string().min(1).optional(),
    colorSpace: timelineColorSpaceSchema.optional(),
    fps: z.number().optional(),
    revision: z.number().optional(),
    allowStale: z.boolean().optional(),
    bundleIntent: z.enum(['offline_edit', 'master_conform']).optional(),
  }).parse(req.body);
  const { projectRoot, project } = await resolveProjectRoot(projectId);
  if (!project) return reply.code(404).send({success:false,error:'Project not found'});
  if (revision !== undefined && revision !== (project.revision || 0)) return reply.code(409).send({success:false,error:'Project changed. Reload before export.'});
  const bundleIntent = requestedBundleIntent ?? 'offline_edit';
  const deliveryCutId = requestedCutId ?? project.activeWorkingCutId ?? '';
  const deliveryCut = project.timelines[deliveryCutId];
  const delivery = evaluateVideoDelivery(project, deliveryCut, bundleIntent);
  if (delivery.blocker) return reply.code(422).send({ success: false, error: delivery.blocker.message, code: delivery.blocker.code, action: 'open_video' });
  if (deliveryCut) {
    const warnings = assemblyWarnings(project, deliveryCut);
    if (warnings.length) return reply.code(422).send({ success: false, error: warnings.map(w => w.message).join(' ') });
  }
  const fps = requestedFps || deliveryCut?.fps || project.fps;
  const clips: any[] = [];
  const sources: Array<{source:string;relative:string}> = [];
  const missing: string[] = [];
  let currentTime=0;
  const add = async (relative:string|undefined, name:string, track:string, duration:number, text?:string, trimStartSec=0, offsetSec=0, lane?:number, volume?:number, extra?: Record<string, any>) => {
    const still = extra?.still === true;
    if (!relative) { if(track==='V1_footage') missing.push(`${name}: select a take with imported video`); return; }
    try {
      const source=containedPath(projectRoot,relative);
      containedPath(await fs.realpath(projectRoot),await fs.realpath(source));
      const info = await probeMedia(source);
      if ((track==='V1_footage' && !info.hasVideo) || (!still && info.duration + 1/fps < duration + trimStartSec)) { missing.push(`${name}: media is shorter than the scene or has no video`);return; }
      const filename=`${sources.length+1}_${path.basename(relative)}`;
      const bundled=`${track}/${filename}`;
      sources.push({source,relative:bundled});
      clips.push({id:`clip_${sources.length}`,name,relativeFilePath:bundled,startSec:currentTime + offsetSec,durationSec:duration,sourceStartSec:trimStartSec,sourceDurationSec:still ? duration + trimStartSec : info.duration,track,text,hasAudio:info.hasAudio,lane,volume,...extra});
    } catch { missing.push(`${name}: missing ${relative}`); }
  };
  const addLayer = async (layer: import('./services/projectService.js').ShotLayer) => {
    try {
      const prepared = await materializeAssemblyLayer(project, deliveryCut, layer, fps);
      if (prepared) await add(prepared.relative, project.nodes[layer.nodeId]?.title ?? 'Layer', layer.kind === 'sound' ? 'A2_sfx' : 'V2_overlay', layer.durationSec, undefined, 0, layer.offsetSec, prepared.lane, undefined, layer.blendMode ? { blendMode: layer.blendMode } : undefined);
    } catch (error) { missing.push(error instanceof Error ? error.message : 'Assembly layer could not be prepared.'); }
  };
  const dimensions:Record<string,[number,number]>={'9:16':[1080,1920],'16:9':[1920,1080],'1:1':[1080,1080],'2.39:1':[1920,804],'4:3':[1440,1080]};
  const [width,height]=deliveryCut?[deliveryCut.width,deliveryCut.height]:dimensions[project.aspectRatio] || dimensions['16:9'];
  // Resolve cannot reconstruct the browser compositor's blend modes or transitions. Hand off a
  // current rendered master when transitions or non-normal blend modes are present, alongside timeline.json.
  const hasBlendLayers = !!deliveryCut?.layers.some(l => l.blendMode && l.blendMode !== 'normal');
  const baked = !!deliveryCut?.sequence.some(c=>c.transition);
  const deliveryNode=project.nodes[deliveryCutId];
  if(baked && (!deliveryNode?.artifacts.mediaUrl || deliveryNode.isStale))return reply.code(422).send({error:'Export the current Video MP4 before handing off transitions to DaVinci.'});
  const sequence = baked ? [] : resolveVideoSequence(project);
  if(baked){const duration=framesToSeconds(timelineFrames(deliveryCut),deliveryCut.fps);await add(deliveryNode.artifacts.mediaUrl,'Composited Video (transitions baked)','V1_footage',duration);currentTime=duration;}
  for (const [index, { take, title, durationSec, trimStartSec, layers }] of sequence.entries()) {
    if (take?.isStale && !allowStale) {
      missing.push(`${title}: selected take is stale. Confirm stale takes before exporting.`);
    }
    const seqMeta = take?.artifacts?.metadata;
    const sourceKind = classifyTimelineSource(take);
    const slate = sourceKind === 'placeholder' && take ? await materializeSlate(project, take.id, width, height) : undefined;
    await add(slate ?? take?.artifacts.mediaUrl, title, 'V1_footage', durationSec, undefined, trimStartSec, 0, 1, take?.artifacts.audioUrl ? 0 : deliveryCut?.sequence[index]?.volume??1, {
      ...(sourceKind === 'still' || slate ? { still: true } : {}),
      ...(seqMeta?.sourceTimecode ? { sourceTimecode: seqMeta.sourceTimecode } : {}),
      ...(seqMeta?.reelName ? { reelName: seqMeta.reelName } : {}),
    });
    await add(take?.artifacts.alphaOverlayUrl, title, 'V2_overlay', durationSec, undefined, trimStartSec);
    await add(take?.artifacts.audioUrl, title, 'A1_dialogue', durationSec, take?.artifacts.metadata?.transcript, trimStartSec,0,undefined,deliveryCut?.sequence[index]?.volume??1);
    for (const layer of layers) await addLayer(layer);
    currentTime += durationSec;
  }
  const totalDuration = currentTime;
  currentTime = 0;
  for (const layer of baked?[]:activeCutLayers(project)) {
    const source = project.nodes[layer.nodeId];
    if (!source || layer.offsetSec + layer.durationSec > totalDuration + 0.00001) {
      missing.push('A video layer exceeds the sequence duration or has no source.');
      continue;
    }
    await addLayer(layer);
  }
  currentTime = totalDuration;
  if ((!sequence.length && !baked) || missing.length) {
    return reply.code(422).send({ success: false, error: missing.join('; ') || 'Add Shots or rendered media to the timeline before exporting.' });
  }
  const result:any=await SkillRegistry.execute('skill-fcpxml-builder',{projectName:project.name,totalDurationSec:currentTime,fps,width,height,clips},{projectRoot});
  const rate = rationalFrameRate(fps);
  const deliveryProfile = deliveryCut?.deliveryProfile ?? 'h264_review';
  const colorSpace = requestedColorSpace ?? deliveryCut?.colorSpace ?? 'rec709';
  const retainedOriginalsCount = sequence.filter(({ take }) => Boolean(take?.artifacts?.metadata?.sourceFile)).length;
  const deliveryIntent = {
    bundleIntent,
    deliveryProfile,
    colorSpace,
    timebase: { fps: rate.fps, numerator: rate.numerator, denominator: rate.denominator, tcFormat: 'NDF' },
    colorIntent:
      deliveryProfile === 'prores_422_hq'
        ? `${colorSpace.toUpperCase()} 10-bit 4:2:2 ProRes 422 HQ master when rendered; browser preview remains sRGB 8-bit.`
        : `${colorSpace.toUpperCase()} / sRGB 8-bit 4:2:0 for H.264 rendered MP4; source originals (when retained) are preserved in project raw_footage.`,
    relinkSummary: {
      placedVideoCount: sequence.length,
      retainedOriginalsCount,
      note:
        retainedOriginalsCount > 0
          ? `${retainedOriginalsCount} of ${sequence.length} placed clip(s) carry retained source-file metadata for conform.`
          : 'All placed clips use generated/imported take files directly without separate camera raw reels.',
    },
    audioIntent: {
      targetLufs: project.styleTokens?.audioRules?.targetLufs ?? -14,
      musicDuckingDb: project.styleTokens?.audioRules?.musicDuckingDb ?? 15,
      sampleRateHz: 48000,
      channels: 2,
      measuredAudio: deliveryNode?.artifacts?.metadata?.audioMastering?.measured ?? null,
    },
    offlineVsMaster:
      bundleIntent === 'master_conform'
        ? 'Master conform handoff includes FCPXML v1.10 NDF, EDL V1, reel/timecode metadata, and retained source notes. Native Resolve color grading remains external.'
        : 'Bundle exports offline/editorial timeline handoff (FCPXML v1.10 NDF + EDL V1 + copied track media). Native Resolve conform & color management remain external.',
    hasNonNormalBlendLayers: hasBlendLayers,
  };
  const bundleDir=path.join(projectRoot,'exports',`davinci_${Date.now()}_${nanoid(4)}`);
  const staging=`${bundleDir}.tmp`;
  try {
    await fs.mkdir(staging,{recursive:true});
    for (const file of sources) { const destination=path.join(staging,file.relative);await fs.mkdir(path.dirname(destination),{recursive:true});await fs.copyFile(file.source,destination); }
    await fs.writeFile(path.join(staging,'timeline.json'),JSON.stringify(deliveryCut,null,2));
    await fs.writeFile(path.join(staging,'timeline.fcpxml'),result.fcpxmlContent);
    await fs.writeFile(path.join(staging,'timeline.edl'),result.edlContent);
    await fs.writeFile(path.join(staging,'IMPORT.txt'), result.instructions + (baked?'\nTransitions and finishing are baked into the composited master. timeline.json preserves editable timing. Export sources from the editor to retain the source projects.\n':'\n') + `Color: ${deliveryIntent.colorIntent}\nAudio Target: ${deliveryIntent.audioIntent.targetLufs} LUFS\n`);
    if(result.srtContent) await fs.writeFile(path.join(staging,'subtitles.srt'),result.srtContent);
    await fs.writeFile(path.join(staging,'STYLE_GUIDE.md'),project.styleMarkdown);
    await fs.writeFile(path.join(staging,'manifest.json'),JSON.stringify({projectId,revision:project.revision||0,fps:rate.fps,width,height,deliveryIntent,clips},null,2));
    await fs.rename(staging,bundleDir);
  } catch(error) { await fs.rm(staging,{recursive:true,force:true});throw error; }
  if (deliveryCut) {
    await recordExport(project,{format:'davinci',detail:`FCPXML · ${bundleIntent==='master_conform'?'master conform':'offline edit'}`,cutId:deliveryCutId,path:bundleDir,warnings:delivery.warnings});
    await ProjectService.saveProject(project,undefined,{historyLabel:'Exported DaVinci bundle'});
  }
  return {success:true,bundlePath:bundleDir,totalDurationSec:currentTime,clipCount:clips.length,instructions:result.instructions,deliveryIntent,warnings:delivery.warnings};
});

// 6b. Blender Scene Assembly Export
server.post('/api/export/blender', async (req, reply) => {
  const { projectId, shotId, durationSec, aspectRatio, cameraKeyframes, lights, blockingProxies } = (req.body as {
    projectId: string;
    shotId?: string;
    durationSec?: number;
    aspectRatio?: string;
    cameraKeyframes?: Array<{ timeSec: number; position: [number, number, number]; target: [number, number, number]; fov: number }>;
    lights?: Array<{ name: string; type: 'AREA' | 'POINT' | 'SUN' | 'SPOT'; energy: number; location: [number, number, number]; color: [number, number, number] }>;
    blockingProxies?: Array<{ name: string; kind: 'actor' | 'prop'; position: [number, number, number]; endPosition?: [number, number, number]; dimensions?: [number, number, number] }>;
  }) || {};
  const { project, projectRoot } = await resolveProjectRoot(projectId);
  if (!project) {
    reply.status(404);
    return { success: false, error: 'Project not found' };
  }

  const shotNode = shotId ? project.nodes[shotId] : undefined;
  const resolvedDuration = durationSec ?? shotNode?.plannedDurationSec ?? targetRuntimeSec(project, shotNode);
  const exportResult = await BlenderBridge.exportBlenderBundle(projectRoot, {
    fps: project.fps || 30,
    durationSec: resolvedDuration,
    aspectRatio: rehearsalPanelAspectRatio(undefined, aspectRatio, project.aspectRatio),
    optics: shotNode?.sourceRehearsal?.context ?? effectiveOptics(project.camera, shotNode?.shotContextOverrides?.cameraBody,
      rehearsalPanelAspectRatio(undefined, aspectRatio, project.aspectRatio), shotNode?.shotContextOverrides?.lensFocalLength),
    cameraKeyframes,
    lights,
    blockingProxies,
  });

  return {
    success: true,
    ...exportResult,
    instructions: `Execute in terminal: ${exportResult.cliCommand} or open scene_assembly.py inside Blender and click Run Script.`,
  };
});

// ==========================================
// 7. Assets & Asset Variants
// ==========================================

// Update shot context overrides for a scene node
server.post('/api/projects/:id/nodes/:nodeId/shot-overrides', async (req, reply) => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const { overrides } = (req.body as any) || {};
  const { project } = await resolveProjectRoot(id);
  if (!project) {
    reply.status(404);
    return { success: false, error: 'Project not found' };
  }

  const node = project.nodes[nodeId];
  if (!node) {
    reply.status(404);
    return { success: false, error: 'Node not found' };
  }

  node.shotContextOverrides = {
    ...(node.shotContextOverrides || {}),
    ...(overrides || {}),
  };
  await ProjectService.saveProject(project);
  return { success: true, node };
});

// Synthesize rich contextual prompt for a scene node
server.get('/api/projects/:id/nodes/:nodeId/upstream-review', async (req, reply) => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const { project } = await resolveProjectRoot(id);
  const node = project?.nodes[nodeId];
  if (!project || !node) return reply.code(404).send({ success: false, error: 'Node not found.' });
  const shotId = node.shotId ?? node.id;
  const oldPlan = node.artifacts.metadata?.generatedFromPlan;
  const currentPlan = mediaGenerationPlan(project, shotId);
  const previous = typeof oldPlan === 'string' ? JSON.parse(oldPlan) : {};
  const current = currentPlan ? JSON.parse(currentPlan) : {};
  const fields = [...new Set([...Object.keys(previous), ...Object.keys(current)])];
  return { success: true, shotId, changes: fields.filter(field => JSON.stringify(previous[field]) !== JSON.stringify(current[field]))
    .map(field => ({ field, previous: previous[field], current: current[field] })) };
});

// The director confirms a planning node (scene, previs) still holds after an upstream change.
// Asset drift is re-derived afterwards, so a node whose bound assets really changed stays stale.
server.post('/api/projects/:id/nodes/:nodeId/resolve-stale', async (req, reply) => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const { project } = await resolveProjectRoot(id);
  const node = project?.nodes[nodeId];
  if (!project || !node) return reply.code(404).send({ success: false, error: 'Node not found.' });
  if (!['scene', 'previs'].includes(node.stage)) {
    return reply.code(422).send({ success: false, error: 'Review this node\'s upstream changes instead.' });
  }
  const saved = await ProjectService.mutateProject(project.projectRoot, (fresh) => {
    const target = fresh.nodes[nodeId];
    if (!target?.isStale) return false;
    target.isStale = false;
    delete target.staleReason;
    syncDownstreamAssetStaleness(fresh);
  }, { historyLabel: 'Marked up to date', historyDetail: node.title });
  return { success: true, project: saved, node: saved.nodes[nodeId] };
});

server.patch('/api/projects/:id/nodes/:nodeId/shot-brief', async (req, reply) => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const { extraDirection, performanceBeatIds } = z.object({
    extraDirection: z.string().trim().max(2000),
    performanceBeatIds: z.array(z.string().min(1)).max(100),
  }).strict().parse(req.body);
  const { project } = await resolveProjectRoot(id);
  const brief = project && shotGenerationBrief(project, nodeId);
  if (!project || !brief) return reply.code(404).send({ error: 'Shot not found.' });
  const valid = new Set(brief.performance.map(beat => beat.id));
  if (performanceBeatIds.some(id => !valid.has(id))) {
    return reply.code(422).send({ error: 'A selected beat is no longer on this scene. Review the screenplay.' });
  }
  const node = await ProjectService.updateNode(project, nodeId, {
    extraDirection: extraDirection || undefined, shotPerformanceBeatIds: [...new Set(performanceBeatIds)],
  }, { save: asStep(req.headers, { label: `Edited the direction of ${project.nodes[nodeId].title}` }) });
  return { project, node, brief: shotGenerationBrief(project, nodeId) };
});

server.get('/api/projects/:id/nodes/:nodeId/shot-brief', async (req, reply) => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const { project } = await resolveProjectRoot(id);
  const brief = project && shotGenerationBrief(project, nodeId);
  if (!brief) return reply.code(404).send({ error: 'Shot not found.' });
  return { brief };
});

server.get('/api/projects/:id/nodes/:nodeId/creative-plan', async (req, reply) => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const { project } = await resolveProjectRoot(id);
  const node = project?.nodes[nodeId];
  if (!project || !node) return reply.code(404).send({ error: 'Node not found.' });
  const plan = resolveNodeCreativePlan(project, nodeId);
  return { success: true, plan };
});

server.post('/api/projects/:id/nodes/:nodeId/synthesize-prompt', async (req, reply) => {
  const { id, nodeId } = req.params as { id: string; nodeId: string };
  const body = z.object({
    targetPlatform: z.enum(['midjourney', 'flux', 'kling', 'runway', 'luma', 'minimax', 'comfyui', 'elevenlabs', 'generic']).default('runway'),
    creativeSkills: z.array(z.string()).optional(),
    shotType: z.enum(SHOT_TYPES).optional(),
    haze: z.enum(HAZE_LEVELS).optional(),
    guardOverrides: z.object({
      allowStylizedAnimation: z.boolean().optional(),
      allowTextOverlays: z.boolean().optional(),
      allowSurrealFloating: z.boolean().optional(),
      allowNonStandardAnatomy: z.boolean().optional(),
      disabledExclusions: z.array(z.string()).optional(),
    }).optional(),
  }).parse((req.body as any) || {});
  const { targetPlatform } = body;
  const { project, projectRoot } = await resolveProjectRoot(id);
  if (!project) {
    reply.status(404);
    return { success: false, error: 'Project not found' };
  }

  const node = project.nodes[nodeId];
  if (!node) {
    reply.status(404);
    return { success: false, error: 'Node not found' };
  }

  // Derive scene timing and continuity
  const scene = project.scenes.find((s) => s.id === node.sceneId);
  const durationSec = node.plannedDurationSec ?? scene?.targetDurationSec ?? 4;

  const branchScenes = project.scenes.filter((item) => item.scriptId === scene?.scriptId);
  const sceneIndex = branchScenes.findIndex((item) => item.id === node.sceneId);
  const previousScene = branchScenes[sceneIndex - 1];
  const nextScene = sceneIndex >= 0 ? branchScenes[sceneIndex + 1] : undefined;
  const continuityContext = [
    previousScene && `Incoming from ${previousScene.name}.`,
    nextScene && `Transitioning into ${nextScene.name}.`,
  ].filter(Boolean).join(' ');
  const direction = effectiveTreatment(project, node);

  // Collect resolved assets (direct + group + inherited scene cascade)
  const boundAssets = resolveNodeAssets(project, node.id).map(({ asset, variant }) => ({
    id: asset.id,
    name: asset.name,
    coreDescription: asset.coreDescription,
    variantLabel: variant.label,
    variantDescription: variant.promptDelta,
    mediaUrl: variant.media?.mediaUrl,
  }));

  const rehearsal = node.stage === 'shot' ? node.sourceRehearsal : undefined;
  const overrides = node.shotContextOverrides || {};

  const references = await promptReferences(project, node);
  for (const asset of boundAssets) if (asset.mediaUrl && !references.includes(asset.mediaUrl)) asset.mediaUrl = undefined;
  for (const [index, mediaUrl] of references.entries()) {
    if (!boundAssets.some(asset => asset.mediaUrl === mediaUrl)) boundAssets.push({ id: `validated-reference-${index}`, name: 'Style reference', coreDescription: 'Project style reference', variantLabel: 'Reference', variantDescription: undefined, mediaUrl });
  }
  const synthesisResult: any = await SkillRegistry.execute(
    'skill-prompt-synthesizer',
    {
      targetPlatform,
      shotConcept: node.prompt || node.title,
      ...(body.creativeSkills !== undefined ? { creativeSkills: body.creativeSkills } : {}),
      aspectRatio: effectiveShotAspectRatio(overrides.aspectRatio, project.aspectRatio),
      durationSec,
      fps: project.fps,
      shotType: body.shotType ?? (overrides.shotType as any) ?? 'medium_shot',
      lensFocalLength: overrides.lensFocalLength || '35mm',
      cameraBody: overrides.cameraBody,
      aperture: overrides.aperture || 'f/2.8',
      shutterAngle: overrides.shutterAngle,
      ...(rehearsal ? rehearsalCameraWords(rehearsal) : { cameraElevation: overrides.elevation }),
      cameraMovement: (rehearsal ? rehearsal.camera.cameraMovement : overrides.cameraMovement) || 'slow_dolly_in',
      motionSpeed: overrides.motionSpeed || 'slow_cinematic',
      lightingStyle: overrides.lightingStyle,
      haze: body.haze ?? overrides.haze,
      direction,
      continuityContext: overrides.continuityNotes || continuityContext,
      spokenVoiceover: node.stage === 'script' ? (compileScriptDialogue(node.artifacts?.scenes) || node.prompt) : node.artifacts?.textContent,
      projectIntent: effectiveBrief(project, node),
      guardOverrides: body.guardOverrides,
      assets: boundAssets,
    },
    {
      projectRoot,
      styleGuideMd: project.styleMarkdown,
      styleTokensJson: project.styleTokens,
    }
  );

  // Update node with external fallback metadata
  node.externalFallback = {
    platform: targetPlatform,
    synthesizedPrompt: synthesisResult.copyableFullString,
    status: 'prompt_copied',
  };
  await ProjectService.saveProject(project);

  return { success: true, result: synthesisResult, node, project };
});

const voiceService = new VoiceGenerationService(createRuntimeVoiceRegistry());
registerVoiceRoutes(server, { voiceService, resolveProjectRoot });
registerSoundRoutes(server, { resolveProjectRoot });
registerTimelineTimingRoutes(server, resolveProjectRoot);
registerTimelineMusicRoutes(server, resolveProjectRoot);
registerExportRoutes(server, resolveProjectRoot);
registerWritingPartnerRoutes(server, resolveProjectRoot);
registerTimelineAngleRoutes(server, resolveProjectRoot);
registerGenerationRoutes(server, { resolveProjectRoot });
// Flush queued spans before Langfuse stops so they are not dropped.
const monitoringServices = createMonitoringServices({ beforeStop: async id => { if (id === 'langfuse') await tracing.flush(); } });
registerMonitoringRoutes(server, monitoringServices);

const imageRegistry = createRuntimeImageRegistry();
const aiCatalogSources = createDefaultAiModelCatalogSources({
  listImageProviders: () => imageRegistry.listDescriptors(),
  listVoiceProviders: () => voiceService.getProviderRegistry().listDescriptors(),
});

server.get('/api/projects/:id/ai/models', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { output } = z.object({ output: z.enum(['Text', 'Image', 'Video', 'Voice']) }).strict().parse(req.query ?? {});
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
  const catalog = await getAiModelCatalog(project, output, aiCatalogSources);
  return { success: true, ...catalog };
});

server.patch('/api/projects/:id/ai/action-models', async (req, reply) => {
  const { id } = req.params as { id: string };
  const body = z.object({
    revision: z.number().int().nonnegative(),
    action: aiActionIdSchema,
    modelId: z.string().trim().min(1).max(300).nullable(),
  }).strict().parse(req.body ?? {});
  const { project } = await resolveProjectRoot(id);
  if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
  if (body.revision !== (project.revision ?? 0)) {
    return reply.code(409).send({ success: false, error: 'Project changed. Reload before saving.' });
  }
  if (body.modelId !== null) {
    const catalog = await getAiModelCatalog(project, AI_ACTIONS[body.action], aiCatalogSources);
    if (!catalog.models.some((item) => item.id === body.modelId)) {
      return reply.code(400).send({ success: false, error: 'Model is not in the catalog for this action.' });
    }
  }
  const next = { ...(project.aiActionModels ?? {}) };
  if (body.modelId === null) {
    delete next[body.action];
  } else {
    next[body.action] = body.modelId;
  }
  project.aiActionModels = Object.keys(next).length ? next : undefined;
  await ProjectService.saveProject(project);
  return { success: true, project };
});

registerAssetRoutes(server, { imageRegistry, voiceService, resolveProjectRoot });
registerBuiltPlaceRoutes(server, { resolveProjectRoot });
registerShotKeyframeRoutes(server, { imageRegistry, resolveProjectRoot });
registerStoryboardRoutes(server, { imageRegistry, resolveProjectRoot });
registerShotRoutes(server, { resolveProjectRoot });
registerTreatmentRoutes(server, { resolveProjectRoot, imageRegistry });
registerUndoRoutes(server, { resolveProjectRoot });

// ==========================================
// 8. Multi-Tab Scoped WebSocket AG-UI Gateway
// ==========================================
server.get('/ws/ag-ui', { websocket: true }, (connection, req) => {
  const query = (req.query as any) || {};
  if (query.token !== sessionToken) { connection.close(1008, 'Invalid session'); return; }
  const projectId = query.projectId as string | undefined;

  if (projectId) {
    addClientToRoom(projectId, connection);
  } else {
    globalClients.add(connection);
  }

  connection.on('close', () => {
    if (projectId) {
      removeClientFromRoom(projectId, connection);
    } else {
      globalClients.delete(connection);
    }
  });
});

// Start listening (local development and non-serverless runtime)
if (!process.env.VERCEL) {
  try {
    await acquireServerLock(PORT);
    await server.listen({ port: PORT, host: HOST });
    void ProjectRegistry.listRecentProjects().then(entries => { for (const entry of entries) schedulePruneProjectCaches(entry.path); }).catch(err => server.log.warn({ err }, 'Startup cache pruning skipped'));
    // Bound usage.jsonl, draft-lineage.jsonl and the lineage snapshot store: now, then daily (unref'd timer).
    scheduleObservabilityMaintenance(async () => (await ProjectRegistry.listRecentProjects()).map(entry => entry.path));
    // "Needs work" → Langfuse eval dataset: reconcile ratings left unsynced by a crash or outage (non-blocking; retry timer is unref'd).
    if (langfuseTarget()) void ProjectRegistry.listRecentProjects().then(entries => reconcilePending({ projects: entries.map(entry => ({ projectRoot: entry.path, projectId: entry.id })) })).catch(err => server.log.warn({ err }, 'Eval dataset startup sweep skipped'));
    server.log.info({ traces: tracing.remote ?? 'local only' }, `[Shotgraph Backend] Running on http://${HOST}:${PORT}`);
    if (remoteAccess) server.log.warn({ host: HOST }, 'Remote access is on: any machine that can reach this address can open the studio session and read or change projects. Unset HOST to serve this machine only.');
    void monitoringServices.autostart().then(({ started, skipped, unknown }) => {
      if (started.length) server.log.info({ started }, 'Starting monitoring services (STUDIO_MONITORING_AUTOSTART)');
      for (const { id, reason } of skipped) server.log.warn({ service: id, reason }, 'Monitoring autostart skipped');
      if (unknown.length) server.log.warn({ unknown }, 'Unknown names in STUDIO_MONITORING_AUTOSTART (use langfuse, glitchtip or all)');
    }).catch(err => server.log.warn({ err }, 'Monitoring autostart failed'));
  } catch (err) {
    server.log.fatal({ err }, '[Shotgraph Backend] Start failure');
    process.exit(1);
  }
}

export default server;
