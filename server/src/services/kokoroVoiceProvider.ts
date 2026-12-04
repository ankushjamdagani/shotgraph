import { z } from 'zod';
import type { VoiceProviderAvailability, VoiceProviderCapabilities } from '../domain/voice.js';
import type { VoiceProvider, VoiceSynthesisRequest } from './voiceProviders.js';
import { VoicePipelineError } from './voiceAudioPipeline.js';
import { localRuntimeOrigin, runtimeSignal } from './localRuntime.js';

const setup = 'Start Kokoro-FastAPI on loopback port 8880 or configure STUDIO_KOKORO_URL.';
const catalog = z.object({ voices: z.array(z.union([z.string(), z.object({ id: z.string(), name: z.string() })])) });
const languageByPrefix: Record<string, string> = {
  a: 'en-US', b: 'en-GB', e: 'es-ES', f: 'fr-FR', h: 'hi-IN', j: 'ja-JP', i: 'it-IT', p: 'pt-BR', z: 'zh-CN',
};

export class KokoroVoiceProvider implements VoiceProvider {
  readonly id = 'kokoro';
  readonly label = 'Kokoro · Local';
  readonly defaultModelId = 'kokoro';
  readonly adapterVersion = 'kokoro-fastapi-v1';
  readonly setupNote = setup;
  readonly models = [{ id: 'kokoro', label: 'Kokoro 82M' }];
  readonly capabilities: VoiceProviderCapabilities = {
    direction: false, preview: true, cloning: false, streaming: false, multiSpeaker: false,
    supportedLanguages: Object.values(languageByPrefix), maxInputChars: 5000, previewMaxChars: 500,
  };

  private async request(path: string, options: RequestInit) {
    let response: Response;
    try {
      const origin = localRuntimeOrigin(process.env.STUDIO_KOKORO_URL, 'http://127.0.0.1:8880');
      response = await fetch(origin + path, { ...options, redirect: 'error' });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      throw new VoicePipelineError('PROVIDER_FAILURE', setup, 503, true);
    }
    if (!response.ok) throw new VoicePipelineError('PROVIDER_FAILURE', `Kokoro returned HTTP ${response.status}.`, 502, response.status >= 500);
    return response;
  }

  async availability(): Promise<VoiceProviderAvailability> {
    const ready = await this.request('/v1/models', { signal: runtimeSignal(1200) }).then(async response => {
      const result = await response.json();
      return Array.isArray(result.data) && result.data.some((model: { id?: string }) => model?.id === this.defaultModelId);
    }).catch(() => false);
    return ready ? { status: 'ready' } : { status: 'unavailable', reason: setup };
  }

  async listVoices() {
    const response = await this.request('/v1/audio/voices', { signal: runtimeSignal(5000) });
    return catalog.parse(await response.json()).voices.map(voice => {
      const entry = typeof voice === 'string' ? { id: voice, name: voice } : voice;
      const language = languageByPrefix[entry.id[0]];
      return { ...entry, ...(language && { languages: [language] }) };
    });
  }

  async synthesize(request: VoiceSynthesisRequest, signal: AbortSignal) {
    const response = await this.request('/v1/audio/speech', {
      method: 'POST', signal: runtimeSignal(request.timeoutMs, signal),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'kokoro', input: request.transcript, voice: request.voiceId, response_format: 'wav' }),
    });
    return { audioBytes: Buffer.from(await response.arrayBuffer()), mimeType: 'audio/wav', adapterVersion: this.adapterVersion };
  }
}
