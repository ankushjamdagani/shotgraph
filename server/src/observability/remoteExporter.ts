import { createHash } from 'node:crypto';
import type { Attributes } from '@opentelemetry/api';
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace';
import { responseModelCostUsd } from './pricing.js';
import { ATTR, isPayloadAttr } from './trace.js';

export type PayloadMode = 'full' | 'hashes';

export function hashPayloadValue(value: unknown) {
  return 'sha256:' + createHash('sha256').update(String(value)).digest('hex');
}

export function sanitizePayloadAttributes(attrs: Attributes, mode: PayloadMode): Attributes {
  if (mode !== 'hashes') return { ...attrs };
  const out: Attributes = {};
  for (const [key, value] of Object.entries(attrs)) {
    out[key] = value !== undefined && isPayloadAttr(key) ? hashPayloadValue(value) : value;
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
  const out: Attributes = sanitizePayloadAttributes(a, mode);
  const kind = a[ATTR.kind];
  const generation = kind === 'llm' || kind === 'image' || kind === 'voice';
  out['langfuse.observation.type'] = generation ? 'generation' : 'span';
  const input = generation ? (out[ATTR.prompt] ?? out[ATTR.voiceText] ?? out[ATTR.input]) : out[ATTR.input];
  if (input !== undefined) out['langfuse.observation.input'] = input;
  if (out[ATTR.output] !== undefined) out['langfuse.observation.output'] = out[ATTR.output];
  if (a[ATTR.model] !== undefined && a[ATTR.model] !== 'default') out['gen_ai.request.model'] = a[ATTR.model];
  if (a[ATTR.provider] !== undefined) out['gen_ai.system'] = a[ATTR.provider];
  const sessionId = a[ATTR.draftId] || a[ATTR.projectId];
  if (sessionId !== undefined) out['langfuse.session.id'] = sessionId;
  if (generation) {
    const model = a[ATTR.responseModel];
    const input = a[ATTR.inputTokens];
    const output = a[ATTR.outputTokens];
    const total = a[ATTR.totalTokens];
    const outputImage = a[ATTR.outputImageTokens];
    const provider = a[ATTR.provider];
    const cost = responseModelCostUsd(typeof model === 'string' ? model : undefined, {
      input: typeof input === 'number' ? input : undefined,
      output: typeof output === 'number' ? output : undefined,
      outputImage: typeof outputImage === 'number' ? outputImage : undefined,
    }, typeof provider === 'string' ? provider : undefined);
    if (cost !== null) out['langfuse.observation.cost_details'] = JSON.stringify({ total: cost });
    if (typeof total === 'number') {
      out['langfuse.observation.usage_details'] = JSON.stringify({
        input, output, total,
      });
    }
  }
  if (!span.parentSpanContext) out['langfuse.trace.name'] = (a[ATTR.action] as string | undefined) ?? span.name;
  delete out[ATTR.projectRoot]; // local filesystem path: not useful remotely
  return out;
}

export function toRemoteEvents(events: ReadableSpan['events'], mode: PayloadMode): ReadableSpan['events'] {
  if (mode !== 'hashes' || !events.length) return events;
  return events.map(event => (event.attributes ? { ...event, attributes: sanitizePayloadAttributes(event.attributes, mode) } : event));
}

export function sanitizeStoredSpanTree<T extends {
  statusMessage?: string;
  attributes: Record<string, unknown>;
  events: { name: string; time: string; attributes: Record<string, unknown> }[];
  children?: T[];
}>(nodes: T[], mode: PayloadMode): T[] {
  if (mode !== 'hashes') return nodes;
  return nodes.map((node) => ({
    ...node,
    ...(node.statusMessage ? { statusMessage: hashPayloadValue(node.statusMessage) } : {}),
    attributes: sanitizePayloadAttributes(node.attributes as Attributes, mode) as Record<string, unknown>,
    events: node.events.map((event) => ({
      ...event,
      attributes: sanitizePayloadAttributes(event.attributes as Attributes, mode) as Record<string, unknown>,
    })),
    ...(node.children ? { children: sanitizeStoredSpanTree(node.children, mode) } : {}),
  }));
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
        status: this.mode === 'hashes' && span.status.message ? { ...span.status, message: hashPayloadValue(span.status.message) } : span.status,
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
