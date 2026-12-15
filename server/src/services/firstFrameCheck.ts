// Post-check (no network): does the generated video open on the approved keyframe? Extracts frame 0 with ffmpeg and
// compares a 64-bit difference hash (dHash) of it with the keyframe's.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { FilmProject, VersionNode } from './projectService.js';
import { approvedKeyframes } from '../domain/shotBundleReadiness.js';
import { containedPath } from './fileSafety.js';
import { recordEvent } from '../observability/trace.js';

const exec = promisify(execFile);

export interface FirstFrameCheck {
  method: 'dhash64';
  /** Differing bits out of 64. */
  hamming: number;
  /** hamming / 64: 0 identical, about 0.5 unrelated. */
  distance: number;
  similarity: number;
  threshold: number;
  matches: boolean;
  keyframePath?: string;
  checkedAt: string;
}

/** 9x8 greyscale of frame 0 (or of a still image): 72 bytes. */
async function grey9x8(file: string): Promise<Buffer> {
  const { stdout } = await exec('ffmpeg', [
    '-v', 'error', '-i', file, '-frames:v', '1',
    '-vf', 'scale=9:8:flags=area,format=gray', '-f', 'rawvideo', 'pipe:1',
  ], { encoding: 'buffer', maxBuffer: 1024 * 1024, timeout: 30_000 });
  if (stdout.length < 72) throw new Error('ffmpeg returned no frame.');
  return stdout.subarray(0, 72);
}

export function dHash(pixels: Buffer): boolean[] {
  const bits: boolean[] = [];
  for (let row = 0; row < 8; row += 1) {
    for (let column = 0; column < 8; column += 1) bits.push(pixels[row * 9 + column]! > pixels[row * 9 + column + 1]!);
  }
  return bits;
}

export async function ffmpegAvailable(): Promise<boolean> {
  try {
    await exec('ffmpeg', ['-version'], { timeout: 10_000 });
    return true;
  } catch {
    return false;
  }
}

export async function compareFirstFrame(videoPath: string, keyframePath: string, threshold = 0.25): Promise<FirstFrameCheck> {
  const [video, keyframe] = await Promise.all([grey9x8(videoPath), grey9x8(keyframePath)]);
  const left = dHash(video);
  const right = dHash(keyframe);
  const hamming = left.reduce((sum, bit, index) => sum + (bit === right[index] ? 0 : 1), 0);
  const distance = hamming / 64;
  return {
    method: 'dhash64', hamming, distance, similarity: 1 - distance, threshold, matches: distance <= threshold,
    checkedAt: new Date().toISOString(),
  };
}

/**
 * Records the first-frame check (and the bundle hash, when known) on a newly attached Take. Best effort: a missing
 * ffmpeg, keyframe or panel leaves the Take without a check and never fails the attach.
 */
export async function recordTakeFirstFrameCheck(project: FilmProject, take: VersionNode, shotId: string, videoRelativePath: string) {
  try {
    const shot = project.nodes[shotId];
    const keyframe = take.generatedAgainst
      ? shot?.keyframes?.takes.find(frame => frame.which === 'start' && frame.id === take.generatedAgainst?.startFrameId)
      : approvedKeyframes(shot)?.start;
    if (!keyframe?.mediaUrl) return;
    const check = await compareFirstFrame(
      containedPath(project.projectRoot, videoRelativePath),
      containedPath(project.projectRoot, keyframe.mediaUrl),
    );
    take.artifacts.metadata = { ...take.artifacts.metadata, firstFrameCheck: { ...check, keyframePath: keyframe.mediaUrl, keyframeId: keyframe.id } };
    recordEvent('take.first_frame_check', { takeId: take.id, distance: check.distance, matches: check.matches });
  } catch (error) {
    recordEvent('take.first_frame_check.skipped', { takeId: take.id, reason: error instanceof Error ? error.message.slice(0, 200) : 'failed' });
  }
}
