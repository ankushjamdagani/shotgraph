import { promises as fs } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import {
  audioSpecSchema,
  musicCreditSchema,
  getDefaultAudioSpec,
  soundRoleSchema,
  type AudioSpec,
  type SoundTakeRecord,
  type SoundItem,
  SOUND_IMPORT_MAX_BYTES,
} from '../domain/audio.js';
import { MediaRunner } from '../runners/mediaRunner.js';
import { containedPath } from '../services/fileSafety.js';
import { recordGenerationSafely } from '../services/generationLedger.js';
import { asStep } from '../services/projectUndo.js';
import { ProjectService, type FilmProject, type VersionNode } from '../services/projectService.js';
import { computeAudioWaveform } from '../services/mediaService.js';
import { normalizeAndWriteVoiceAudio } from '../services/voiceAudioPipeline.js';
import { findScriptSceneForNode } from '../services/sceneVoice.js';
import { currentTraceId } from '../observability/trace.js';
import { stampTrace } from '../observability/lineage.js';
import { listMusicTracks, musicTrackId, readMusicTrackAudio, saveMusicTrack, streamMusicTrack } from '../services/musicLibrary.js';
import { spotEarshotAudioPlan } from '../skills/external/creativeSuite.js';

export interface SoundRoutesDeps {
  resolveProjectRoot: (
    projectId?: string,
  ) => Promise<{ projectRoot: string; project?: FilmProject | null }>;
}

const patchSoundNodeSchema = z
  .object({
    revision: z.number().int().nonnegative(),
    title: z.string().trim().min(1).max(200).optional(),
    audioSpec: audioSpecSchema.pick({
      role: true, prompt: true, selectedTakeId: true, loop: true, gainDb: true, fadeInSec: true, fadeOutSec: true,
    }).partial().extend({
      trimStartSec: audioSpecSchema.shape.trimStartSec.nullable(),
      trimEndSec: audioSpecSchema.shape.trimEndSec.nullable(),
    }).strict().optional(),
  })
  .strict();

const importSoundSchema = z.union([
  z.object({
    revision: z.number().int().nonnegative(),
    label: z.string().trim().min(1).max(160).optional(),
    base64: z.string().min(1),
    mimeType: z.string().min(1).default('audio/wav'),
    select: z.boolean().optional(),
  }).strict(),
  z.object({ revision: z.number().int().nonnegative(), musicTrackId, select: z.boolean().optional() }).strict(),
]);

const generateSoundSchema = z
  .object({
    revision: z.number().int().nonnegative(),
    prompt: z.string().trim().min(1).max(1000),
    role: soundRoleSchema.optional(),
    durationSec: z.number().finite().min(1).max(60).default(5),
    label: z.string().trim().min(1).max(160).optional(),
    select: z.boolean().optional(),
  })
  .strict();

/** Every Scene sound edit names its item: the Scene owns a list of SFX, ambience and music cues. */
function getSoundItem(node: VersionNode, query: unknown): SoundItem {
  const itemId = (query as { itemId?: unknown } | undefined)?.itemId;
  if (typeof itemId !== 'string' || !itemId) throw Object.assign(new Error('Choose a sound item.'), { statusCode: 400 });
  const item = node.soundItems?.find((entry) => entry.id === itemId);
  if (!item) throw Object.assign(new Error('Sound item not found.'), { statusCode: 404 });
  return item;
}

function requireScene(project: FilmProject | null | undefined, nodeId: string): VersionNode {
  const node = project?.nodes[nodeId];
  if (node?.stage !== 'scene') throw Object.assign(new Error('Scene not found.'), { statusCode: 404 });
  return node;
}

function resolveSoundPatch(current: AudioSpec, audioSpec: z.infer<typeof patchSoundNodeSchema>['audioSpec']) {
  if (!audioSpec) return undefined;
  const patch = { ...audioSpec };
  if (patch.trimStartSec === null) patch.trimStartSec = undefined;
  if (patch.trimEndSec === null) patch.trimEndSec = undefined;
  const next = audioSpecSchema.parse({ ...current, ...patch });
  if (next.selectedTakeId && !next.takes.some((take) => take.id === next.selectedTakeId)) {
    throw Object.assign(new Error('Take does not belong to this sound.'), { statusCode: 422 });
  }
  if (next.trimEndSec !== undefined && next.trimEndSec <= (next.trimStartSec ?? 0)) {
    throw Object.assign(new Error('Trim end must be after trim start.'), { statusCode: 422 });
  }
  return next;
}

