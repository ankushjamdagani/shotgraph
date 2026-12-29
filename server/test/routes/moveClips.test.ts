import { cameraOf } from '../helpers/cameras.js';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { rationalFrameRate } from '../../src/domain/timebase.js';
import { rehearsalChange } from '../../src/domain/shotRehearsal.js';
import { takeFlag } from '../../src/domain/takeFreshness.js';
import { registerShotRoutes } from '../../src/routes/shotRoutes.js';
import { frameFreshness } from '../../src/services/frameFreshness.js';
import { CURRENT_PROJECT_SCHEMA_VERSION } from '../../src/services/projectFormat.js';
import { ProjectService, type FilmProject } from '../../src/services/projectService.js';
import { shotRehearsalState } from '../../src/services/shotRehearsalState.js';
import { shotProject } from '../helpers/shotProject.js';

function makeTinyJpegBase64(color = 'red'): string {
  const bytes = execFileSync('ffmpeg', [
    '-v', 'error',
    '-f', 'lavfi',
    '-i', `color=c=${color}:s=16x16:d=1`,
    '-frames:v', '1',
    '-f', 'image2pipe',
    '-vcodec', 'mjpeg',
    'pipe:1',
  ]);
  return bytes.toString('base64');
}

function probeVideo(filePath: string): { frames: number; rate: string } {
  const out = execFileSync('ffprobe', [
    '-v', 'error',
    '-select_streams', 'v:0',
    '-count_frames',
    '-show_entries', 'stream=nb_read_frames,r_frame_rate',
    '-of', 'json',
    filePath,
  ], { encoding: 'utf8' });
  const stream = JSON.parse(out).streams[0];
  return { frames: Number(stream.nb_read_frames), rate: stream.r_frame_rate };
}

