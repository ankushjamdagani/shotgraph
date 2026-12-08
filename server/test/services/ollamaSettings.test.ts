import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { listOllamaModels, resolveOllamaModel, runOllama } from '../../src/runners/ollamaRunner.js';
import { ProcessTimeoutError } from '../../src/runners/base.js';
import { patchProviderPreferences } from '../../src/services/providerPreferences.js';

it('reports installed and loaded tags and uses the saved tag unless the action overrides it', async () => {
  const studio = await mkdtemp(join(tmpdir(), 'shotgraph-ollama-settings-'));
  vi.stubEnv('STUDIO_HOME', studio);
  const request = vi.fn(async (url: string, _options?: RequestInit) => {
    if (url.endsWith('/api/tags')) return Response.json({ models: [{ name: 'custom/story:beta' }, { name: 'other:latest' }] });
    if (url.endsWith('/api/ps')) return Response.json({ models: [{ name: 'other:latest' }] });
    return Response.json({ response: 'test' });
  });
  vi.stubGlobal('fetch', request);
  try {
    expect(await listOllamaModels()).toEqual({ installed: ['custom/story:beta', 'other:latest'], loaded: ['other:latest'] });
    await patchProviderPreferences({ kind: 'ollama', model: 'custom/story:beta' });
    await runOllama('Generate a draft');
    await runOllama('Generate a draft', { model: 'other:latest' });
    expect(request.mock.calls.slice(2).map(([, options]) => JSON.parse(String(options?.body)).model))
      .toEqual(['custom/story:beta', 'other:latest']);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await rm(studio, { recursive: true, force: true });
  }
});

async function withStudio(request: (url: string, options?: RequestInit) => Promise<Response>, run: () => Promise<void>) {
  const studio = await mkdtemp(join(tmpdir(), 'shotgraph-ollama-default-'));
  vi.stubEnv('STUDIO_HOME', studio);
  vi.stubGlobal('fetch', vi.fn(request));
  try { await run(); } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await rm(studio, { recursive: true, force: true });
  }
}

it('uses the default tag only when installed and names installed tags otherwise', async () => {
  await withStudio(async url => url.endsWith('/api/tags') ? Response.json({ models: [{ name: 'qwen3:4b' }] }) : Response.json({ models: [] }), async () => {
    expect(await resolveOllamaModel()).toBe('qwen3:4b');
  });
  await withStudio(async url => url.endsWith('/api/tags') ? Response.json({ models: [{ name: 'qwen3.5:4b' }] }) : Response.json({ models: [] }), async () => {
    await expect(resolveOllamaModel()).rejects.toMatchObject({ code: 'MODEL_NOT_INSTALLED', statusCode: 400, message: expect.stringContaining('installed: qwen3.5:4b') });
    expect(await resolveOllamaModel('qwen3.5:4b')).toBe('qwen3.5:4b');
  });
  await withStudio(async () => { throw new TypeError('fetch failed'); }, async () => {
    expect(await resolveOllamaModel()).toBe('qwen3:4b');
  });
});

it('reports HTTP timeouts as generation timeouts and keeps Ollama error detail', async () => {
  await withStudio((_url, options) => new Promise((_resolve, reject) => options?.signal?.addEventListener('abort', () => reject(options.signal!.reason))), async () => {
    await expect(runOllama('Draft', { model: 'm:1', timeoutMs: 20 })).rejects.toBeInstanceOf(ProcessTimeoutError);
  });
  await withStudio(async () => Response.json({ error: "model 'm:1' not found" }, { status: 404 }), async () => {
    await expect(runOllama('Draft', { model: 'm:1' })).rejects.toThrow("Ollama returned HTTP 404: model 'm:1' not found (model m:1).");
  });
});
