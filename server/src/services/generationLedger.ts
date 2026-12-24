import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { log } from '../observability/logger.js';
import { currentTraceId } from '../observability/trace.js';
import { containedPath, serialized } from './fileSafety.js';

/**
 * Append-only per-project record of every generated file (`<project>/.studio/generations.jsonl`).
 * Generations are expensive: files are kept until the user deletes them explicitly, and the "current"
 * take/frame/render on a node is only a pointer into this ledger. Deletes append tombstones.
 */

export const GENERATION_KINDS = [
  'frame', 'shotVideo', 'motionRender', 'motionSource', 'export', 'voiceTake', 'voiceCache', 'voiceSample',
  'soundTake', 'foley', 'overlay', 'image', 'place',
] as const;
export type GenerationKind = typeof GENERATION_KINDS[number];

const generationRefSchema = z.object({
  planId: z.string().optional(),
  frameId: z.string().optional(),
  which: z.enum(['start', 'end']).optional(),
  takeId: z.string().optional(),
  lineId: z.string().optional(),
  scriptId: z.string().optional(),
  elementId: z.string().optional(),
  assetId: z.string().optional(),
  variantId: z.string().optional(),
  nodeId: z.string().optional(),
  placeId: z.string().optional(),
  versionId: z.string().optional(),
}).strict();
export type GenerationRef = z.infer<typeof generationRefSchema>;

const generationEntrySchema = z.object({
  id: z.string().min(1),
  path: z.string().min(1),
  kind: z.enum(GENERATION_KINDS),
  nodeId: z.string().optional(),
  ref: generationRefSchema.optional(),
  traceId: z.string().optional(),
  provider: z.string().optional(),
  /** Pointer state to restore when this generation is chosen again ("Use this"), e.g. render signatures. */
  restore: z.record(z.string(), z.unknown()).optional(),
  bytes: z.number().int().nonnegative(),
  mime: z.string(),
  createdAt: z.string().min(1),
}).strict();
export type GenerationEntry = z.infer<typeof generationEntrySchema>;

const failedAttemptEntrySchema = z.object({
  id: z.string().min(1),
  attemptId: z.string().min(1),
  status: z.literal('failed'),
  kind: z.enum(GENERATION_KINDS),
  nodeId: z.string().optional(),
  ref: generationRefSchema.optional(),
  traceId: z.string().optional(),
  provider: z.string().optional(),
  error: z.string(),
  target: z.string().optional(),
  createdAt: z.string().min(1),
}).strict();
export type FailedAttemptEntry = z.infer<typeof failedAttemptEntrySchema>;

export type GenerationLedgerEntry = GenerationEntry | FailedAttemptEntry;

export function isFailedAttemptEntry(entry: GenerationLedgerEntry): entry is FailedAttemptEntry {
  return 'status' in entry && entry.status === 'failed';
}

export function isMediaLedgerEntry(entry: GenerationLedgerEntry): entry is GenerationEntry {
  return !isFailedAttemptEntry(entry);
}

export const FAILURE_RETENTION_LIMIT = 100;
export const FAILURE_RETENTION_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

const tombstoneSchema = z.object({ id: z.string().min(1), deletedAt: z.string().min(1) }).strict();

export interface RecordGenerationInput {
  path: string;
  kind: GenerationKind;
  nodeId?: string;
  ref?: GenerationRef;
  traceId?: string;
  provider?: string;
  restore?: Record<string, unknown>;
}

export interface RecordFailedAttemptInput {
  attemptId: string;
  kind: GenerationKind;
  nodeId?: string;
  ref?: GenerationRef;
  traceId?: string;
  provider?: string;
  error: string;
  target?: string;
  now?: number;
}

/** Emits `'changed'` with the project root after every ledger write (storage cache invalidation). */
export const ledgerEvents = new EventEmitter();

export function ledgerFile(projectRoot: string) {
  return path.join(projectRoot, '.studio', 'generations.jsonl');
}

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.flac': 'audio/flac',
};

function mimeForPath(relPath: string, isDirectory = false) {
  if (isDirectory) return 'inode/directory';
  return MIME_BY_EXT[path.extname(relPath).toLowerCase()] ?? 'application/octet-stream';
}

/** Size of a file, or the recursive size of a directory. Missing paths are 0. */
export async function pathBytes(absPath: string): Promise<number> {
  const stat = await fs.lstat(absPath).catch(() => undefined);
  if (!stat) return 0;
  if (!stat.isDirectory()) return stat.isFile() ? stat.size : 0;
  let total = 0;
  for (const entry of await fs.readdir(absPath).catch(() => [] as string[])) total += await pathBytes(path.join(absPath, entry));
  return total;
}

export function normalizeProjectPath(relPath: string) {
  return path.posix.normalize(relPath.split(path.sep).join('/')).replace(/^\.\/+/, '').replace(/\/+$/, '');
}

export function parseLedger(raw: string): GenerationLedgerEntry[] {
  const entries = new Map<string, GenerationLedgerEntry>();
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    let value: unknown;
    try { value = JSON.parse(line); } catch { continue; }
    const tombstone = tombstoneSchema.safeParse(value);
    if (tombstone.success) { entries.delete(tombstone.data.id); continue; }
    const entry = generationEntrySchema.safeParse(value);
    if (entry.success) { entries.set(entry.data.id, entry.data); continue; }
    const failed = failedAttemptEntrySchema.safeParse(value);
    if (failed.success) entries.set(failed.data.id, failed.data);
  }
  return [...entries.values()];
}

/** Live ledger entries (tombstoned ids removed), oldest first. */
export async function readLedger(projectRoot: string): Promise<GenerationLedgerEntry[]> {
  const raw = await fs.readFile(ledgerFile(projectRoot), 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return '';
    throw error;
  });
  return parseLedger(raw);
}

