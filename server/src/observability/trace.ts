import { context, createContextKey, SpanStatusCode, trace, type Attributes, type Context, type Span } from '@opentelemetry/api';
import { redact, redactText } from './redact.js';

/**
 * Studio tracing helpers.
 *
 * Every generation is a trace: a tree of spans `request → stage → context.resolve → prompt.assemble →
 * llm.call | image.call | process.exec → parse.validate → persist`. The active span travels through
 * AsyncLocalStorage, so deep code (runners, prompt builders) records into it without threading params.
 *
 * Attribute keys are studio-owned (`studio.*`). Exporters translate them (see `remoteExporter.ts`).
 */

export const TRACER_NAME = 'studio';
export type SpanKindName = 'request' | 'stage' | 'context' | 'prompt' | 'llm' | 'image' | 'voice' | 'process' | 'parse' | 'persist' | 'job' | 'cache' | 'step';

export const PAYLOAD_PREFIX = 'studio.payload.';

export const ATTR = {
  kind: 'studio.kind',
  draftId: 'studio.draft.id',
  projectId: 'studio.project.id',
  projectRoot: 'studio.project.root',
  nodeId: 'studio.node.id',
  panelId: 'studio.panel.id',
  action: 'studio.action',
  input: 'studio.input',
  output: 'studio.output',
  prompt: 'studio.prompt',
  negativePrompt: 'studio.prompt.negative',
  promptSections: 'studio.prompt.sections',
  references: 'studio.prompt.references',
  contextSources: 'studio.context.sources',
  provider: 'studio.provider',
  model: 'studio.model',
  responseModel: 'gen_ai.response.model',
  totalTokens: 'gen_ai.usage.total_tokens',
  outputImageTokens: 'studio.usage.output_image_tokens',
  voiceId: 'studio.voice.id',
  voiceText: `${PAYLOAD_PREFIX}voice.text`,
  voiceDirection: `${PAYLOAD_PREFIX}voice.direction`,
  rawResponse: `${PAYLOAD_PREFIX}raw_response`,
  reason: `${PAYLOAD_PREFIX}reason`,
  ratingNote: `${PAYLOAD_PREFIX}rating.note`,
  httpRequestBody: `${PAYLOAD_PREFIX}http.request_body`,
  httpRequestBodySkipped: 'studio.http.request_body_skipped',
  httpResponseBody: `${PAYLOAD_PREFIX}http.response_body`,
  httpResponseBodySkipped: 'studio.http.response_body_skipped',
  inputTokens: 'gen_ai.usage.input_tokens',
  outputTokens: 'gen_ai.usage.output_tokens',
  errorCode: 'studio.error.code',
  errorDetail: 'studio.error.detail',
  /** Digest of the lineage snapshot (graph context) the generation ran against: `.studio/lineage/<sha>.json`. */
  lineageSnapshot: 'studio.lineage.snapshot',
} as const;

export const PAYLOAD_ATTRS = new Set<string>([
  ATTR.input,
  ATTR.output,
  ATTR.prompt,
  ATTR.negativePrompt,
  ATTR.promptSections,
  ATTR.contextSources,
  ATTR.errorDetail,
  'process.command_args',
  'exception.message',
  'exception.stacktrace',
]);

export function isPayloadAttr(key: string): boolean {
  return key.startsWith(PAYLOAD_PREFIX) || PAYLOAD_ATTRS.has(key);
}

/** Mutable per-request scope shared by every span in one async chain. Lets late code bind the project. */
export interface TraceScope {
  draftId?: string;
  projectId?: string;
  projectRoot?: string;
  action?: string;
}
const SCOPE_KEY = createContextKey('studio.trace.scope');

export function scopeFrom(ctx: Context): TraceScope | undefined {
  return ctx.getValue(SCOPE_KEY) as TraceScope | undefined;
}
export function currentScope(): TraceScope | undefined {
  return scopeFrom(context.active());
}
export function withScope(scope: TraceScope, ctx: Context = context.active()): Context {
  return ctx.setValue(SCOPE_KEY, scope);
}

