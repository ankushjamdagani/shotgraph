import { context, propagation, ROOT_CONTEXT, SpanKind, SpanStatusCode, trace, type Span } from '@opentelemetry/api';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ATTR, bindProject, currentScope, recordError, setAttrs, tracer, withScope, type TraceScope } from './trace.js';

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
}

/**
 * Should this request get a trace? Mutations and generation streams always do. Read-only GETs (polls run every
 * 700ms) only when the client asks with `x-studio-trace: 1`, so trace folders hold work, not polling noise.
 */
export function shouldTrace(req: Pick<FastifyRequest, 'method' | 'url' | 'headers'>) {
  if (!req.url.startsWith('/api/')) return false;
  if (req.url.startsWith('/api/session')) return false;
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') return true;
  return req.headers['x-studio-trace'] === '1' || typeof req.headers.traceparent === 'string';
}

export function routeAction(req: Pick<FastifyRequest, 'method' | 'headers'> & { routeOptions?: { url?: string } }) {
  const header = req.headers['x-studio-action'];
  const action = typeof header === 'string' && /^[\w.:-]{1,80}$/.test(header) ? header : undefined;
  return action ?? `${req.method} ${req.routeOptions?.url ?? 'unknown'}`;
}

/** Root `request` span per traced HTTP call. Must be registered before auth hooks so rejected calls are traced too. */
export function registerTracing(server: FastifyInstance, options: FastifyTracingOptions) {
  server.addHook('onRequest', async req => {
    if (!shouldTrace(req)) return;
    const params = (req.params ?? {}) as Record<string, string | undefined>;
    const projectId = params.id;
    const projectRoot = projectId ? await options.resolveProjectRoot(projectId).catch(() => undefined) : undefined;
    req.studioTraceScope = { projectId, projectRoot, action: routeAction(req) };
  });

  server.addHook('onRequest', (req, reply, done) => {
    const scope = req.studioTraceScope;
    if (!scope) return done();
    const parent = w3c.extract(ROOT_CONTEXT, req.headers as Record<string, unknown>, headerGetter);
    const params = (req.params ?? {}) as Record<string, string | undefined>;
    const span = tracer().startSpan(scope.action ?? req.routeOptions?.url ?? req.url, { kind: SpanKind.SERVER }, withScope(scope, parent));
    setAttrs({
      [ATTR.kind]: 'request',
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
    reply.raw.once('close', () => finishRequestSpan(req, reply.raw.statusCode));
    context.with(trace.setSpan(withScope(scope, parent), span), done);
  });

  // Routes that carry the project id in the body (create, export) bind it once the body is parsed.
  server.addHook('preHandler', async req => {
    if (!req.studioSpan || currentScope()?.projectRoot) return;
    const projectId = (req.body as Record<string, unknown> | undefined)?.projectId;
    if (typeof projectId !== 'string') return;
    bindProject(projectId, await options.resolveProjectRoot(projectId).catch(() => undefined));
  });

  server.addHook('onError', async (req, _reply, error) => {
    if (req.studioSpan) recordError(error, req.studioSpan);
  });

  server.addHook('onResponse', async (req, reply) => {
    finishRequestSpan(req, reply.statusCode, reply.elapsedTime);
  });
}

const finished = new WeakSet<Span>();
function finishRequestSpan(req: FastifyRequest, statusCode: number, elapsedMs?: number) {
  const span = req.studioSpan;
  if (!span || finished.has(span)) return;
  finished.add(span);
  span.setAttribute('http.response.status_code', statusCode);
  if (statusCode >= 500) span.setStatus({ code: SpanStatusCode.ERROR, message: `HTTP ${statusCode}` });
  span.end();
  req.log.info({ traceId: span.spanContext().traceId, method: req.method, route: req.routeOptions?.url, status: statusCode, ms: elapsedMs === undefined ? undefined : Math.round(elapsedMs) }, 'request');
}

/** Outgoing context for code that calls back into HTTP (rare; kept for symmetry with incoming traceparent). */
export function injectTraceHeaders(headers: Record<string, string> = {}) {
  propagation.inject(context.active(), headers);
  return headers;
}