async function appendLines(projectRoot: string, lines: unknown[]) {
  const file = ledgerFile(projectRoot);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.appendFile(file, lines.map(line => JSON.stringify(line) + '\n').join(''), 'utf8');
}

const lockKey = (projectRoot: string) => `generation-ledger:${path.resolve(projectRoot)}`;

/**
 * Record a generated file. Idempotent per path: an existing live entry for the same path is returned unchanged.
 * Throws on invalid input or I/O failure; generators should call {@link recordGenerationSafely}.
 */
export async function recordGeneration(projectRoot: string, input: RecordGenerationInput): Promise<GenerationEntry> {
  const relPath = normalizeProjectPath(input.path);
  const absPath = containedPath(projectRoot, relPath);
  return serialized(lockKey(projectRoot), async () => {
    const existing = (await readLedger(projectRoot)).find(
      (entry): entry is GenerationEntry => !isFailedAttemptEntry(entry) && entry.path === relPath,
    );
    if (existing) return existing;
    const stat = await fs.stat(absPath);
    const traceId = input.traceId ?? currentTraceId();
    const entry = generationEntrySchema.parse({
      id: `gen_${nanoid(10)}`,
      path: relPath,
      kind: input.kind,
      ...(input.nodeId ? { nodeId: input.nodeId } : {}),
      ...(input.ref && Object.keys(input.ref).length ? { ref: input.ref } : {}),
      ...(traceId ? { traceId } : {}),
      ...(input.provider ? { provider: input.provider } : {}),
      ...(input.restore ? { restore: input.restore } : {}),
      bytes: stat.isDirectory() ? await pathBytes(absPath) : stat.size,
      mime: mimeForPath(relPath, stat.isDirectory()),
      createdAt: new Date().toISOString(),
    });
    await appendLines(projectRoot, [entry]);
    ledgerEvents.emit('changed', projectRoot);
    return entry;
  });
}

/**
 * Record without failing the generation that produced the file: the file itself is already kept, and an
 * unrecorded file still appears in the gallery (as unrecorded), so a ledger failure only loses metadata.
 */
export async function recordGenerationSafely(projectRoot: string, input: RecordGenerationInput): Promise<GenerationEntry | undefined> {
  try {
    return await recordGeneration(projectRoot, input);
  } catch (error) {
    log.warn({ err: error, path: input.path, kind: input.kind }, 'Could not record generation in the ledger');
    return undefined;
  }
}

/**
 * Record a failed generation attempt without a file path. Idempotent per `attemptId`.
 * Applies failure-only retention (age + count) without touching media entries.
 */
export async function recordFailedAttempt(
  projectRoot: string,
  input: RecordFailedAttemptInput,
): Promise<FailedAttemptEntry> {
  return serialized(lockKey(projectRoot), async () => {
    const ledger = await readLedger(projectRoot);
    const existing = ledger.find(
      (entry): entry is FailedAttemptEntry => isFailedAttemptEntry(entry) && entry.attemptId === input.attemptId,
    );
    if (existing) return existing;

    const nowMs = input.now ?? Date.now();
    const traceId = input.traceId ?? currentTraceId();
    const entry = failedAttemptEntrySchema.parse({
      id: `fail_${nanoid(10)}`,
      attemptId: input.attemptId,
      status: 'failed',
      kind: input.kind,
      ...(input.nodeId ? { nodeId: input.nodeId } : {}),
      ...(input.ref && Object.keys(input.ref).length ? { ref: input.ref } : {}),
      ...(traceId ? { traceId } : {}),
      ...(input.provider ? { provider: input.provider } : {}),
      error: input.error.slice(0, 500) || 'Generation failed.',
      ...(input.target ? { target: input.target } : {}),
      createdAt: new Date(nowMs).toISOString(),
    });

    const failedEntries = [...ledger.filter(isFailedAttemptEntry), entry];
    const expiredIds = new Set<string>();
    const kept: FailedAttemptEntry[] = [];
    for (const item of failedEntries) {
      const ts = Date.parse(item.createdAt);
      if (Number.isFinite(ts) && nowMs - ts > FAILURE_RETENTION_WINDOW_MS) {
        expiredIds.add(item.id);
      } else {
        kept.push(item);
      }
    }
    if (kept.length > FAILURE_RETENTION_LIMIT) {
      kept.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      for (const overflow of kept.slice(FAILURE_RETENTION_LIMIT)) {
        expiredIds.add(overflow.id);
      }
    }
    expiredIds.delete(entry.id);

    const deletedAt = new Date(nowMs).toISOString();
    const lines: unknown[] = [entry, ...[...expiredIds].map(id => ({ id, deletedAt }))];
    await appendLines(projectRoot, lines);
    ledgerEvents.emit('changed', projectRoot);
    return entry;
  });
}

export async function recordFailedAttemptSafely(
  projectRoot: string,
  input: RecordFailedAttemptInput,
): Promise<FailedAttemptEntry | undefined> {
  try {
    return await recordFailedAttempt(projectRoot, input);
  } catch (error) {
    log.warn({ err: error, attemptId: input.attemptId, kind: input.kind }, 'Could not record failed attempt in the ledger');
    return undefined;
  }
}

/** Append tombstones for `ids`. Unknown ids are ignored. */
export async function tombstoneGenerations(projectRoot: string, ids: string[]): Promise<void> {
  if (!ids.length) return;
  await serialized(lockKey(projectRoot), async () => {
    const deletedAt = new Date().toISOString();
    await appendLines(projectRoot, ids.map(id => ({ id, deletedAt })));
    ledgerEvents.emit('changed', projectRoot);
  });
}
