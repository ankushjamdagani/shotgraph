import { createHash } from 'node:crypto';
import { access } from 'node:fs/promises';
import { buildSceneVoiceLines, findScriptSceneForNode } from '../services/sceneVoice.js';
import { resolveLineVoiceSettings } from '../domain/voiceContracts.js';
import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import {
  VOICE_CONTROLLER_NODE_TYPE,
  voiceJobModeSchema,
  voiceSettingsSchema,
  voiceSourceSchema,
  type VoiceLineCue,
  type VoiceTakeRecord,
} from '../domain/voice.js';
import { containedPath, moveToTrash } from '../services/fileSafety.js';
import { getDefaultPortsForType } from '../services/graphEngine.js';
import { ProjectService, type FilmProject, type VersionNode } from '../services/projectService.js';
import { VoicePipelineError } from '../services/voiceAudioPipeline.js';
import { VoiceGenerationService } from '../services/voiceGenerationService.js';
import {
  DEFAULT_VOICE_SETTINGS,
  createOrOpenVoiceController,
  selectVoiceTake,
  syncVoiceControllerSourceEdge,
  updateVoiceController,
} from '../services/voiceRelationships.js';
import { compileScriptNarration } from '../domain/screenplay.js';

export interface VoiceRoutesDeps {
  voiceService: VoiceGenerationService;
  resolveProjectRoot: (
    projectId?: string,
  ) => Promise<{ projectRoot: string; project?: FilmProject | null }>;
}

const createVoiceNodeBodySchema = z
  .object({
    revision: z.number().int().nonnegative(),
    scriptNodeId: z.string().min(1).optional(),
    sceneNodeId: z.string().min(1).optional(),
    manualText: z.string().max(12000).optional(),
    title: z.string().trim().min(1).max(200).optional(),
    position: z.object({ x: z.number().finite(), y: z.number().finite() }).optional(),
    settings: voiceSettingsSchema.partial().optional(),
    forceNew: z.boolean().optional(),
  })
  .strict();

const patchVoiceNodeBodySchema = z
  .object({
    revision: z.number().int().nonnegative(),
    title: z.string().trim().min(1).max(200).optional(),
    source: voiceSourceSchema.optional(),
    settings: voiceSettingsSchema.optional(),
  })
  .strict();

const startGenerationBodySchema = z
  .object({
    revision: z.number().int().nonnegative(),
    requestId: z.string().trim().min(1).max(200),
    mode: voiceJobModeSchema.default('full'),
    fresh: z.boolean().optional(),
  })
  .strict();

const selectTakeBodySchema = z
  .object({
    revision: z.number().int().nonnegative(),
    takeNodeId: z.string().trim().min(1),
  })
  .strict();

const castLinesBodySchema = z
  .object({
    revision: z.number().int().nonnegative(),
    scriptNodeId: z.string().trim().min(1),
    speakers: z
      .array(
        z
          .object({
            characterName: z.string().trim().min(1).max(160),
            text: z.string().trim().min(1).max(12000),
            settings: voiceSettingsSchema.partial().optional(),
          })
          .strict(),
      )
      .min(1)
      .max(24),
  })
  .strict();

function sendVoiceError(reply: any, error: unknown) {
  if (error instanceof VoicePipelineError) {
    return reply.code(error.statusCode).send({
      success: false,
      code: error.code,
      error: error.message,
    });
  }
  const statusCode = (error as any)?.statusCode;
  if (typeof statusCode === 'number' && statusCode >= 400 && statusCode < 600) {
    return reply.code(statusCode).send({
      success: false,
      error: error instanceof Error ? error.message : 'Request failed.',
    });
  }
  throw error;
}

