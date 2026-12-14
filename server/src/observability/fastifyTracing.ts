import { context, propagation, ROOT_CONTEXT, SpanKind, trace, type Span } from '@opentelemetry/api';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { redact, redactText } from './redact.js';
import { ATTR, bindProject, completeSpan, currentScope, recordError, setAttrs, tracer, withScope, type TraceScope } from './trace.js';

declare module 'fastify' {
  interface FastifyRequest {
    studioSpan?: Span;
    studioTraceScope?: TraceScope;
  }
}

const w3c = new W3CTraceContextPropagator();
const headerGetter = {
  get: (carrier: Record<string, unknown>, key: string) => {
    const value = carrier[key];
    return Array.isArray(value) ? value[0] : (value as string | undefined);
  },
  keys: (carrier: Record<string, unknown>) => Object.keys(carrier),
};

export interface FastifyTracingOptions {
  /** Resolve a project id to its folder, so spans can be written beside the project. */
  resolveProjectRoot: (projectId: string) => Promise<string | undefined>;
  resolveProjectDraft?: (projectRoot: string) => Promise<string | undefined>;
  /** Capture JSON/text HTTP request and response bodies on request spans. Defaults to `STUDIO_TRACE_HTTP_BODIES === '1'`. */
  captureHttpBodies?: boolean;
  /** Maximum bytes per captured HTTP body. Defaults to `STUDIO_TRACE_HTTP_BODY_MAX_BYTES` or 256 KB. */
  maxHttpBodyBytes?: number;
}

const DEFAULT_MAX_HTTP_BODY_BYTES = 256 * 1024;

function parseMaxHttpBodyBytes(raw: string | undefined): number {
  if (!raw) return DEFAULT_MAX_HTTP_BODY_BYTES;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : DEFAULT_MAX_HTTP_BODY_BYTES;
}

function headerValue(raw: unknown): string | undefined {
  if (typeof raw === 'string') return raw;
  if (typeof raw === 'number') return String(raw);
  if (Array.isArray(raw) && raw.length > 0) return String(raw[0]);
  return undefined;
}

function normalizeMime(contentType: unknown): string {
  const raw = headerValue(contentType);
  return raw ? raw.split(';', 1)[0]!.trim().toLowerCase() : '';
}

function isJsonMime(mime: string): boolean {
  return mime === 'application/json' || mime.endsWith('+json');
}

function isTextMime(mime: string): boolean {
  return mime.startsWith('text/') && mime !== 'text/event-stream';
}

function truncateBody(text: string, maxBytes: number): string {
  const totalBytes = Buffer.byteLength(text, 'utf8');
  if (totalBytes <= maxBytes) return text;
  const sliced = Buffer.from(text, 'utf8').subarray(0, maxBytes).toString('utf8').replace(/\uFFFD+$/, '');
  return `${sliced}…[truncated, ${totalBytes} bytes total]`;
}

function formatSkipped(type: string, bytes?: number): string {
  return bytes !== undefined ? `${type}, ${bytes} bytes` : type;
}

function parseNumericHeader(raw: unknown): number | undefined {
  const value = headerValue(raw);
  return value !== undefined && /^\d+$/.test(value) ? Number(value) : undefined;
}

function recordRequestBody(req: FastifyRequest, maxBytes: number) {
  const span = req.studioSpan;
  if (!span) return;
  const mime = normalizeMime(req.headers['content-type']);
  const contentLength = parseNumericHeader(req.headers['content-length']);

  if (req.body === undefined) {
    if (mime && !isJsonMime(mime) && !isTextMime(mime) && (mime.startsWith('multipart/') || (contentLength !== undefined && contentLength > 0))) {
      span.setAttribute(ATTR.httpRequestBodySkipped, `${mime}, ${contentLength ?? 0} bytes`);
    }
    return;
  }

  if (isJsonMime(mime) || (!mime && typeof req.body === 'object' && req.body !== null && !Buffer.isBuffer(req.body))) {
    const serialized = JSON.stringify(redact(req.body)) ?? 'null';
    span.setAttribute(ATTR.httpRequestBody, truncateBody(serialized, maxBytes));
    return;
  }

  if (isTextMime(mime) || (!mime && typeof req.body === 'string')) {
    const rawText = Buffer.isBuffer(req.body)
      ? req.body.toString('utf8')
      : typeof req.body === 'string'
        ? req.body
        : JSON.stringify(req.body) ?? '';
    span.setAttribute(ATTR.httpRequestBody, truncateBody(redactText(rawText), maxBytes));
    return;
  }

  const bytes = Buffer.isBuffer(req.body)
    ? req.body.length
    : typeof req.body === 'string'
      ? Buffer.byteLength(req.body, 'utf8')
      : contentLength ?? Buffer.byteLength(JSON.stringify(req.body) ?? '', 'utf8');
  span.setAttribute(ATTR.httpRequestBodySkipped, `${mime || 'application/octet-stream'}, ${bytes} bytes`);
}

