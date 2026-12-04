import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { listOllamaModels, runOllama } from '../../src/runners/ollamaRunner.js';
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
