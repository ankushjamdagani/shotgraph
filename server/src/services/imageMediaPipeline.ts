import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { nanoid } from 'nanoid';
import type { AssetMediaRecord } from '../domain/assets.js';
import type { FilmProject } from './projectService.js';
import { containedPath } from './fileSafety.js';
import { recordGenerationSafely } from './generationLedger.js';

export interface ImagePipelineErrorDetails {
  status: string | number;
  message: string;
  retryDelaySec?: number;
}

export class ImagePipelineError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly statusCode = 400,
    readonly retryable = false,
    readonly details?: ImagePipelineErrorDetails,
  ) {
    super(message);
    this.name = 'ImagePipelineError';
  }
}

export type SupportedImageExt = 'png' | 'jpg' | 'webp';

export function detectImageFormat(bytes: Buffer): { ext: SupportedImageExt; mimeType: string } | null {
  if (bytes.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { ext: 'png', mimeType: 'image/png' };
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: 'jpg', mimeType: 'image/jpeg' };
  }
  // WEBP: RIFF....WEBP
  if (
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mimeType: 'image/webp' };
  }
  return null;
}

export function readImageDimensions(bytes: Buffer, ext: SupportedImageExt): { width?: number; height?: number } {
  if (ext === 'png' && bytes.length >= 24) {
    return {
      width: bytes.readUInt32BE(16),
      height: bytes.readUInt32BE(20),
    };
  }
  if (ext === 'jpg') {
    let offset = 2;
    while (offset + 4 < bytes.length) {
      if (bytes[offset] !== 0xff) break;
      const marker = bytes[offset + 1];
      if (marker === 0xc0 || marker === 0xc2) {
        if (offset + 9 <= bytes.length) {
          return {
            height: bytes.readUInt16BE(offset + 5),
            width: bytes.readUInt16BE(offset + 7),
          };
        }
        break;
      }
      const len = bytes.readUInt16BE(offset + 2);
      if (len < 2) break;
      offset += 2 + len;
    }
  }
  if (ext === 'webp' && bytes.length >= 30) {
    const chunk = bytes.subarray(12, 16).toString('ascii');
    if (chunk === 'VP8X') {
      const width = 1 + bytes.readUIntLE(24, 3);
      const height = 1 + bytes.readUIntLE(27, 3);
      return { width, height };
    }
  }
  return {};
}

export async function persistAssetImage(options: {
  projectRoot: string;
  assetId: string;
  variantId?: string;
  bytes: Buffer;
  source: 'generated' | 'imported';
  providerId?: string;
  modelId?: string;
  styleHash?: string;
  jobId?: string;
  seed?: number;
}): Promise<AssetMediaRecord> {
  const format = detectImageFormat(options.bytes);
  if (!format) {
    throw new ImagePipelineError('INVALID_IMAGE', 'Image must be a valid PNG, JPEG, or WebP file.', 400);
  }
  const safeAssetId = options.assetId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeVariantId = options.variantId ? options.variantId.replace(/[^a-zA-Z0-9_-]/g, '_') : 'var';
  const mediaId = `med_${nanoid(8)}`;
  const relPath = path.posix.join('assets', 'library', safeAssetId, `${safeVariantId}_${mediaId}.${format.ext}`);
  const absPath = containedPath(options.projectRoot, relPath);
  await fs.mkdir(path.dirname(absPath), { recursive: true });
  const tmpPath = `${absPath}.${randomUUID()}.tmp`;
  await fs.writeFile(tmpPath, options.bytes, { flag: 'wx' });
  await fs.rename(tmpPath, absPath);
  const contentHash = createHash('sha256').update(options.bytes).digest('hex');
  const { width, height } = readImageDimensions(options.bytes, format.ext);
  await recordGenerationSafely(options.projectRoot, {
    path: relPath,
    kind: 'image',
    ref: { assetId: options.assetId, ...(options.variantId ? { variantId: options.variantId } : {}) },
    provider: options.providerId ?? options.source,
  });

  return {
    mediaUrl: relPath,
    source: options.source,
    ...(options.providerId ? { providerId: options.providerId } : {}),
    ...(options.modelId ? { modelId: options.modelId } : {}),
    contentHash,
    ...(options.styleHash ? { styleHash: options.styleHash } : {}),
    ...(width ? { width } : {}),
    ...(height ? { height } : {}),
    ...(options.jobId ? { jobId: options.jobId } : {}),
    ...(typeof options.seed === 'number' ? { seed: options.seed } : {}),
    createdAt: new Date().toISOString(),
  };
}

