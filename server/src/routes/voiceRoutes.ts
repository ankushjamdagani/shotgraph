import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  voiceJobModeSchema,
  voiceSettingsSchema,
  voiceSourceSchema,
} from '../domain/voice.js';
import { ProjectService, type FilmProject } from '../services/projectService.js';
import { VoicePipelineError } from '../services/voiceAudioPipeline.js';
import { VoiceGenerationService } from '../services/voiceGenerationService.js';
import {
  createOrOpenVoiceController,
  selectVoiceTake,
  updateVoiceController,
} from '../services/voiceRelationships.js';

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
}
