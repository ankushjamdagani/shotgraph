import { createHash } from 'node:crypto';
import { homedir } from 'node:os';

// Matches key names that *end* in a secret word: `x-studio-token`, `sessionToken`, `GEMINI_API_KEY`.
// Plurals such as `styleTokens` / `maxTokens` are deliberately not matched.
const SECRET_KEY = /(token|secret|password|passwd|api[-_]?key|authorization|cookie|credentials?|private[-_]?key)$/i;
const JSON_STRING_FIELD = /("([\w.-]+)"\s*:\s*)"(?:\\.|[^"\\])*"/g;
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
  let out = text.replace(JSON_STRING_FIELD, (field, prefix: string, key: string) =>
    SECRET_KEY.test(key) ? prefix + '"[REDACTED]"' : field);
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

const PATH_TAIL = String.raw`[^\s"'<>\x60]*`;
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Absolute POSIX paths under the usual user/temp roots, not when preceded by a URL host or word character.
const LOCAL_POSIX_PATH = new RegExp(String.raw`(?<![\w.~:/-])/(?:Users|home|private|tmp|var)(?=/|$|[\s"'<>\x60),;])` + PATH_TAIL, 'g');
const WINDOWS_PATH = new RegExp(String.raw`(?<![A-Za-z0-9])[A-Za-z]:[\\/]` + PATH_TAIL, 'g');

/**
 * Replace local filesystem paths with `[PATH]`: the project root and the home dir (each with the rest of the
 * path that follows), absolute POSIX paths under /Users, /home, /private, /tmp or /var, Windows drive paths,
 * and `file://` URLs pointing at any of those.
 */
const FILE_URL = new RegExp(String.raw`\bfile://(?:localhost)?(/` + PATH_TAIL + ')', 'gi');

export function scrubPaths(text: string, projectRoot?: string): string {
  // `file://` URLs first: the scheme's slashes would otherwise hide the path from the lookbehind below.
  const withoutFileUrls = text.replace(FILE_URL, (match, urlPath: string) => (scrubBarePaths(urlPath, projectRoot) === urlPath ? match : '[PATH]'));
  return scrubBarePaths(withoutFileUrls, projectRoot);
}

function scrubBarePaths(text: string, projectRoot?: string): string {
  let out = text;
  const roots = [projectRoot, homedir()]
    .filter((root): root is string => typeof root === 'string' && root.replace(/[\\/]+$/, '').length > 1)
    .map(root => root.replace(/[\\/]+$/, ''))
    .sort((a, b) => b.length - a.length);
  for (const root of roots) out = out.replace(new RegExp(escapeRegExp(root) + PATH_TAIL, 'g'), '[PATH]');
  return out.replace(LOCAL_POSIX_PATH, '[PATH]').replace(WINDOWS_PATH, '[PATH]');
}

/**
 * The one gate for free text leaving the machine outside OTLP export: `redactText`, then `scrubPaths`, then an
 * optional cut to `maxChars`, then a `sha256:` hash when `STUDIO_TRACE_PAYLOADS=hashes`.
 */
export function sanitizeOutbound(
  text: string,
  projectRoot?: string,
  options: { env?: NodeJS.ProcessEnv | Record<string, string | undefined>; maxChars?: number } = {},
): string {
  let out = scrubPaths(redactText(text), projectRoot);
  if (options.maxChars !== undefined && out.length > options.maxChars) out = out.slice(0, options.maxChars);
  const env = options.env ?? process.env;
  return env.STUDIO_TRACE_PAYLOADS === 'hashes' ? 'sha256:' + createHash('sha256').update(out).digest('hex') : out;
}
