import { promises as fs } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import {
  audioSpecSchema,
  getDefaultAudioSpec,
  resolveActiveSoundTake,
  soundRoleSchema,
  type AudioSpec,
  type SoundTakeRecord,
} from '../domain/audio.js';
import { MediaRunner } from '../runners/mediaRunner.js';
import { containedPath, moveToTrash } from '../services/fileSafety.js';
import { ProjectService, type FilmProject, type VersionNode } from '../services/projectService.js';
import { computeAudioWaveform } from '../services/mediaService.js';
import { normalizeAndWriteVoiceAudio } from '../services/voiceAudioPipeline.js';
import { createSoundSourceNode } from '../services/voiceRelationships.js';
import { spotEarshotAudioPlan } from '../skills/external/creativeSuite.js';

export interface SoundRoutesDeps {
  resolveProjectRoot: (
    projectId?: string,
  ) => Promise<{ projectRoot: string; project?: FilmProject | null }>;
}

const createSoundNodeSchema = z
  .object({
    revision: z.number().int().nonnegative().optional(),
    title: z.string().trim().min(1).max(200).optional(),
    role: soundRoleSchema.default('sfx'),
    prompt: z.string().max(1000).optional(),
    sceneNodeId: z.string().min(1).optional(),
    linkedCueId: z.string().min(1).optional(),
    position: z.object({ x: z.number().finite(), y: z.number().finite() }).optional(),
  })
  .strict();

const patchSoundNodeSchema = z
  .object({
    revision: z.number().int().nonnegative(),
    title: z.string().trim().min(1).max(200).optional(),
    audioSpec: audioSpecSchema.partial().optional(),
  })
  .strict();

const importSoundSchema = z
  .object({
    revision: z.number().int().nonnegative(),
    base64: z.string().min(1),
    mimeType: z.string().min(1).default('audio/wav'),
    label: z.string().trim().min(1).max(160).optional(),
  })
  .strict();

const generateSoundSchema = z
  .object({
    revision: z.number().int().nonnegative(),
    prompt: z.string().trim().min(1).max(1000),
    role: soundRoleSchema.optional(),
    durationSec: z.number().finite().min(1).max(60).default(5),
    label: z.string().trim().min(1).max(160).optional(),
  })
  .strict();

function ensureAudioSpec(node: VersionNode): AudioSpec {
  if (node.audioSpec) return node.audioSpec;
  const legacyUrl = node.artifacts?.audioUrl;
  const legacyDuration = Number(node.artifacts?.metadata?.durationSec ?? 0);
  const legacyWaveform = Array.isArray(node.artifacts?.metadata?.waveform)
    ? (node.artifacts.metadata.waveform as number[])
    : [];
  const spec = getDefaultAudioSpec('sfx');
  if (legacyUrl) {
    const takeId = `st_${nanoid(8)}`;
    spec.takes = [
      {
        id: takeId,
        label: 'Take 1',
        origin: 'imported',
        audioUrl: legacyUrl,
        durationSec: legacyDuration,
        sampleRate: 24000,
        channels: 1,
        waveform: legacyWaveform,
        contentHash: 'legacy',
        createdAt: node.metadata?.createdAt ?? new Date().toISOString(),
      },
    ];
    spec.selectedTakeId = takeId;
  }
  node.audioSpec = spec;
  return spec;
}

function syncSoundArtifacts(node: VersionNode, spec: AudioSpec): void {
  const active = resolveActiveSoundTake(spec);
  if (!active) {
    delete node.artifacts.audioUrl;
    return;
  }
  node.artifacts = {
    ...node.artifacts,
    audioUrl: active.audioUrl,
    metadata: {
      ...(node.artifacts?.metadata ?? {}),
      durationSec: active.durationSec,
      waveform: active.waveform,
      role: spec.role,
    },
  };
}

