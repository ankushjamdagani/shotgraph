import type {
  VoiceCatalogEntry,
  VoiceProviderAvailability,
  VoiceProviderCapabilities,
} from '../domain/voice.js';
import {
  VoicePipelineError,
  decodeStrictBase64Audio,
  parseAudioMimeType,
  splitAudioMimeType,
} from './voiceAudioPipeline.js';
import type {
  VoiceProvider,
  VoiceSynthesisRequest,
  VoiceSynthesisResponse,
} from './voiceProviders.js';
import { recordUsage } from '../observability/trace.js';

export const GEMINI_TTS_ADAPTER_VERSION = 'gemini-tts-v1';
export const GEMINI_API_ENDPOINT_BASE = 'https://generativelanguage.googleapis.com/v1beta';
export const GEMINI_TTS_DEFAULT_MODEL = 'gemini-2.5-flash-preview-tts';
export const GEMINI_TTS_MAX_RESPONSE_BYTES = 32 * 1024 * 1024;
export const GEMINI_TTS_MAX_INPUT_CHARS = 8000;
export const GEMINI_TTS_PREVIEW_MAX_CHARS = 280;

export const GEMINI_FREE_TIER_MODELS = [
  {
    id: 'gemini-2.5-flash-preview-tts',
    label: 'Gemini 2.5 Flash Preview TTS',
    freeTierEligible: true,
    note: 'Free tier available in Google AI Studio (quota-limited).',
  },
] as const;

export const GEMINI_PAID_TIER_MODELS = [
  {
    id: 'gemini-2.5-pro-preview-tts',
    label: 'Gemini 2.5 Pro Preview TTS',
    freeTierEligible: false,
    note: 'Paid tier model; requires billed Gemini API project and STUDIO_VOICE_ALLOW_PAID_MODELS=1.',
  },
] as const;

export const GEMINI_TTS_MODELS = [...GEMINI_FREE_TIER_MODELS, ...GEMINI_PAID_TIER_MODELS] as const;

export function allowPaidGeminiModels(explicit?: boolean): boolean {
  return explicit ?? process.env.STUDIO_VOICE_ALLOW_PAID_MODELS === '1';
}

export function getAllowlistedGeminiModels(explicitAllowPaid?: boolean) {
  return allowPaidGeminiModels(explicitAllowPaid)
    ? [...GEMINI_FREE_TIER_MODELS, ...GEMINI_PAID_TIER_MODELS]
    : [...GEMINI_FREE_TIER_MODELS];
}

function validateGeminiEndpointBase(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new VoicePipelineError('INVALID_INPUT', 'Invalid Gemini endpoint URL.', 400, false);
  }
  const isLoopback =
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === 'localhost' ||
    parsed.hostname === '[::1]';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    throw new VoicePipelineError(
      'INVALID_INPUT',
      'Gemini endpoint override must use HTTPS or loopback HTTP.',
      400,
      false,
    );
  }
  return parsed.toString().replace(/\/+$/, '');
}

