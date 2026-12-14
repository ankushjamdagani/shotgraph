import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { nanoid } from 'nanoid';
import type { AssetMediaRecord } from '../domain/assets.js';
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
