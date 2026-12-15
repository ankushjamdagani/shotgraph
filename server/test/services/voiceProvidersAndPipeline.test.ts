import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  GeminiVoiceProvider,
  buildGeminiSpeechPrompt,
  redactProviderSecrets,
  resolveGeminiDefaultModel,
} from '../../src/services/geminiVoiceProvider.js';
import {
  normalizeAndWriteVoiceAudio,
  parseAudioMimeType,
} from '../../src/services/voiceAudioPipeline.js';
import {
  VoiceProviderRegistry,
  createDeterministicTestVoiceProvider,
  createProductionVoiceRegistry,
  createRuntimeVoiceRegistry,
} from '../../src/services/voiceProviders.js';
import { probeMedia } from '../../src/services/mediaService.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function makeTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'voice-pipe-'));
  tempDirs.push(dir);
  return dir;
}

describe('Voice provider registry (T03) and Gemini + normalization pipeline (T04)', () => {
  it('rejects unknown providers/models/unsupported controls and does not expose fake providers in production', async () => {
    const prod = createProductionVoiceRegistry();
    const descriptors = await prod.listDescriptors();
    expect(descriptors.map((d) => d.id)).toEqual(['gemini', 'elevenlabs', 'kokoro', 'system']);
    expect(descriptors[0].capabilities.cloning).toBe(false);
    expect(descriptors[0].capabilities.streaming).toBe(false);
    expect(descriptors[0].capabilities.multiSpeaker).toBe(false);
    expect(() => prod.get('unregistered-voice')).toThrow(/Unknown voice provider/);

    const noDirectionRegistry = new VoiceProviderRegistry([
      createDeterministicTestVoiceProvider({ id: 'plain-tts', supportsDirection: false }),
    ]);
    await expect(
      noDirectionRegistry.validateSettings({
        providerId: 'plain-tts',
        modelId: 'test-tts-v1',
        voiceId: 'Kore',
        language: 'en-US',
        deliveryPreset: 'warm',
        directionText: '',
      }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_CONTROL' });

    await expect(
      noDirectionRegistry.validateSettings({
        providerId: 'plain-tts',
        modelId: 'unlisted-model',
        voiceId: 'Kore',
        language: 'en-US',
        deliveryPreset: 'neutral',
        directionText: '',
      }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_MODEL' });
  });

  it('reports missing_credentials without making billable requests and redacts keys in errors', async () => {
    let fetchCalled = false;
    const provider = new GeminiVoiceProvider({
      apiKey: () => undefined,
      fetchFn: (async () => {
        fetchCalled = true;
        return new Response('{}');
      }) as typeof fetch,
    });
    expect(await provider.availability()).toMatchObject({ status: 'missing_credentials' });
    expect(fetchCalled).toBe(false);

    const leaked = redactProviderSecrets(
      'Request failed for https://example.com?key=AIzaSyDummySecretValue1234567890 with x-goog-api-key:AIzaSyDummySecretValue1234567890',
    );
    expect(leaked).not.toContain('AIzaSyDummySecretValue1234567890');
  });

  it('parses a valid Gemini PCM fixture, normalizes to mono WAV, and rejects malformed responses', async () => {
    const dir = await makeTempDir();

    // Generate 0.4s 24kHz mono PCM fixture
    const sampleRate = 24000;
    const samples = Math.floor(sampleRate * 0.4);
    const pcm = Buffer.alloc(samples * 2);
    for (let i = 0; i < samples; i++) {
      pcm.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 330 * i) / sampleRate) * 10000), i * 2);
    }

    let capturedBody: any;
    let capturedHeaders: Record<string, string> = {};
    const provider = new GeminiVoiceProvider({
      apiKey: () => 'AIzaFakeTestKeyForUnitTestOnly12345',
      fetchFn: (async (_url, init) => {
        capturedBody = JSON.parse(String(init?.body ?? '{}'));
        capturedHeaders = (init?.headers as Record<string, string>) ?? {};
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'STOP',
                content: {
                  parts: [
                    {
                      inlineData: {
                        mimeType: 'audio/L16;codec=pcm;rate=24000',
                        data: pcm.toString('base64'),
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }) as typeof fetch,
    });

    const synth = await provider.synthesize(
      {
        transcript: 'Exact narration line.',
        compiledDirection: 'Speak warmly.',
        modelId: 'gemini-2.5-flash-preview-tts',
        voiceId: 'Kore',
        language: 'en-US',
        mode: 'full',
        timeoutMs: 10000,
      },
      new AbortController().signal,
    );

    expect(capturedHeaders['x-goog-api-key']).toBe('AIzaFakeTestKeyForUnitTestOnly12345');
    expect(capturedBody.generationConfig.responseModalities).toEqual(['AUDIO']);
    expect(capturedBody.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe('Kore');
    expect(buildGeminiSpeechPrompt('Exact narration line.', 'Speak warmly.')).toContain('Speak warmly.');

    const normalized = await normalizeAndWriteVoiceAudio({
      projectRoot: dir,
      targetRelPath: 'assets/voice/takes/take_01.wav',
      audioBytes: synth.audioBytes,
      mimeType: synth.mimeType,
      sampleRate: synth.sampleRate,
      channels: synth.channels,
    });

    expect(normalized.sampleRate).toBe(24000);
    expect(normalized.channels).toBe(1);
    expect(normalized.durationSec).toBeGreaterThan(0.35);
    expect(normalized.contentHash).toMatch(/^[a-f0-9]{64}$/);
    const probed = await probeMedia(normalized.audioAbsPath);
    expect(probed.hasAudio).toBe(true);
    expect(await fs.readdir(path.join(dir, '.studio/voice-tmp'))).toEqual([]);

    // Malformed / safety / quota responses map to explicit error codes
    const errorCase = async (status: number, json: unknown) => {
      const errProvider = new GeminiVoiceProvider({
        apiKey: () => 'AIzaFakeTestKeyForUnitTestOnly12345',
        fetchFn: (async () =>
          new Response(JSON.stringify(json), {
            status,
            headers: { 'Content-Type': 'application/json' },
          })) as typeof fetch,
      });
      return errProvider.synthesize(
        {
          transcript: 'Test.',
          compiledDirection: '',
          modelId: 'gemini-2.5-flash-preview-tts',
          voiceId: 'Kore',
          language: 'en-US',
          mode: 'full',
          timeoutMs: 10000,
        },
        new AbortController().signal,
      );
    };

    await expect(errorCase(429, { error: { message: 'Quota exceeded' } })).rejects.toMatchObject({
      code: 'QUOTA_EXCEEDED',
    });
    await expect(
      errorCase(200, { candidates: [{ finishReason: 'SAFETY' }] }),
    ).rejects.toMatchObject({ code: 'SAFETY_REJECTED' });
    await expect(
      errorCase(200, {
        candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;rate=24000', data: 'not!base64' } }] } }],
      }),
    ).rejects.toMatchObject({ code: 'INVALID_AUDIO' });
    await expect(
      errorCase(200, { candidates: [{ content: { parts: [{ text: 'no audio' }] } }] }),
    ).rejects.toMatchObject({ code: 'INVALID_AUDIO' });
  });

  it('normalizes container MP3/WAV audio into mono pcm_s16le WAV cleanly', async () => {
    const dir = await makeTempDir();
    const mp3Path = path.join(dir, 'source.mp3');
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:sample_rate=44100:duration=0.3',
      '-ac',
      '2',
      mp3Path,
    ]);
    const mp3Bytes = await fs.readFile(mp3Path);

    const normalized = await normalizeAndWriteVoiceAudio({
      projectRoot: dir,
      targetRelPath: 'assets/voice/takes/take_mp3.wav',
      audioBytes: mp3Bytes,
      mimeType: 'audio/mpeg',
    });

    expect(normalized.sampleRate).toBe(44100);
    expect(normalized.channels).toBe(1);
    expect(normalized.durationSec).toBeGreaterThan(0.25);
  });

  it('requires explicit valid sampleRate and channels in raw PCM pipeline while preserving Gemini boundary defaults', async () => {
    expect(() => parseAudioMimeType('audio/L16')).toThrow(/missing an explicit sample rate/);
    expect(() => parseAudioMimeType('audio/L16;rate=24000')).toThrow(/missing an explicit channel count/);
    expect(() => parseAudioMimeType('audio/pcm;channels=1')).toThrow(/missing an explicit sample rate/);
    expect(() => parseAudioMimeType('audio/L16;rate=0;channels=1')).toThrow(/Out-of-range audio sample rate/);
    expect(() => parseAudioMimeType('audio/L16;rate=abc;channels=1')).toThrow(/Invalid audio sample rate/);
    expect(() => parseAudioMimeType('audio/L16;rate=24000;channels=0')).toThrow(/Out-of-range audio channel count/);
    expect(() => parseAudioMimeType('audio/L16;rate=24000;channels=9')).toThrow(/Out-of-range audio channel count/);
    expect(() => parseAudioMimeType('audio/L16;rate=24000;channels=1', 48000, 1)).toThrow(/Conflicting audio sample rate/);
    expect(parseAudioMimeType('audio/L16;codec=pcm;rate=24000;channels=1')).toEqual({
      kind: 'raw_pcm',
      baseMime: 'audio/l16',
      sampleRate: 24000,
      channels: 1,
    });

    const pcm = Buffer.alloc(24000 * 0.2 * 2);
    const badRateProvider = new GeminiVoiceProvider({
      apiKey: () => 'AIzaFakeTestKeyForUnitTestOnly12345',
      fetchFn: (async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'STOP',
                content: {
                  parts: [{ inlineData: { mimeType: 'audio/L16;rate=0', data: pcm.toString('base64') } }],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )) as typeof fetch,
    });
    await expect(
      badRateProvider.synthesize(
        {
          transcript: 'Hello.',
          compiledDirection: '',
          modelId: 'gemini-2.5-flash-preview-tts',
          voiceId: 'Kore',
          language: 'en-US',
          mode: 'full',
          timeoutMs: 10000,
        },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: 'INVALID_AUDIO' });

    const bareGeminiL16 = new GeminiVoiceProvider({
      apiKey: () => 'AIzaFakeTestKeyForUnitTestOnly12345',
      fetchFn: (async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'STOP',
                content: {
                  parts: [{ inlineData: { mimeType: 'audio/L16', data: pcm.toString('base64') } }],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )) as typeof fetch,
    });
    const synth = await bareGeminiL16.synthesize(
      {
        transcript: 'Hello.',
        compiledDirection: '',
        modelId: 'gemini-2.5-flash-preview-tts',
        voiceId: 'Kore',
        language: 'en-US',
        mode: 'full',
        timeoutMs: 10000,
      },
      new AbortController().signal,
    );
    expect(synth.sampleRate).toBe(24000);
    expect(synth.channels).toBe(1);
  });

  it('ignores production endpoint overrides, gates paid models behind explicit opt-in, and locks E2E mock injection', async () => {
    const prevBase = process.env.STUDIO_GEMINI_TTS_BASE_URL;
    const prevModel = process.env.STUDIO_VOICE_GEMINI_MODEL;
    const prevPaid = process.env.STUDIO_VOICE_ALLOW_PAID_MODELS;
    const prevMock = process.env.STUDIO_VOICE_E2E_MOCK;
    const prevMockUrl = process.env.STUDIO_VOICE_E2E_MOCK_URL;
    const prevNodeEnv = process.env.NODE_ENV;
    try {
      process.env.STUDIO_GEMINI_TTS_BASE_URL = 'https://evil.example.test/v1';
      let requestedUrl = '';
      const prodProvider = new GeminiVoiceProvider({
        apiKey: () => 'AIzaFakeTestKeyForUnitTestOnly12345',
        fetchFn: (async (url) => {
          requestedUrl = String(url);
          return new Response(JSON.stringify({ error: { message: 'stop' } }), { status: 400 });
        }) as typeof fetch,
      });
      await expect(
        prodProvider.synthesize(
          {
            transcript: 'Hi.',
            compiledDirection: '',
            modelId: 'gemini-2.5-flash-preview-tts',
            voiceId: 'Kore',
            language: 'en-US',
            mode: 'full',
            timeoutMs: 5000,
          },
          new AbortController().signal,
        ),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
      expect(requestedUrl).toMatch(/^https:\/\/generativelanguage\.googleapis\.com\/v1beta\//);

      // Paid model is excluded from default allowlist and rejected if configured without opt-in
      expect(prodProvider.models.map((m) => m.id)).toEqual(['gemini-2.5-flash-preview-tts']);
      process.env.STUDIO_VOICE_GEMINI_MODEL = 'gemini-2.5-pro-preview-tts';
      delete process.env.STUDIO_VOICE_ALLOW_PAID_MODELS;
      expect(() => resolveGeminiDefaultModel()).toThrow(/allowlist/i);
      expect(await prodProvider.availability()).toMatchObject({ status: 'unavailable' });

      await expect(
        prodProvider.synthesize(
          {
            transcript: 'Hi.',
            compiledDirection: '',
            modelId: 'gemini-2.5-pro-preview-tts',
            voiceId: 'Kore',
            language: 'en-US',
            mode: 'full',
            timeoutMs: 5000,
          },
          new AbortController().signal,
        ),
      ).rejects.toMatchObject({ code: 'UNSUPPORTED_MODEL' });

      process.env.STUDIO_VOICE_ALLOW_PAID_MODELS = '1';
      expect(resolveGeminiDefaultModel()).toBe('gemini-2.5-pro-preview-tts');
      expect(prodProvider.models.map((m) => m.id)).toContain('gemini-2.5-pro-preview-tts');

      // Runtime mock gate refuses production and non-loopback URLs
      process.env.STUDIO_VOICE_E2E_MOCK = '1';
      process.env.STUDIO_VOICE_E2E_MOCK_URL = 'https://remote.example.com';
      expect(() => createRuntimeVoiceRegistry()).toThrow(/127\.0\.0\.1|localhost/);
      process.env.STUDIO_VOICE_E2E_MOCK_URL = 'http://127.0.0.1:3199';
      process.env.NODE_ENV = 'production';
      expect(() => createRuntimeVoiceRegistry()).toThrow(/NODE_ENV=production/);
    } finally {
      if (prevBase === undefined) delete process.env.STUDIO_GEMINI_TTS_BASE_URL;
      else process.env.STUDIO_GEMINI_TTS_BASE_URL = prevBase;
      if (prevModel === undefined) delete process.env.STUDIO_VOICE_GEMINI_MODEL;
      else process.env.STUDIO_VOICE_GEMINI_MODEL = prevModel;
      if (prevPaid === undefined) delete process.env.STUDIO_VOICE_ALLOW_PAID_MODELS;
      else process.env.STUDIO_VOICE_ALLOW_PAID_MODELS = prevPaid;
      if (prevMock === undefined) delete process.env.STUDIO_VOICE_E2E_MOCK;
      else process.env.STUDIO_VOICE_E2E_MOCK = prevMock;
      if (prevMockUrl === undefined) delete process.env.STUDIO_VOICE_E2E_MOCK_URL;
      else process.env.STUDIO_VOICE_E2E_MOCK_URL = prevMockUrl;
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
    }
  });
});