describe('move-clips routes and freshness', () => {
  let app: FastifyInstance;
  let root: string;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'move-clips-'));
    const initial: FilmProject = { ...shotProject(), projectRoot: root };
    cameraOf(initial.nodes.previs_1.previsShots!.panel_1).approvedRehearsal!.fps = initial.fps;
    await fs.mkdir(path.join(root, '.studio'), { recursive: true });
    await fs.writeFile(
      path.join(root, '.studio', 'project.json'),
      JSON.stringify({
        ...initial,
        basePresetId: 'naturalist_doc',
        edges: initial.edges ?? {},
        schemaVersion: CURRENT_PROJECT_SCHEMA_VERSION,
      }, null, 2),
    );

    app = Fastify();
    app.setErrorHandler((error: any, _request, reply) => {
      const status = error instanceof z.ZodError ? 400 : error.statusCode || 500;
      reply.code(status).send({ success: false, error: error.message });
    });
    registerShotRoutes(app, {
      resolveProjectRoot: async () => ({
        projectRoot: root,
        project: await ProjectService.loadProject(root),
      }),
    });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    await fs.rm(root, { recursive: true, force: true });
  });

  const url = (suffix: string) => `/api/projects/project_1/nodes/previs_1/shots/panel_1/move-clips/${suffix}`;

  it('uploads frames (including resent batches), encodes both variants with ffmpeg, and attaches to both snapshots', async () => {
    const standInJpeg = makeTinyJpegBase64('red');
    const cleanJpeg = makeTinyJpegBase64('blue');
    const captureId = 'capture_12345678';

    // Send frames 0..1, then resend frame 1 to verify overwrite safety, then frame 2.
    expect((await app.inject({
      method: 'POST',
      url: url('frames'),
      payload: { rehearsalId: 'rehearsal_1', captureId, variant: 'standIns', from: 0, frames: [standInJpeg, standInJpeg] },
    })).statusCode).toBe(200);
    expect((await app.inject({
      method: 'POST',
      url: url('frames'),
      payload: { rehearsalId: 'rehearsal_1', captureId, variant: 'standIns', from: 1, frames: [standInJpeg, standInJpeg] },
    })).statusCode).toBe(200);
    expect((await app.inject({
      method: 'POST',
      url: url('frames'),
      payload: { rehearsalId: 'rehearsal_1', captureId, variant: 'clean', from: 0, frames: [cleanJpeg, cleanJpeg, cleanJpeg] },
    })).statusCode).toBe(200);

    const encodeRes = await app.inject({
      method: 'POST',
      url: url('encode'),
      payload: { rehearsalId: 'rehearsal_1', captureId, fps: 24, count: 3 },
    });
    expect(encodeRes.statusCode).toBe(200);
    const { clips } = encodeRes.json();
    expect(clips.standInsUrl).toMatch(/^assets\/rehearsal\/previs_1\/rehearsal_1-standIns-[0-9a-f]{12}\.mp4$/);
    expect(clips.cleanUrl).toMatch(/^assets\/rehearsal\/previs_1\/rehearsal_1-clean-[0-9a-f]{12}\.mp4$/);
    expect(clips.durationSec).toBeCloseTo(3 / rationalFrameRate(24).exactFps, 6);

    const standInsProbe = probeVideo(path.join(root, clips.standInsUrl));
    const cleanProbe = probeVideo(path.join(root, clips.cleanUrl));
    expect(standInsProbe).toEqual({ frames: 3, rate: '24/1' });
    expect(cleanProbe).toEqual({ frames: 3, rate: '24/1' });

    // Edit another node between encode and attach; both the edit and the clips must survive.
    await ProjectService.mutateProject(root, (fresh) => {
      fresh.nodes.board_1.title = 'Edited board title';
    });

    const attachRes = await app.inject({
      method: 'POST',
      url: url('attach'),
      payload: { rehearsalId: 'rehearsal_1', captureId, clips },
    });
    expect(attachRes.statusCode).toBe(200);
    const { project } = attachRes.json();
    expect(project.nodes.board_1.title).toBe('Edited board title');
    expect(cameraOf(project.nodes.previs_1.previsShots.panel_1).approvedRehearsal!.clips).toEqual(clips);
    expect(project.nodes.shot_1.sourceRehearsal.clips).toEqual(clips);
    await expect(fs.stat(path.join(root, '.studio', 'captures', captureId))).rejects.toThrow();
  });

  it('rejects missing frames, non-JPEG bytes, out-of-range frames, and path escapes', async () => {
    const captureId = 'capture_validation';
    const standInJpeg = makeTinyJpegBase64('red');

    // Non-JPEG rejected
    const badImg = await app.inject({
      method: 'POST',
      url: url('frames'),
      payload: { rehearsalId: 'rehearsal_1', captureId, variant: 'standIns', from: 0, frames: [Buffer.from('not-a-jpeg').toString('base64')] },
    });
    expect(badImg.statusCode).toBe(400);

    // Above 60 * 120 rejected
    const tooHigh = await app.inject({
      method: 'POST',
      url: url('frames'),
      payload: { rehearsalId: 'rehearsal_1', captureId, variant: 'standIns', from: 60 * 120, frames: [standInJpeg] },
    });
    expect(tooHigh.statusCode).toBe(400);

    // Missing clean frame gives 400 on encode
    await app.inject({
      method: 'POST',
      url: url('frames'),
      payload: { rehearsalId: 'rehearsal_1', captureId, variant: 'standIns', from: 0, frames: [standInJpeg] },
    });
    const missing = await app.inject({
      method: 'POST',
      url: url('encode'),
      payload: { rehearsalId: 'rehearsal_1', captureId, fps: 24, count: 1 },
    });
    expect(missing.statusCode).toBe(400);

    // Path escape on attach refused
    const escapeRes = await app.inject({
      method: 'POST',
      url: url('attach'),
      payload: {
        rehearsalId: 'rehearsal_1',
        captureId,
        clips: {
          standInsUrl: 'assets/rehearsal/../../.studio/project.json',
          cleanUrl: 'assets/rehearsal/missing.mp4',
          fps: 24,
          durationSec: 1,
          capturedAt: new Date().toISOString(),
        },
      },
    });
    expect(escapeRes.statusCode).toBe(400);
  });

  it('returns 409 and leaves project untouched when approval is replaced before attach', async () => {
    const captureId = 'capture_replaced';
    const standInJpeg = makeTinyJpegBase64('red');
    const cleanJpeg = makeTinyJpegBase64('blue');
    await app.inject({
      method: 'POST',
      url: url('frames'),
      payload: { rehearsalId: 'rehearsal_1', captureId, variant: 'standIns', from: 0, frames: [standInJpeg] },
    });
    await app.inject({
      method: 'POST',
      url: url('frames'),
      payload: { rehearsalId: 'rehearsal_1', captureId, variant: 'clean', from: 0, frames: [cleanJpeg] },
    });
    const { clips } = (await app.inject({
      method: 'POST',
      url: url('encode'),
      payload: { rehearsalId: 'rehearsal_1', captureId, fps: 24, count: 1 },
    })).json();

    // Replace approved rehearsal before attach
    await ProjectService.mutateProject(root, (fresh) => {
      cameraOf(fresh.nodes.previs_1.previsShots!.panel_1).approvedRehearsal!.id = 'rehearsal_2';
    });
    const before = await ProjectService.loadProject(root);

    const attachRes = await app.inject({
      method: 'POST',
      url: url('attach'),
      payload: { rehearsalId: 'rehearsal_1', captureId, clips },
    });
    expect(attachRes.statusCode).toBe(409);
    expect(attachRes.json().approvalReplaced).toBe(true);

    const after = await ProjectService.loadProject(root);
    expect(after.revision).toBe(before.revision);
    expect(cameraOf(after.nodes.previs_1.previsShots!.panel_1).approvedRehearsal?.clips).toBeUndefined();
  });

  it('does not make approval, keyframe, or take look out of date when clips are attached', async () => {
    const project = await ProjectService.loadProject(root);
    const previs = project.nodes.previs_1;
    const board = project.nodes.board_1;
    const panel = board.shotList![0];
    const shot = project.nodes.shot_1;
    shot.keyframes = {
      selection: { startFrameId: 'kf_1' },
      takes: [{
        id: 'kf_1',
        kind: 'keyframe',
        which: 'start',
        source: 'generated',
        mediaUrl: 'assets/kf_1.png',
        createdAt: '2026-01-01T00:00:00.000Z',
        compositionSource: {
          kind: 'previs',
          which: 'start',
          rehearsalId: 'rehearsal_1',
          previsNodeId: 'previs_1',
          frameUrl: 'assets/rehearsal/previs_1/rehearsal_1-start-000000000000.png',
        },
      }],
      approval: {
        startFrameId: 'kf_1',
        rehearsalId: 'rehearsal_1',
        approvedAt: '2026-01-01T00:00:00.000Z',
      },
    };
    const take = {
      ...shot,
      id: 'take_1',
      stage: 'footage' as const,
      parentId: shot.id,
      generatedAgainst: { startFrameId: 'kf_1', rehearsalId: 'rehearsal_1' },
    };

    const beforeRehearsal = rehearsalChange(project, previs, 'panel_1');
    const beforeShotRehearsal = shotRehearsalState(project, shot);
    const beforeFrame = frameFreshness(project, board, panel, panel.frame, 'start', {}, shot);
    const beforeTake = takeFlag(shot, take);

    const clips = {
      standInsUrl: 'assets/rehearsal/previs_1/rehearsal_1-standIns-0123456789ab.mp4',
      cleanUrl: 'assets/rehearsal/previs_1/rehearsal_1-clean-0123456789ab.mp4',
      fps: 24,
      durationSec: 1,
      capturedAt: new Date().toISOString(),
    };
    cameraOf(previs.previsShots!.panel_1).approvedRehearsal!.clips = clips;
    shot.sourceRehearsal!.clips = structuredClone(clips);

    expect(rehearsalChange(project, previs, 'panel_1')).toBe(beforeRehearsal);
    expect(shotRehearsalState(project, shot)).toEqual(beforeShotRehearsal);
    expect(frameFreshness(project, board, panel, panel.frame, 'start', {}, shot)).toBe(beforeFrame);
    expect(takeFlag(shot, take)).toBe(beforeTake);
  });
});
