import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { rationalFrameRate } from '../domain/timebase.js';
import { containedPath } from './fileSafety.js';
import { detectImageFormat } from './imageMediaPipeline.js';
import { ProjectService, type FilmProject, type RehearsalClips } from './projectService.js';

export const CAPTURE_ID_RE = /^[A-Za-z0-9_-]{8,40}$/;
export const MAX_CLIP_FRAMES = 60 * 120;
export const MAX_CLIP_BATCH = 12;
const MAX_FRAME_BYTES = 12 * 1024 * 1024;
const CAPTURE_TTL_MS = 24 * 60 * 60 * 1000;

export type MoveClipVariant = 'standIns' | 'clean';

const safe = (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, '_');

export function rehearsalAssetRelative(
  previsId: string,
  rehearsalId: string,
  label: string,
  ext: string,
  hash: string,
): string {
  return path.posix.join('assets', 'rehearsal', safe(previsId), `${safe(rehearsalId)}-${label}-${hash}.${ext}`);
}

function captureRootDir(projectRoot: string, captureId: string): string {
  if (!CAPTURE_ID_RE.test(captureId)) {
    throw Object.assign(new Error('Invalid captureId.'), { statusCode: 400 });
  }
  return containedPath(projectRoot, path.posix.join('.studio', 'captures', captureId));
}

function captureVariantDir(projectRoot: string, captureId: string, variant: MoveClipVariant): string {
  return containedPath(projectRoot, path.posix.join('.studio', 'captures', captureId, variant));
}

function decodeJpeg(value: string, index: number): Buffer {
  const bytes = Buffer.from(value.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, ''), 'base64');
  if (bytes.length > MAX_FRAME_BYTES) {
    throw Object.assign(new Error(`Frame ${index} exceeds 12 MB.`), { statusCode: 413 });
  }
  if (detectImageFormat(bytes)?.ext !== 'jpg') {
    throw Object.assign(new Error(`Frame ${index} must be a JPEG image.`), { statusCode: 400 });
  }
  return bytes;
}

async function pruneOldCaptures(projectRoot: string, currentCaptureId: string): Promise<void> {
  const capturesDir = containedPath(projectRoot, path.posix.join('.studio', 'captures'));
  let entries;
  try {
    entries = await fs.readdir(capturesDir, { withFileTypes: true });
  } catch {
    return;
  }
  const cutoff = Date.now() - CAPTURE_TTL_MS;
  await Promise.all(entries.map(async (entry) => {
    if (!entry.isDirectory() || entry.name === currentCaptureId) return;
    const full = path.join(capturesDir, entry.name);
    try {
      const stat = await fs.stat(full);
      if (stat.mtimeMs < cutoff) {
        await fs.rm(full, { recursive: true, force: true });
      }
    } catch {
      // Ignore transient cleanup failures.
    }
  }));
}

export async function saveMoveClipFrames(
  projectRoot: string,
  captureId: string,
  variant: MoveClipVariant,
  from: number,
  frames: string[],
): Promise<number> {
  if (from < 0 || !Number.isInteger(from) || frames.length < 1 || frames.length > MAX_CLIP_BATCH) {
    throw Object.assign(new Error('Invalid frame batch.'), { statusCode: 400 });
  }
  if (from + frames.length > MAX_CLIP_FRAMES) {
    throw Object.assign(new Error(`Frame range exceeds maximum of ${MAX_CLIP_FRAMES} frames.`), { statusCode: 400 });
  }
  const decoded = frames.map((frame, offset) => decodeJpeg(frame, from + offset));
  const dir = captureVariantDir(projectRoot, captureId, variant);
  await fs.mkdir(dir, { recursive: true });
  await pruneOldCaptures(projectRoot, captureId);
  await Promise.all(decoded.map((bytes, offset) => {
    const filename = `${String(from + offset).padStart(6, '0')}.jpg`;
    return fs.writeFile(path.join(dir, filename), bytes);
  }));
  return decoded.length;
}

async function verifyFramesPresent(projectRoot: string, captureId: string, variant: MoveClipVariant, count: number): Promise<string> {
  const dir = captureVariantDir(projectRoot, captureId, variant);
  for (let i = 0; i < count; i++) {
    const framePath = path.join(dir, `${String(i).padStart(6, '0')}.jpg`);
    try {
      const stat = await fs.stat(framePath);
      if (!stat.isFile() || stat.size === 0) {
        throw Object.assign(new Error(`Missing ${variant} frame ${i}.`), { statusCode: 400 });
      }
    } catch (error: any) {
      if (error?.statusCode === 400) throw error;
      throw Object.assign(new Error(`Missing ${variant} frame ${i}.`), { statusCode: 400 });
    }
  }
  return dir;
}

function runFfmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk).slice(-8000);
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr || `ffmpeg exited with code ${code}`));
    });
  });
}

