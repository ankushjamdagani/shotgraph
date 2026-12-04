import { access, chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { executeProcess } from '../../src/runners/base.js';
import { createLocalImageProviders } from '../../src/services/localImageProviders.js';
import { KokoroVoiceProvider } from '../../src/services/kokoroVoiceProvider.js';

vi.mock('../../src/runners/base.js', () => ({ executeProcess: vi.fn() }));
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
const fixture = { projectRoot: '/tmp', assetId: 'asset', prompt: 'A shot in the rain', aspectRatio: '16:9', seed: 42 };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

it('requests the binary MLX backend and renders a bounded text preview', async () => {
  const [bonsai] = createLocalImageProviders();
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response(png));
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(bonsai, 'availability').mockImplementationOnce(async () => {
    // Availability depends on the host CPU. Exercise the generation request independently.
    return { status: 'ready' };
  });
  const image = await bonsai.generate({ ...fixture, modelId: 'bonsai-4b' }, new AbortController().signal);
  expect(image.images[0]).toMatchObject({ mimeType: 'image/png', seed: 42 });
  const [url, options] = fetchMock.mock.calls[0];
  expect(url).toBe('http://127.0.0.1:8000/generate');
  expect(JSON.parse(options.body)).toEqual({ backend: 'bonsai-binary-mlx', prompt: fixture.prompt, width: 512, height: 288, steps: 4, seed: 42 });
  await expect(bonsai.generate({ ...fixture, modelId: 'bonsai-4b', referenceImagePaths: ['ref.png'] }, new AbortController().signal)).rejects.toThrow('text prompts only');
});

it('invokes Klein in 4-bit mode using a temporary output file and cleans up the file', async () => {
  const fixtureDir = await mkdtemp(join(tmpdir(), 'shotgraph-mflux-test-'));
  const executable = join(fixtureDir, 'mflux-generate-flux2');
  try {
    await writeFile(executable, '#!/bin/sh\n');
    await chmod(executable, 0o700);
    vi.stubEnv('STUDIO_MFLUX_BIN', executable);
    vi.mocked(executeProcess).mockImplementationOnce(async (_command, args) => {
      await writeFile(args[args.indexOf('--output') + 1], png);
      return { exitCode: 0, stdout: '', stderr: '', durationMs: 1 };
    });
    const [, klein] = createLocalImageProviders();
    vi.spyOn(klein, 'availability').mockResolvedValueOnce({ status: 'ready' });
    await expect(klein.generate({ ...fixture, modelId: 'klein-4b' }, new AbortController().signal)).resolves.toMatchObject({ providerId: 'klein' });
    const [command, args] = vi.mocked(executeProcess).mock.calls[0];
    expect(command).toBe(executable);
    expect(args.slice(0, 6)).toEqual(['--model', 'flux2-klein-4b', '--quantize', '4', '--steps', '4']);
    await expect(access(args[args.indexOf('--output') + 1])).rejects.toMatchObject({ code: 'ENOENT' });
  } finally {
    await rm(fixtureDir, { recursive: true, force: true });
  }
});

it('reads Kokoro voice metadata and requests WAV through the local speech endpoint', async () => {
  const provider = new KokoroVoiceProvider();
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json({ data: [{ id: 'kokoro' }] }))
    .mockResolvedValueOnce(Response.json({ voices: [{ id: 'hf_alpha', name: 'Alpha' }] }))
    .mockResolvedValueOnce(new Response(new Uint8Array([82, 73, 70, 70])));
  vi.stubGlobal('fetch', fetchMock);
  expect(await provider.availability()).toEqual({ status: 'ready' });
  expect(await provider.listVoices()).toEqual([{ id: 'hf_alpha', name: 'Alpha', languages: ['hi-IN'] }]);
  const speech = await provider.synthesize({
    modelId: 'kokoro', voiceId: 'hf_alpha', transcript: 'नमस्ते', language: 'hi-IN',
    compiledDirection: '', mode: 'preview', timeoutMs: 1000,
  }, new AbortController().signal);
  expect(speech.mimeType).toBe('audio/wav');
  expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({
    model: 'kokoro', input: 'नमस्ते', voice: 'hf_alpha', response_format: 'wav',
  });
});
