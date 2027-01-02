import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { detectImageFormat, persistAssetImage, readImageDimensions } from '../../src/services/imageMediaPipeline.js';
import { ComfyImageProvider, GeminiImageProvider, HeadlessCliImageProvider, createRuntimeImageRegistry, resolveModelForProvider } from '../../src/services/imageProviders.js';

// Minimal valid 1x1 PNG header + IHDR
function makeFakePng(width = 64, height = 96): Buffer {
  const buf = Buffer.alloc(32, 0);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

describe('imageMediaPipeline & imageProviders', () => {
  const temps: string[] = [];
  afterEach(async () => {
    for (const dir of temps) await rm(dir, { recursive: true, force: true });
    temps.length = 0;
  });

  it('detects PNG format and dimensions and persists safely under assets/entities/', async () => {
    const root = await mkdtemp(join(tmpdir(), 'img-pipe-'));
    temps.push(root);
    const bytes = makeFakePng(512, 768);
    expect(detectImageFormat(bytes)).toEqual({ ext: 'png', mimeType: 'image/png' });
    expect(readImageDimensions(bytes, 'png')).toEqual({ width: 512, height: 768 });

    const record = await persistAssetImage({
      projectRoot: root,
      assetId: 'node_asset_1',
      variantId: 'var_1',
      bytes,
      source: 'imported',
    });
    expect(record.mediaUrl).toMatch(/^assets\/library\/node_asset_1\/var_1_med_.*\.png$/);
    expect(record.width).toBe(512);
    expect(record.height).toBe(768);
    expect(record.contentHash).toHaveLength(64);
  });

  it('rejects non-image bytes', async () => {
    const root = await mkdtemp(join(tmpdir(), 'img-pipe-'));
    temps.push(root);
    await expect(
      persistAssetImage({
        projectRoot: root,
        assetId: 'node_asset_1',
        bytes: Buffer.from('not an image'),
        source: 'imported',
      }),
    ).rejects.toThrow(/valid PNG, JPEG, or WebP/i);
  });

  it('validates catalog models, accepts open CLI models, and keeps workflow IDs separate', () => {
    const comfy = new ComfyImageProvider();
    const gemini = new GeminiImageProvider();
    const cli = new HeadlessCliImageProvider();
    expect(resolveModelForProvider(comfy, 'default', 'explicit')).toBe('default');
    expect(() => resolveModelForProvider(comfy, gemini.defaultModelId, 'explicit')).toThrow(/not supported/);
    expect(() => resolveModelForProvider(comfy, 'my-workflow-id', 'explicit')).toThrow(/not supported/);
    expect(resolveModelForProvider(comfy, gemini.defaultModelId, 'inherited', gemini.id)).toBe('default');
    expect(resolveModelForProvider(cli, 'new-cli-model', 'explicit')).toBe('new-cli-model');
    expect(resolveModelForProvider(gemini, gemini.defaultModelId, 'explicit')).toBe(gemini.defaultModelId);
    expect(() => resolveModelForProvider(gemini, 'new-cli-model', 'explicit')).toThrow(/not supported/);
  });

  it('takes an image a CLI saved elsewhere, but neither its reference nor a file outside its folders', async () => {
    const root = await mkdtemp(join(tmpdir(), 'img-cli-'));
    const outside = await mkdtemp(join(process.cwd(), '.tmp-img-'));
    temps.push(root, outside);
    await mkdir(join(root, 'assets'));
    await writeFile(join(root, 'assets/reference.png'), makeFakePng(1, 1));
    await writeFile(join(root, 'drawn.png'), makeFakePng(7, 9));
    await writeFile(join(outside, 'private.png'), makeFakePng(3, 3));
    const draw = (text: string) => new HeadlessCliImageProvider('cli', 'CLI', async () => ({ text }))
      .generate({ projectRoot: root, assetId: 'a', prompt: 'p', referenceImagePaths: ['assets/reference.png'] } as never, new AbortController().signal);
    const { images } = await draw(`Saved ${join(root, 'drawn.png')} after ${join(root, 'assets/reference.png')} and ${join(outside, 'private.png')}`);
    expect(readImageDimensions(images[0].bytes, 'png')).toEqual({ width: 7, height: 9 });
    await expect(draw(`Saved ${join(outside, 'private.png')}`)).rejects.toThrow();
  });

  it('lists runtime image providers with availability without throwing', async () => {
    const registry = createRuntimeImageRegistry();
    const descriptors = await registry.listDescriptors();
    expect(descriptors.map((d) => d.id)).toEqual(['bonsai', 'klein', 'comfyui', 'gemini', 'antigravity-cli', 'chatgpt', 'external']);
  });
});