async function attachSoundTake(
  projectRoot: string,
  nodeId: string,
  itemId: string,
  take: SoundTakeRecord,
  label?: string,
  /** Puts the take in use, unless another was chosen while it was made. */
  replaces?: { takeId?: string },
) {
  try {
    return await ProjectService.mutateProject(projectRoot, (fresh) => {
      const node = requireScene(fresh, nodeId);
      const { spec } = getSoundItem(node, { itemId });
      if (take.origin === 'foley' && spec.role !== 'sfx') {
        throw Object.assign(new Error('Sound role changed while Foley was generating.'), { statusCode: 409 });
      }
      if (take.musicCredit && spec.role !== 'music') {
        throw Object.assign(new Error('Sound role changed while the track was importing.'), { statusCode: 409 });
      }
      take.label = label ?? `${take.origin === 'imported' ? 'Imported' : 'Take'} ${spec.takes.length + 1}`;
      spec.takes.push(take);
      if (replaces && spec.selectedTakeId === replaces.takeId) spec.selectedTakeId = take.id;
      else spec.selectedTakeId ??= take.id;
      if (take.traceId) stampTrace(node, take.traceId, { action: 'sound.generate' });
    }, { historyLabel: take.origin === 'imported' ? 'Imported sound take' : 'Generated sound take' });
  } catch (error) {
    const status = (error as { statusCode?: number })?.statusCode;
    if (status === 404 || status === 409) {
      await fs.rm(containedPath(projectRoot, take.audioUrl), { force: true }).catch(() => {});
    }
    throw error;
  }
}

