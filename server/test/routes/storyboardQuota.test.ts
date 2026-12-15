import { describe, expect, test, vi } from 'vitest';
import { generateFrame, isQuotaError, quotaCooldownMs } from '../../src/services/frameGeneration.js';
import { ImagePipelineError } from '../../src/services/imageMediaPipeline.js';
import type { ImageProvider } from '../../src/services/imageProviders.js';

describe('frame provider quota fallback', () => {
  test('recognises quota failures from each image provider', () => {
    expect(isQuotaError(new ImagePipelineError('QUOTA_EXHAUSTED', 'used up', 429))).toBe(true);
    expect(isQuotaError(new Error('Gemini image request failed (429): You exceeded your current quota'))).toBe(true);
    expect(isQuotaError(new Error('RESOURCE_EXHAUSTED'))).toBe(true);
    expect(isQuotaError(new Error('Headless CLI did not produce a valid image file (…exhausted your capacity on this model.)'))).toBe(true);
  });

  test('does not treat other failures as quota', () => {
    expect(isQuotaError(new ImagePipelineError('INVALID_INPUT', 'Imagen cannot use the image references', 400))).toBe(false);
    expect(isQuotaError(new Error('Headless CLI did not produce a valid image file at the target path.'))).toBe(false);
  });

  test('skips an exhausted provider until its stated reset', () => {
    expect(quotaCooldownMs(new Error('quota is used up (resets in 4h19m5s)'))).toBe(((4 * 60 + 19) * 60 + 5) * 1000);
    expect(quotaCooldownMs(new Error('Your quota will reset after 2m'))).toBe(120_000);
    expect(quotaCooldownMs(new Error('You exceeded your current quota'))).toBe(15 * 60_000);
  });
  test('does not fall back to another provider on quota error and preserves retry-after info', async () => {
    const generate = vi.fn().mockRejectedValue(new Error('Gemini image request failed (429): resets in 2m'));
    const provider: ImageProvider = {
      id: 'gemini',
      label: 'Gemini',
      defaultModelId: 'gemini-2.5-flash-image',
      modelPolicy: 'catalog',
      models: [{ id: 'gemini-2.5-flash-image', label: 'Nano Banana' }],
      capabilities: { textToImage: true, imageToImage: true, multiReference: true, maxVariations: 4, aspectRatios: ['16:9'] },
      availability: async () => ({ status: 'ready' }),
      generate,
    };
    const node = { id: 'n1', stage: 'scene', title: 'S1', prompt: 'Hero', artifacts: {}, shotList: [] } as any;
    const project = {
      id: 'p1', name: 'Film', projectRoot: '/tmp/film', targetDurationSec: 30, aspectRatio: '16:9', fps: 24,
      scenes: [], timelines: {}, nodes: { n1: node }, styleMarkdown: '', styleTokens: {},
    } as any;
    const panel = { id: 'pl1', action: 'Hero walks', duration: 2, notes: '' } as any;

    await expect(generateFrame({
      projectRoot: '/tmp/film',
      project,
      node,
      panel,
      frameOptions: { providerId: 'gemini', modelId: 'gemini-2.5-flash-image', style: 'storyboard_sketch' },
      provider,
    })).rejects.toMatchObject({
      code: 'QUOTA_EXHAUSTED',
      statusCode: 429,
      details: { retryDelaySec: 120 },
    });
    expect(generate).toHaveBeenCalledTimes(1);
  });
});

describe('withProviderSlot', () => {
  test('caps concurrent renders per provider and queues the rest', async () => {
    const { withProviderSlot } = await import('../../src/services/frameGeneration.js');
    let active = 0;
    let peak = 0;
    const render = () => withProviderSlot('antigravity-cli', async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, 5));
      active--;
      return 'ok';
    });
    const results = await Promise.all(Array.from({ length: 6 }, render));
    expect(results).toEqual(Array(6).fill('ok'));
    expect(peak).toBe(2);

    peak = 0;
    await Promise.all(Array.from({ length: 6 }, () => withProviderSlot('chatgpt', async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, 5));
      active--;
    })));
    expect(peak).toBe(4);
  });

  test('frees the slot when a render throws', async () => {
    const { withProviderSlot } = await import('../../src/services/frameGeneration.js');
    await expect(withProviderSlot('gemini', async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    const results = await Promise.all(Array.from({ length: 3 }, () => withProviderSlot('gemini', async () => 1)));
    expect(results).toEqual([1, 1, 1]);
  });
});
