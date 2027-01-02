import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { executeProcess } from '../runners/base.js';
import { containedPath } from './fileSafety.js';
import { resolveProjectMedia } from './mediaServe.js';
import { probeMedia } from './mediaService.js';
import type { FilmProject, VersionNode } from './projectService.js';

const STRIP_FRAMES = 10;
const FRAME_WIDTH_PX = 160;
const pendingStrips = new Map<string, Promise<Buffer>>();

const notFound = (message: string) => Object.assign(new Error(message), { statusCode: 404 });

export function nodeStripVideoPath(node: VersionNode): string | undefined {
  if (node.stage === 'footage') return node.artifacts?.mediaUrl;
  if (node.stage === 'shot') return node.sourceRehearsal?.clips?.standInsUrl;
  return undefined;
}

/**
 * Returns a 10-frame JPEG strip (each 160 px wide in the clip's aspect ratio) cached under `.studio/cache/strips/`.
 * Concurrent requests for the same source file share one ffmpeg run.
 */
export async function buildVideoStrip(project: Pick<FilmProject, 'projectRoot'>, node: VersionNode): Promise<Buffer> {
  const relPath = nodeStripVideoPath(node);
  if (!relPath) throw notFound('No video is available for this strip.');

  let fullPath: string;
  let info: Awaited<ReturnType<typeof fs.stat>>;
  try {
    fullPath = await resolveProjectMedia(project.projectRoot, relPath);
    info = await fs.stat(fullPath);
  } catch {
    throw notFound('The video file could not be read.');
  }
  if (!info.isFile()) throw notFound('The video file could not be read.');

  const key = createHash('sha256').update(JSON.stringify([relPath, info.size, info.mtimeMs])).digest('hex') + '.jpg';
  const cachePath = containedPath(project.projectRoot, path.posix.join('.studio', 'cache', 'strips', key));

  try {
    return await fs.readFile(cachePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw notFound('Could not read the cached video strip.');
  }

  const inflight = pendingStrips.get(cachePath);
  if (inflight) return inflight;

  const job = (async () => {
    let probed: Awaited<ReturnType<typeof probeMedia>>;
    try {
      probed = await probeMedia(fullPath);
    } catch {
      throw notFound('FFmpeg is not available or could not read this video.');
    }
    if (!probed.hasVideo || !(probed.duration > 0)) {
      throw notFound('No video stream was found in this file.');
    }

    await fs.mkdir(path.dirname(cachePath), { recursive: true });
    const tmpPath = `${cachePath}.${randomUUID()}.jpg`;
    const args: string[] = ['-y'];
    for (let i = 0; i < STRIP_FRAMES; i++) {
      // Past the start of the last frame ffmpeg finds nothing.
      const t = Math.min(((i + 0.5) * probed.duration) / STRIP_FRAMES, Math.max(0, probed.duration - 0.1));
      args.push('-ss', t.toFixed(4), '-i', fullPath);
    }
    const scales = Array.from({ length: STRIP_FRAMES }, (_, i) => `[${i}:v]scale=${FRAME_WIDTH_PX}:-1[v${i}]`).join(';');
    const inputs = Array.from({ length: STRIP_FRAMES }, (_, i) => `[v${i}]`).join('');
    args.push(
      '-filter_complex', `${scales};${inputs}hstack=inputs=${STRIP_FRAMES}[out]`,
      '-map', '[out]',
      '-frames:v', '1',
      '-q:v', '4',
      tmpPath,
    );

    try {
      const run = await executeProcess('ffmpeg', args, { timeoutMs: 60000 });
      if (run.exitCode !== 0) throw notFound('FFmpeg could not build a strip for this video.');
      await fs.rename(tmpPath, cachePath);
      return await fs.readFile(cachePath);
    } catch (error) {
      await fs.unlink(tmpPath).catch(() => {});
      if ((error as { statusCode?: number }).statusCode === 404) throw error;
      throw notFound('FFmpeg is not available or could not build a strip for this video.');
    }
  })();

  pendingStrips.set(cachePath, job);
  try {
    return await job;
  } finally {
    pendingStrips.delete(cachePath);
  }
}
