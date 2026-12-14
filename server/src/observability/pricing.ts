import type { UsageRow } from './usageLedger.js';

/**
 * How a `(kind, provider, model)` is billed. `undefined` from `priceFor` means "no price": the cost is
 * unknown, which is never the same as free. Prices apply at read time, so editing the table reprices
 * history.
 */
export type PriceEntry =
  | { billing: 'tokens'; inputPerMTokUsd: number; outputPerMTokUsd: number; asOf: string; source: string }
  | { billing: 'local' }
  | { billing: 'subscription' };

/** Run through a flat-rate login (CLI subscription); no per-call dollars. */
const SUBSCRIPTION_PROVIDERS = new Set(['codex-cli', 'claude-cli', 'antigravity-cli', 'chatgpt']);
/** Send nothing out: local runtimes only. A provider that calls a paid API never belongs here. */
const LOCAL_PROVIDERS = new Set(['ollama', 'comfyui', 'bonsai', 'klein', 'kokoro']);

const GEMINI_PRICING_SOURCE = 'https://ai.google.dev/gemini-api/docs/pricing';

/**
 * Exact allowlist, only for models whose official page lists a per-token input and a per-token output
 * rate. Gemini 2.5 Flash Preview TTS is left out on purpose: it has a free tier, so a paid rate would
 * overstate spend for free-tier use. Per-image and per-character billing (Imagen, Flash Image, ElevenLabs)
 * stays unpriced.
 */
const TOKEN_PRICES = new Map<string, PriceEntry>([
  ['voice|gemini|gemini-2.5-pro-preview-tts', {
    billing: 'tokens', inputPerMTokUsd: 1, outputPerMTokUsd: 20, asOf: '2026-12-09', source: GEMINI_PRICING_SOURCE,
  }],
]);

export function priceFor(kind: UsageRow['kind'], provider?: string, model?: string): PriceEntry | undefined {
  if (!provider) return undefined;
  if (SUBSCRIPTION_PROVIDERS.has(provider)) return { billing: 'subscription' };
  if (LOCAL_PROVIDERS.has(provider)) return { billing: 'local' };
  if (!model) return undefined;
  return TOKEN_PRICES.get(`${kind}|${provider}|${model}`);
}

/** Standard API rates in USD per million tokens. CLI subscriptions have no metered per-call price. */
const RESPONSE_MODEL_RATES = new Map<string, { input: number; output: number; outputImage?: number }>([
  ['gpt-5', { input: 1.25, output: 10 }],
  ['gpt-5-2025-08-07', { input: 1.25, output: 10 }],
  // https://ai.google.dev/gemini-api/docs/pricing#gemini-2.5-flash-image
  ['gemini-2.5-flash-image', { input: 0.30, output: 2.50, outputImage: 30 }],
  ['gemini-2.5-pro-preview-tts', { input: 1, output: 20 }],
]);

export function responseModelCostUsd(
  model: string | undefined,
  usage: { input?: number; output?: number; outputImage?: number },
  provider?: string,
): number | null {
  if (!model || (provider && (SUBSCRIPTION_PROVIDERS.has(provider) || LOCAL_PROVIDERS.has(provider)))) return null;
  const rate = RESPONSE_MODEL_RATES.get(model);
  if (!rate || usage.input === undefined || usage.output === undefined) return null;
  const imageTokens = usage.outputImage ?? 0;
  if (rate.outputImage !== undefined && (usage.outputImage === undefined || imageTokens > usage.output)) return null;
  return (usage.input * rate.input + (usage.output - imageTokens) * rate.output + imageTokens * (rate.outputImage ?? rate.output)) / 1_000_000;
}