function recordResponseBody(span: Span, reply: FastifyReply, payload: unknown, maxBytes: number) {
  const mime = normalizeMime(reply.getHeader('content-type') ?? reply.raw.getHeader('content-type'));
  const contentLength = parseNumericHeader(reply.getHeader('content-length') ?? reply.raw.getHeader('content-length'));

  if (payload === undefined || payload === null) {
    if (mime === 'text/event-stream') {
      span.setAttribute(ATTR.httpResponseBodySkipped, formatSkipped(mime, contentLength));
    }
    return;
  }

  const isStream = typeof payload === 'object' && !Buffer.isBuffer(payload) && (
    typeof (payload as { pipe?: unknown }).pipe === 'function'
    || typeof (payload as { getReader?: unknown }).getReader === 'function'
  );
  if (isStream) {
    span.setAttribute(ATTR.httpResponseBodySkipped, formatSkipped(mime || 'stream', contentLength));
    return;
  }

  if (mime === 'text/event-stream') {
    const size = typeof payload === 'string'
      ? Buffer.byteLength(payload, 'utf8')
      : Buffer.isBuffer(payload)
        ? payload.length
        : contentLength;
    span.setAttribute(ATTR.httpResponseBodySkipped, formatSkipped(mime, size));
    return;
  }

  if (typeof payload === 'string' || Buffer.isBuffer(payload)) {
    const byteLength = Buffer.isBuffer(payload) ? payload.length : Buffer.byteLength(payload, 'utf8');
    if (isJsonMime(mime)) {
      const rawText = Buffer.isBuffer(payload) ? payload.toString('utf8') : payload;
      let redactedText: string;
      try {
        redactedText = JSON.stringify(redact(JSON.parse(rawText))) ?? 'null';
      } catch {
        redactedText = redactText(rawText);
      }
      span.setAttribute(ATTR.httpResponseBody, truncateBody(redactedText, maxBytes));
    } else if (isTextMime(mime)) {
      const rawText = Buffer.isBuffer(payload) ? payload.toString('utf8') : payload;
      span.setAttribute(ATTR.httpResponseBody, truncateBody(redactText(rawText), maxBytes));
    } else {
      span.setAttribute(ATTR.httpResponseBodySkipped, formatSkipped(mime || 'binary', byteLength));
    }
    return;
  }

  span.setAttribute(ATTR.httpResponseBodySkipped, formatSkipped(mime || typeof payload, contentLength));
}

function recordHijackedResponseSkipped(span: Span, reply: FastifyReply) {
  const rawHeader = (reply.raw as { _header?: string })._header;
  const headerCt = reply.getHeader('content-type')
    ?? reply.raw.getHeader('content-type')
    ?? (typeof rawHeader === 'string' ? rawHeader.match(/^content-type:\s*([^\r\n]+)/im)?.[1] : undefined);
  const mime = normalizeMime(headerCt);
  const headerCl = reply.getHeader('content-length')
    ?? reply.raw.getHeader('content-length')
    ?? (typeof rawHeader === 'string' ? rawHeader.match(/^content-length:\s*(\d+)/im)?.[1] : undefined);
  const contentLength = parseNumericHeader(headerCl);
  span.setAttribute(ATTR.httpResponseBodySkipped, formatSkipped(mime || 'hijacked', contentLength));
}

/**
 * Should this request get a trace? Mutations and generation streams always do. Read-only GETs (polls run every
 * 700ms) only when the client asks with `x-studio-trace: 1`, so trace folders hold work, not polling noise.
 */
export function shouldTrace(req: Pick<FastifyRequest, 'method' | 'url' | 'headers'>) {
  if (!req.url.startsWith('/api/')) return false;
  if (req.url.startsWith('/api/session')) return false;
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') return true;
  return Boolean(wizardDraftId(req)) || req.headers['x-studio-trace'] === '1' || typeof req.headers.traceparent === 'string';
}

export function wizardDraftId(req: Pick<FastifyRequest, 'headers'>): string | undefined {
  const value = req.headers['x-studio-draft'];
  return typeof value === 'string' && /^[\w-]{1,128}$/.test(value) ? value : undefined;
}

export function routeAction(req: Pick<FastifyRequest, 'method' | 'headers'> & { routeOptions?: { url?: string } }) {
  const header = req.headers['x-studio-action'];
  const action = typeof header === 'string' && /^[\w.:-]{1,80}$/.test(header) ? header : undefined;
  return action ?? `${req.method} ${req.routeOptions?.url ?? 'unknown'}`;
}

