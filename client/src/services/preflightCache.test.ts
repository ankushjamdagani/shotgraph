import { afterEach, expect, it, vi } from 'vitest';
import { cachedPreflight, invalidatePreflight } from './preflightCache';

afterEach(() => {
  invalidatePreflight();
  vi.restoreAllMocks();
});

it('deduplicates a matching in-flight test and caches success for ten minutes', async () => {
  let time = 0;
  vi.spyOn(Date, 'now').mockImplementation(() => time);
  let finish!: () => void;
  const check = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  const first = cachedPreflight('ollama', 'qwen', 'config', check);
  const second = cachedPreflight('ollama', 'qwen', 'config', check);
  await vi.waitFor(() => expect(check).toHaveBeenCalledTimes(1));
  finish();
  await Promise.all([first, second]);
  time = 599_999;
  await cachedPreflight('ollama', 'qwen', 'config', check);
  expect(check).toHaveBeenCalledTimes(1);
  time++;
  const fresh = vi.fn(async () => {});
  await cachedPreflight('ollama', 'qwen', 'config', fresh);
  expect(fresh).toHaveBeenCalledOnce();
});

it('keys on engine, model and config and forgets successes after settings changes or engine failure', async () => {
  const check = vi.fn(async () => {});
  await cachedPreflight('ollama', 'qwen', 'a', check);
  await cachedPreflight('claude-cli', 'qwen', 'a', check);
  await cachedPreflight('ollama', 'gemma', 'a', check);
  await cachedPreflight('ollama', 'qwen', 'b', check);
  expect(check).toHaveBeenCalledTimes(4);
  await expect(cachedPreflight('ollama', 'qwen', 'c', async () => { throw new Error('failed'); })).rejects.toThrow('failed');
  await cachedPreflight('ollama', 'qwen', 'a', check);
  await cachedPreflight('claude-cli', 'qwen', 'a', check);
  expect(check).toHaveBeenCalledTimes(5);
  invalidatePreflight();
  await cachedPreflight('claude-cli', 'qwen', 'a', check);
  expect(check).toHaveBeenCalledTimes(6);
});

it('does not repopulate the cache when an invalidated check completes', async () => {
  let finish!: () => void;
  const check = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  const stale = cachedPreflight('ollama', 'qwen', 'a', check);
  await vi.waitFor(() => expect(check).toHaveBeenCalledTimes(1));
  invalidatePreflight('ollama');
  finish();
  await stale;
  const fresh = vi.fn(async () => {});
  await cachedPreflight('ollama', 'qwen', 'a', fresh);
  expect(fresh).toHaveBeenCalledOnce();
});