export function tracer() {
  return trace.getTracer(TRACER_NAME);
}
export function activeSpan(): Span | undefined {
  return trace.getActiveSpan();
}
export function currentTraceId(): string | undefined {
  const span = trace.getActiveSpan();
  const id = span?.spanContext().traceId;
  return id && !/^0+$/.test(id) ? id : undefined;
}

/** Attach the project to the current request scope and active span (for routes where the project id is in the body). */
export function bindProject(projectId: string | undefined, projectRoot: string | undefined, draftId?: string) {
  const scope = currentScope();
  if (scope) {
    if (draftId) scope.draftId = draftId;
    if (projectId) scope.projectId = projectId;
    if (projectRoot) scope.projectRoot = projectRoot;
  }
  const span = activeSpan();
  if (draftId) span?.setAttribute(ATTR.draftId, draftId);
  if (projectId) span?.setAttribute(ATTR.projectId, projectId);
  if (projectRoot) span?.setAttribute(ATTR.projectRoot, projectRoot);
}

export function serialize(value: unknown): string {
  if (typeof value === 'string') return redactText(value);
  try {
    return JSON.stringify(redact(value)) ?? 'null';
  } catch {
    return String(value);
  }
}

export function setAttrs(attrs: Record<string, unknown>, span: Span | undefined = activeSpan()) {
  if (!span) return;
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null) continue;
    span.setAttribute(key, typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? (typeof value === 'string' ? redactText(value) : value) : serialize(value));
  }
}

export function recordInput(value: unknown, span?: Span) {
  setAttrs({ [ATTR.input]: serialize(value) }, span);
}
export function recordOutput(value: unknown, span?: Span) {
  setAttrs({ [ATTR.output]: serialize(value) }, span);
}

export interface TokenUsage {
  input?: number;
  output?: number;
  total?: number;
}

export function recordUsage(usage: TokenUsage | undefined, span?: Span) {
  if (!usage) return;
  setAttrs({
    [ATTR.totalTokens]: usage.total,
    ...(typeof usage.input === 'number' ? { [ATTR.inputTokens]: usage.input } : {}),
    ...(typeof usage.output === 'number' ? { [ATTR.outputTokens]: usage.output } : {}),
  }, span);
}

export interface PromptRecord {
  prompt: string;
  negative?: string;
  /** Section-level provenance, see `domain/promptProvenance.ts`. */
  sections?: unknown[];
  references?: unknown[];
}
export function recordPrompt(record: PromptRecord, span?: Span) {
  setAttrs({
    [ATTR.prompt]: record.prompt,
    [ATTR.negativePrompt]: record.negative,
    [ATTR.promptSections]: record.sections?.length ? serialize(record.sections) : undefined,
    [ATTR.references]: record.references?.length ? serialize(record.references) : undefined,
  }, span);
}

export function recordEvent(name: string, data: Record<string, unknown> = {}, span: Span | undefined = activeSpan()) {
  if (!span) return;
  const attrs: Attributes = {};
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined || value === null) continue;
    attrs[key] = typeof value === 'number' || typeof value === 'boolean' ? value : typeof value === 'string' ? redactText(value) : serialize(value);
  }
  span.addEvent(name, attrs);
}

export interface ErrorDetail {
  name: string;
  message: string;
  code?: string;
  statusCode?: number;
  stack?: string;
  stdout?: string;
  stderr?: string;
  cause?: ErrorDetail;
  issues?: unknown;
  details?: unknown;
  providerBody?: unknown;
}