/** Root `request` span per traced HTTP call. Must be registered before auth hooks so rejected calls are traced too. */
export function registerTracing(server: FastifyInstance, options: FastifyTracingOptions) {
  const captureHttpBodies = options.captureHttpBodies ?? process.env.STUDIO_TRACE_HTTP_BODIES === '1';
  const maxBodyBytes = options.maxHttpBodyBytes ?? parseMaxHttpBodyBytes(process.env.STUDIO_TRACE_HTTP_BODY_MAX_BYTES);
  const responseRecorded = captureHttpBodies ? new WeakSet<FastifyRequest>() : undefined;

  const finish = (req: FastifyRequest, statusCode: number, elapsedMs?: number, reply?: FastifyReply) => {
    const span = req.studioSpan;
    if (!span || finished.has(span)) return;
    if (responseRecorded && !responseRecorded.has(req) && reply && (reply.sent || reply.raw.headersSent)) {
      recordHijackedResponseSkipped(span, reply);
    }
    finishRequestSpan(req, statusCode, elapsedMs);
  };

  server.addHook('onRequest', async req => {
    if (!shouldTrace(req)) return;
    const params = (req.params ?? {}) as Record<string, string | undefined>;
    const id = params.id;
    const projectRoot = id ? await options.resolveProjectRoot(id).catch(() => undefined) : undefined;
    const projectId = projectRoot || req.routeOptions.url?.startsWith('/api/projects/:id') ? id : undefined;
    const draftId = projectId
      ? projectRoot && await options.resolveProjectDraft?.(projectRoot).catch(() => undefined)
      : wizardDraftId(req);
    req.studioTraceScope = { projectId, projectRoot, draftId, action: routeAction(req) };
  });

  server.addHook('onRequest', (req, reply, done) => {
    const scope = req.studioTraceScope;
    if (!scope) return done();
    const parent = w3c.extract(ROOT_CONTEXT, req.headers as Record<string, unknown>, headerGetter);
    const params = (req.params ?? {}) as Record<string, string | undefined>;
    const span = tracer().startSpan(scope.action ?? req.routeOptions?.url ?? req.url, { kind: SpanKind.SERVER }, withScope(scope, parent));
    setAttrs({
      [ATTR.kind]: 'request',
      [ATTR.draftId]: scope.draftId,
      'http.request.method': req.method,
      'http.route': req.routeOptions?.url,
      'url.path': req.url.split('?')[0],
      [ATTR.nodeId]: params.nodeId,
      [ATTR.panelId]: params.panelId,
      'studio.asset.id': params.assetId,
    }, span);
    req.studioSpan = span;
    reply.header('x-trace-id', span.spanContext().traceId);
    // Hijacked replies (SSE streams) skip onResponse; close the span when the socket finishes instead.
    reply.raw.once('close', () => finish(req, reply.raw.statusCode, undefined, reply));
    context.with(trace.setSpan(withScope(scope, parent), span), done);
  });

  // Routes that carry the project id in the body (create, export) bind it once the body is parsed.
  server.addHook('preHandler', async req => {
    if (!req.studioSpan) return;
    if (!currentScope()?.projectRoot) {
      const projectId = (req.body as Record<string, unknown> | undefined)?.projectId;
      if (typeof projectId === 'string') {
        const projectRoot = await options.resolveProjectRoot(projectId).catch(() => undefined);
        const draftId = projectRoot && await options.resolveProjectDraft?.(projectRoot).catch(() => undefined);
        if (req.studioTraceScope) req.studioTraceScope.draftId = draftId;
        if (!draftId) req.studioSpan.setAttribute(ATTR.draftId, '');
        bindProject(projectId, projectRoot, draftId);
      }
    }
    if (captureHttpBodies) recordRequestBody(req, maxBodyBytes);
  });

  if (captureHttpBodies) {
    server.addHook('onSend', async (req, reply, payload) => {
      if (req.studioSpan) {
        responseRecorded!.add(req);
        recordResponseBody(req.studioSpan, reply, payload, maxBodyBytes);
      }
      return payload;
    });
  }

  server.addHook('onError', async (req, _reply, error) => {
    if (req.studioSpan) recordError(error, req.studioSpan);
  });

  server.addHook('onResponse', async (req, reply) => {
    finish(req, reply.statusCode, reply.elapsedTime, reply);
  });
}

const finished = new WeakSet<Span>();
function finishRequestSpan(req: FastifyRequest, statusCode: number, elapsedMs?: number) {
  const span = req.studioSpan;
  if (!span || finished.has(span)) return;
  finished.add(span);
  span.setAttribute('http.response.status_code', statusCode);
  completeSpan(span, statusCode);
  req.log.info({ traceId: span.spanContext().traceId, method: req.method, route: req.routeOptions?.url, status: statusCode, ms: elapsedMs === undefined ? undefined : Math.round(elapsedMs) }, 'request');
}

/** Outgoing context for code that calls back into HTTP (rare; kept for symmetry with incoming traceparent). */
export function injectTraceHeaders(headers: Record<string, string> = {}) {
  propagation.inject(context.active(), headers);
  return headers;
}