export const GEMINI_PREBUILT_VOICES: VoiceCatalogEntry[] = [
  { id: 'Zephyr', name: 'Zephyr', description: 'Bright, clear', genderHint: 'Feminine' },
  { id: 'Puck', name: 'Puck', description: 'Upbeat, playful', genderHint: 'Masculine' },
  { id: 'Charon', name: 'Charon', description: 'Informative, steady', genderHint: 'Masculine' },
  { id: 'Kore', name: 'Kore', description: 'Firm, balanced', genderHint: 'Feminine' },
  { id: 'Fenrir', name: 'Fenrir', description: 'Excitable, resonant', genderHint: 'Masculine' },
  { id: 'Leda', name: 'Leda', description: 'Youthful, articulate', genderHint: 'Feminine' },
  { id: 'Orus', name: 'Orus', description: 'Firm, authoritative', genderHint: 'Masculine' },
  { id: 'Aoede', name: 'Aoede', description: 'Breezy, expressive', genderHint: 'Feminine' },
  { id: 'Callirrhoe', name: 'Callirrhoe', description: 'Easy-going', genderHint: 'Feminine' },
  { id: 'Autonoe', name: 'Autonoe', description: 'Bright, poised', genderHint: 'Feminine' },
  { id: 'Enceladus', name: 'Enceladus', description: 'Breathy, calm', genderHint: 'Masculine' },
  { id: 'Iapetus', name: 'Iapetus', description: 'Clear, grounded', genderHint: 'Masculine' },
  { id: 'Umbriel', name: 'Umbriel', description: 'Easy-going, warm', genderHint: 'Masculine' },
  { id: 'Algieba', name: 'Algieba', description: 'Smooth, composed', genderHint: 'Masculine' },
  { id: 'Despina', name: 'Despina', description: 'Smooth, warm', genderHint: 'Feminine' },
  { id: 'Erinome', name: 'Erinome', description: 'Clear, direct', genderHint: 'Feminine' },
  { id: 'Algenib', name: 'Algenib', description: 'Gravelly, textured', genderHint: 'Masculine' },
  { id: 'Rasalgethi', name: 'Rasalgethi', description: 'Informative, calm', genderHint: 'Masculine' },
  { id: 'Laomedeia', name: 'Laomedeia', description: 'Upbeat, conversational', genderHint: 'Feminine' },
  { id: 'Achernar', name: 'Achernar', description: 'Soft, warm', genderHint: 'Feminine' },
  { id: 'Alnilam', name: 'Alnilam', description: 'Firm, steady', genderHint: 'Masculine' },
  { id: 'Schedar', name: 'Schedar', description: 'Even, documentary', genderHint: 'Masculine' },
  { id: 'Gacrux', name: 'Gacrux', description: 'Mature, grounded', genderHint: 'Feminine' },
  { id: 'Pulcherrima', name: 'Pulcherrima', description: 'Forward, crisp', genderHint: 'Feminine' },
  { id: 'Achird', name: 'Achird', description: 'Friendly, natural', genderHint: 'Masculine' },
  { id: 'Zubenelgenubi', name: 'Zubenelgenubi', description: 'Casual, relaxed', genderHint: 'Masculine' },
  { id: 'Vindemiatrix', name: 'Vindemiatrix', description: 'Gentle, reflective', genderHint: 'Feminine' },
  { id: 'Sadachbia', name: 'Sadachbia', description: 'Lively, expressive', genderHint: 'Masculine' },
  { id: 'Sadaltager', name: 'Sadaltager', description: 'Knowledgeable, clear', genderHint: 'Masculine' },
  { id: 'Sulafat', name: 'Sulafat', description: 'Warm, inviting', genderHint: 'Feminine' },
];

export function redactProviderSecrets(text: string): string {
  return text
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]')
    .replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/(x-goog-api-key|authorization)\s*[:=]\s*[^\s,;]+/gi, '$1:[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
}

export function resolveGeminiDefaultModel(options?: { allowPaidModels?: boolean }): string {
  const configured = process.env.STUDIO_VOICE_GEMINI_MODEL?.trim();
  if (!configured) return GEMINI_TTS_DEFAULT_MODEL;
  const allowlisted = getAllowlistedGeminiModels(options?.allowPaidModels);
  if (allowlisted.some((m) => m.id === configured)) return configured;
  throw new VoicePipelineError(
    'UNSUPPORTED_MODEL',
    `Configured STUDIO_VOICE_GEMINI_MODEL (${configured}) is not in the active Gemini allowlist.`,
    400,
    false,
  );
}

export function resolveGeminiTimeoutMs(): number {
  const raw = Number(process.env.STUDIO_VOICE_TIMEOUT_MS);
  if (Number.isFinite(raw) && raw >= 1000 && raw <= 1800000) return raw;
  return 120000;
}

export function buildGeminiSpeechPrompt(
  transcript: string,
  compiledDirection: string,
): string {
  const cleanTranscript = transcript.trim();
  const cleanDirection = compiledDirection.trim();
  if (!cleanDirection) return cleanTranscript;
  return `Delivery direction (do not read aloud): ${cleanDirection}\n\nSpeak the exact lines below verbatim:\n${cleanTranscript}`;
}

export interface GeminiProviderOptions {
  apiKey?: () => string | undefined;
  fetchFn?: typeof fetch;
  endpointBase?: string;
  allowPaidModels?: boolean;
}

export class GeminiVoiceProvider implements VoiceProvider {
  readonly id = 'gemini';
  readonly label = 'Google Gemini Speech';
  readonly adapterVersion = GEMINI_TTS_ADAPTER_VERSION;
  readonly setupNote =
    'Configure GEMINI_API_KEY on the server. Free-tier requests are quota-limited and subject to Google Unpaid Services data-use terms.';

  readonly capabilities: VoiceProviderCapabilities = {
    direction: true,
    preview: true,
    cloning: false,
    streaming: false,
    multiSpeaker: false,
    supportedLanguages: ['en-US', 'en-GB', 'es-ES', 'fr-FR', 'de-DE', 'ja-JP', 'hi-IN'],
    maxInputChars: GEMINI_TTS_MAX_INPUT_CHARS,
    previewMaxChars: GEMINI_TTS_PREVIEW_MAX_CHARS,
  };

