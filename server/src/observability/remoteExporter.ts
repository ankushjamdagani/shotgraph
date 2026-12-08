import { createHash } from 'node:crypto';
import type { Attributes } from '@opentelemetry/api';
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace';
import { ATTR, isPayloadAttr } from './trace.js';

export type PayloadMode = 'full' | 'hashes';

function hash(value: unknown) {
  return 'sha256:' + createHash('sha256').update(String(value)).digest('hex');
}

function hashAttributes(attrs: Attributes): Attributes {
  const out: Attributes = {};
  for (const [key, value] of Object.entries(attrs)) {
    out[key] = value !== undefined && isPayloadAttr(key) ? hash(value) : value;
  }
  return out;
}

/**
 * Translate studio attributes into Langfuse / OTel GenAI conventions so an OTLP backend (Langfuse,
 * Jaeger, Tempo…) renders LLM and image calls as generations with input, output and model.
 * In `hashes` mode, prompt and payload bodies never leave the machine — only their hashes do.
 */
export function toRemoteAttributes(span: ReadableSpan, mode: PayloadMode): Attributes {
  const a = span.attributes;
  const out: Attributes = mode === 'hashes' ? hashAttributes(a) : { ...a };
  const kind = a[ATTR.kind];
  const generation = kind === 'llm' || kind === 'image' || kind === 'voice';
  out['langfuse.observation.type'] = generation ? 'generation' : 'span';
  const input = generation ? (out[ATTR.prompt] ?? out[ATTR.voiceText] ?? out[ATTR.input]) : out[ATTR.input];
  if (input !== undefined) out['langfuse.observation.input'] = input;
  if (out[ATTR.output] !== undefined) out['langfuse.observation.output'] = out[ATTR.output];
  if (a[ATTR.model] !== undefined) out['gen_ai.request.model'] = a[ATTR.model];
  if (a[ATTR.provider] !== undefined) out['gen_ai.system'] = a[ATTR.provider];
  if (a[ATTR.projectId] !== undefined) out['langfuse.session.id'] = a[ATTR.projectId];
  if (!span.parentSpanContext) out['langfuse.trace.name'] = (a[ATTR.action] as string | undefined) ?? span.name;
  delete out[ATTR.projectRoot]; // local filesystem path: not useful remotely
  return out;
}

export function toRemoteEvents(events: ReadableSpan['events'], mode: PayloadMode): ReadableSpan['events'] {
  if (mode !== 'hashes' || !events.length) return events;
  return events.map(event => (event.attributes ? { ...event, attributes: hashAttributes(event.attributes) } : event));
}

export class RemoteTraceExporter implements SpanExporter {
  constructor(private readonly inner: SpanExporter, private readonly mode: PayloadMode) {}

  export(spans: ReadableSpan[], resultCallback: Parameters<SpanExporter['export']>[1]): void {
    const mapped = spans.map((span): ReadableSpan => {
      const spanContext = span.spanContext();
      return {
        name: span.name,
        kind: span.kind,
        spanContext: () => spanContext,
        parentSpanContext: span.parentSpanContext,
        startTime: span.startTime,
        endTime: span.endTime,
        status: this.mode === 'hashes' && span.status.message ? { ...span.status, message: hash(span.status.message) } : span.status,
        attributes: toRemoteAttributes(span, this.mode),
        links: span.links,
        events: toRemoteEvents(span.events, this.mode),
        duration: span.duration,
        ended: span.ended,
        resource: span.resource,
        instrumentationScope: span.instrumentationScope,
        droppedAttributesCount: span.droppedAttributesCount,
        droppedEventsCount: span.droppedEventsCount,
        droppedLinksCount: span.droppedLinksCount,
      };
    });
    this.inner.export(mapped, resultCallback);
  }
  forceFlush() {
    return this.inner.forceFlush?.() ?? Promise.resolve();
  }
  shutdown() {
    return this.inner.shutdown();
  }
}
