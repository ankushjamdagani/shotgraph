import { describe, expect, it } from 'vitest';
import { priceFor } from '../../src/observability/pricing.js';

describe('priceFor classification', () => {
  const subscription: Array<['llm' | 'image' | 'voice', string]> = [
    ['llm', 'codex-cli'], ['llm', 'claude-cli'], ['llm', 'antigravity-cli'],
    ['image', 'antigravity-cli'], ['image', 'chatgpt'],
  ];
  it.each(subscription)('%s/%s is subscription for any model', (kind, provider) => {
    expect(priceFor(kind, provider, 'whatever')).toEqual({ billing: 'subscription' });
    expect(priceFor(kind, provider)).toEqual({ billing: 'subscription' });
  });

  const local: Array<['llm' | 'image' | 'voice', string]> = [
    ['llm', 'ollama'], ['image', 'comfyui'], ['image', 'bonsai'], ['image', 'klein'], ['voice', 'kokoro'],
  ];
  it.each(local)('%s/%s is local', (kind, provider) => {
    expect(priceFor(kind, provider, 'any')).toEqual({ billing: 'local' });
  });

  const unpriced: Array<['llm' | 'image' | 'voice', string | undefined, string | undefined]> = [
    ['image', 'gemini', 'imagen-3.0-generate-002'],
    ['image', 'gemini', 'gemini-2.5-flash-image'],
    ['image', 'external', 'midjourney'],
    ['voice', 'elevenlabs', 'eleven_multilingual_v2'],
    ['voice', 'elevenlabs', 'eleven_flash_v2_5'],
    ['voice', 'gemini', 'gemini-2.5-flash-preview-tts'],
    ['voice', 'gemini', 'some-unlisted-tts'],
    ['llm', 'unknown-engine', 'm'],
    ['llm', undefined, undefined],
  ];
  it.each(unpriced)('%s/%s/%s has no price', (kind, provider, model) => {
    expect(priceFor(kind, provider, model)).toBeUndefined();
  });
});

describe('priceFor dollar table', () => {
  it('prices gemini-2.5-pro-preview-tts per verified rates', () => {
    expect(priceFor('voice', 'gemini', 'gemini-2.5-pro-preview-tts')).toEqual({
      billing: 'tokens', inputPerMTokUsd: 1, outputPerMTokUsd: 20, asOf: '2026-12-09',
      source: 'https://ai.google.dev/gemini-api/docs/pricing',
    });
  });
  it('does not price the same model id under another kind', () => {
    expect(priceFor('image', 'gemini', 'gemini-2.5-pro-preview-tts')).toBeUndefined();
  });
});
