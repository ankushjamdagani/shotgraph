import * as Sentry from '@sentry/react';
import type { Breadcrumb, BreadcrumbHint, ErrorEvent, EventHint } from '@sentry/react';
import { lastTraceId } from './services/api';
import { currentProjectId, traceHref } from './utils/traceHref';

const MAX_STRING_LENGTH = 200;
const MAX_HTTP_BODY_BYTES = 256 * 1024;
const PROXY_RESTART_STATUSES = new Set([502, 503, 504]);
/** Envelopes kept in IndexedDB while GlitchTip is unreachable; the oldest are dropped past this. */
const OFFLINE_QUEUE_SIZE = 100;
// Mirrors server/src/observability/redact.ts SECRET_KEY so secret-named keys are always masked.
const SECRET_KEY = /(token|secret|password|passwd|api[-_]?key|authorization|cookie|credentials?|private[-_]?key)$/i;
const STRIP_BREADCRUMB_DATA_KEYS = new Set([
  'cookies',
  'headers',
  'requestHeaders',
  'responseHeaders',
  'request_headers',
  'response_headers',
]);
const BODY_KEYS = new Set([
  'body',
  'data',
  'input',
  'payload',
  'request',
  'requestBody',
  'request_body',
  'response',
  'responseBody',
  'response_body',
  'url.query',
  'url.fragment',
]);

let monitoringInitialized = false;
let fullPayloadsEnabled = false;

export interface InitMonitoringOptions {
  fullPayloads?: boolean;
}

export interface ApiFailureContext {
  url: string;
  method?: string;
  action?: string;
  projectId?: string;
  status?: number;
  requestBody?: unknown;
  responseBody?: unknown;
}

export function isFullPayloadsEnabled(): boolean {
  return fullPayloadsEnabled;
}

export function setFullPayloadsForTest(enabled: boolean): void {
  fullPayloadsEnabled = enabled;
}

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder();

function truncateBodyBytes(text: string, maxBytes = MAX_HTTP_BODY_BYTES): string {
  const encoded = utf8Encoder.encode(text);
  if (encoded.byteLength <= maxBytes) return text;
  const sliced = utf8Decoder.decode(encoded.subarray(0, maxBytes)).replace(/\uFFFD+$/, '');
  return `${sliced}…[truncated, ${encoded.byteLength} bytes total]`;
}

function truncateString(value: string): string {
  return value.length > MAX_STRING_LENGTH ? value.slice(0, MAX_STRING_LENGTH) : value;
}

export function stripUrlQueryAndFragment(url: string): string {
  return url.split(/[?#]/, 1)[0];
}

function urlPath(url: string): string {
  const stripped = stripUrlQueryAndFragment(url);
  try {
    if (/^https?:\/\//i.test(stripped)) {
      return new URL(stripped).pathname;
    }
  } catch {
    // Fall back to stripped string if URL parsing fails.
  }
  return stripped;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Recursively masks values of secret-named keys to `'[REDACTED]'`. Safe on cycles. */
export function redactSecrets<T>(value: T, seen = new WeakSet<object>()): T {
  if (!value || typeof value !== 'object') return value;
  if (seen.has(value as object)) return '[Circular]' as T;
  seen.add(value as object);
  if (Array.isArray(value)) {
    return value.map((item) => redactSecrets(item, seen)) as T;
  }
  if (!isPlainObject(value)) return value;

  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    out[key] = SECRET_KEY.test(key) && entry != null ? '[REDACTED]' : redactSecrets(entry, seen);
  }
  return out as T;
}

function redactJsonStringIfPossible(text: string): string {
  const trimmed = text.trimStart();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return text;
  try {
    return JSON.stringify(redactSecrets(JSON.parse(text)));
  } catch {
    return text;
  }
}

function normalizeHttpBody(raw: unknown, maxBytes = MAX_HTTP_BODY_BYTES): string | undefined {
  if (raw === undefined) return undefined;
  let value = raw;
  if (typeof value === 'string') {
    const trimmed = value.trimStart();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        value = JSON.parse(value);
      } catch {
        // Keep non-JSON bodies as plain text.
      }
    }
  }
  const masked = redactSecrets(value);
  if (typeof masked === 'string') {
    return truncateBodyBytes(masked, maxBytes);
  }
  try {
    const serialized = JSON.stringify(masked, null, 2);
    return serialized === undefined ? undefined : truncateBodyBytes(serialized, maxBytes);
  } catch {
    return truncateBodyBytes(String(masked), maxBytes);
  }
}

