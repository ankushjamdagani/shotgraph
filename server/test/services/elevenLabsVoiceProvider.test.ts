import { afterEach, expect, it, vi } from 'vitest';
import { ElevenLabsVoiceProvider } from '../../src/services/elevenLabsVoiceProvider.js';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('discovers account voices across pages and sends only the transcript to speech synthesis', async () => {
  vi.stubEnv('ELEVENLABS_API_KEY', 'fixture-key');
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json({ voices: [{ voice_id: 'first', name: 'First' }], has_more: true, next_page_token: 'cursor' }))
    .mockResolvedValueOnce(Response.json({ voices: [{ voice_id: 'second', name: 'Second' }], has_more: false }))
    .mockResolvedValueOnce(new Response(Uint8Array.of(73, 68, 51), { headers: { 'Content-Type': 'audio/mpeg' } }));
  vi.stubGlobal('fetch', request);
  const provider = new ElevenLabsVoiceProvider();

  expect(await provider.listVoices()).toEqual([{ id: 'first', name: 'First' }, { id: 'second', name: 'Second' }]);
  expect(request.mock.calls[1][0]).toContain('next_page_token=cursor');
  const audio = await provider.synthesize({
    voiceId: 'second', modelId: 'eleven_multilingual_v2', language: 'hi-IN', transcript: 'नमस्ते',
    compiledDirection: '', mode: 'preview', timeoutMs: 1000,
  }, new AbortController().signal);
  const [url, options] = request.mock.calls[2];
  expect(url).toContain('/v1/text-to-speech/second?');
  expect(options.headers.get('xi-api-key')).toBe('fixture-key');
  expect(JSON.parse(options.body)).toEqual({ text: 'नमस्ते', model_id: 'eleven_multilingual_v2', language_code: 'hi' });
  expect(audio.mimeType).toBe('audio/mpeg');
  expect(audio.audioBytes).toEqual(Buffer.from([73, 68, 51]));
});

it('explains missing or rejected credentials without exposing provider response bodies', async () => {
  vi.stubEnv('ELEVENLABS_API_KEY', '');
  const provider = new ElevenLabsVoiceProvider();
  expect((await provider.availability()).status).toBe('missing_credentials');
  await expect(provider.listVoices()).rejects.toThrow('Set ELEVENLABS_API_KEY');

  vi.stubEnv('ELEVENLABS_API_KEY', 'fixture-key');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('private provider response', { status: 401 })));
  await expect(provider.listVoices()).rejects.toThrow('ElevenLabs rejected the configured API key or its permissions.');
});
