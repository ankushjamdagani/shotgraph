import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { currentTraceId, recordEvent } from '../observability/trace.js';
import { log } from '../observability/logger.js';

/**
 * `producerTraceId` is the trace whose `generate()` produced the value: the trace active inside `generate()` when
 * fresh, the stored trace on a disk hit, and the producer's trace when sharing an in-flight job.
 */
type Result = { value: unknown; cached: boolean; shared: boolean; producerTraceId?: string };

/** Reuse validated text results within a draft. Provider work survives a client disconnect. */
export class GenerationCache {
  private readonly pending = new Map<string, Promise<Result>>();

  constructor(private readonly directory: string) {}

  async run<T>(
    scope: string | undefined,
    task: string,
    effectiveInputs: unknown,
    generate: () => Promise<T>,
    options: { fresh?: boolean } = {},
  ): Promise<{ value: T; cached: boolean; shared: boolean; producerTraceId?: string }> {
    if (!scope) {
      const value = await generate();
      return { value, cached: false, shared: false, producerTraceId: currentTraceId() };
    }

    const key = createHash('sha256')
      .update(JSON.stringify([scope, task, effectiveInputs]))
      .digest('hex');
    const pending = this.pending.get(key);
    if (pending) {
      recordEvent('cache.shared', { task, key });
      const result = await pending;
      return { ...result, value: result.value as T, shared: true };
    }

    const job = this.loadOrGenerate(key, generate, options.fresh);
    this.pending.set(key, job);
    try {
      const result = await job;
      return { ...result, value: result.value as T };
    } finally {
      this.pending.delete(key);
    }
  }

  private async loadOrGenerate<T>(key: string, generate: () => Promise<T>, fresh = false): Promise<Result> {
    const file = join(this.directory, key + '.json');
    try {
      const entry = fresh ? {} : JSON.parse(await readFile(file, 'utf8')) as { value?: T; traceId?: string };
      if (entry && entry.value !== undefined) {
        // A hit means no model ran in this trace: point at the trace that produced the cached value.
        recordEvent('cache.hit', { key, sourceTraceId: entry.traceId });
        return { value: entry.value, cached: true, shared: false, ...(typeof entry.traceId === 'string' ? { producerTraceId: entry.traceId } : {}) };
      }
    } catch (error) {
      if (!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== 'ENOENT') {
        log.warn({ err: error, key }, 'Could not read the local generation cache.');
      }
    }

    recordEvent('cache.miss', { key, fresh });
    const value = await generate();
    const producerTraceId = currentTraceId();
    const temporary = file + '.' + randomUUID() + '.tmp';
    try {
      await mkdir(this.directory, { recursive: true, mode: 0o700 });
      await writeFile(temporary, JSON.stringify({ value, traceId: producerTraceId }), { mode: 0o600, flag: 'wx' });
      await rename(temporary, file);
    } catch (error) {
      log.warn({ err: error, key }, 'Could not save the local generation cache.');
      await rm(temporary, { force: true }).catch(() => {});
    }
    return { value, cached: false, shared: false, producerTraceId };
  }
}