function truncateStringsDeep(
  value: unknown,
  seen = new WeakSet<object>(),
  preserveKeys?: ReadonlySet<string>,
): unknown {
  if (typeof value === 'string') return truncateString(value);
  if (!value || typeof value !== 'object') return value;
  if (seen.has(value)) return '[Circular]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => truncateStringsDeep(item, seen));
  }
  if (!isPlainObject(value)) return value;

  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (preserveKeys?.has(key) && typeof entry === 'string') {
      out[key] = entry;
    } else {
      out[key] = truncateStringsDeep(entry, seen);
    }
  }
  return out;
}

function isStudioIdKey(key: string): boolean {
  return key === 'id' || key.endsWith('Id') || key.endsWith('_id');
}

function scrubStudioContext(studio: Record<string, unknown>, seen: WeakSet<object>): Record<string, unknown> {
  const preserve = new Set(Object.keys(studio).filter(isStudioIdKey));
  return truncateStringsDeep(studio, seen, preserve) as Record<string, unknown>;
}

/**
 * Scrubs breadcrumbs before they are stored or sent:
 * - Default (flag off): console drops data/arguments & truncates to 200 chars; fetch/xhr drops bodies & query/fragment.
 * - Full payloads (flag on): skips truncation and keeps bodies, console arguments, and query strings; strips cookies/headers and masks secret keys.
 */
export function scrubBreadcrumb(crumb: Breadcrumb, _hint?: BreadcrumbHint): Breadcrumb | null {
  const next: Breadcrumb & { arguments?: unknown } = { ...crumb };

  if (next.category === 'console') {
    if (fullPayloadsEnabled) {
      if (next.data !== undefined) {
        next.data = redactSecrets(next.data);
      }
      if (next.arguments !== undefined) {
        next.arguments = redactSecrets(next.arguments);
      }
      return next;
    }
    delete next.data;
    delete next.arguments;
    if (typeof next.message === 'string') {
      next.message = truncateString(next.message);
    }
    return next;
  }

  if (next.data && isPlainObject(next.data)) {
    if (fullPayloadsEnabled) {
      const cleaned: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(next.data)) {
        if (STRIP_BREADCRUMB_DATA_KEYS.has(key)) continue;
        cleaned[key] = BODY_KEYS.has(key) && typeof value === 'string'
          ? redactJsonStringIfPossible(value)
          : value;
      }
      next.data = redactSecrets(cleaned);
      return next;
    }
    const cleaned: Record<string, unknown> = {};
    const isHttpCrumb = next.category === 'fetch' || next.category === 'xhr';
    for (const [key, value] of Object.entries(next.data)) {
      if (isHttpCrumb && BODY_KEYS.has(key)) continue;
      if (key === 'url.query' || key === 'url.fragment') continue;
      if ((key === 'url' || key === 'from' || key === 'to') && typeof value === 'string') {
        cleaned[key] = stripUrlQueryAndFragment(value);
      } else {
        cleaned[key] = value;
      }
    }
    next.data = truncateStringsDeep(cleaned) as Record<string, unknown>;
  }

  return next;
}

/**
 * Scrubs outgoing error events:
 * - Default (flag off): removes request bodies, cookies, headers, query_string; truncates strings to 200 chars.
 * - Full payloads (flag on): keeps bodies, query strings, and full strings; still removes cookies/headers and masks secret keys.
 */
