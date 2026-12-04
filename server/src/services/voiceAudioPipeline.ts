import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {
  VOICE_CANONICAL_AUDIO_FORMAT,
  type VoiceErrorCode,
} from '../domain/voice.js';
import { executeProcess } from '../runners/base.js';
import { containedPath } from './fileSafety.js';
import { probeMedia } from './mediaService.js';

export class VoicePipelineError extends Error {
  constructor(
    public readonly code: VoiceErrorCode,
    message: string,
    public readonly statusCode = 502,
    public readonly retryable = false,
  ) {
    super(message);
    this.name = 'VoicePipelineError';
  }
}

export interface ParsedAudioMime {
  kind: 'raw_pcm' | 'container';
  baseMime: string;
  extension?: string;
  sampleRate?: number;
  channels?: number;
}

const CONTAINER_EXTENSIONS: Record<string, string> = {
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/wave': '.wav',
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/ogg': '.ogg',
  'audio/flac': '.flac',
  'audio/mp4': '.m4a',
  'audio/aac': '.aac',
  'audio/webm': '.webm',
};

function parseBoundedIntParam(
  raw: string | undefined,
  min: number,
  max: number,
  label: string,
): number | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new VoicePipelineError('INVALID_AUDIO', `Invalid ${label}: "${raw}".`);
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new VoicePipelineError('INVALID_AUDIO', `Out-of-range ${label}: "${raw}".`);
  }
  return value;
}

function validateExplicitPositiveInt(
  value: number | undefined,
  min: number,
  max: number,
  label: string,
): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new VoicePipelineError('INVALID_AUDIO', `Invalid explicit ${label}: ${String(value)}.`);
  }
  return value;
}

export function splitAudioMimeType(mimeType: string): {
  baseMime: string;
  params: Map<string, string>;
} {
  const parts = mimeType
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean);
  const baseMime = (parts[0] ?? '').toLowerCase();
  const params = new Map<string, string>();
  for (const param of parts.slice(1)) {
    const eq = param.indexOf('=');
    if (eq > 0) {
      params.set(param.slice(0, eq).trim().toLowerCase(), param.slice(eq + 1).trim());
    }
  }
  return { baseMime, params };
}

export function parseAudioMimeType(
  mimeType: string,
  explicitSampleRate?: number,
  explicitChannels?: number,
): ParsedAudioMime {
  const { baseMime, params } = splitAudioMimeType(mimeType);

  const mimeRate = parseBoundedIntParam(
    params.get('rate'),
    8000,
    192000,
    'audio sample rate',
  );
  const argRate = validateExplicitPositiveInt(
    explicitSampleRate,
    8000,
    192000,
    'audio sample rate',
  );
  if (mimeRate !== undefined && argRate !== undefined && mimeRate !== argRate) {
    throw new VoicePipelineError(
      'INVALID_AUDIO',
      `Conflicting audio sample rate metadata (${mimeRate} vs ${argRate}).`,
    );
  }

  const mimeChannels = parseBoundedIntParam(
    params.get('channels'),
    1,
    8,
    'audio channel count',
  );
  const argChannels = validateExplicitPositiveInt(
    explicitChannels,
    1,
    8,
    'audio channel count',
  );
  if (mimeChannels !== undefined && argChannels !== undefined && mimeChannels !== argChannels) {
    throw new VoicePipelineError(
      'INVALID_AUDIO',
      `Conflicting audio channel metadata (${mimeChannels} vs ${argChannels}).`,
    );
  }

  const resolvedRate = mimeRate ?? argRate;
  const resolvedChannels = mimeChannels ?? argChannels;

  if (baseMime === 'audio/l16' || baseMime === 'audio/pcm') {
    if (!resolvedRate) {
      throw new VoicePipelineError(
        'INVALID_AUDIO',
        'Raw PCM audio is missing an explicit sample rate.',
      );
    }
    if (!resolvedChannels) {
      throw new VoicePipelineError(
        'INVALID_AUDIO',
        'Raw PCM audio is missing an explicit channel count.',
      );
    }
    return {
      kind: 'raw_pcm',
      baseMime,
      sampleRate: resolvedRate,
      channels: resolvedChannels,
    };
  }

  const extension = CONTAINER_EXTENSIONS[baseMime];
  if (!extension) {
    throw new VoicePipelineError(
      'INVALID_AUDIO',
      `Unsupported provider audio format: ${baseMime || 'unknown'}.`,
    );
  }
  return {
    kind: 'container',
    baseMime,
    extension,
    sampleRate: resolvedRate,
    channels: resolvedChannels,
  };
}

export function decodeStrictBase64Audio(encoded: string): Buffer {
  const compact = encoded.replace(/\s+/g, '');
  if (!compact || compact.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) {
    throw new VoicePipelineError('INVALID_AUDIO', 'Provider returned malformed base64 audio data.');
  }
  const decoded = Buffer.from(compact, 'base64');
  if (!decoded.length) {
    throw new VoicePipelineError('INVALID_AUDIO', 'Provider returned empty audio bytes.');
  }
  return decoded;
}