export function registerSoundRoutes(server: FastifyInstance, deps: SoundRoutesDeps): void {
  server.get('/api/music-library', async () => ({ success: true, tracks: await listMusicTracks() }));
  server.post('/api/music-library', { bodyLimit: Math.ceil(SOUND_IMPORT_MAX_BYTES / 3) * 4 + 16384 }, async req => {
    const { base64, ...input } = musicCreditSchema.extend({
      title: z.string().trim().min(1).max(160),
      mimeType: z.string().min(1).max(100),
      base64: z.string().min(1),
    }).parse(req.body);
    return { success: true, track: await saveMusicTrack({ ...input, audioBytes: Buffer.from(base64, 'base64') }) };
  });
  server.get('/api/music-library/:trackId/audio', async (req, reply) => {
    const { trackId } = z.object({ trackId: musicTrackId }).parse(req.params);
    const track = await streamMusicTrack(trackId);
    return reply.type(track.mimeType).send(track.stream);
  });

  const base = '/api/projects/:id/nodes/:nodeId/sound';

  server.post(`${base}/items`, async (req) => {
    const { id, nodeId } = req.params as { id: string; nodeId: string };
    const body = z.object({
      title: z.string().trim().min(1).max(200).optional(),
      role: soundRoleSchema.optional(),
      cueId: z.string().min(1).optional(),
    }).strict().parse(req.body ?? {});
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    requireScene(project, nodeId);
    let itemId = '';
    const updated = await ProjectService.mutateProject(projectRoot, (fresh) => {
      const node = requireScene(fresh, nodeId);
      let cue: SoundItem['cue'];
      if (body.cueId) {
        const { scriptNode, scriptScene } = findScriptSceneForNode(fresh, node);
        const element = scriptScene.elements.find((entry) => entry.id === body.cueId);
        if (element?.kind !== 'cue' || (element.cueType !== 'sound' && element.cueType !== 'music')) {
          throw Object.assign(new Error('Sound or music cue not found.'), { statusCode: 422 });
        }
        cue = { scriptNodeId: scriptNode.id, scriptSceneId: scriptScene.id, elementId: element.id,
          description: element.description, type: element.cueType };
        const existing = node.soundItems?.find((item) => item.cue?.scriptNodeId === cue?.scriptNodeId &&
          item.cue?.scriptSceneId === cue?.scriptSceneId && item.cue?.elementId === cue?.elementId);
        if (existing) {
          itemId = existing.id;
          return;
        }
      }
      itemId = `si_${nanoid(8)}`;
      const title = body.title ?? (cue?.description.trim().slice(0, 200) || 'Sound');
      const role = cue ? cue.type === 'music' ? 'music' : 'sfx' : body.role ?? 'sfx';
      const spec = getDefaultAudioSpec(role, { prompt: cue?.description.slice(0, 1000) });
      (node.soundItems ??= []).push({ id: itemId, title, cue, spec });
    }, asStep(req.headers, { label: `Added a sound to ${project!.nodes[nodeId].title}` }));
    return { project: updated, itemId };
  });

  server.delete(`${base}/items/:itemId`, async (req) => {
    const { id, nodeId, itemId } = req.params as { id: string; nodeId: string; itemId: string };
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    requireScene(project, nodeId);
    const updated = await ProjectService.mutateProject(projectRoot, (fresh) => {
      const node = requireScene(fresh, nodeId);
      const item = getSoundItem(node, { itemId });
      node.soundItems = node.soundItems?.filter((entry) => entry.id !== item.id);
    }, asStep(req.headers, { label: `Removed a sound from ${project!.nodes[nodeId].title}` }));
    return { project: updated };
  });

  server.patch(`${base}/settings`, async (req, reply) => {
    const { id, nodeId } = req.params as { id: string; nodeId: string };
    const { revision, edits } = z.object({
      revision: patchSoundNodeSchema.shape.revision,
      edits: z.array(patchSoundNodeSchema.omit({ revision: true }).extend({ itemId: z.string().min(1) })).min(1),
    }).strict().parse(req.body);
    const { project } = await deps.resolveProjectRoot(id);
    const node = requireScene(project, nodeId);
    if (revision !== (project!.revision ?? 0)) {
      return reply.code(409).send({ error: 'Project changed. Reload before updating sound.' });
    }
    const seen = new Set<string>();
    const changes = edits.map(({ itemId, title, audioSpec }) => {
      if (seen.has(itemId)) throw Object.assign(new Error('Duplicate sound edit.'), { statusCode: 422 });
      seen.add(itemId);
      const item = getSoundItem(node, { itemId });
      return { item, title, spec: resolveSoundPatch(item.spec, audioSpec) };
    });
    for (const { item, title, spec } of changes) {
      if (title !== undefined) item.title = title;
      if (spec) item.spec = spec;
    }
    await ProjectService.saveProject(project!, undefined, asStep(req.headers, { label: `Changed a sound in ${node.title}` }));
    return { project };
  });

  server.post(`${base}/import`, { bodyLimit: Math.ceil(SOUND_IMPORT_MAX_BYTES / 3) * 4 + 8192 }, async (req, reply) => {
    const { id, nodeId } = req.params as { id: string; nodeId: string };
    const body = importSoundSchema.parse(req.body ?? {});
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    const node = requireScene(project, nodeId);
    if (body.revision !== (project!.revision ?? 0)) {
      return reply.code(409).send({ success: false, error: 'Project changed. Reload before importing audio.' });
    }
    const item = getSoundItem(node, req.query);
    const replaces = body.select || 'musicTrackId' in body ? { takeId: item.spec.selectedTakeId } : undefined;
    let audioBytes: Buffer;
    let mimeType: string;
    let label: string | undefined;
    let musicCredit: z.infer<typeof musicCreditSchema> | undefined;
    if ('musicTrackId' in body) {
      if (item.spec.role !== 'music') {
        return reply.code(422).send({ success: false, error: 'Choose a Music sound item to use the music library.' });
      }
      const entry = await readMusicTrackAudio(body.musicTrackId);
      ({ audioBytes } = entry);
      const { title, sourceUrl, license, attribution } = entry.track;
      mimeType = entry.track.mimeType;
      label = title;
      musicCredit = { sourceUrl, license, attribution };
    } else {
      const match = body.base64.match(/^data:([^;]+);base64,(.+)$/);
      mimeType = match ? match[1] : body.mimeType;
      audioBytes = Buffer.from(match ? match[2] : body.base64, 'base64');
      label = body.label;
    }
    if (audioBytes.length > SOUND_IMPORT_MAX_BYTES) {
      return reply.code(413).send({ error: 'Audio file exceeds the 32 MB import limit.' });
    }

    const takeId = `st_${nanoid(8)}`;
    const normalized = await normalizeAndWriteVoiceAudio({
      projectRoot,
      targetRelPath: `assets/sound/takes/${takeId}.wav`,
      audioBytes,
      mimeType,
      preserveSourceFormat: true,
    });
    const waveform = await computeAudioWaveform(normalized.audioAbsPath).catch(() => []);
    const take: SoundTakeRecord = {
      id: takeId,
      label: label ?? 'Imported',
      ...(musicCredit && { musicCredit }),
      origin: 'imported',
      audioUrl: normalized.audioRelPath,
      durationSec: normalized.durationSec,
      sampleRate: normalized.sampleRate,
      channels: normalized.channels,
      waveform,
      contentHash: normalized.contentHash,
      createdAt: new Date().toISOString(),
    };
    const updated = await attachSoundTake(projectRoot, nodeId, item.id, take, label, replaces);
    await recordGenerationSafely(projectRoot, { path: take.audioUrl, kind: 'soundTake', nodeId, ref: { takeId }, provider: musicCredit ? 'music-library' : 'import' });
    return { success: true, take, project: updated };
  });

  server.post(`${base}/generate`, async (req, reply) => {
    const { id, nodeId } = req.params as { id: string; nodeId: string };
    const body = generateSoundSchema.parse(req.body ?? {});
    const { project, projectRoot } = await deps.resolveProjectRoot(id);
    const node = requireScene(project, nodeId);
    if (body.revision !== (project!.revision ?? 0)) {
      return reply.code(409).send({ success: false, error: 'Project changed. Reload before generating sound.' });
    }
    const { id: itemId, spec } = getSoundItem(node, req.query);
    const replaces = body.select ? { takeId: spec.selectedTakeId } : undefined;
    const role = body.role ?? spec.role;
    if (role !== 'sfx' || spec.role !== 'sfx') return reply.code(422).send({ error: 'Procedural Foley is available for SFX only.' });
    const spotted = spotEarshotAudioPlan({ sceneDescription: body.prompt, durationSec: body.durationSec });

    const takeId = `st_${nanoid(8)}`;
    const rawRelPath = `.studio/sound-tmp/${takeId}.raw.wav`;
    const rawAbsPath = containedPath(projectRoot, rawRelPath);
    await fs.mkdir(containedPath(projectRoot, '.studio/sound-tmp'), { recursive: true });
    const rawBytes = await (async () => {
      try {
        await MediaRunner.synthesizeProceduralFoleyStem(spotted.cues, body.durationSec, rawAbsPath, {
          silencePresent: spotted.silencePresent,
        });
        return await fs.readFile(rawAbsPath);
      } finally {
        await fs.rm(rawAbsPath, { force: true }).catch(() => {});
      }
    })();

    const normalized = await normalizeAndWriteVoiceAudio({
      projectRoot,
      targetRelPath: `assets/sound/takes/${takeId}.wav`,
      audioBytes: rawBytes,
      mimeType: 'audio/wav',
    });
    const waveform = await computeAudioWaveform(normalized.audioAbsPath).catch(() => []);
    const traceId = currentTraceId();
    const take: SoundTakeRecord = {
      id: takeId,
      label: body.label ?? 'Take',
      origin: 'foley',
      prompt: body.prompt,
      providerId: 'earshot-foley',
      audioUrl: normalized.audioRelPath,
      durationSec: normalized.durationSec,
      sampleRate: normalized.sampleRate,
      channels: normalized.channels,
      waveform,
      contentHash: normalized.contentHash,
      ...(traceId ? { traceId } : {}),
      createdAt: new Date().toISOString(),
    };
    const updated = await attachSoundTake(projectRoot, nodeId, itemId, take, body.label, replaces);
    await recordGenerationSafely(projectRoot, { path: take.audioUrl, kind: 'soundTake', nodeId, ref: { takeId }, traceId, provider: 'earshot-foley' });
    return { success: true, take, project: updated };
  });

  server.delete(`${base}/takes/:takeId`, async (req, reply) => {
    const { id, nodeId, takeId } = req.params as { id: string; nodeId: string; takeId: string };
    const { project } = await deps.resolveProjectRoot(id);
    const node = requireScene(project, nodeId);
    const item = getSoundItem(node, req.query);
    const removed = item.spec.takes.find((take) => take.id === takeId);
    if (!removed) return reply.code(404).send({ success: false, error: 'Sound take not found.' });
    item.spec.takes = item.spec.takes.filter((take) => take.id !== takeId);
    if (item.spec.selectedTakeId === takeId) item.spec.selectedTakeId = item.spec.takes.at(-1)?.id;
    await ProjectService.saveProject(project!, undefined, { historyLabel: 'Deleted sound take', historyDetail: removed.label });
    return { success: true, project };
  });
}