export function scrubEvent(event: ErrorEvent, _hint?: EventHint): ErrorEvent | null {
  const next: ErrorEvent = { ...event };

  if (!fullPayloadsEnabled && typeof next.message === 'string') {
    next.message = truncateString(next.message);
  }

  if (!fullPayloadsEnabled && next.exception?.values) {
    next.exception = {
      ...next.exception,
      values: next.exception.values.map((entry) =>
        typeof entry.value === 'string'
          ? { ...entry, value: truncateString(entry.value) }
          : entry,
      ),
    };
  }

  if (next.request) {
    const req = { ...next.request };
    delete req.cookies;
    delete req.headers;
    delete req.env;
    if (fullPayloadsEnabled) {
      if (typeof req.data === 'string') {
        req.data = redactJsonStringIfPossible(req.data);
      } else if (req.data && typeof req.data === 'object') {
        req.data = redactSecrets(req.data);
      }
      if (req.query_string && typeof req.query_string === 'object') {
        req.query_string = redactSecrets(req.query_string);
      }
    } else {
      delete req.data;
      delete req.query_string;
      if (typeof req.url === 'string') {
        req.url = stripUrlQueryAndFragment(req.url);
      }
    }
    next.request = req;
  }

  if (next.extra && isPlainObject(next.extra)) {
    next.extra = (fullPayloadsEnabled ? redactSecrets(next.extra) : truncateStringsDeep(next.extra)) as ErrorEvent['extra'];
  }

  if (next.contexts && isPlainObject(next.contexts)) {
    if (fullPayloadsEnabled) {
      next.contexts = redactSecrets(next.contexts) as ErrorEvent['contexts'];
    } else {
      const seen = new WeakSet<object>();
      const scrubbedContexts: Record<string, unknown> = {};
      for (const [ctxName, ctxValue] of Object.entries(next.contexts)) {
        if (ctxName === 'studio' && isPlainObject(ctxValue)) {
          scrubbedContexts[ctxName] = scrubStudioContext(ctxValue, seen);
        } else {
          scrubbedContexts[ctxName] = truncateStringsDeep(ctxValue, seen);
        }
      }
      next.contexts = scrubbedContexts as ErrorEvent['contexts'];
    }
  }

  if (Array.isArray(next.breadcrumbs)) {
    next.breadcrumbs = next.breadcrumbs
      .map((crumb) => scrubBreadcrumb(crumb))
      .filter((crumb): crumb is Breadcrumb => crumb !== null);
  }

  return next;
}

function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { name?: unknown; code?: unknown };
  return err.name === 'AbortError' || err.code === 'ABORT_ERR';
}

interface ApiFailureLike {
  status: number;
  traceId?: string;
  hasJsonBody?: boolean;
}

function asApiFailure(error: unknown): ApiFailureLike | null {
  if (!error || typeof error !== 'object') return null;
  const maybe = error as { status?: unknown; traceId?: unknown; hasJsonBody?: unknown };
  if (typeof maybe.status !== 'number') return null;
  return {
    status: maybe.status,
    traceId: typeof maybe.traceId === 'string' && maybe.traceId ? maybe.traceId : undefined,
    hasJsonBody: typeof maybe.hasJsonBody === 'boolean' ? maybe.hasJsonBody : undefined,
  };
}

/**
 * Capture filter for API failures:
 * - aborts (AbortError): never capture
 * - ApiError with status < 500 (including 409 conflicts): never capture
 * - 502/503/504 without a JSON body (Vite dev proxy while server restarts): never capture
 * - other 5xx ApiErrors and network failures (fetch threw, non-ApiError): capture
 */
export function shouldCaptureApiFailure(error: unknown): boolean {
  if (isAbortError(error)) return false;
  const apiError = asApiFailure(error);
  if (!apiError) return true;
  if (apiError.status < 500) return false;
  if (PROXY_RESTART_STATUSES.has(apiError.status) && !apiError.hasJsonBody) return false;
  return true;
}

