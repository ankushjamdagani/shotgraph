import { z } from 'zod';
import type { VoiceCatalogEntry, VoiceProviderAvailability, VoiceProviderCapabilities } from '../domain/voice.js';
import type { VoiceProvider, VoiceSynthesisRequest, VoiceSynthesisResponse } from './voiceProviders.js';
import { VoicePipelineError } from './voiceAudioPipeline.js';

const base = 'https://api.elevenlabs.io';
const voicesPage = z.object({
  voices: z.array(z.object({ voice_id: z.string().min(1), name: z.string().min(1), description: z.string().nullish() })),
  has_more: z.boolean().optional(),
  next_page_token: z.string().nullish(),
});

export class ElevenLabsVoiceProvider implements VoiceProvider {
  readonly id = 'elevenlabs';
  readonly label = 'ElevenLabs';
  readonly defaultModelId = 'eleven_multilingual_v2';
  readonly adapterVersion = 'elevenlabs-tts-v1';
  readonly setupNote = 'Set ELEVENLABS_API_KEY on the Shotgraph server.';
  readonly models = [
    { id: 'eleven_multilingual_v2', label: 'Multilingual v2' },
    { id: 'eleven_flash_v2_5', label: 'Flash v2.5' },
  ];
  readonly capabilities: VoiceProviderCapabilities = {
    direction: false, preview: true, cloning: false, streaming: false, multiSpeaker: false,
    supportedLanguages: ['en-US', 'en-GB', 'es-ES', 'fr-FR', 'de-DE', 'ja-JP', 'hi-IN'],
    maxInputChars: 10000, previewMaxChars: 500,
  };

  async availability(): Promise<VoiceProviderAvailability> {
    return process.env.ELEVENLABS_API_KEY?.trim()
      ? { status: 'ready' }
      : { status: 'missing_credentials', reason: this.setupNote };
  }

  private async request(path: string, options: RequestInit) {
    const key = process.env.ELEVENLABS_API_KEY?.trim();
    if (!key) throw new VoicePipelineError('MISSING_CREDENTIALS', this.setupNote, 503, false);
    const headers = new Headers(options.headers);
    headers.set('xi-api-key', key);
    const response = await fetch(base + path, { ...options, headers, redirect: 'error' });
    if (!response.ok) {
      const message = response.status === 401 || response.status === 403
        ? 'ElevenLabs rejected the configured API key or its permissions.'
        : `ElevenLabs returned HTTP ${response.status}.`;
      throw new VoicePipelineError(response.status === 429 ? 'QUOTA_EXCEEDED' : 'PROVIDER_FAILURE', message, response.status === 429 ? 429 : 502, response.status === 429 || response.status >= 500);
    }
    return response;
  }

  async listVoices(): Promise<VoiceCatalogEntry[]> {
    const signal = AbortSignal.timeout(10000);
    const voices = new Map<string, VoiceCatalogEntry>();
    let next: string | undefined;
    const seenTokens = new Set<string>();
    do {
      const query = new URLSearchParams({ page_size: '100', include_total_count: 'false' });
      if (next) query.set('next_page_token', next);
      const page = voicesPage.parse(await (await this.request('/v2/voices?' + query, { signal })).json());
      for (const voice of page.voices) {
        voices.set(voice.voice_id, { id: voice.voice_id, name: voice.name, ...(voice.description ? { description: voice.description } : {}) });
      }
      next = page.has_more ? page.next_page_token ?? undefined : undefined;
      if (next && seenTokens.has(next)) break;
      if (next) seenTokens.add(next);
    } while (next);
    return [...voices.values()];
  }

  async synthesize(request: VoiceSynthesisRequest, abortSignal: AbortSignal): Promise<VoiceSynthesisResponse> {
    const response = await this.request('/v1/text-to-speech/' + encodeURIComponent(request.voiceId) + '?output_format=mp3_44100_128', {
      method: 'POST',
      signal: AbortSignal.any([abortSignal, AbortSignal.timeout(request.timeoutMs)]),
      headers: { 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      body: JSON.stringify({ text: request.transcript, model_id: request.modelId, language_code: request.language.split('-')[0] }),
    });
    return { audioBytes: Buffer.from(await response.arrayBuffer()), mimeType: 'audio/mpeg', adapterVersion: this.adapterVersion };
  }
}
