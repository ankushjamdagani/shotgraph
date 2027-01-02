import { mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { ffmpegAvailable } from '../../src/services/firstFrameCheck.js';
import { probeMedia } from '../../src/services/mediaService.js';
import { buildVideoStrip } from '../../src/services/videoStrip.js';
import type { VersionNode } from '../../src/services/projectService.js';

it.skipIf(!(await ffmpegAvailable()))('cuts ten pictures out of a real clip, a very short one too', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'strip-'));
  try {
    await mkdir(join(projectRoot, 'assets'));
    for (const [name, seconds] of [['long', '2.8'], ['short', '0.25']]) {
      await promisify(execFile)('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `testsrc=size=320x180:rate=24:duration=${seconds}`, '-pix_fmt', 'yuv420p', join(projectRoot, 'assets', `${name}.mp4`)]);
      const jpeg = await buildVideoStrip({ projectRoot }, { stage: 'footage', artifacts: { mediaUrl: `assets/${name}.mp4` } } as unknown as VersionNode);
      await writeFile(join(projectRoot, `${name}.jpg`), jpeg);
      expect(await probeMedia(join(projectRoot, `${name}.jpg`))).toMatchObject({ hasVideo: true });
      const { stdout } = await promisify(execFile)('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', join(projectRoot, `${name}.jpg`)]);
      expect(stdout.trim()).toBe('1600,90');
    }
    expect((await readdir(join(projectRoot, '.studio', 'cache', 'strips'))).every((file) => /^[a-f0-9]{64}\.jpg$/.test(file))).toBe(true);
  } finally { await rm(projectRoot, { recursive: true, force: true }); }
}, 30_000);
