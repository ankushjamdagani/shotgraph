import { SystemVoiceProvider } from './systemVoiceProvider.js';
import {
  type VoiceCatalogEntry,
  type VoiceJobMode,
  type VoiceProviderAvailability,
  type VoiceProviderCapabilities,
  type VoiceProviderDescriptor,
  type VoiceSettings,
  compileVoiceDirection,
} from '../domain/voice.js';
import {
  GEMINI_API_ENDPOINT_BASE,
  GeminiVoiceProvider,
  resolveGeminiTimeoutMs,
} from './geminiVoiceProvider.js';
import { KokoroVoiceProvider } from './kokoroVoiceProvider.js';
import { ElevenLabsVoiceProvider } from './elevenLabsVoiceProvider.js';
import { VoicePipelineError } from './voiceAudioPipeline.js';

export interface VoiceSynthesisRequest {
  transcript: string;
  compiledDirection: string;
  modelId: string;
  voiceId: string;
  language: string;
  mode: VoiceJobMode;
  timeoutMs: number;
}

export interface VoiceSynthesisResponse {
  audioBytes: Buffer;
  mimeType: string;
  sampleRate?: number;
  channels?: number;
  adapterVersion: string;
}

export interface VoiceProvider {
  readonly id: string;
  readonly label: string;
  readonly defaultModelId: string;
  readonly adapterVersion: string;
  readonly models: ReadonlyArray<{
    id: string;
    label: string;
    freeTierEligible?: boolean;
    note?: string;
  }>;
  readonly capabilities: VoiceProviderCapabilities;
  readonly setupNote?: string;
  availability(): Promise<VoiceProviderAvailability>;
  listVoices(modelId: string): Promise<VoiceCatalogEntry[]>;
  synthesize(
    request: VoiceSynthesisRequest,
    abortSignal: AbortSignal,
  ): Promise<VoiceSynthesisResponse>;
}

export class VoiceProviderRegistry {
  private readonly providers = new Map<string, VoiceProvider>();

  constructor(initialProviders: VoiceProvider[] = []) {
    for (const provider of initialProviders) {
      this.register(provider);
    }
  }

  register(provider: VoiceProvider): void {
    this.providers.set(provider.id, provider);
  }

  has(providerId: string) {
    return this.providers.has(providerId);
  }

  get(providerId: string): VoiceProvider {
    const provider = this.providers.get(providerId);
    if (!provider) {
      throw new VoicePipelineError(
        'UNSUPPORTED_PROVIDER',
        `Unknown voice provider: ${providerId}.`,
        400,
        false,
      );
    }
    return provider;
  }

  async listDescriptors(): Promise<VoiceProviderDescriptor[]> {
    const descriptors: VoiceProviderDescriptor[] = [];
    for (const provider of this.providers.values()) {
      const availability = await provider.availability();
      descriptors.push({
        id: provider.id,
        label: provider.label,
        defaultModelId: provider.defaultModelId,
        models: [...provider.models],
        capabilities: provider.capabilities,
        availability,
        ...(provider.setupNote ? { setupNote: provider.setupNote } : {}),
      });
    }
    return descriptors;
  }

  async listVoices(providerId: string, modelId?: string): Promise<VoiceCatalogEntry[]> {
    const provider = this.get(providerId);
    const resolvedModel = modelId?.trim() || provider.defaultModelId;
    if (!provider.models.some((m) => m.id === resolvedModel)) {
      throw new VoicePipelineError(
        'UNSUPPORTED_MODEL',
        `Unsupported model "${resolvedModel}" for provider "${provider.id}".`,
        400,
        false,
      );
    }
    return provider.listVoices(resolvedModel);
  }

  async validateSettings(settings: VoiceSettings): Promise<{
    provider: VoiceProvider;
    compiledDirection: string;
  }> {
    const provider = this.get(settings.providerId);
    if (!provider.models.some((m) => m.id === settings.modelId)) {
      throw new VoicePipelineError(
        'UNSUPPORTED_MODEL',
        `Model "${settings.modelId}" is not allowlisted for "${provider.id}".`,
        400,
        false,
      );
    }
    if (!provider.capabilities.supportedLanguages.includes(settings.language)) {
      throw new VoicePipelineError(
        'UNSUPPORTED_CONTROL',
        `Language "${settings.language}" is not supported by "${provider.id}".`,
        400,
        false,
      );
    }
    if (
      !provider.capabilities.direction &&
      (settings.deliveryPreset !== 'neutral' || Boolean(settings.directionText.trim()))
    ) {
      throw new VoicePipelineError(
        'UNSUPPORTED_CONTROL',
        `Provider "${provider.id}" does not support vocal direction controls.`,
        400,
        false,
      );
    }
    const voices = await provider.listVoices(settings.modelId);
    if (!voices.some((v) => v.id === settings.voiceId)) {
      throw new VoicePipelineError(
        'INVALID_INPUT',
        `Unknown voice "${settings.voiceId}" for "${provider.id}".`,
        400,
        false,
      );
    }
    return {
      provider,
      compiledDirection: compileVoiceDirection(settings, provider.capabilities.direction),
    };
  }
}