  private readonly getApiKey: () => string | undefined;
  private readonly fetchFn: typeof fetch;
  private readonly endpointBase: string;
  private readonly allowPaidOption?: boolean;

  constructor(options: GeminiProviderOptions = {}) {
    this.getApiKey = options.apiKey ?? (() => process.env.GEMINI_API_KEY?.trim() || undefined);
    this.fetchFn = options.fetchFn ?? fetch;
    this.endpointBase = options.endpointBase
      ? validateGeminiEndpointBase(options.endpointBase)
      : GEMINI_API_ENDPOINT_BASE;
    this.allowPaidOption = options.allowPaidModels;
  }

  get models() {
    return getAllowlistedGeminiModels(this.allowPaidOption);
  }

  get defaultModelId(): string {
    const configured = process.env.STUDIO_VOICE_GEMINI_MODEL?.trim();
    if (!configured) return GEMINI_TTS_DEFAULT_MODEL;
    if (this.models.some((m) => m.id === configured)) return configured;
    return GEMINI_TTS_DEFAULT_MODEL;
  }

  async availability(): Promise<VoiceProviderAvailability> {
    const key = this.getApiKey();
    if (!key) {
      return {
        status: 'missing_credentials',
        reason: 'Set GEMINI_API_KEY on the server to enable Gemini speech generation.',
      };
    }
    const configured = process.env.STUDIO_VOICE_GEMINI_MODEL?.trim();
    if (configured && !this.models.some((m) => m.id === configured)) {
      const knownPaid = GEMINI_PAID_TIER_MODELS.some((m) => m.id === configured);
      return {
        status: 'unavailable',
        reason: knownPaid
          ? `Configured STUDIO_VOICE_GEMINI_MODEL (${configured}) is a paid model and requires STUDIO_VOICE_ALLOW_PAID_MODELS=1.`
          : `Configured STUDIO_VOICE_GEMINI_MODEL (${configured}) is not in the allowlist.`,
      };
    }
    return { status: 'ready' };
  }

  async listVoices(_modelId: string): Promise<VoiceCatalogEntry[]> {
    return GEMINI_PREBUILT_VOICES;
  }

