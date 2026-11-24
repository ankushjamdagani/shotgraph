import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { GenerationCache } from '../../src/services/generationCache.js';

test('coalesces exact jobs, persists successes, and separates scopes and effective inputs', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'shotgraph-cache-'));
  try {
    const scope = randomUUID();
    const cache = new GenerationCache(directory);
    const generate = vi.fn(async () => ['a story']);
    const inputs = ['agy', 'Title: NASA'];
    const [first, concurrent] = await Promise.all([
      cache.run(scope, 'story-v1', inputs, generate),
      cache.run(scope, 'story-v1', inputs, generate),
    ]);
    expect(first.cached).toBe(false);
    expect(concurrent.shared).toBe(true);
    expect(concurrent.value).toEqual(first.value);
    const restarted = new GenerationCache(directory);
    expect((await restarted.run(scope, 'story-v1', inputs, generate)).cached).toBe(true);
    expect(generate).toHaveBeenCalledTimes(1);
    await restarted.run(scope, 'story-v1', ['agy', 'Title: Nasa'], generate);
    await restarted.run(randomUUID(), 'story-v1', inputs, generate);
    expect(generate).toHaveBeenCalledTimes(3);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('a failed job can be retried and is never reused as a result', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'shotgraph-cache-'));
  try {
    const cache = new GenerationCache(directory);
    const scope = randomUUID();
    const generate = vi.fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('Provider unavailable'))
      .mockResolvedValueOnce('completed');
    await expect(cache.run(scope, 'mood-v1', 'prompt', generate)).rejects.toThrow('Provider unavailable');
    await expect(cache.run(scope, 'mood-v1', 'prompt', generate)).resolves.toMatchObject({ value: 'completed' });
    expect(generate).toHaveBeenCalledTimes(2);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('fresh generation replaces a cached result and remains recoverable on retry', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'shotgraph-cache-fresh-'));
  try {
    const cache = new GenerationCache(directory), scope = randomUUID();
    await cache.run(scope, 'motion', ['plan', 'first direction'], async () => 'first');
    expect((await cache.run(scope, 'motion', ['plan', 'first direction'], async () => 'second', { fresh: true })).value).toBe('second');
    const unexpected = vi.fn(async () => 'unexpected');
    expect((await new GenerationCache(directory).run(scope, 'motion', ['plan', 'first direction'], unexpected)).value).toBe('second');
    expect(unexpected).not.toHaveBeenCalled();
    expect((await cache.run(scope, 'motion', ['plan', 'different direction'], async () => 'different')).value).toBe('different');
  } finally { await rm(directory, { recursive: true, force: true }); }
});