export function createProductionVoiceRegistry(): VoiceProviderRegistry {
  return new VoiceProviderRegistry([new GeminiVoiceProvider(), new ElevenLabsVoiceProvider(), new KokoroVoiceProvider(), new SystemVoiceProvider()]);
}

/**
 * Runtime server registry factory. In production this is identical to `createProductionVoiceRegistry()`.
 * A local loopback mock endpoint is ONLY permitted when explicitly opted in via `STUDIO_VOICE_E2E_MOCK=1`
 * outside production, and uses a synthetic placeholder token rather than any real `GEMINI_API_KEY`.
 */
export function createRuntimeVoiceRegistry(): VoiceProviderRegistry {
  if (process.env.STUDIO_VOICE_E2E_MOCK === '1') {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('STUDIO_VOICE_E2E_MOCK cannot be enabled when NODE_ENV=production.');
    }
    const rawMockUrl = process.env.STUDIO_VOICE_E2E_MOCK_URL?.trim();
    if (!rawMockUrl) {
      throw new Error('STUDIO_VOICE_E2E_MOCK=1 requires STUDIO_VOICE_E2E_MOCK_URL.');
    }
    const parsed = new URL(rawMockUrl);
    if (
      parsed.protocol !== 'http:' ||
      (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost')
    ) {
      throw new Error(
        `STUDIO_VOICE_E2E_MOCK_URL must target http://127.0.0.1 or http://localhost (got ${parsed.origin}).`,
      );
    }
    return new VoiceProviderRegistry([
      new GeminiVoiceProvider({
        endpointBase: `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '') || GEMINI_API_ENDPOINT_BASE,
        apiKey: () => 'e2e-mock-only',
      }),
    ]);
  }
  return createProductionVoiceRegistry();
}

export function createDeterministicTestVoiceProvider(options: {
  id?: string;
  supportsDirection?: boolean;
  synthesizeDelayMs?: number;
  handler?: (request: VoiceSynthesisRequest) => Promise<VoiceSynthesisResponse>;
} = {}): VoiceProvider {
  const id = options.id ?? 'test-voice';
  const supportsDirection = options.supportsDirection ?? true;
  return {
    id,
    label: 'Deterministic Test Voice',
    defaultModelId: 'test-tts-v1',
    adapterVersion: 'test-voice-v1',
    models: [{ id: 'test-tts-v1', label: 'Test TTS v1', freeTierEligible: true }],
    capabilities: {
      direction: supportsDirection,
      preview: true,
      cloning: false,
      streaming: false,
      multiSpeaker: false,
      supportedLanguages: ['en-US', 'en-GB'],
      maxInputChars: 4000,
      previewMaxChars: 240,
    },
    async availability() {
      return { status: 'ready' };
    },
    async listVoices() {
      return [
        { id: 'Kore', name: 'Kore', description: 'Balanced test voice' },
        { id: 'Zephyr', name: 'Zephyr', description: 'Bright test voice' },
      ];
    },
    async synthesize(request, abortSignal) {
      if (options.synthesizeDelayMs) {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, options.synthesizeDelayMs);
          abortSignal.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              reject(new VoicePipelineError('INTERRUPTED', 'Aborted', 499, false));
            },
            { once: true },
          );
        });
      }
      if (options.handler) return options.handler(request);

      // Generate deterministic 0.35s 24kHz mono 16-bit signed PCM sine wave
      const sampleRate = 24000;
      const samples = Math.floor(sampleRate * 0.35);
      const buf = Buffer.alloc(samples * 2);
      const freq = request.voiceId === 'Zephyr' ? 520 : 340;
      for (let i = 0; i < samples; i++) {
        const val = Math.round(Math.sin((2 * Math.PI * freq * i) / sampleRate) * 12000);
        buf.writeInt16LE(val, i * 2);
      }
      return {
        audioBytes: buf,
        mimeType: 'audio/L16;codec=pcm;rate=24000;channels=1',
        sampleRate: 24000,
        channels: 1,
        adapterVersion: 'test-voice-v1',
      };
    },
  };
}

export const defaultVoiceTimeoutMs = resolveGeminiTimeoutMs;
