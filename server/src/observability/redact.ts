// Matches key names that *end* in a secret word: `x-studio-token`, `sessionToken`, `GEMINI_API_KEY`.
// Plurals such as `styleTokens` / `maxTokens` are deliberately not matched.
const SECRET_KEY = /(token|secret|password|passwd|api[-_]?key|authorization|cookie|credentials?|private[-_]?key)$/i;
const SECRET_VALUE_PATTERNS: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{16,}/g, // OpenAI / Anthropic style keys
  /\bAIza[0-9A-Za-z_-]{20,}/g, // Google API keys
  /\bpk-lf-[A-Za-z0-9-]{8,}/g, // Langfuse public keys
  /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi,
];

let knownSecrets: string[] = [];

/** Remember the values of secret-looking env vars so they can be scrubbed from free text (stderr, prompts). */
export function collectEnvSecrets(env: NodeJS.ProcessEnv = process.env) {
  knownSecrets = Object.entries(env)
    .filter(([key, value]) => SECRET_KEY.test(key) && typeof value === 'string' && value.length >= 8)
    .map(([, value]) => value as string)
    .sort((a, b) => b.length - a.length);
}

export function addKnownSecret(value: string | undefined) {
  if (value && value.length >= 8 && !knownSecrets.includes(value)) knownSecrets = [...knownSecrets, value].sort((a, b) => b.length - a.length);
}

export function redactText(text: string): string {
  let out = text;
  for (const secret of knownSecrets) if (out.includes(secret)) out = out.split(secret).join('[REDACTED]');
  for (const pattern of SECRET_VALUE_PATTERNS) out = out.replace(pattern, '[REDACTED]');
  return out;
}

/** Deep-copy `value` with secret-named keys masked and secret-looking strings scrubbed. Safe on cycles. */
export function redact<T>(value: T, seen = new WeakSet<object>()): T {
  if (typeof value === 'string') return redactText(value) as T;
  if (!value || typeof value !== 'object') return value;
  if (seen.has(value as object)) return '[Circular]' as T;
  seen.add(value as object);
  if (Array.isArray(value)) return value.map(item => redact(item, seen)) as T;
  if (value instanceof Date) return value.toISOString() as T;
  if (Buffer.isBuffer(value)) return `[Buffer ${value.length} bytes]` as T;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SECRET_KEY.test(key) && item != null && typeof item !== 'object' ? '[REDACTED]' : redact(item, seen);
  }
  return out as T;
}
