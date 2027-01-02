import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { voiceSettingsSchema } from '../domain/voice.js';
import type { ScriptDialogueBeat, ScreenplayScene } from '../domain/screenplay.js';
import { ProjectService, type FilmProject } from '../services/projectService.js';
import { VoicePipelineError } from '../services/voiceAudioPipeline.js';
import {
  VoiceGenerationService,
  trashManagedVoiceTakeFile,
} from '../services/voiceGenerationService.js';

export interface VoiceRoutesDeps {
  voiceService: VoiceGenerationService;
  resolveProjectRoot: (
    projectId?: string,
  ) => Promise<{ projectRoot: string; project?: FilmProject | null }>;
}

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

function findDialogueElement(
  project: FilmProject,
  scriptId: string,
  elementId: string,
): { script: NonNullable<FilmProject['nodes'][string]>; beat: ScriptDialogueBeat } | undefined {
  const script = project.nodes[scriptId];
  if (!script || script.stage !== 'script') return undefined;
  for (const scene of (script.artifacts?.scenes ?? []) as ScreenplayScene[]) {
    for (const el of scene.elements ?? []) {
      if (el.id === elementId && el.kind === 'dialogue') {
        return { script, beat: el };
      }
    }
  }
  return undefined;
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

  server.post('/api/projects/:id/scripts/:scriptId/lines/:elementId/voice', async (req, reply) => {
    try {
      const { id, scriptId, elementId } = req.params as {
        id: string;
        scriptId: string;
        elementId: string;
      };
      const body = z
        .object({
          revision: z.number().int().nonnegative(),
          requestId: z.string().trim().min(1).max(200).optional(),
          fresh: z.boolean().optional(),
          providerId: z.string().trim().min(1).optional(),
          modelId: z.string().trim().min(1).optional(),
          label: z.string().trim().min(1).max(160).optional(),
          prefer: z.boolean().optional(),
        })
        .strict()
        .parse(req.body ?? {});

      const { project } = await resolveProjectRoot(id);
      if (!project) {
        return reply.code(404).send({ success: false, error: 'Project not found.' });
      }
      const started = await voiceService.startLineVoiceGeneration(project, scriptId, elementId, body);
      return { success: true, ...started };
    } catch (error) {
      return sendVoiceError(reply, error);
    }
  });

  server.get('/api/projects/:id/scripts/:scriptId/voice-jobs/:jobId', async (req, reply) => {
    try {
      const { id, scriptId, jobId } = req.params as {
        id: string;
        scriptId: string;
        jobId: string;
      };
      const { project } = await resolveProjectRoot(id);
      if (!project) {
        return reply.code(404).send({ success: false, error: 'Project not found.' });
      }
      const job = await voiceService.getJob(project, scriptId, jobId);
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

  server.patch('/api/projects/:id/scripts/:scriptId/lines/:elementId/voice', async (req, reply) => {
    try {
      const { id, scriptId, elementId } = req.params as {
        id: string;
        scriptId: string;
        elementId: string;
      };
      const body = z
        .object({
          revision: z.number().int().nonnegative(),
          preferredTakeId: z.string().min(1).optional(),
          deliveryNote: z.string().max(1000).nullable().optional(),
          settingsOverride: voiceSettingsSchema.partial().nullable().optional(),
        })
        .strict()
        .parse(req.body ?? {});

      const { project } = await resolveProjectRoot(id);
      if (!project) {
        return reply.code(404).send({ success: false, error: 'Project not found.' });
      }
      if (body.revision !== (project.revision ?? 0)) {
        return reply.code(409).send({
          success: false,
          error: 'Project changed. Reload before updating dialogue voice.',
        });
      }

      const found = findDialogueElement(project, scriptId, elementId);
      if (!found) {
        return reply.code(404).send({ success: false, error: 'Dialogue line not found.' });
      }
      const voice = found.beat.voice ?? { takes: [] };

      if (body.preferredTakeId !== undefined) {
        if (!voice.takes.some((t) => t.id === body.preferredTakeId)) {
          return reply.code(422).send({ success: false, error: 'Take does not belong to this line.' });
        }
        voice.preferredTakeId = body.preferredTakeId;
      }
      if (body.deliveryNote === null) {
        delete voice.deliveryNote;
      } else if (body.deliveryNote !== undefined) {
        const trimmed = body.deliveryNote.trim();
        if (trimmed) voice.deliveryNote = trimmed;
        else delete voice.deliveryNote;
      }
      if (body.settingsOverride === null) {
        delete voice.settingsOverride;
      } else if (body.settingsOverride !== undefined) {
        voice.settingsOverride = { ...(voice.settingsOverride ?? {}), ...body.settingsOverride };
      }

      found.beat.voice = voice;

      await ProjectService.saveProject(project, {
        historyLabel: 'Updated dialogue voice',
        historyDetail: found.beat.speaker,
      });
      return { success: true, node: project.nodes[scriptId], project };
    } catch (error) {
      return sendVoiceError(reply, error);
    }
  });

  server.delete(
    '/api/projects/:id/scripts/:scriptId/lines/:elementId/voice/takes/:takeId',
    async (req, reply) => {
      try {
        const { id, scriptId, elementId, takeId } = req.params as {
          id: string;
          scriptId: string;
          elementId: string;
          takeId: string;
        };
        const body = z
          .object({
            revision: z.number().int().nonnegative(),
          })
          .strict()
          .parse(req.body ?? {});

        const { project, projectRoot } = await resolveProjectRoot(id);
        if (!project) {
          return reply.code(404).send({ success: false, error: 'Project not found.' });
        }
        if (body.revision !== (project.revision ?? 0)) {
          return reply.code(409).send({
            success: false,
            error: 'Project changed. Reload before deleting voice take.',
          });
        }

        const found = findDialogueElement(project, scriptId, elementId);
        const voice = found?.beat.voice;
        const removed = voice?.takes.find((t) => t.id === takeId);
        if (!found || !voice || !removed) {
          return reply.code(404).send({ success: false, error: 'Voice take not found.' });
        }

        voice.takes = voice.takes.filter((t) => t.id !== takeId);
        if (voice.preferredTakeId === takeId) {
          voice.preferredTakeId = voice.takes[voice.takes.length - 1]?.id;
        }
        found.beat.voice = voice;

        await ProjectService.saveProject(project, {
          historyLabel: 'Deleted voice take',
          historyDetail: removed.label,
        });

        await trashManagedVoiceTakeFile(projectRoot, project, removed.audioUrl);

        return { success: true, node: project.nodes[scriptId], project };
      } catch (error) {
        return sendVoiceError(reply, error);
      }
    },
  );

  server.post('/api/projects/:id/scripts/:scriptId/read', async (req, reply) => {
    try {
      const { id, scriptId } = req.params as { id: string; scriptId: string };
      const body = z
        .object({
          revision: z.number().int().nonnegative(),
          sceneId: z.string().min(1).optional(),
          providerId: z.string().trim().min(1).optional(),
          modelId: z.string().trim().min(1).optional(),
        })
        .strict()
        .parse(req.body ?? {});

      const { project } = await resolveProjectRoot(id);
      if (!project) {
        return reply.code(404).send({ success: false, error: 'Project not found.' });
      }
      const abortController = new AbortController();
      const onClose = () => {
        if (!reply.raw.writableEnded) abortController.abort();
      };
      req.raw.on('close', onClose);
      try {
        const result = await voiceService.runReadJob(project, scriptId, body, abortController.signal);
        return { success: true, ...result };
      } finally {
        req.raw.off('close', onClose);
      }
    } catch (error) {
      return sendVoiceError(reply, error);
    }
  });
}
