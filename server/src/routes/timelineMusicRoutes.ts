import type { FastifyInstance } from 'fastify';
import fs from 'node:fs/promises';
import path from 'node:path';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { secondsToFrames, timelineFrames } from '../domain/timeline.js';
import { containedPath } from '../services/fileSafety.js';
import { musicTrackId, readMusicTrackAudio } from '../services/musicLibrary.js';
import { asStep } from '../services/projectUndo.js';
import { ProjectService, type FilmProject } from '../services/projectService.js';
import { parseAudioMimeType } from '../services/voiceAudioPipeline.js';
import { AUDIO_SOURCE_NODE_TYPE } from '../domain/voiceContracts.js';

export const MUSIC_LANE_ID = 'music';

/**
 * Music is a timeline layer from the music library. The track is copied into the project once, its license and
 * credits stay on the source, and it sits on the Music lane from the start of the cut (looping to the end if asked).
 */
export function registerTimelineMusicRoutes(server: FastifyInstance,
  resolveProjectRoot: (id: string) => Promise<{ project?: FilmProject }>) {
  server.post('/api/projects/:id/timelines/:timelineId/music', async (req, reply) => {
    const { id, timelineId } = req.params as { id: string; timelineId: string };
    const input = z.object({
      revision: z.number().int().nonnegative(), musicTrackId, loop: z.boolean().default(false),
    }).strict().safeParse(req.body);
    if (!input.success) return reply.code(400).send({ success: false, error: 'Choose a music track.' });
    const { project } = await resolveProjectRoot(id);
    const doc = project?.timelines[timelineId];
    if (!project || !doc) return reply.code(404).send({ success: false, error: 'Timeline not found.' });
    if (input.data.revision !== (project.revision ?? 0)) return reply.code(409).send({ success: false, error: 'Project changed. Reload before adding music.' });
    const { track, audioBytes } = await readMusicTrackAudio(input.data.musicTrackId);
    const audioUrl = `assets/music/${track.id}${parseAudioMimeType(track.mimeType).extension}`;
    const file = containedPath(project.projectRoot, audioUrl);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, audioBytes, { flag: 'w' });
    const nodeId = `music_${track.id}`;
    project.nodes[nodeId] = {
      id: nodeId, type: AUDIO_SOURCE_NODE_TYPE, stage: 'assembly', title: track.title, parentId: null,
      prompt: '', modelEngine: 'external', versionLabel: 'v1',
      artifacts: { audioUrl, metadata: { durationSec: track.durationSec,
        musicCredit: { sourceUrl: track.sourceUrl, license: track.license, attribution: track.attribution } } },
      metadata: { createdAt: project.nodes[nodeId]?.metadata.createdAt ?? new Date().toISOString(), status: 'ready' },
    };
    if (!doc.lanes.some((lane) => lane.id === MUSIC_LANE_ID)) {
      doc.lanes.push({ id: MUSIC_LANE_ID, name: 'Music', kind: 'sound', muted: false, volume: 1 });
    }
    const length = Math.max(1, timelineFrames(doc));
    const frames = input.data.loop ? length : Math.max(1, Math.min(length, secondsToFrames(track.durationSec, doc.fps)));
    doc.layers.push({
      id: nanoid(12), nodeId, kind: 'sound', laneId: MUSIC_LANE_ID, startFrame: 0, frames, sourceStartSec: 0,
      x: 50, y: 50, scale: 1, opacity: 1, volume: 0.6, fadeInFrames: 0, fadeOutFrames: Math.min(frames, Math.round(doc.fps)),
      ...(input.data.loop ? { loop: true } : {}),
    });
    await ProjectService.saveProject(project, undefined, asStep(req.headers, { label: `Added music ${track.title}`, cutId: timelineId, owns: ['cut'] }));
    return { success: true, project };
  });

  /** An Asset's picture (a logo, a prop cut-out) laid over the whole cut on the Overlays lane. */
  server.post('/api/projects/:id/timelines/:timelineId/asset-overlay', async (req, reply) => {
    const { id, timelineId } = req.params as { id: string; timelineId: string };
    const input = z.object({
      revision: z.number().int().nonnegative(), assetId: z.string().min(1), variantId: z.string().min(1).optional(),
    }).strict().safeParse(req.body);
    if (!input.success) return reply.code(400).send({ success: false, error: 'Choose an Asset.' });
    const { project } = await resolveProjectRoot(id);
    const doc = project?.timelines[timelineId];
    if (!project || !doc) return reply.code(404).send({ success: false, error: 'Timeline not found.' });
    if (input.data.revision !== (project.revision ?? 0)) return reply.code(409).send({ success: false, error: 'Project changed. Reload before adding an overlay.' });
    const asset = project.assets?.[input.data.assetId];
    const variant = asset?.variants.find((entry) => entry.id === (input.data.variantId ?? asset.defaultVariantId));
    if (!asset || !variant?.media) return reply.code(422).send({ success: false, error: 'This Asset has no picture yet.' });
    const nodeId = `overlay_${asset.id}_${variant.id}`;
    project.nodes[nodeId] = {
      id: nodeId, type: 'assembly.overlay', stage: 'assembly', title: `${asset.name} · ${variant.label}`, parentId: null,
      prompt: '', modelEngine: 'external', versionLabel: 'v1',
      artifacts: { mediaUrl: variant.media.mediaUrl, metadata: { image: true, assetId: asset.id, variantId: variant.id,
        ...(variant.media.width && variant.media.height ? { width: variant.media.width, height: variant.media.height } : {}) } },
      metadata: { createdAt: project.nodes[nodeId]?.metadata.createdAt ?? new Date().toISOString(), status: 'ready' },
    };
    let lane = doc.lanes.find((entry) => entry.kind === 'overlay' && !entry.id.startsWith('editorial-'));
    if (!lane) doc.lanes.push(lane = { id: nanoid(12), name: 'Overlays', kind: 'overlay', muted: false, volume: 1 });
    doc.layers.push({
      id: nanoid(12), nodeId, kind: 'overlay', laneId: lane.id, startFrame: 0, frames: Math.max(1, timelineFrames(doc)), sourceStartSec: 0,
      x: 50, y: 50, scale: 1, opacity: 1, volume: 1, fadeInFrames: 0, fadeOutFrames: 0, blendMode: 'normal',
    });
    await ProjectService.saveProject(project, undefined, asStep(req.headers, { label: `Added overlay ${asset.name}`, cutId: timelineId, owns: ['cut'] }));
    return { success: true, project };
  });
}