export async function probeAudioStream(file: string): Promise<{
  durationSec: number;
  sampleRate: number;
  channels: number;
}> {
  const probed = await probeMedia(file);
  if (!probed.hasAudio || !Number.isFinite(probed.duration) || probed.duration <= 0) {
    throw new VoicePipelineError('INVALID_AUDIO', 'Normalized audio contains no playable audio.');
  }
  const ffprobe = await executeProcess(
    'ffprobe',
    ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=sample_rate,channels', '-of', 'json', file],
    { timeoutMs: 15000 },
  );
  if (ffprobe.exitCode !== 0) {
    throw new VoicePipelineError('INVALID_AUDIO', 'Failed to inspect normalized WAV stream.');
  }
  const parsed = JSON.parse(ffprobe.stdout) as {
    streams?: Array<{ sample_rate?: string | number; channels?: number }>;
  };
  const stream = parsed.streams?.[0];
  const sampleRate = Number(stream?.sample_rate ?? 0);
  const channels = Number(stream?.channels ?? 0);
  if (!Number.isInteger(sampleRate) || sampleRate <= 0 || !Number.isInteger(channels) || channels <= 0) {
    throw new VoicePipelineError('INVALID_AUDIO', 'Normalized WAV stream metadata is incomplete.');
  }
  return { durationSec: probed.duration, sampleRate, channels };
}

export interface NormalizedVoiceAudioResult {
  audioRelPath: string;
  audioAbsPath: string;
  durationSec: number;
  sampleRate: number;
  channels: number;
  contentHash: string;
  bytes: number;
}

/**
 * Validates provider bytes (raw PCM or container), transcodes without dynamics
 * processing into canonical mono pcm_s16le WAV, probes duration/stream metadata,
 * hashes final bytes, and writes atomically to `targetRelPath`.
 */
export async function normalizeAndWriteVoiceAudio(input: {
  projectRoot: string;
  targetRelPath: string;
  audioBytes: Buffer;
  mimeType: string;
  sampleRate?: number;
  channels?: number;
  preserveSourceFormat?: boolean;
}): Promise<NormalizedVoiceAudioResult> {
  if (!Buffer.isBuffer(input.audioBytes) || input.audioBytes.length < 32) {
    throw new VoicePipelineError('INVALID_AUDIO', 'Provider returned empty or truncated audio.');
  }

  const parsedMime = parseAudioMimeType(input.mimeType, input.sampleRate, input.channels);
  const targetAbsPath = containedPath(input.projectRoot, input.targetRelPath);
  const scratchDir = containedPath(input.projectRoot, '.studio/voice-tmp');
  await fs.mkdir(scratchDir, { recursive: true });
  await fs.mkdir(path.dirname(targetAbsPath), { recursive: true });

  const id = randomUUID();
  const inputScratch = path.join(
    scratchDir,
    `${id}.input${parsedMime.kind === 'raw_pcm' ? '.pcm' : parsedMime.extension}`,
  );
  const outputScratch = path.join(scratchDir, `${id}.norm.wav`);

  try {
    await fs.writeFile(inputScratch, input.audioBytes);

    let sourceRate = parsedMime.sampleRate;
    if (parsedMime.kind === 'container') {
      const inspected = await probeAudioStream(inputScratch);
      sourceRate = inspected.sampleRate;
    }

    const targetRate =
      sourceRate && VOICE_CANONICAL_AUDIO_FORMAT.supportedSampleRates.includes(sourceRate)
        ? sourceRate
        : VOICE_CANONICAL_AUDIO_FORMAT.defaultSampleRate;

    const outputFormatArgs = input.preserveSourceFormat ? [] : [
      '-ar', String(targetRate), '-ac', String(VOICE_CANONICAL_AUDIO_FORMAT.channels),
    ];
    const ffmpegArgs =
      parsedMime.kind === 'raw_pcm'
        ? [
            '-v',
            'error',
            '-y',
            '-f',
            's16le',
            '-ar',
            String(parsedMime.sampleRate),
            '-ac',
            String(parsedMime.channels ?? 1),
            '-i',
            inputScratch,
            ...outputFormatArgs,
            '-c:a',
            VOICE_CANONICAL_AUDIO_FORMAT.codec,
            outputScratch,
          ]
        : [
            '-v',
            'error',
            '-y',
            '-i',
            inputScratch,
            '-vn',
            ...outputFormatArgs,
            '-c:a',
            VOICE_CANONICAL_AUDIO_FORMAT.codec,
            outputScratch,
          ];

    const converted = await executeProcess('ffmpeg', ffmpegArgs, { timeoutMs: 60000 });
    if (converted.exitCode !== 0) {
      throw new VoicePipelineError(
        'INVALID_AUDIO',
        'Audio normalization failed for provider output.',
      );
    }

    const finalBytes = await fs.readFile(outputScratch);
    if (finalBytes.length < 64) {
      throw new VoicePipelineError('INVALID_AUDIO', 'Normalized WAV file is empty.');
    }
    const stream = await probeAudioStream(outputScratch);
    const contentHash = createHash('sha256').update(finalBytes).digest('hex');

    await fs.rename(outputScratch, targetAbsPath);
    return {
      audioRelPath: input.targetRelPath.split(path.sep).join('/'),
      audioAbsPath: targetAbsPath,
      durationSec: stream.durationSec,
      sampleRate: stream.sampleRate,
      channels: stream.channels,
      contentHash,
      bytes: finalBytes.length,
    };
  } finally {
    await fs.rm(inputScratch, { force: true }).catch(() => {});
    await fs.rm(outputScratch, { force: true }).catch(() => {});
  }
}