/** Full error with cause chain, so the real reason survives even when users see a friendly message. */
export function errorDetail(error: unknown, depth = 0): ErrorDetail {
  if (!(error instanceof Error)) return { name: 'NonError', message: redactText(String(error)) };
  const anyError = error as any;
  const stdout = typeof anyError.stdout === 'string' ? redactText(anyError.stdout) : undefined;
  const stderr = typeof anyError.stderr === 'string' ? redactText(anyError.stderr) : undefined;
  return {
    name: error.name,
    message: redactText(error.message),
    ...(typeof anyError.code === 'string' ? { code: anyError.code } : {}),
    ...(typeof anyError.statusCode === 'number' ? { statusCode: anyError.statusCode } : {}),
    ...(error.stack ? { stack: redactText(error.stack) } : {}),
    ...(stdout ? { stdout } : {}),
    ...(stderr ? { stderr } : {}),
    ...(anyError.details && typeof anyError.details === 'object' ? { details: redact(anyError.details) } : {}),
    ...(anyError.providerBody !== undefined ? { providerBody: redact(anyError.providerBody) } : {}),
    ...(Array.isArray(anyError.issues) ? { issues: redact(anyError.issues) } : {}),
    ...(error.cause !== undefined && depth < 5 ? { cause: errorDetail(error.cause, depth + 1) } : {}),
  };
}

const errorSpans = new WeakSet<Span>();
const cancelledSpans = new WeakSet<Span>();

export function completeSpan(span: Span, statusCode?: number) {
  const hasError = errorSpans.has(span) || (span as Span & { status?: { code: SpanStatusCode } }).status?.code === SpanStatusCode.ERROR;
  if (!hasError && (statusCode !== undefined || !cancelledSpans.has(span))) {
    span.setStatus(statusCode !== undefined && statusCode >= 500
      ? { code: SpanStatusCode.ERROR, message: `HTTP ${statusCode}` }
      : { code: SpanStatusCode.OK });
  }
  span.end();
}

const recordedErrors = new WeakSet<object>();

/**
 * Record an error on a span. The full detail (stack, cause chain, process output) is stored once, on the span
 * closest to where it was thrown; ancestors that see the same error only get the error status and code.
 */
/** A user-requested stop. Traces mark it as cancelled, not failed (timeouts stay failures). */
export function cancelledError(message = 'Job canceled') {
  return Object.assign(new Error(message), { name: 'AbortError', code: 'CANCELLED' });
}
const isCancellation = (error: unknown) => error instanceof Error && error.name === 'AbortError' && (error as { code?: unknown }).code === 'CANCELLED';

export function recordError(error: unknown, span: Span | undefined = activeSpan(), code?: string) {
  if (!span) return;
  if (isCancellation(error)) {
    cancelledSpans.add(span);
    span.setAttribute('studio.cancelled', true);
    span.addEvent('cancelled', { message: (error as Error).message });
    return;
  }
  errorSpans.add(span);
  if (error && typeof error === 'object' && recordedErrors.has(error)) {
    span.setStatus({ code: SpanStatusCode.ERROR, message: redactText(error instanceof Error ? error.message : String(error)).slice(0, 500) });
    if (code) span.setAttribute(ATTR.errorCode, code);
    return;
  }
  if (error && typeof error === 'object') recordedErrors.add(error);
  const detail = errorDetail(error);
  span.recordException(error instanceof Error ? { name: detail.name, message: detail.message, stack: detail.stack } : detail.message);
  span.setStatus({ code: SpanStatusCode.ERROR, message: detail.message.slice(0, 500) });
  span.setAttribute(ATTR.errorDetail, serialize(detail));
  if (code ?? detail.code) span.setAttribute(ATTR.errorCode, (code ?? detail.code)!);
}

/**
 * Run `fn` inside a child span. Records duration, status and the full exception (once — outer spans
 * get only the status so the stack is not duplicated up the tree).
 */
export async function withSpan<T>(name: string, kind: SpanKindName, attrs: Record<string, unknown>, fn: (span: Span) => Promise<T> | T): Promise<T> {
  return tracer().startActiveSpan(name, async span => {
    setAttrs({ [ATTR.kind]: kind, ...attrs }, span);
    try {
      const result = await fn(span);
      completeSpan(span);
      return result;
    } catch (error) {
      recordError(error, span);
      span.end();
      throw error;
    }
  });
}