export function registerSoundRoutes(server: FastifyInstance, deps: SoundRoutesDeps): void {
  server.post('/api/projects/:id/sound-nodes', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = createSoundNodeSchema.parse(req.body ?? {});
    const { project } = await deps.resolveProjectRoot(id);
    if (!project) return reply.code(404).send({ success: false, error: 'Project not found.' });
    if (body.revision !== undefined && body.revision !== (project.revision ?? 0)) {
      return reply.code(409).send({ success: false, error: 'Project changed. Reload before creating sound node.' });
    }

    const sceneNode = body.sceneNodeId ? project.nodes[body.sceneNodeId] : undefined;
    const position =
      body.position ??
      (sceneNode?.position
        ? { x: sceneNode.position.x + 360, y: sceneNode.position.y + 140 }
        : undefined);

    const soundNode = createSoundSourceNode(project, {
      title: body.title ?? (body.prompt ? body.prompt.slice(0, 48) : 'Sound Cue'),
      position,
    });
    soundNode.sceneId = sceneNode?.sceneId ?? sceneNode?.id;
    soundNode.audioSpec = getDefaultAudioSpec(body.role, {
      prompt: body.prompt,
      sceneNodeId: body.sceneNodeId,
      linkedCueId: body.linkedCueId,
    });

    if (sceneNode) {
      const edgeId = `edge_${nanoid(10)}`;
      project.edges = project.edges ?? {};
      project.edges[edgeId] = {
        id: edgeId,
        sourceNodeId: sceneNode.id,
        sourcePortId: 'out_story',
        targetNodeId: soundNode.id,
        targetPortId: 'in_context',
        type: 'audio_sync',
      };
    }

    await ProjectService.saveProject(project, undefined, {
      historyLabel: 'Created sound node',
      historyDetail: soundNode.title,
    });
    return { success: true, node: project.nodes[soundNode.id] ?? soundNode, project };
  });

  server.patch('/api/projects/:id/sound-nodes/:nodeId', async (req, reply) => {
    const { id, nodeId } = req.params as { id: string; nodeId: string };
    const body = patchSoundNodeSchema.parse(req.body ?? {});
    const { project } = await deps.resolveProjectRoot(id);
    const node = project?.nodes[nodeId];
    if (!project || !node || node.stage !== 'sound') {
      return reply.code(404).send({ success: false, error: 'Sound node not found.' });
    }
    if (body.revision !== (project.revision ?? 0)) {
      return reply.code(409).send({ success: false, error: 'Project changed. Reload before updating sound.' });
    }

    if (body.title !== undefined) node.title = body.title;
    const current = ensureAudioSpec(node);
    if (body.audioSpec) {
      const next = audioSpecSchema.parse({ ...current, ...body.audioSpec });
      node.audioSpec = next;
      syncSoundArtifacts(node, next);
    }

    await ProjectService.saveProject(project, undefined, {
      historyLabel: 'Updated sound settings',
      historyDetail: node.title,
    });
    return { success: true, node: project.nodes[nodeId], project };
  });

  server.post('/api/projects/:id/sound-nodes/:nodeId/import', async (req, reply) => {
    const { id, nodeId } = req.params as { id: string; nodeId: string };
    const body = importSoundSchema.parse(req.body ?? {});
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    const node = project?.nodes[nodeId];
    if (!project || !node || node.stage !== 'sound') {
      return reply.code(404).send({ success: false, error: 'Sound node not found.' });
    }
    if (body.revision !== (project.revision ?? 0)) {
      return reply.code(409).send({ success: false, error: 'Project changed. Reload before importing audio.' });
    }

    const match = body.base64.match(/^data:([^;]+);base64,(.+)$/);
    const mimeType = match ? match[1] : body.mimeType;
    const rawBase64 = match ? match[2] : body.base64;
    const audioBytes = Buffer.from(rawBase64, 'base64');

    const takeId = `st_${nanoid(8)}`;
    const targetRelPath = `assets/sound/takes/${takeId}.wav`;
    const normalized = await normalizeAndWriteVoiceAudio({
      projectRoot,
      targetRelPath,
      audioBytes,
      mimeType,
    });
    const waveform = await computeAudioWaveform(normalized.audioAbsPath).catch(() => []);

    const spec = ensureAudioSpec(node);
    const take: SoundTakeRecord = {
      id: takeId,
      label: body.label ?? `Imported ${spec.takes.length + 1}`,
      origin: 'imported',
      audioUrl: normalized.audioRelPath,
      durationSec: normalized.durationSec,
      sampleRate: normalized.sampleRate,
      channels: normalized.channels,
      waveform,
      contentHash: normalized.contentHash,
      createdAt: new Date().toISOString(),
    };
    spec.takes = [...spec.takes, take];
    spec.selectedTakeId = take.id;
    node.audioSpec = spec;
    node.metadata = { ...node.metadata, createdAt: node.metadata?.createdAt ?? take.createdAt, status: 'ready' };
    syncSoundArtifacts(node, spec);

    await ProjectService.saveProject(project, undefined, {
      historyLabel: 'Imported sound take',
      historyDetail: `${node.title} · ${take.label}`,
    });
    return { success: true, take, node: project.nodes[nodeId], project };
  });

  server.post('/api/projects/:id/sound-nodes/:nodeId/generate', async (req, reply) => {
    const { id, nodeId } = req.params as { id: string; nodeId: string };
    const body = generateSoundSchema.parse(req.body ?? {});
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    const node = project?.nodes[nodeId];
    if (!project || !node || node.stage !== 'sound') {
      return reply.code(404).send({ success: false, error: 'Sound node not found.' });
    }
    if (body.revision !== (project.revision ?? 0)) {
      return reply.code(409).send({ success: false, error: 'Project changed. Reload before generating sound.' });
    }

    const spec = ensureAudioSpec(node);
    const role = body.role ?? spec.role;
    const spotted = spotEarshotAudioPlan({
      sceneDescription: body.prompt,
      durationSec: body.durationSec,
      silence: role === 'ambience',
    });

    const takeId = `st_${nanoid(8)}`;
    const rawRelPath = `.studio/sound-tmp/${takeId}.raw.wav`;
    const rawAbsPath = containedPath(projectRoot, rawRelPath);
    await fs.mkdir(containedPath(projectRoot, '.studio/sound-tmp'), { recursive: true });
    await MediaRunner.synthesizeProceduralFoleyStem(spotted.cues, body.durationSec, rawAbsPath, {
      silencePresent: spotted.silencePresent,
    });
    const rawBytes = await fs.readFile(rawAbsPath);
    await fs.unlink(rawAbsPath).catch(() => {});

    const normalized = await normalizeAndWriteVoiceAudio({
      projectRoot,
      targetRelPath: `assets/sound/takes/${takeId}.wav`,
      audioBytes: rawBytes,
      mimeType: 'audio/wav',
    });
    const waveform = await computeAudioWaveform(normalized.audioAbsPath).catch(() => []);

    const take: SoundTakeRecord = {
      id: takeId,
      label: body.label ?? `Take ${spec.takes.length + 1}`,
      origin: 'foley',
      prompt: body.prompt,
      providerId: 'earshot-foley',
      audioUrl: normalized.audioRelPath,
      durationSec: normalized.durationSec,
      sampleRate: normalized.sampleRate,
      channels: normalized.channels,
      waveform,
      contentHash: normalized.contentHash,
      createdAt: new Date().toISOString(),
    };
    spec.role = role;
    spec.prompt = body.prompt;
    spec.takes = [...spec.takes, take];
    spec.selectedTakeId = take.id;
    node.audioSpec = spec;
    node.metadata = { ...node.metadata, createdAt: node.metadata?.createdAt ?? take.createdAt, status: 'ready' };
    syncSoundArtifacts(node, spec);

    await ProjectService.saveProject(project, undefined, {
      historyLabel: 'Generated sound take',
      historyDetail: `${node.title} · ${take.label}`,
    });
    return { success: true, take, node: project.nodes[nodeId], project };
  });

  server.delete('/api/projects/:id/sound-nodes/:nodeId/takes/:takeId', async (req, reply) => {
    const { id, nodeId, takeId } = req.params as { id: string; nodeId: string; takeId: string };
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    const node = project?.nodes[nodeId];
    if (!project || !node || node.stage !== 'sound') {
      return reply.code(404).send({ success: false, error: 'Sound node not found.' });
    }

    const spec = ensureAudioSpec(node);
    const removed = spec.takes.find((t) => t.id === takeId);
    if (!removed) return reply.code(404).send({ success: false, error: 'Sound take not found.' });

    spec.takes = spec.takes.filter((t) => t.id !== takeId);
    if (spec.selectedTakeId === takeId) {
      spec.selectedTakeId = spec.takes[spec.takes.length - 1]?.id;
    }
    node.audioSpec = spec;
    syncSoundArtifacts(node, spec);
    await moveToTrash(containedPath(projectRoot, removed.audioUrl)).catch(() => {});

    await ProjectService.saveProject(project, undefined, {
      historyLabel: 'Deleted sound take',
      historyDetail: removed.label,
    });
    return { success: true, node: project.nodes[nodeId], project };
  });
}