const MAX_IMAGE_SIDE = 8192;
const MAX_IMAGE_PIXELS = 40_000_000;

export function validateAndReadImageDimensions(
  bytes: Buffer,
  ext: SupportedImageExt,
): { width: number; height: number } {
  let width: number | undefined;
  let height: number | undefined;

  if (ext === 'png') {
    let offset = 8;
    let sawIhdr = false;
    let sawIend = false;
    while (offset + 12 <= bytes.length) {
      const len = bytes.readUInt32BE(offset);
      const chunkType = bytes.subarray(offset + 4, offset + 8).toString('ascii');
      const dataStart = offset + 8;
      const chunkEnd = dataStart + len + 4; // data + CRC
      if (chunkEnd > bytes.length) {
        throw new ImagePipelineError('INVALID_IMAGE', 'PNG image is truncated.', 400);
      }
      if (chunkType === 'IHDR') {
        if (len !== 13) throw new ImagePipelineError('INVALID_IMAGE', 'Invalid PNG IHDR chunk.', 400);
        width = bytes.readUInt32BE(dataStart);
        height = bytes.readUInt32BE(dataStart + 4);
        sawIhdr = true;
      } else if (chunkType === 'IEND') {
        sawIend = true;
        break;
      }
      offset = chunkEnd;
    }
    if (!sawIhdr || !sawIend) {
      throw new ImagePipelineError('INVALID_IMAGE', 'PNG image is truncated or missing IEND.', 400);
    }
  } else if (ext === 'jpg') {
    let offset = 2;
    let sawEoi = false;
    while (offset + 2 <= bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
      if (offset >= bytes.length) break;
      const marker = bytes[offset];
      offset += 1;
      if (marker === 0xd9) {
        sawEoi = true;
        break;
      }
      if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd8)) continue;
      if (offset + 2 > bytes.length) break;
      const len = bytes.readUInt16BE(offset);
      if (len < 2 || offset + len > bytes.length) {
        throw new ImagePipelineError('INVALID_IMAGE', 'JPEG image is truncated.', 400);
      }
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        if (len >= 7) {
          height = bytes.readUInt16BE(offset + 3);
          width = bytes.readUInt16BE(offset + 5);
        }
      }
      if (marker === 0xda) {
        // Scan entropy-coded data for EOI (FF D9).
        for (let i = offset + len; i + 1 < bytes.length; i += 1) {
          if (bytes[i] === 0xff && bytes[i + 1] === 0xd9) {
            sawEoi = true;
            break;
          }
        }
        break;
      }
      offset += len;
    }
    if (!sawEoi || !width || !height) {
      throw new ImagePipelineError('INVALID_IMAGE', 'JPEG image is truncated or invalid.', 400);
    }
  } else if (ext === 'webp') {
    if (bytes.length < 30) {
      throw new ImagePipelineError('INVALID_IMAGE', 'WebP image is truncated.', 400);
    }
    const riffSize = bytes.readUInt32LE(4);
    if (riffSize + 8 > bytes.length) {
      throw new ImagePipelineError('INVALID_IMAGE', 'WebP image is truncated.', 400);
    }
    const chunk = bytes.subarray(12, 16).toString('ascii');
    if (chunk === 'VP8X') {
      width = 1 + bytes.readUIntLE(24, 3);
      height = 1 + bytes.readUIntLE(27, 3);
    } else if (chunk === 'VP8 ') {
      if (bytes.subarray(23, 26).toString('hex') === '9d012a') {
        width = bytes.readUInt16LE(26) & 0x3fff;
        height = bytes.readUInt16LE(28) & 0x3fff;
      }
    } else if (chunk === 'VP8L') {
      const b = bytes.readUInt32LE(21);
      width = (b & 0x3fff) + 1;
      height = ((b >> 14) & 0x3fff) + 1;
    }
  }

  if (!width || !height || width <= 0 || height <= 0) {
    throw new ImagePipelineError('INVALID_IMAGE', 'Could not read valid image dimensions.', 400);
  }
  if (width > MAX_IMAGE_SIDE || height > MAX_IMAGE_SIDE) {
    throw new ImagePipelineError('IMAGE_TOO_LARGE', `Image dimensions exceed ${MAX_IMAGE_SIDE}px per side.`, 400);
  }
  if (width * height > MAX_IMAGE_PIXELS) {
    throw new ImagePipelineError('IMAGE_TOO_LARGE', 'Image exceeds 40 megapixels.', 400);
  }
  return { width, height };
}