  async synthesize(
    request: VoiceSynthesisRequest,
    abortSignal: AbortSignal,
  ): Promise<VoiceSynthesisResponse> {
    const apiKey = this.getApiKey();
    if (!apiKey) {
      throw new VoicePipelineError(
        'MISSING_CREDENTIALS',
        'Set GEMINI_API_KEY on the server before generating Gemini speech.',
        503,
        false,
      );
    }

    if (!this.models.some((m) => m.id === request.modelId)) {
      throw new VoicePipelineError(
        'UNSUPPORTED_MODEL',
        `Unsupported or disallowed Gemini TTS model: ${request.modelId}.`,
        400,
        false,
      );
    }

    if (!GEMINI_PREBUILT_VOICES.some((v) => v.id === request.voiceId)) {
      throw new VoicePipelineError(
        'INVALID_INPUT',
        `Unsupported Gemini voice: ${request.voiceId}.`,
        400,
        false,
      );
    }

    const url = `${this.endpointBase}/models/${encodeURIComponent(request.modelId)}:generateContent`;
    const body = {
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: buildGeminiSpeechPrompt(request.transcript, request.compiledDirection),
            },
          ],
        },
      ],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: request.voiceId,
            },
          },
        },
      },
    };

    const timeoutMs = request.timeoutMs || resolveGeminiTimeoutMs();
    const timeoutController = new AbortController();
    const timer = setTimeout(() => timeoutController.abort('timeout'), timeoutMs);
    const onParentAbort = () => timeoutController.abort('aborted');
    abortSignal.addEventListener('abort', onParentAbort, { once: true });

    let response: Response;
    try {
      response = await this.fetchFn(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(body),
        signal: timeoutController.signal,
      });
    } catch (error) {
      if (timeoutController.signal.aborted && timeoutController.signal.reason === 'timeout') {
        throw new VoicePipelineError(
          'TIMEOUT',
          `Gemini speech request timed out after ${Math.round(timeoutMs / 1000)}s.`,
          504,
          true,
        );
      }
      if (abortSignal.aborted) {
        throw new VoicePipelineError('INTERRUPTED', 'Voice generation was cancelled.', 499, false);
      }
      const message = redactProviderSecrets(
        error instanceof Error ? error.message : 'Network error calling Gemini speech API.',
      );
      throw new VoicePipelineError('PROVIDER_FAILURE', message, 502, true);
    } finally {
      clearTimeout(timer);
      abortSignal.removeEventListener('abort', onParentAbort);
    }

    const contentLength = Number(response.headers.get('content-length') ?? 0);
    if (contentLength > GEMINI_TTS_MAX_RESPONSE_BYTES) {
      throw new VoicePipelineError(
        'INVALID_AUDIO',
        'Gemini response exceeded the maximum allowed audio size.',
        502,
        false,
      );
    }

    const rawText = await response.text();
    if (Buffer.byteLength(rawText, 'utf8') > GEMINI_TTS_MAX_RESPONSE_BYTES) {
      throw new VoicePipelineError(
        'INVALID_AUDIO',
        'Gemini response exceeded the maximum allowed audio size.',
        502,
        false,
      );
    }

    let payload: any;
    try {
      payload = rawText ? JSON.parse(rawText) : {};
    } catch {
      throw new VoicePipelineError(
        'PROVIDER_FAILURE',
        `Gemini returned an unreadable response (HTTP ${response.status}).`,
        502,
        response.status >= 500,
      );
    }

    if (!response.ok) {
      const apiMsg = redactProviderSecrets(
        String(payload?.error?.message ?? `Gemini API error (${response.status}).`),
      );
      if (response.status === 429) {
        throw new VoicePipelineError(
          'QUOTA_EXCEEDED',
          `Gemini free-tier or API quota exceeded. ${apiMsg}`,
          429,
          true,
        );
      }
      if (response.status === 401 || response.status === 403) {
        throw new VoicePipelineError(
          'MISSING_CREDENTIALS',
          'Gemini API rejected the configured server credentials.',
          503,
          false,
        );
      }
      if (response.status === 400) {
        throw new VoicePipelineError('INVALID_INPUT', apiMsg, 400, false);
      }
      throw new VoicePipelineError(
        'PROVIDER_FAILURE',
        apiMsg,
        502,
        response.status >= 500,
      );
    }

    const usage = payload?.usageMetadata;
    if (usage && typeof usage === 'object') {
      recordUsage({
        ...(typeof usage.promptTokenCount === 'number' ? { input: usage.promptTokenCount } : {}),
        ...(typeof usage.candidatesTokenCount === 'number' ? { output: usage.candidatesTokenCount } : {}),
      });
    }

    if (payload?.promptFeedback?.blockReason) {
      throw new VoicePipelineError(
        'SAFETY_REJECTED',
        `Gemini blocked speech generation (${String(payload.promptFeedback.blockReason)}).`,
        422,
        false,
      );
    }

    const candidate = payload?.candidates?.[0];
    if (
      candidate?.finishReason &&
      ['SAFETY', 'RECITATION', 'PROHIBITED_CONTENT', 'BLOCKLIST'].includes(candidate.finishReason)
    ) {
      throw new VoicePipelineError(
        'SAFETY_REJECTED',
        `Gemini declined speech generation (${String(candidate.finishReason)}).`,
        422,
        false,
      );
    }

    const parts: any[] = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
    const audioPart = parts.find(
      (part) => part?.inlineData && typeof part.inlineData.data === 'string',
    );
    if (!audioPart?.inlineData?.data) {
      throw new VoicePipelineError(
        'INVALID_AUDIO',
        'Gemini response did not include inline audio data.',
        502,
        false,
      );
    }

    if (
      typeof audioPart.inlineData.mimeType !== 'string' ||
      !audioPart.inlineData.mimeType.trim()
    ) {
      throw new VoicePipelineError(
        'INVALID_AUDIO',
        'Gemini response omitted required inline audio MIME type.',
        502,
        false,
      );
    }

    const mimeType = audioPart.inlineData.mimeType.trim();
    const { baseMime, params } = splitAudioMimeType(mimeType);
    // Gemini generateContent TTS contract outputs 24 kHz mono 16-bit signed linear PCM (audio/L16)
    // and often omits `channels=1` (and occasionally `rate=24000`) from the inlineData MIME header.
    // Validate any explicit params first, then supply Gemini's documented defaults only at this boundary.
    const explicitSampleRate =
      baseMime === 'audio/l16' && !params.has('rate') ? 24000 : undefined;
    const explicitChannels =
      baseMime === 'audio/l16' && !params.has('channels') ? 1 : undefined;
    const parsedAudio = parseAudioMimeType(mimeType, explicitSampleRate, explicitChannels);
    const audioBytes = decodeStrictBase64Audio(audioPart.inlineData.data);

    return {
      audioBytes,
      mimeType,
      sampleRate: parsedAudio.sampleRate,
      channels: parsedAudio.channels,
      adapterVersion: this.adapterVersion,
    };
  }
}
