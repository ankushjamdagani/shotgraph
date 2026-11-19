import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { connectComfyProvider, getAIProviders } from '../../src/services/aiProviders.js';
import { managedComfyStatus, runManagedComfy } from '../../src/services/managedComfy.js';

test('preserves broken settings until a replacement connection is verified', async () => {
  const root = await mkdtemp(join(tmpdir(), 'shotgraph-providers-'));
  vi.stubEnv('STUDIO_HOME', root);
  vi.stubEnv('STUDIO_COMFYUI_URL', undefined);
  try {
    const settingsPath = join(root, 'ai-providers.json');
    const replacement = 'http://127.0.0.1:8190';
    const broken = '{"comfyEndpoint":';
    await writeFile(settingsPath, broken);
    expect(await getAIProviders()).toMatchObject({
      comfyEndpoint: 'http://127.0.0.1:8188',
      warning: expect.any(String),
    });

    const fetch = vi.fn().mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json({ SaveImage: {} }));
    vi.stubGlobal('fetch', fetch);
    await expect(connectComfyProvider(replacement)).rejects.toThrow('did not return any installed nodes');
    expect(await readFile(settingsPath, 'utf8')).toBe(broken);
    await connectComfyProvider(replacement);
    expect(await getAIProviders()).toEqual({ comfyEndpoint: replacement, managedByEnvironment: false });
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
});

test.skipIf(process.platform !== 'darwin' || process.arch !== 'arm64')(
  'reports an occupied install directory before staging a download',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'shotgraph-runtime-'));
    vi.stubEnv('STUDIO_HOME', root);
    vi.stubEnv('STUDIO_COMFYUI_URL', undefined);
    try {
      const { directory } = await managedComfyStatus();
      await mkdir(directory, { recursive: true });
      const existingFile = join(directory, 'keep.txt');
      await writeFile(existingFile, 'existing content');

      runManagedComfy('install');
      await vi.waitFor(async () => {
        expect(await managedComfyStatus()).toMatchObject({
          phase: 'failed',
          failure: expect.stringContaining(directory),
        });
      });
      expect(await readdir(join(root, 'providers'))).toHaveLength(1);
      expect(await readFile(existingFile, 'utf8')).toBe('existing content');
    } finally {
      vi.unstubAllEnvs();
      await rm(root, { recursive: true, force: true });
    }
  },
);
