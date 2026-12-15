import { generatedAgainst } from '../../src/domain/shotBundleReadiness.js';
import { shotProject } from '../helpers/shotProject.js';
import { recordTakeFirstFrameCheck } from '../../src/services/firstFrameCheck.js';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { geminiGenerationConfig } from '../../src/services/imageProviders.js';
import { compareFirstFrame, dHash, ffmpegAvailable } from '../../src/services/firstFrameCheck.js';

const run = promisify(execFile);
let haveFfmpeg = false;
try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); haveFfmpeg = true; } catch { /* skipped below */ }

describe('dHash', () => {
  it('is a gradient sign hash of a 9x8 greyscale', () => {
    const rising = Buffer.from(Array.from({ length: 72 }, (_, index) => (index % 9) * 20));
    expect(dHash(rising)).toEqual(Array(64).fill(false));
    expect(dHash(Buffer.from([...rising].reverse())).every(Boolean)).toBe(true);
  });
});

describe.skipIf(!haveFfmpeg)('compareFirstFrame', () => {
  let dir: string;
  const lavfi = (file: string, source: string, extra: string[] = []) =>
    run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', source, ...extra, file]);

  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'first-frame-'));
    // Horizontal and vertical ramps: dHash reads gradient direction, so flat blocks would hide a difference.
    const left = 'color=c=black:s=320x180,format=gray,geq=lum=X*255/W,format=yuv420p';
    await lavfi(path.join(dir, 'key.png'), left, ['-frames:v', '1']);
    await lavfi(path.join(dir, 'match.mp4'), left, ['-t', '1', '-r', '24', '-pix_fmt', 'yuv420p']);
    const inverted = 'color=c=black:s=320x180,format=gray,geq=lum=255-X*255/W,format=yuv420p';
    await lavfi(path.join(dir, 'other.mp4'), inverted, ['-t', '1', '-r', '24', '-pix_fmt', 'yuv420p']);
  });
  afterAll(async () => { await fs.rm(dir, { recursive: true, force: true }); });

  it('checks the approved frame at generation even after another frame is approved', async () => {
    const project = shotProject();
    project.projectRoot = dir;
    const shot = project.nodes.shot_1;
    const take = { ...shot, generatedAgainst: generatedAgainst(shot), artifacts: { metadata: {} } };
    expect(take.generatedAgainst).toMatchObject({ startFrameId: 'frame_start', rehearsalId: 'rehearsal_1' });
    shot.keyframes!.takes[0].mediaUrl = 'key.png';
    shot.keyframes!.approval!.startFrameId = 'other';
    await recordTakeFirstFrameCheck(project, take, shot.id, 'match.mp4');
    expect(take.artifacts.metadata).toMatchObject({ firstFrameCheck: { keyframeId: 'frame_start', matches: true } });
  });

  it('sees ffmpeg', async () => { expect(await ffmpegAvailable()).toBe(true); });

  it('matches a video that opens on the keyframe', async () => {
    const check = await compareFirstFrame(path.join(dir, 'match.mp4'), path.join(dir, 'key.png'));
    expect(check).toMatchObject({ method: 'dhash64', matches: true, threshold: 0.25 });
    expect(check.distance).toBeLessThanOrEqual(0.05);
    expect(check.similarity).toBeCloseTo(1 - check.distance);
  });

  it('flags a video that opens on a different picture', async () => {
    const check = await compareFirstFrame(path.join(dir, 'other.mp4'), path.join(dir, 'key.png'));
    expect(check.matches).toBe(false);
    expect(check.distance).toBeGreaterThan(0.25);
  });

  it('rejects when a file cannot be decoded', async () => {
    await expect(compareFirstFrame(path.join(dir, 'missing.mp4'), path.join(dir, 'key.png'))).rejects.toThrow();
  });
});

describe('geminiGenerationConfig', () => {
  it('passes the aspect ratio through imageConfig for Gemini image models only', () => {
    expect(geminiGenerationConfig('gemini-2.5-flash-image', '16:9')).toEqual({ responseModalities: ['IMAGE', 'TEXT'], imageConfig: { aspectRatio: '16:9' } });
    expect(geminiGenerationConfig('gemini-3-pro-image-preview', '9:16').imageConfig).toEqual({ aspectRatio: '9:16' });
    expect(geminiGenerationConfig('gemini-2.5-pro', '16:9')).toEqual({ responseModalities: ['IMAGE', 'TEXT'] });
    expect(geminiGenerationConfig('gemini-2.5-flash-image')).toEqual({ responseModalities: ['IMAGE', 'TEXT'] });
  });
});