/** Initializes Sentry/GlitchTip monitoring when VITE_GLITCHTIP_DSN is configured. */
export function initMonitoring(options: InitMonitoringOptions = {}): void {
  const dsn = import.meta.env.VITE_GLITCHTIP_DSN?.trim();
  if (!dsn) return;

  fullPayloadsEnabled = options.fullPayloads ?? import.meta.env.VITE_GLITCHTIP_FULL_PAYLOADS === 'true';
  const release = typeof __STUDIO_RELEASE__ !== 'undefined' ? __STUDIO_RELEASE__ : 'dev';

  Sentry.init({
    dsn,
    release,
    environment: import.meta.env.MODE,
    // Sentry v11 replaced sendDefaultPii with dataCollection; cookies/headers/userInfo stay off even in full-payload mode.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: fullPayloadsEnabled ? ['incomingRequest', 'outgoingRequest', 'incomingResponse', 'outgoingResponse'] : [],
      urlQueryParams: fullPayloadsEnabled,
    },
    ...(fullPayloadsEnabled ? { normalizeDepth: 12, normalizeMaxBreadth: 2000 } : {}),
    tracesSampleRate: 0,
    tracePropagationTargets: [],
    // Events that fail to send (GlitchTip down) wait in IndexedDB and are retried, then resent on the next load.
    // Events are scrubbed by beforeSend before they reach the transport, so only scrubbed events are stored.
    transport: (transportOptions) => Sentry.makeBrowserOfflineTransport(Sentry.makeFetchTransport)({
      ...transportOptions, flushAtStartup: true, maxQueueSize: OFFLINE_QUEUE_SIZE,
    }),
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  });

  Sentry.addEventProcessor((event) => {
    const lastTrace = !event.tags?.['studio.trace_id'] ? lastTraceId() : undefined;
    const projectId = event.tags?.['studio.project_id'] ?? currentProjectId();
    if (!lastTrace && !projectId) return event;
    event.tags = {
      ...event.tags,
      ...(lastTrace ? { 'studio.last_trace_id': lastTrace } : {}),
      ...(projectId ? { 'studio.project_id': projectId } : {}),
    };
    return event;
  });

  monitoringInitialized = true;
}

/** Captures qualifying API/network failures with Studio trace tags and context. */
export function captureApiFailure(error: unknown, context: ApiFailureContext): void {
  if (!monitoringInitialized) return;
  if (!shouldCaptureApiFailure(error)) return;

  const apiError = asApiFailure(error);
  const traceId = apiError?.traceId;
  const status = apiError?.status ?? context.status;
  const method = (context.method ?? 'GET').toUpperCase();
  const path = urlPath(context.url);

  Sentry.withScope((scope) => {
    scope.setTag('http.method', method);
    scope.setTag('url', path);
    if (typeof status === 'number') {
      scope.setTag('status', String(status));
    }
    if (context.action) {
      scope.setTag('studio.action', context.action);
    }
    if (context.projectId) {
      scope.setTag('studio.project_id', context.projectId);
    }
    if (traceId) {
      scope.setTag('studio.trace_id', traceId);
      scope.setContext('studio', {
        traceId,
        // Absolute: the link is opened from GlitchTip, not from the studio origin.
        traceUrl: typeof window === 'undefined'
          ? traceHref(traceId, context.projectId)
          : new URL(traceHref(traceId, context.projectId), window.location.origin).href,
      });
    }
    if (fullPayloadsEnabled) {
      const request = normalizeHttpBody(context.requestBody);
      const response = normalizeHttpBody(context.responseBody);
      if (request !== undefined || response !== undefined) {
        scope.setContext('http_body', {
          ...(request !== undefined ? { request } : {}),
          ...(response !== undefined ? { response } : {}),
        });
      }
    }
    Sentry.captureException(error instanceof Error ? error : new Error(String(error)));
  });
}