async function assertNoSymlinkComponents(projectRoot: string, relDir: string): Promise<void> {
  const parts = relDir.split('/').filter(Boolean);
  let cur = projectRoot;
  for (const part of parts) {
    cur = path.join(cur, part);
    try {
      const stat = await fs.lstat(cur);
      if (stat.isSymbolicLink()) {
        throw new ImagePipelineError('UNSAFE_PATH', 'Destination path cannot traverse a symbolic link.', 400);
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw err;
    }
  }
}

async function resolveSafeTreatmentDest(projectRoot: string, relPath: string): Promise<string> {
  const absPath = containedPath(projectRoot, relPath);
  const relDir = path.posix.dirname(relPath);
  await assertNoSymlinkComponents(projectRoot, relDir);
  await fs.mkdir(path.dirname(absPath), { recursive: true });
  const realRoot = await fs.realpath(projectRoot);
  const realDir = await fs.realpath(path.dirname(absPath));
  if (realDir !== realRoot && !realDir.startsWith(realRoot + path.sep)) {
    throw new ImagePipelineError('UNSAFE_PATH', 'Destination directory escapes project root.', 400);
  }
  return path.join(realDir, path.basename(absPath));
}

export async function deleteTreatmentImageIfUnreferenced(
  projectRoot: string,
  project: FilmProject,
  relPath: string,
): Promise<void> {
  if (!relPath.startsWith('assets/treatment/')) return;
  const stillReferenced = Object.values(project.nodes ?? {}).some(
    (node) =>
      (node.moodboard ?? []).some((img) => img.path === relPath) ||
      (node.styleFrames ?? []).some((frame) => frame.path === relPath),
  );
  if (stillReferenced) return;
  try {
    const absPath = containedPath(projectRoot, relPath);
    const relDir = path.posix.dirname(relPath);
    await assertNoSymlinkComponents(projectRoot, relDir);
    const realRoot = await fs.realpath(projectRoot);
    const realDir = await fs.realpath(path.dirname(absPath));
    if (realDir !== realRoot && !realDir.startsWith(realRoot + path.sep)) return;
    const target = path.join(realDir, path.basename(absPath));
    const stat = await fs.lstat(target).catch(() => undefined);
    if (!stat || stat.isSymbolicLink()) return;
    await fs.rm(target, { force: true });
  } catch {
    // Never fail a mutation if cleanup target is missing or invalid.
  }
}

export async function persistTreatmentImage(options: {
  projectRoot: string;
  nodeId: string;
  kind: 'moodboard' | 'style-frame';
  bytes: Buffer;
  source: 'generated' | 'imported';
  providerId?: string;
  modelId?: string;
  jobId?: string;
  seed?: number;
}): Promise<{ relPath: string; contentHash: string; width: number; height: number; createdAt: string }> {
  const format = detectImageFormat(options.bytes);
  if (!format) {
    throw new ImagePipelineError('INVALID_IMAGE', 'Image must be a valid PNG, JPEG, or WebP file.', 400);
  }
  const { width, height } = validateAndReadImageDimensions(options.bytes, format.ext);
  const safeNodeId = options.nodeId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const mediaId = `med_${nanoid(8)}`;
  const relPath = path.posix.join('assets', 'treatment', safeNodeId, `${options.kind}_${mediaId}.${format.ext}`);
  const safeTarget = await resolveSafeTreatmentDest(options.projectRoot, relPath);
  const tmpPath = `${safeTarget}.${randomUUID()}.tmp`;
  await fs.writeFile(tmpPath, options.bytes, { flag: 'wx' });
  await fs.rename(tmpPath, safeTarget);
  const contentHash = createHash('sha256').update(options.bytes).digest('hex');
  await recordGenerationSafely(options.projectRoot, {
    path: relPath,
    kind: 'image',
    ref: { nodeId: options.nodeId },
    provider: options.providerId ?? options.source,
  });

  return {
    relPath,
    contentHash,
    width,
    height,
    createdAt: new Date().toISOString(),
  };
}