export function registerVoiceRoutes(server: FastifyInstance, deps: VoiceRoutesDeps): void {
  const { voiceService, resolveProjectRoot } = deps;
  const registry = voiceService.getProviderRegistry();

  server.get('/api/voice/providers', async () => {
    const providers = await registry.listDescriptors();
    return { success: true, providers };
  });

  server.get('/api/voice/providers/:providerId/voices', async (req, reply) => {
    try {
      const { providerId } = req.params as { providerId: string };
      const { modelId } = z
        .object({ modelId: z.string().trim().min(1).optional() })
        .parse(req.query ?? {});
      const voices = await registry.listVoices(providerId, modelId);
      return { success: true, voices };
    } catch (error) {
      return sendVoiceError(reply, error);
    }
  });

  server.post('/api/projects/:id/voice-nodes', async (req, reply) => {
    try {
      const { id } = req.params as { id: string };
      const body = createVoiceNodeBodySchema.parse(req.body ?? {});
      const { project } = await resolveProjectRoot(id);
      if (!project) {
        return reply.code(404).send({ success: false, error: 'Project not found.' });
      }
      if (body.revision !== (project.revision ?? 0)) {
        return reply.code(409).send({
          success: false,
          error: 'Project changed. Reload before creating a Voice node.',
        });
      }

      const targetSettings = body.settings
        ? voiceSettingsSchema.parse({
            providerId: body.settings.providerId ?? 'gemini',
            modelId:
              body.settings.modelId ??
              registry.get(body.settings.providerId ?? 'gemini').defaultModelId,
            voiceId: body.settings.voiceId ?? 'Kore',
            language: body.settings.language ?? 'en-US',
            deliveryPreset: body.settings.deliveryPreset ?? 'neutral',
            directionText: body.settings.directionText ?? '',
          })
        : undefined;

      if (targetSettings) {
        await registry.validateSettings(targetSettings);
      }

      const { node, created } = createOrOpenVoiceController(project, {
        scriptNodeId: body.scriptNodeId,
        manualText: body.manualText,
        title: body.title,
        position: body.position,
        settings: targetSettings,
        forceNew: body.forceNew,
      });

      if (created) {
        await ProjectService.saveProject(project, undefined, {
          historyLabel: 'Added Voice node',
          historyDetail: node.title,
        });
      }
      return { success: true, node: project.nodes[node.id] ?? node, created, project };
    } catch (error) {
      return sendVoiceError(reply, error);
    }
  });

  server.post('/api/projects/:id/voice-nodes/cast-lines', async (req, reply) => {
    try {
      const { id } = req.params as { id: string };
      const body = castLinesBodySchema.parse(req.body ?? {});
      const { project } = await resolveProjectRoot(id);
      if (!project) {
        return reply.code(404).send({ success: false, error: 'Project not found.' });
      }
      if (body.revision !== (project.revision ?? 0)) {
        return reply.code(409).send({
          success: false,
          error: 'Project changed. Reload before creating cast Voice nodes.',
        });
      }
      const scriptNode = project.nodes[body.scriptNodeId];
      if (!scriptNode || scriptNode.stage !== 'script') {
        return reply.code(404).send({ success: false, error: 'Script node not found.' });
      }

      const createdOrUpdated: any[] = [];
      for (let i = 0; i < body.speakers.length; i++) {
        const speaker = body.speakers[i];
        const targetSettings = voiceSettingsSchema.parse({
          providerId: speaker.settings?.providerId ?? 'gemini',
          modelId:
            speaker.settings?.modelId ??
            registry.get(speaker.settings?.providerId ?? 'gemini').defaultModelId,
          voiceId: speaker.settings?.voiceId ?? 'Kore',
          language: speaker.settings?.language ?? 'en-US',
          deliveryPreset: speaker.settings?.deliveryPreset ?? 'neutral',
          directionText: speaker.settings?.directionText ?? '',
        });
        await registry.validateSettings(targetSettings);

        const existing = Object.values(project.nodes).find(
          (n) =>
            n.type === 'gen.voice' &&
            n.metadata?.castRole?.scriptNodeId === scriptNode.id &&
            String(n.metadata?.castRole?.characterName ?? '').toLowerCase() ===
              speaker.characterName.toLowerCase(),
        );

        if (existing) {
          const updated = updateVoiceController(project, existing.id, {
            title: `${scriptNode.title} · ${speaker.characterName}`,
            source: { mode: 'manual', text: speaker.text },
            settings: targetSettings,
          });
          createdOrUpdated.push(updated);
        } else {
          const { node } = createOrOpenVoiceController(project, {
            manualText: speaker.text,
            title: `${scriptNode.title} · ${speaker.characterName}`,
            position: {
              x: (scriptNode.position?.x ?? 0) + 340,
              y: (scriptNode.position?.y ?? 0) + i * 210,
            },
            settings: targetSettings,
            forceNew: true,
          });
          node.metadata = {
            ...(node.metadata ?? { createdAt: new Date().toISOString(), status: 'idle' }),
            castRole: {
              scriptNodeId: scriptNode.id,
              characterName: speaker.characterName,
            },
          };
          createdOrUpdated.push(node);
        }
      }

      await ProjectService.saveProject(project, undefined, {
        historyLabel: 'Cast dialogue Voice nodes',
        historyDetail: `${createdOrUpdated.length} character(s) from ${scriptNode.title}`,
      });
      return {
        success: true,
        nodes: createdOrUpdated.map((n) => project.nodes[n.id] ?? n),
        project,
      };
    } catch (error) {
      return sendVoiceError(reply, error);
    }
  });

  server.patch('/api/projects/:id/voice-nodes/:voiceId', async (req, reply) => {
    try {
      const { id, voiceId } = req.params as { id: string; voiceId: string };
      const body = patchVoiceNodeBodySchema.parse(req.body ?? {});
      const { project } = await resolveProjectRoot(id);
      if (!project) {
        return reply.code(404).send({ success: false, error: 'Project not found.' });
      }
      if (body.revision !== (project.revision ?? 0)) {
        return reply.code(409).send({
          success: false,
          error: 'Project changed. Reload before saving Voice settings.',
        });
      }

      if (body.settings) {
        await registry.validateSettings(body.settings);
      }

      const node = updateVoiceController(project, voiceId, {
        title: body.title,
        source: body.source,
        settings: body.settings,
      });

      await ProjectService.saveProject(project, undefined, {
        historyLabel: 'Updated Voice settings',
        historyDetail: node.title,
      });
      return { success: true, node: project.nodes[voiceId], project };
    } catch (error) {
      return sendVoiceError(reply, error);
    }
  });

  server.post('/api/projects/:id/voice-nodes/:voiceId/generations', async (req, reply) => {
    try {
      const { id, voiceId } = req.params as { id: string; voiceId: string };
      const body = startGenerationBodySchema.parse(req.body ?? {});
      const { project } = await resolveProjectRoot(id);
      if (!project) {
        return reply.code(404).send({ success: false, error: 'Project not found.' });
      }
      const started = await voiceService.startGeneration(project, voiceId, body);
      return { success: true, ...started };
    } catch (error) {
      return sendVoiceError(reply, error);
    }
  });

  server.get('/api/projects/:id/voice-nodes/:voiceId/generations/latest', async (req, reply) => {
    try {
      const { id, voiceId } = req.params as { id: string; voiceId: string };
      const { project } = await resolveProjectRoot(id);
      if (!project) {
        return reply.code(404).send({ success: false, error: 'Project not found.' });
      }
      const controller = project.nodes[voiceId];
      if (!controller || controller.type !== 'gen.voice') {
        return reply.code(404).send({ success: false, error: 'Voice controller not found.' });
      }
      const job = await voiceService.getLatestJob(project, voiceId);
      const latest = await resolveProjectRoot(id);
      return {
        success: true,
        job,
        project: latest.project ?? project,
        revision: (latest.project ?? project).revision ?? 0,
      };
    } catch (error) {
      return sendVoiceError(reply, error);
    }
  });

  server.get('/api/projects/:id/voice-nodes/:voiceId/generations/:jobId', async (req, reply) => {
    try {
      const { id, voiceId, jobId } = req.params as {
        id: string;
        voiceId: string;
        jobId: string;
      };
      const { project } = await resolveProjectRoot(id);
      if (!project) {
        return reply.code(404).send({ success: false, error: 'Project not found.' });
      }
      const job = await voiceService.getJob(project, voiceId, jobId);
      const latest = await resolveProjectRoot(id);
      return {
        success: true,
        job,
        project: latest.project ?? project,
        revision: (latest.project ?? project).revision ?? 0,
      };
    } catch (error) {
      return sendVoiceError(reply, error);
    }
  });

  server.post('/api/projects/:id/voice-nodes/:voiceId/select-take', async (req, reply) => {
    try {
      const { id, voiceId } = req.params as { id: string; voiceId: string };
      const body = selectTakeBodySchema.parse(req.body ?? {});
      const { project } = await resolveProjectRoot(id);
      if (!project) {
        return reply.code(404).send({ success: false, error: 'Project not found.' });
      }
      if (body.revision !== (project.revision ?? 0)) {
        return reply.code(409).send({
          success: false,
          error: 'Project changed. Reload before selecting a voice take.',
        });
      }

      const node = selectVoiceTake(project, voiceId, body.takeNodeId);
      await ProjectService.saveProject(project, undefined, {
        historyLabel: 'Selected voice take',
        historyDetail: project.nodes[body.takeNodeId]?.title,
      });
      return { success: true, node: project.nodes[voiceId] ?? node, project };
    } catch (error) {
      return sendVoiceError(reply, error);
    }
  });

  server.post('/api/projects/:id/voice/rehearsal', async (req, reply) => {
    try {
      const { id } = req.params as { id: string };
      const body = z.object({ scriptId: z.string(), sceneId: z.string(), elementId: z.string() }).strict().parse(req.body);
      const { project, projectRoot } = await resolveProjectRoot(id);
      const script = project?.nodes[body.scriptId];
      const action = script?.stage === 'script' && script.artifacts.scenes?.find(
        (scene) => scene.id === body.sceneId,
      )?.elements.find((element) => element.id === body.elementId);
      if (!action || action.kind !== 'action' || !action.description.trim()) {
        return reply.code(404).send({ error: 'Screenplay action not found.' });
      }
      const settings = DEFAULT_VOICE_SETTINGS;
      const provider = registry.get(settings.providerId);
      const key = createHash('sha256').update(JSON.stringify([action.description, settings, provider.adapterVersion])).digest('hex');
      const audioUrl = `assets/voice/rehearsal/${key}.wav`;
      const cached = await access(containedPath(projectRoot, audioUrl)).then(() => true, () => false);
      if (!cached) await voiceService.synthesizeInlineTake({
        projectRoot, transcript: action.description, settings, targetRelPath: audioUrl,
      });
      return { audioUrl };
    } catch (error) {
      return sendVoiceError(reply, error);
    }
  });

  // ── Scene-scoped & inline Voice endpoints (no source.voice child nodes) ──

  server.post('/api/projects/:id/voice-nodes/scene', async (req, reply) => {
    try {
      const { id } = req.params as { id: string };
      const body = z
        .object({
          revision: z.number().int().nonnegative().optional(),
          sceneNodeId: z.string().min(1),
          title: z.string().trim().min(1).max(200).optional(),
        })
        .strict()
        .parse(req.body ?? {});

      const { project } = await resolveProjectRoot(id);
      const sceneNode = project?.nodes[body.sceneNodeId];
      if (!project || !sceneNode) {
        return reply.code(404).send({ success: false, error: 'Scene node not found.' });
      }
      if (body.revision !== undefined && body.revision !== (project.revision ?? 0)) {
        return reply.code(409).send({ success: false, error: 'Project changed. Reload before opening voice.' });
      }

      const existing = Object.values(project.nodes).find(
        (n) =>
          n.type === VOICE_CONTROLLER_NODE_TYPE &&
          n.voiceController?.source.mode === 'linked-scene' &&
          n.voiceController.source.sceneNodeId === sceneNode.id,
      );

      if (existing?.voiceController) {
        const previousSource = existing.voiceController.source;
        const previousLines = previousSource.mode === 'linked-scene' &&
          previousSource.scriptSceneId === sceneNode.artifacts.scriptSceneId
          ? existing.voiceController.lines : [];
        const synced = buildSceneVoiceLines(project, sceneNode, previousLines);
        existing.voiceController = {
          ...existing.voiceController,
          schemaVersion: 2,
          source: {
            mode: 'linked-scene',
            sceneNodeId: sceneNode.id,
            scriptNodeId: synced.scriptNodeId,
            scriptSceneId: synced.scriptSceneId,
          },
          lines: synced.lines,
        };
        await ProjectService.saveProject(project, undefined, {
          historyLabel: 'Synced scene voice lines',
          historyDetail: existing.title,
        });
        return { success: true, node: project.nodes[existing.id] ?? existing, created: false, project };
      }

      const nodeId = `node_${nanoid(10)}`;
      const synced = buildSceneVoiceLines(project, sceneNode, []);
      const defaultSettings = { ...DEFAULT_VOICE_SETTINGS };
      const now = new Date().toISOString();
      const ports = getDefaultPortsForType(VOICE_CONTROLLER_NODE_TYPE);
      const voiceNode: VersionNode = {
        id: nodeId,
        type: VOICE_CONTROLLER_NODE_TYPE,
        stage: 'voice',
        parentId: null,
        sceneId: sceneNode.sceneId ?? sceneNode.id,
        versionLabel: 'v1',
        title: body.title ?? `${sceneNode.title} · Voice`,
        modelEngine: 'external',
        prompt: '',
        position: sceneNode.position
          ? { x: sceneNode.position.x + 360, y: sceneNode.position.y - 40 }
          : { x: 400, y: 200 },
        inputPorts: ports.inputPorts,
        outputPorts: ports.outputPorts,
        voiceController: {
          schemaVersion: 2,
          source: {
            mode: 'linked-scene',
            sceneNodeId: sceneNode.id,
            scriptNodeId: synced.scriptNodeId,
            scriptSceneId: synced.scriptSceneId,
          },
          settings: defaultSettings,
          lines: synced.lines,
          takes: [],
        },
        artifacts: {},
        metadata: { createdAt: now, status: 'idle' },
      };

      project.nodes[nodeId] = voiceNode;
      const edgeId = `edge_${nanoid(10)}`;
      syncVoiceControllerSourceEdge(project, nodeId);

      await ProjectService.saveProject(project, undefined, {
        historyLabel: 'Created scene voice',
        historyDetail: voiceNode.title,
      });
      return { success: true, node: project.nodes[nodeId] ?? voiceNode, created: true, project };
    } catch (error) {
      return sendVoiceError(reply, error);
    }
  });

  server.post('/api/projects/:id/voice-nodes/:voiceId/sync-lines', async (req, reply) => {
    try {
      const { id, voiceId } = req.params as { id: string; voiceId: string };
      const { project } = await resolveProjectRoot(id);
      const node = project?.nodes[voiceId];
      if (!project || !node?.voiceController || node.voiceController.source.mode !== 'linked-scene') {
        return reply.code(404).send({ success: false, error: 'Scene voice node not found.' });
      }
      const sceneNode = project.nodes[node.voiceController.source.sceneNodeId];
      if (!sceneNode) {
        return reply.code(404).send({ success: false, error: 'Linked scene node not found.' });
      }
      const previousLines = node.voiceController.source.scriptSceneId === sceneNode.artifacts.scriptSceneId
        ? node.voiceController.lines : [];
      const synced = buildSceneVoiceLines(project, sceneNode, previousLines);
      node.voiceController = {
        ...node.voiceController,
        schemaVersion: 2,
        source: {
          mode: 'linked-scene',
          sceneNodeId: sceneNode.id,
          scriptNodeId: synced.scriptNodeId,
          scriptSceneId: synced.scriptSceneId,
        },
        lines: synced.lines,
      };
      await ProjectService.saveProject(project, undefined, {
        historyLabel: 'Synced scene voice lines',
        historyDetail: node.title,
      });
      return { success: true, node: project.nodes[voiceId], project };
    } catch (error) {
      return sendVoiceError(reply, error);
    }
  });

  server.patch('/api/projects/:id/voice-nodes/:voiceId/lines/:lineId', async (req, reply) => {
    try {
      const { id, voiceId, lineId } = req.params as { id: string; voiceId: string; lineId: string };
      const body = z
        .object({
          revision: z.number().int().nonnegative().optional(),
          characterAssetId: z.string().min(1).nullable().optional(),
          selectedTakeId: z.string().min(1).optional(),
          pauseSec: z.number().finite().min(0).max(60).optional(),
          text: z.string().max(4000).optional(),
          settingsOverride: voiceSettingsSchema.partial().nullable().optional(),
        })
        .strict()
        .parse(req.body ?? {});

      const { project } = await resolveProjectRoot(id);
      const node = project?.nodes[voiceId];
      const lines = node?.voiceController?.lines;
      const line = lines?.find((l) => l.id === lineId);
      if (!project || !node?.voiceController || !line) {
        return reply.code(404).send({ success: false, error: 'Voice line not found.' });
      }
      if (body.revision !== undefined && body.revision !== (project.revision ?? 0)) {
        return reply.code(409).send({ success: false, error: 'Project changed. Reload before updating line.' });
      }

      if (body.characterAssetId !== undefined) line.castOverride = true;
      if (body.selectedTakeId && !line.takes.some((take) => take.id === body.selectedTakeId)) {
        return reply.code(422).send({ error: 'Take does not belong to this line.' });
      }
      if (body.characterAssetId === null) delete line.characterAssetId;
      else if (body.characterAssetId !== undefined) line.characterAssetId = body.characterAssetId;
      if (body.selectedTakeId !== undefined) line.selectedTakeId = body.selectedTakeId;
      if (body.pauseSec !== undefined) line.pauseSec = body.pauseSec;
      if (body.text !== undefined) return reply.code(422).send({ error: 'Edit dialogue text in Script.' });
      if (body.settingsOverride === null) delete line.settingsOverride;
      else if (body.settingsOverride !== undefined) {
        line.settingsOverride = { ...(line.settingsOverride ?? {}), ...body.settingsOverride };
      }

      await ProjectService.saveProject(project, undefined, {
        historyLabel: 'Updated voice line',
        historyDetail: line.characterName ?? node.title,
      });
      return { success: true, node: project.nodes[voiceId], project };
    } catch (error) {
      return sendVoiceError(reply, error);
    }
  });

  server.post('/api/projects/:id/voice-nodes/:voiceId/lines/:lineId/generate', async (req, reply) => {
    try {
      const { id, voiceId, lineId } = req.params as { id: string; voiceId: string; lineId: string };
      const body = z
        .object({
          revision: z.number().int().nonnegative().optional(),
          label: z.string().trim().min(1).max(160).optional(),
        })
        .strict()
        .parse(req.body ?? {});

      const { project, projectRoot } = await resolveProjectRoot(id);
      const node = project?.nodes[voiceId];
      const line = node?.voiceController?.lines?.find((l) => l.id === lineId);
      if (!project || !node?.voiceController || !line || line.kind !== 'dialogue') {
        return reply.code(404).send({ success: false, error: 'Dialogue line not found.' });
      }
      const source = node.voiceController.source;
      if (source.mode === 'linked-scene') {
        const scene = project.nodes[source.sceneNodeId];
        if (!scene) throw new VoicePipelineError('INVALID_INPUT', 'Scene is unavailable.', 422);
        findScriptSceneForNode(project, scene);
      }
      const transcript = (line.text ?? '').trim();
      if (!transcript) {
        return reply.code(400).send({ success: false, error: 'Dialogue line has no text to synthesize.' });
      }

      const effectiveSettings = resolveLineVoiceSettings(node.voiceController.settings, line, project.assets);

      const takeId = `vt_${nanoid(8)}`;
      const synthesized = await voiceService.synthesizeInlineTake({
        projectRoot,
        transcript,
        settings: effectiveSettings,
        targetRelPath: `assets/voice/takes/${takeId}.wav`,
      });

      const take: VoiceTakeRecord = {
        id: takeId,
        label: body.label ?? `Take ${line.takes.length + 1}`,
        audioUrl: synthesized.audioUrl,
        durationSec: synthesized.durationSec,
        sampleRate: synthesized.sampleRate,
        channels: synthesized.channels,
        waveform: synthesized.waveform,
        contentHash: synthesized.contentHash,
        transcriptSnapshot: transcript,
        inputFingerprint: synthesized.inputFingerprint,
        settingsSnapshot: effectiveSettings,
        speakerSnapshot: line.characterName,
        characterAssetIdSnapshot: line.characterAssetId,
        createdAt: synthesized.createdAt,
      };
      const updated = await ProjectService.mutateProject(projectRoot, (fresh) => {
        const current = fresh.nodes[voiceId]?.voiceController;
        const target = current?.lines?.find((entry) => entry.id === lineId);
        if (source.mode === 'linked-scene') {
          const scene = fresh.nodes[source.sceneNodeId];
          if (!scene || scene.artifacts.scriptSceneId !== source.scriptSceneId) {
            throw new VoicePipelineError('ATTACHMENT_CONFLICT', 'Scene binding changed while generating.', 409);
          }
        }
        if (!current || !target || target.text?.trim() !== transcript ||
            target.characterName !== line.characterName || target.characterAssetId !== line.characterAssetId ||
            JSON.stringify(resolveLineVoiceSettings(current.settings, target, fresh.assets)) !== JSON.stringify(effectiveSettings)) {
          throw new VoicePipelineError('ATTACHMENT_CONFLICT', 'Dialogue inputs changed while generating. Try again.', 409);
        }
        target.takes.push(take);
        target.selectedTakeId ??= take.id;
        fresh.nodes[voiceId].metadata.status = 'ready';
      }, { historyLabel: 'Generated voice line take' }).catch(async (error) => {
        await moveToTrash(containedPath(projectRoot, take.audioUrl)).catch(() => {});
        throw error;
      });
      return { success: true, take, node: updated.nodes[voiceId], project: updated };
    } catch (error) {
      return sendVoiceError(reply, error);
    }
  });

  server.delete('/api/projects/:id/voice-nodes/:voiceId/lines/:lineId/takes/:takeId', async (req, reply) => {
    try {
      const { id, voiceId, lineId, takeId } = req.params as {
        id: string;
        voiceId: string;
        lineId: string;
        takeId: string;
      };
      const { project, projectRoot } = await resolveProjectRoot(id);
      const node = project?.nodes[voiceId];
      const line = node?.voiceController?.lines?.find((l) => l.id === lineId);
      const removed = line?.takes.find((t) => t.id === takeId);
      if (!project || !line || !removed) {
        return reply.code(404).send({ success: false, error: 'Voice take not found.' });
      }
      line.takes = line.takes.filter((t) => t.id !== takeId);
      if (line.selectedTakeId === takeId) {
        line.selectedTakeId = line.takes[line.takes.length - 1]?.id;
      }
      await moveToTrash(containedPath(projectRoot, removed.audioUrl)).catch(() => {});
      await ProjectService.saveProject(project, undefined, {
        historyLabel: 'Deleted voice take',
        historyDetail: removed.label,
      });
      return { success: true, node: project.nodes[voiceId], project };
    } catch (error) {
      return sendVoiceError(reply, error);
    }
  });

  server.post('/api/projects/:id/voice-nodes/:voiceId/generate-inline', async (req, reply) => {
    try {
      const { id, voiceId } = req.params as { id: string; voiceId: string };
      const body = z
        .object({
          revision: z.number().int().nonnegative().optional(),
          text: z.string().max(12000).optional(),
          label: z.string().trim().min(1).max(160).optional(),
        })
        .strict()
        .parse(req.body ?? {});

      const { project, projectRoot } = await resolveProjectRoot(id);
      const node = project?.nodes[voiceId];
      if (!project || !node?.voiceController) {
        return reply.code(404).send({ success: false, error: 'Voice node not found.' });
      }
      const linkedScriptNarration =
        node.voiceController.source.mode === 'linked-script'
          ? compileScriptNarration(
              project.nodes[node.voiceController.source.scriptNodeId]?.artifacts?.scenes ?? [],
            )
          : '';
      const transcript = (
        body.text ??
        (node.voiceController.source.mode === 'manual'
          ? node.voiceController.source.text
          : linkedScriptNarration)
      ).trim();
      if (!transcript) {
        return reply.code(400).send({ success: false, error: 'Enter text before generating speech.' });
      }

      const takeId = `vt_${nanoid(8)}`;
      const synthesized = await voiceService.synthesizeInlineTake({
        projectRoot,
        transcript,
        settings: node.voiceController.settings,
        targetRelPath: `assets/voice/takes/${takeId}.wav`,
      });
      const existing = node.voiceController.takes ?? [];
      const take: VoiceTakeRecord = {
        id: takeId,
        label: body.label ?? `Take ${existing.length + 1}`,
        audioUrl: synthesized.audioUrl,
        durationSec: synthesized.durationSec,
        sampleRate: synthesized.sampleRate,
        channels: synthesized.channels,
        waveform: synthesized.waveform,
        contentHash: synthesized.contentHash,
        transcriptSnapshot: transcript,
        inputFingerprint: synthesized.inputFingerprint,
        settingsSnapshot: node.voiceController.settings,
        createdAt: synthesized.createdAt,
      };
      node.voiceController = {
        ...node.voiceController,
        schemaVersion: 2,
        takes: [...existing, take],
        selectedTakeId: take.id,
      };
      node.metadata = { ...node.metadata, createdAt: node.metadata?.createdAt ?? take.createdAt, status: 'ready' };

      await ProjectService.saveProject(project, undefined, {
        historyLabel: 'Generated voice take',
        historyDetail: `${node.title} · ${take.label}`,
      });
      return { success: true, take, node: project.nodes[voiceId], project };
    } catch (error) {
      return sendVoiceError(reply, error);
    }
  });
}
