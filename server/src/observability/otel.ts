import { context, trace, type Context } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchSpanProcessor, SimpleSpanProcessor, TracerProvider, type ReadableSpan, type Span, type SpanExporter, type SpanProcessor } from '@opentelemetry/sdk-trace';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { LocalTraceExporter } from './localSink.js';
import { RemoteTraceExporter, type PayloadMode } from './remoteExporter.js';
import { ATTR, scopeFrom } from './trace.js';
import { addKnownSecret, collectEnvSecrets } from './redact.js';

/** Copies the request scope (project, UI action) onto every span at start, so each span routes on its own. */
class ScopeAttributesProcessor implements SpanProcessor {
  onStart(span: Span, parentContext: Context) {
    const scope = scopeFrom(parentContext);
    if (!scope) return;
    if (scope.draftId) span.setAttribute(ATTR.draftId, scope.draftId);
    if (scope.projectId) span.setAttribute(ATTR.projectId, scope.projectId);
    if (scope.projectRoot) span.setAttribute(ATTR.projectRoot, scope.projectRoot);
    if (scope.action) span.setAttribute(ATTR.action, scope.action);
  }
  onEnd(_span: ReadableSpan) {}
  forceFlush() { return Promise.resolve(); }
  shutdown() { return Promise.resolve(); }
}

export interface RemoteTarget {
  url: string;
  headers: Record<string, string>;
  label: string;
}

/** Bounded retry delays for Langfuse writes (score mirror and eval dataset sync). */
export const LANGFUSE_RETRY_DELAYS_MS: readonly number[] = [50, 150];

/** Langfuse host and basic-auth header when LANGFUSE_* keys are set and remote export is on. */
export function langfuseTarget(env: NodeJS.ProcessEnv = process.env): { host: string; authorization: string } | undefined {
  if (env.STUDIO_TRACE_REMOTE === 'off' || !env.LANGFUSE_PUBLIC_KEY || !env.LANGFUSE_SECRET_KEY) return undefined;
  const host = (env.LANGFUSE_HOST || env.LANGFUSE_BASE_URL || 'http://localhost:3300').replace(/\/$/, '');
  const auth = Buffer.from(`${env.LANGFUSE_PUBLIC_KEY}:${env.LANGFUSE_SECRET_KEY}`).toString('base64');
  addKnownSecret(auth);
  return { host, authorization: `Basic ${auth}` };
}

/** Langfuse (via its OTLP endpoint) when LANGFUSE_* keys are set, else a generic OTLP collector, else none. */
export function remoteTarget(env: NodeJS.ProcessEnv = process.env): RemoteTarget | undefined {
  if (env.STUDIO_TRACE_REMOTE === 'off') return undefined;
  const langfuse = langfuseTarget(env);
  if (langfuse) {
    return { url: `${langfuse.host}/api/public/otel/v1/traces`, headers: { Authorization: langfuse.authorization }, label: `langfuse ${langfuse.host}` };
  }
  const endpoint = env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT || (env.OTEL_EXPORTER_OTLP_ENDPOINT && `${env.OTEL_EXPORTER_OTLP_ENDPOINT.replace(/\/$/, '')}/v1/traces`);
  if (!endpoint) return undefined;
  const headers = Object.fromEntries((env.OTEL_EXPORTER_OTLP_HEADERS || '').split(',').map(pair => pair.split('=').map(part => decodeURIComponent(part.trim()))).filter(([key, value]) => key && value)) as Record<string, string>;
  return { url: endpoint, headers, label: `otlp ${endpoint}` };
}

let provider: TracerProvider | undefined;
let localExporter: LocalTraceExporter | undefined;

export interface TracingHandle {
  remote?: string;
  shutdown: () => Promise<void>;
  flush: () => Promise<void>;
}

/** Single source of truth for whether the local trace sink (and so the usage ledger) is on. */
export function isLocalTracingEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.STUDIO_TRACE_LOCAL !== 'off';
}

/** Install the global tracer provider. Idempotent. Call before any route registers. */
export function initTracing(options: { extraExporters?: SpanExporter[]; env?: NodeJS.ProcessEnv } = {}): TracingHandle {
  const env = options.env ?? process.env;
  if (!provider) {
    collectEnvSecrets(env);
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
    localExporter = new LocalTraceExporter();
    const processors: SpanProcessor[] = [new ScopeAttributesProcessor()];
    if (isLocalTracingEnabled(env)) processors.push(new SimpleSpanProcessor({ exporter: localExporter }));
    const target = remoteTarget(env);
    if (target) {
      const mode: PayloadMode = env.STUDIO_TRACE_PAYLOADS === 'hashes' ? 'hashes' : 'full';
      processors.push(new BatchSpanProcessor({ exporter: new RemoteTraceExporter(new OTLPTraceExporter({ url: target.url, headers: target.headers }), mode) }));
    }
    for (const exporter of options.extraExporters ?? []) processors.push(new SimpleSpanProcessor({ exporter }));
    provider = new TracerProvider({
      resource: resourceFromAttributes({ 'service.name': env.OTEL_SERVICE_NAME || 'shotgraph-studio' }),
      spanProcessors: processors,
      spanLimits: { attributeValueLengthLimit: Infinity, attributeCountLimit: 256, eventCountLimit: 512 },
    });
    trace.setGlobalTracerProvider(provider);
    remoteLabel = target?.label;
  }
  return {
    remote: remoteLabel,
    flush: () => provider?.forceFlush() ?? Promise.resolve(),
    shutdown: async () => {
      await provider?.shutdown();
      provider = undefined;
      trace.disable();
      context.disable();
    },
  };
}
let remoteLabel: string | undefined;
