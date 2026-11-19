import { afterEach, expect, test, vi } from 'vitest';
import { ComfyClient } from '../../src/services/comfyClient.js';

afterEach(() => vi.unstubAllGlobals());

test('limits the ComfyUI connection to plain loopback origins', () => {
  for (const url of ['http://example.com', 'https://127.0.0.1', 'http://user@127.0.0.1', 'http://127.0.0.1/path']) {
    expect(() => new ComfyClient(url)).toThrow();
  }
  expect(() => new ComfyClient('http://[::1]:8188')).not.toThrow();
});

test('submits once, disables redirects, and validates the returned prompt id', async () => {
  const promptId = '10d88d0f-4a0e-493a-bce5-bf88673bcae5';
  const fetch = vi.fn().mockResolvedValue(Response.json({ prompt_id: promptId }));
  vi.stubGlobal('fetch', fetch);
  const client = new ComfyClient();
  await expect(client.submit({ '1': { class_type: 'SaveImage' } }, 'studio')).resolves.toBe(promptId);
  expect(fetch).toHaveBeenCalledExactlyOnceWith('http://127.0.0.1:8188/prompt', expect.objectContaining({
    method: 'POST',
    redirect: 'error',
  }));
});

test('rejects unsafe output filenames and folders before fetching', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const client = new ComfyClient();
  await expect(client.view({ filename: 'dir/clip.mp4', subfolder: '', type: 'output' })).rejects.toThrow();
  await expect(client.view({ filename: 'clip.mp4', subfolder: 'dir/../other', type: 'output' })).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});