async function encodeVariant(
  projectRoot: string,
  previsId: string,
  rehearsalId: string,
  captureId: string,
  variant: MoveClipVariant,
  ffmpegRate: string,
  count: number,
): Promise<string> {
  const inputDir = await verifyFramesPresent(projectRoot, captureId, variant, count);
  const inputPattern = path.join(inputDir, '%06d.jpg');
  const tempPath = path.join(captureRootDir(projectRoot, captureId), `${variant}.tmp.mp4`);
  await runFfmpeg([
    '-v', 'error',
    '-y',
    '-f', 'image2',
    '-framerate', ffmpegRate,
    '-start_number', '0',
    '-i', inputPattern,
    '-frames:v', String(count),
    '-c:v', 'libx264',
    '-pix_fmt', 'yuv420p',
    '-crf', '16',
    // JPEG is full-range BT.601; untagged HD video is read as BT.709, which would shift every colour.
    '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2,scale=in_range=full:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-movflags', '+faststart',
    '-an',
    '-r', ffmpegRate,
    tempPath,
  ]);
  const bytes = await fs.readFile(tempPath);
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
  const relative = rehearsalAssetRelative(previsId, rehearsalId, variant, 'mp4', hash);
  const finalPath = containedPath(projectRoot, relative);
  await fs.mkdir(path.dirname(finalPath), { recursive: true });
  await fs.rename(tempPath, finalPath);
  return relative;
}

export async function encodeMoveClips(
  projectRoot: string,
  previsId: string,
  rehearsalId: string,
  captureId: string,
  fps: number,
  count: number,
): Promise<RehearsalClips> {
  if (!Number.isInteger(count) || count < 1 || count > MAX_CLIP_FRAMES) {
    throw Object.assign(new Error('Invalid frame count.'), { statusCode: 400 });
  }
  const rate = rationalFrameRate(fps);
  // Verify both variants before encoding either so a missing clean frame still fails fast with 400.
  await verifyFramesPresent(projectRoot, captureId, 'standIns', count);
  await verifyFramesPresent(projectRoot, captureId, 'clean', count);

  const standInsUrl = await encodeVariant(projectRoot, previsId, rehearsalId, captureId, 'standIns', rate.ffmpegRate, count);
  const cleanUrl = await encodeVariant(projectRoot, previsId, rehearsalId, captureId, 'clean', rate.ffmpegRate, count);
  return {
    standInsUrl,
    cleanUrl,
    fps,
    durationSec: count / rate.exactFps,
    capturedAt: new Date().toISOString(),
  };
}

async function assertClipFileExists(projectRoot: string, relativeUrl: string): Promise<void> {
  const normalized = path.posix.normalize(relativeUrl);
  if (
    !normalized.startsWith('assets/rehearsal/')
    || normalized !== relativeUrl
    || normalized.includes('..')
  ) {
    throw Object.assign(new Error('Clip path must reside under assets/rehearsal/.'), { statusCode: 400 });
  }
  const rehearsalRoot = path.resolve(projectRoot, 'assets', 'rehearsal');
  const absolute = containedPath(projectRoot, normalized);
  if (path.relative(rehearsalRoot, absolute).startsWith('..')) {
    throw Object.assign(new Error('Clip path must reside under assets/rehearsal/.'), { statusCode: 400 });
  }
  let stat;
  try {
    stat = await fs.stat(absolute);
  } catch {
    throw Object.assign(new Error(`Clip file not found: ${normalized}`), { statusCode: 400 });
  }
  if (!stat.isFile()) {
    throw Object.assign(new Error(`Clip path is not a file: ${normalized}`), { statusCode: 400 });
  }
}

export async function attachMoveClips(
  projectRoot: string,
  previsId: string,
  planId: string,
  rehearsalId: string,
  captureId: string,
  clips: RehearsalClips,
): Promise<{ project: FilmProject; replaced: boolean }> {
  await assertClipFileExists(projectRoot, clips.standInsUrl);
  await assertClipFileExists(projectRoot, clips.cleanUrl);

  let replaced = false;
  const project = await ProjectService.mutateProject(projectRoot, (fresh) => {
    const rehearsal = fresh.nodes[previsId]?.previsShots?.[planId]?.approvedRehearsal;
    if (rehearsal?.id !== rehearsalId) {
      replaced = true;
      return false;
    }
    rehearsal.clips = clips;
    const owner = fresh.nodes[previsId];
    const plan = fresh.nodes[owner.parentId ?? '']?.shotList?.find((item) => item.id === planId);
    const shot = fresh.nodes[plan?.linkedShotId ?? ''];
    if (shot?.stage === 'shot' && shot.parentId === previsId && shot.sourceRehearsal?.id === rehearsal.id) {
      shot.sourceRehearsal.clips = structuredClone(clips);
    }
  }, { historyLabel: 'Captured move clips' });

  if (!replaced) {
    const captureDir = captureRootDir(projectRoot, captureId);
    await fs.rm(captureDir, { recursive: true, force: true });
  }

  return { project, replaced };
}
